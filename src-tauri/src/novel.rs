use std::{
    path::Path,
    sync::{Arc, Mutex, OnceLock},
};

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::book::OpenedBook;
use crate::config::novel::{
    add_nov_bookmark, add_nov_highlight, add_nov_record, del_nov_bookmark, del_nov_highlight,
    get_nov_bookmarks, get_nov_encoding, get_nov_highlights, get_nov_progress, set_nov_progress,
    BookFormat, Bookmark, Chapter, Highlight, Progress,
};
use crate::txt_encoding::{self, EncodingPreview};

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Novel {
    pub book_id: String,
    pub path: String,
    pub name: String,
    pub encoding: String,
    pub chapters: Vec<Chapter>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpenTxtResult {
    pub status: String,
    pub book_id: String,
    pub encoding: Option<String>,
    pub auto_detected: bool,
    pub previews: Vec<EncodingPreview>,
}

/// 目录项
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct CataItem {
    // 标题
    title: String,
    // 索引
    idx: usize,
}

static OPENED_BOOK: Mutex<Option<OpenedBook>> = Mutex::new(None);

/// 以当前打开的会话执行操作（格式无关）
pub(crate) fn with_opened_book<T>(
    f: impl FnOnce(&OpenedBook) -> Result<T, String>,
) -> Result<T, String> {
    let novel = OPENED_BOOK.lock().unwrap();
    f(novel.as_ref().ok_or("还没有打开该小说")?)
}

/// 以 TXT 会话执行操作；未打开书或当前是 EPUB 会话时返回错误
fn with_txt_novel<T>(f: impl FnOnce(&Novel) -> Result<T, String>) -> Result<T, String> {
    with_opened_book(|book| {
        let txt = book.as_txt().ok_or("EPUB 阅读将在后续版本支持该操作")?;
        f(txt)
    })
}

/// 替换当前会话（打开新书时调用；同时结束可能存在的 EPUB 文件句柄）
pub(crate) fn replace_opened_book(book: OpenedBook) {
    // 打开 TXT 时丢弃残留的 EPUB 句柄，避免文件长期被占用
    if matches!(book, OpenedBook::Txt(_)) {
        crate::epub::novel_close_book();
    }
    *OPENED_BOOK.lock().unwrap() = Some(book);
}

/// 清空当前会话（不释放 EPUB 句柄；EPUB 侧由 novel_close_book 统一处理）
pub(crate) fn clear_opened_book() {
    *OPENED_BOOK.lock().unwrap() = None;
}

/// 打开文本格式小说内容
#[tauri::command(async)]
pub fn novel_open_txt(filepath: &str, encoding: Option<String>) -> Result<OpenTxtResult, String> {
    let bytes = std::fs::read(filepath).map_err(|e| format!("无法读取文件：{e}"))?;

    let name = Path::new(filepath)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "未命名".to_string());

    let forced = encoding.as_deref().map(str::trim).filter(|s| !s.is_empty());

    let outcome = if let Some(label) = forced {
        txt_encoding::decode_with_label(&bytes, label)?
    } else {
        let hint = get_nov_encoding(filepath);
        txt_encoding::detect_and_decode(&bytes, hint.as_deref(), is_title)?
    };

    if outcome.low_confidence && forced.is_none() {
        // 用户尚未确认编码，此时不建档，避免取消选择后历史里留下无进度的空记录
        return Ok(OpenTxtResult {
            status: "need_pick".to_string(),
            book_id: crate::config::novel::book_id_for_path(filepath).unwrap_or_default(),
            encoding: Some(outcome.encoding),
            auto_detected: true,
            previews: txt_encoding::preview_encodings(&bytes, is_title),
        });
    }

    let mut nov = parse_novel_text(&outcome.text);
    nov.name = name;
    nov.path = filepath.to_string();
    nov.encoding = outcome.encoding.clone();

    let book_id = add_nov_record(filepath, Some(&outcome.encoding));
    nov.book_id = book_id.clone();

    replace_opened_book(OpenedBook::Txt(nov));

    Ok(OpenTxtResult {
        status: "ok".to_string(),
        book_id,
        encoding: Some(outcome.encoding),
        auto_detected: forced.is_none() && !outcome.used_hint,
        previews: Vec::new(),
    })
}

#[tauri::command(async)]
pub fn novel_preview_encodings(filepath: &str) -> Result<Vec<EncodingPreview>, String> {
    let bytes = std::fs::read(filepath).map_err(|e| format!("无法读取文件：{e}"))?;
    Ok(txt_encoding::preview_encodings(&bytes, is_title))
}

fn parse_novel_text(nov_content: &str) -> Novel {
    // 直接在原文上按 \n 切分、去掉行尾 \r，
    // 避免像 replace('\r', "") 那样为全书生成一份副本。
    let mut chap = Chapter::default();
    let mut nov = Novel::default();
    let mut first = true;

    for line in nov_content
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l))
    {
        if first {
            first = false;
            if !is_title(line) {
                chap.title = "开始".to_string();
            }
        }
        if is_title(line) {
            nov.chapters.push(std::mem::take(&mut chap));
            chap.title = line.to_string();
            continue;
        }
        chap.lines.push(Arc::from(line));
    }
    nov.chapters.push(chap);
    nov
}

/// 获取指定小说章节
#[tauri::command(async)]
pub fn novel_get_chapter(idx: usize) -> Result<Chapter, String> {
    with_txt_novel(|nov| {
        if nov.chapters.len() <= idx {
            return Err("超出章节范围".to_string());
        }
        Ok(nov.chapters[idx].clone())
    })
}

/// 获取小说阅读记录
#[tauri::command(async)]
pub fn novel_get_progress() -> Result<Progress, String> {
    let novel = OPENED_BOOK.lock().unwrap();
    let nov = novel.as_ref().ok_or("还没有打开该小说")?;
    Ok(get_nov_progress(nov.book_id())?)
}

/// 打开小说所需的全部元数据，一次 IPC 返回，避免前端串行多次往返
#[derive(Debug, Clone, Serialize)]
pub struct NovelMeta {
    pub book_id: String,
    pub format: BookFormat,
    pub progress: Progress,
    pub num_chapters: usize,
    pub cata: Vec<CataItem>,
    pub bookmarks: Vec<Bookmark>,
    pub highlights: Vec<Highlight>,
    pub chapter_line_counts: Vec<usize>,
}

#[tauri::command(async)]
pub fn novel_get_meta() -> Result<NovelMeta, String> {
    with_opened_book(|book| {
        let nov = book.as_txt().ok_or("当前不是 TXT 会话")?;
        Ok(NovelMeta {
            book_id: nov.book_id.clone(),
            format: book.format(),
            progress: get_nov_progress(&nov.book_id)?,
            num_chapters: nov.chapters.len(),
            cata: nov
                .chapters
                .iter()
                .enumerate()
                .map(|(idx, c)| CataItem {
                    title: c.title.clone(),
                    idx,
                })
                .collect(),
            bookmarks: get_nov_bookmarks(&nov.book_id),
            highlights: get_nov_highlights(&nov.book_id),
            chapter_line_counts: nov.chapters.iter().map(|c| c.lines.len()).collect(),
        })
    })
}

#[tauri::command(async)]
pub fn novel_get_num_chapters() -> Result<usize, String> {
    with_txt_novel(|nov| Ok(nov.chapters.len()))
}

/// 各章段落行数，用于按当前页容量估算全书剩余页数
#[tauri::command(async)]
pub fn novel_get_chapter_line_counts() -> Result<Vec<usize>, String> {
    with_txt_novel(|nov| Ok(nov.chapters.iter().map(|c| c.lines.len()).collect()))
}

#[tauri::command(async)]
pub fn novel_get_cata() -> Result<Vec<CataItem>, String> {
    with_txt_novel(|nov| {
        Ok(nov
            .chapters
            .iter()
            .enumerate()
            .map(|(idx, c)| CataItem {
                title: c.title.clone(),
                idx,
            })
            .collect())
    })
}

#[tauri::command(async)]
pub fn novel_get_bookmark() -> Result<Vec<Bookmark>, String> {
    let novel = OPENED_BOOK.lock().unwrap();
    let nov = novel.as_ref().ok_or("还没有打开该小说")?;
    Ok(get_nov_bookmarks(nov.book_id()))
}

#[tauri::command(async)]
pub fn novel_add_bookmark(mark: Bookmark) -> Result<(), String> {
    let novel = OPENED_BOOK.lock().unwrap();
    let nov = novel.as_ref().ok_or("还没有打开该小说")?;
    add_nov_bookmark(nov.book_id(), mark);
    Ok(())
}

#[tauri::command(async)]
pub fn novel_del_bookmark(id: String) -> Result<(), String> {
    let novel = OPENED_BOOK.lock().unwrap();
    let nov = novel.as_ref().ok_or("还没有打开该小说")?;
    del_nov_bookmark(nov.book_id(), &id);
    Ok(())
}

#[tauri::command(async)]
pub fn novel_add_highlight(mark: Highlight) -> Result<(), String> {
    let novel = OPENED_BOOK.lock().unwrap();
    let nov = novel.as_ref().ok_or("还没有打开该小说")?;
    add_nov_highlight(nov.book_id(), mark);
    Ok(())
}

#[tauri::command(async)]
pub fn novel_del_highlight(id: String) -> Result<(), String> {
    let novel = OPENED_BOOK.lock().unwrap();
    let nov = novel.as_ref().ok_or("还没有打开该小说")?;
    del_nov_highlight(nov.book_id(), &id);
    Ok(())
}

/// 保存小说记录（`pct`：阅读进度百分比，供书库列表展示）
#[tauri::command(async)]
pub fn novel_set_progress(record: Progress, pct: Option<u32>) -> Result<(), String> {
    let novel = OPENED_BOOK.lock().unwrap();
    let nov = novel.as_ref().ok_or("还没有打开该小说")?;
    set_nov_progress(nov.book_id(), record, pct)?;
    Ok(())
}

/// 正文搜索单条命中（阶段 A M4）
#[derive(Debug, Clone, Serialize)]
pub struct SearchHit {
    /// 章节索引
    pub chapter: usize,
    /// 章内行号（用于跳转定位）
    pub line: usize,
    /// 命中行上下文（截断窗口，包含关键词）
    pub context: String,
}

/// 单次搜索返回的命中上限，避免大书卡死前端
const SEARCH_LIMIT: usize = 500;

#[tauri::command(async)]
pub fn novel_search_txt(query: String) -> Result<Vec<SearchHit>, String> {
    let query = query.trim().to_string();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    with_txt_novel(|nov| Ok(search_chapters(&nov.chapters, &query, SEARCH_LIMIT)))
}

/// 全文搜索：大小写不敏感（按小写比较），按章节顺序返回
fn search_chapters(chapters: &[Chapter], query: &str, limit: usize) -> Vec<SearchHit> {
    let q: Vec<char> = query.to_lowercase().chars().collect();
    if q.is_empty() {
        return Vec::new();
    }
    let mut hits = Vec::new();
    'outer: for (chapter, ch) in chapters.iter().enumerate() {
        for (line, l) in ch.lines.iter().enumerate() {
            let chars: Vec<char> = l.to_lowercase().chars().collect();
            let Some(pos) = find_char_slice(&chars, &q) else {
                continue;
            };
            hits.push(SearchHit {
                chapter,
                line,
                context: context_window(l, pos, q.len()),
            });
            if hits.len() >= limit {
                break 'outer;
            }
        }
    }
    hits
}

/// 在小写化后的行内查找关键词（按字符匹配，返回字符偏移）
fn find_char_slice(haystack: &[char], needle: &[char]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    for i in 0..=(haystack.len() - needle.len()) {
        if haystack[i..i + needle.len()] == *needle {
            return Some(i);
        }
    }
    None
}

/// 以命中点为中心截取展示上下文；截断处用省略号标记
fn context_window(line: &str, pos_chars: usize, query_len_chars: usize) -> String {
    const RADIUS: usize = 24;
    let chars: Vec<char> = line.chars().collect();
    let start = pos_chars.saturating_sub(RADIUS);
    let end = (pos_chars + query_len_chars + RADIUS).min(chars.len());
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    out.extend(chars[start..end].iter());
    if end < chars.len() {
        out.push('…');
    }
    out
}

/// 判断是否为标题
fn is_title(line: &str) -> bool {
    static RE_TITLE: OnceLock<Vec<Regex>> = OnceLock::new();
    RE_TITLE.get_or_init(|| {
        let res = vec![
            r"^\s*开\s*篇.*\r?\n?$", //开篇
            r"^\s*序\s*章.*\r?\n?$", //序章
            r"^\s*第\s*[零一二三四五六七八九十百千万0-9]{1,10}\s*[章节幕卷集部回]\s*\r?\n?$", //第xxx章
            r"^\s*第\s*[零一二三四五六七八九十百千万0-9]{1,10}\s*[章节幕卷集部回]\s+.*\r?\n?$", //第xxx章 章节名
            r"^Chapter\s*[零一二三四五六七八九十百千万0-9]{1,10}\s+.*\r?\n?$", //Chapter xxx 章节名
        ];
        let mut v = Vec::new();
        for r in res {
            let r = Regex::new(r).unwrap();
            v.push(r);
        }
        v
    });
    let re_title = RE_TITLE.get().unwrap();
    for r in re_title {
        if r.is_match(line) {
            return true;
        }
    }
    return false;
}

#[cfg(test)]
mod search_tests {
    use super::*;

    fn chap(title: &str, lines: &[&str]) -> Chapter {
        Chapter {
            title: title.to_string(),
            lines: lines.iter().map(|s| Arc::from(*s)).collect(),
        }
    }

    #[test]
    fn search_finds_matches_across_chapters_case_insensitive() {
        let chapters = vec![
            chap("第一章", &["这是第一段", "Hello World 你好"]),
            chap("第二章", &["第二段内容", "say hello again"]),
        ];
        let hits = search_chapters(&chapters, "HELLO", 500);
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].chapter, 0);
        assert_eq!(hits[0].line, 1);
        assert_eq!(hits[1].chapter, 1);
        assert_eq!(hits[1].line, 1);
    }

    #[test]
    fn search_respects_limit() {
        let chapters = vec![chap("章", &["命中命中命中命中", "命中"])]; // 单行多命中只计一次
        let mut lines = Vec::new();
        for i in 0..10 {
            lines.push(chap(&format!("第{i}章"), &["包含关键词的一行"]));
        }
        let hits = search_chapters(&lines, "关键词", 3);
        assert_eq!(hits.len(), 3);
        let _ = chapters;
    }

    #[test]
    fn search_empty_query_returns_empty() {
        let chapters = vec![chap("章", &["任意内容"])];
        assert!(search_chapters(&chapters, "", 500).is_empty());
        assert!(search_chapters(&chapters, "   ", 500).is_empty());
    }

    #[test]
    fn context_window_truncates_with_ellipsis() {
        let long = "一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥一二三四五六七八九十甲乙丙丁戊己庚辛壬癸";
        let chars: Vec<char> = long.chars().collect();
        // 命中在第 25 个字符处：左右都触发截断
        let ctx = context_window(long, 25, 2);
        assert!(ctx.starts_with('…'));
        assert!(ctx.ends_with('…'));
        assert!(ctx.contains("甲乙丙"));
        assert!(ctx.chars().count() <= 2 + 2 * 24 + 2);
        assert_eq!(context_window("短行命中", 2, 1), "短行命中");
        let _ = chars;
    }

    #[test]
    fn find_char_slice_returns_first_char_offset() {
        let hay: Vec<char> = "abcabc".chars().collect();
        assert_eq!(find_char_slice(&hay, &['b', 'c']), Some(1));
        assert_eq!(find_char_slice(&hay, &['x']), None);
        assert_eq!(find_char_slice(&hay, &[]), None);
    }
}
