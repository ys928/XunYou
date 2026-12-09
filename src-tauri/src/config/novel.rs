use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Arc;

use super::{get_config, with_config, with_config_deferred};

#[derive(Debug, Serialize, Deserialize, Clone, Default, PartialEq)]
pub struct Bookmark {
    pub id: String,       //识别该书签的唯一id
    pub label: String,    //该标签的额外标注信息
    pub chapter: u64,     //所属章节（EPUB 下为 spine 索引）
    pub line: u64,        //所属行（EPUB 下不使用）
    pub datetime: String, //创建日期
    pub content: String,  //简短内容，用于快捷展示
    /// EPUB 书签的 CFI 定位（需求 §4.5：标注须保留可恢复的定位信息）
    #[serde(default)]
    pub cfi: Option<String>,
}

#[derive(Debug, Default, Clone, Deserialize, Serialize)]
pub struct Chapter {
    /// 每章标题
    pub title: String,
    /// 每章内容，按行分割（Arc 共享，克隆章节时只增引用计数）
    pub lines: Vec<Arc<str>>,
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct Progress {
    /// 章节索引
    pub chapter: u64,
    /// 章节内的行数
    pub line: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum BookFormat {
    #[default]
    Txt,
    Epub,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct NovelInfo {
    /// 书籍稳定身份，与文件路径无关
    #[serde(default)]
    pub book_id: String,
    pub path: String,
    pub name: String,
    #[serde(default)]
    pub format: BookFormat,
    /// 本地文件暂不可用（待用户重定位）
    #[serde(default)]
    pub path_missing: bool,
    /// 元数据占位：阶段 B 书库产品化时逐步补充（作者、封面等）
    #[serde(default)]
    pub author: Option<String>,
    pub bookmarks: Vec<Bookmark>,
    pub record: Progress,
    /// EPUB 阅读位置（CFI）；TXT 继续使用 `record`（需求 §5.2）
    #[serde(default)]
    pub position: Option<crate::book::BookPosition>,
    #[serde(default)]
    pub encoding: Option<String>,
}

fn infer_format(path: &str) -> BookFormat {
    if path.to_ascii_lowercase().ends_with(".epub") {
        BookFormat::Epub
    } else {
        BookFormat::Txt
    }
}

fn get_novel_record_by_id(book_id: &str) -> Option<NovelInfo> {
    let cfg = get_config();
    cfg.record.into_iter().find(|r| r.book_id == book_id)
}

fn get_novel_record_by_path(path: &str) -> Option<NovelInfo> {
    let cfg = get_config();
    cfg.record.into_iter().find(|r| r.path == path)
}

#[tauri::command(async)]
pub fn cfg_nov_get_records() -> Vec<NovelInfo> {
    let cfg = get_config();
    cfg.record
}

/// 将指定路径的书籍加入书库；按 path 去重。返回 `book_id`。
pub fn add_nov_record(path: &str, encoding: Option<&str>) -> String {
    let name = Path::new(path)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "未命名".to_string());
    let format = infer_format(path);

    let mut book_id = String::new();
    with_config(|cfg| {
        if let Some(pos) = cfg.record.iter().position(|r| r.path == path) {
            let rec = &mut cfg.record[pos];
            book_id = rec.book_id.clone();
            rec.path_missing = false;
            if let Some(enc) = encoding {
                rec.encoding = Some(enc.to_string());
            }
            return;
        }
        book_id = uuid::Uuid::new_v4().to_string();
        cfg.record.push(NovelInfo {
            book_id: book_id.clone(),
            path: path.to_string(),
            name,
            format,
            path_missing: false,
            author: None,
            bookmarks: Vec::new(),
            record: Progress::default(),
            position: None,
            encoding: encoding.map(|s| s.to_string()),
        });
    });
    book_id
}

pub fn get_nov_encoding_by_path(path: &str) -> Option<String> {
    get_novel_record_by_path(path).and_then(|r| r.encoding)
}

/// 兼容旧调用名
pub fn get_nov_encoding(path: &str) -> Option<String> {
    get_nov_encoding_by_path(path)
}

/// 删除指定书籍记录（按 `book_id`）
#[tauri::command(async)]
pub fn cfg_nov_del_record(book_id: &str) {
    with_config(|cfg| {
        if let Some(pos) = cfg.record.iter().position(|r| r.book_id == book_id) {
            cfg.record.remove(pos);
        }
    });
}

/// 记录阅读进度（高频写：只更新内存缓存，防抖落盘）
pub fn set_nov_progress(book_id: &str, record: Progress) -> Result<(), String> {
    with_config_deferred(|cfg| {
        let nov = cfg.record.iter_mut().find(|r| r.book_id == book_id);
        match nov {
            Some(nov) => nov.record = record,
            None => return Err("没有找到该书籍".to_string()),
        }
        Ok(())
    })
}

pub fn get_nov_progress(book_id: &str) -> Result<Progress, &'static str> {
    let nov = get_novel_record_by_id(book_id);
    if nov.is_none() {
        return Err("没有找到该书籍");
    }
    Ok(nov.unwrap().record)
}

pub fn get_nov_bookmarks(book_id: &str) -> Vec<Bookmark> {
    get_novel_record_by_id(book_id)
        .map(|n| n.bookmarks)
        .unwrap_or_default()
}

pub fn add_nov_bookmark(book_id: &str, bookmark: Bookmark) {
    with_config(|cfg| {
        if let Some(nov) = cfg.record.iter_mut().find(|r| r.book_id == book_id) {
            nov.bookmarks.push(bookmark);
        }
    });
}

pub fn del_nov_bookmark(book_id: &str, id: &str) {
    with_config(|cfg| {
        if let Some(nov) = cfg.record.iter_mut().find(|r| r.book_id == book_id) {
            if let Some(pos) = nov.bookmarks.iter().position(|b| b.id == id) {
                nov.bookmarks.remove(pos);
            }
        }
    });
}

/// 按路径查找已有记录的 `book_id`（打开文件时用）
pub fn book_id_for_path(path: &str) -> Option<String> {
    get_novel_record_by_path(path).map(|r| r.book_id)
}

/// 记录 EPUB 阅读位置（CFI，高频写：防抖落盘）
pub fn set_nov_epub_progress(book_id: &str, cfi: &str) -> Result<(), String> {
    with_config_deferred(
        |cfg| match cfg.record.iter_mut().find(|r| r.book_id == book_id) {
            Some(nov) => {
                nov.position = Some(crate::book::BookPosition::Epub(crate::book::EpubPosition {
                    cfi: cfi.to_string(),
                }));
                Ok(())
            }
            None => Err("没有找到该书籍".to_string()),
        },
    )
}

/// 读取 EPUB 阅读位置（CFI）
pub fn get_nov_epub_progress(book_id: &str) -> Option<String> {
    get_novel_record_by_id(book_id)
        .and_then(|r| r.position)
        .and_then(|p| match p {
            crate::book::BookPosition::Epub(e) => Some(e.cfi),
            _ => None,
        })
}
