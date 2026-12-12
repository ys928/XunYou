//! EPUB 闭环（阶段 A M2）
//!
//! - 解析 spine / 目录（nav 或 NCX）/ 章节 XHTML
//! - 章节内容经 ammonia 消毒（去 script/style/事件属性），相对资源路径
//!   重写为自定义 `epub` 协议 URL，由 `lib.rs` 注册的协议处理器回源
//! - CFI 进度读写：前端负责 CFI 生成 / 解析（`src/reader/cfi.ts`），
//!   后端只做持久化与校验
//! - 资源服务安全过滤：仅响应「当前打开书籍」的资源，且路径必须与
//!   epub 包内已知资源完全匹配（防目录穿越）

use std::collections::HashSet;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use epub::doc::{EpubDoc, NavPoint};
use regex::Regex;
use serde::Serialize;
use tauri::http::{Request, Response, StatusCode};

use crate::book::{EpubSession, EpubTocItem, OpenedBook};
use crate::config::novel::{
    add_nov_record, get_nov_bookmarks, get_nov_epub_progress, get_nov_highlights, set_nov_author,
    set_nov_epub_progress, set_nov_name, BookFormat, Bookmark, Highlight,
};

/// 当前打开的 EPUB 文件句柄（会话抽象之外的重资源，按 `book_id` 校验归属）
struct EpubFile {
    book_id: String,
    doc: EpubDoc<BufReader<std::fs::File>>,
}

static OPENED_EPUB: Mutex<Option<EpubFile>> = Mutex::new(None);

/// WebView 访问自定义 `epub` 协议的 URL 基址：
/// Windows/WebView2 走 `http://epub.localhost/`，其余平台走 `epub://`
fn epub_url_base(book_id: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        format!("http://epub.localhost/{book_id}")
    }
    #[cfg(not(target_os = "windows"))]
    {
        format!("epub://{book_id}")
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct OpenEpubResult {
    pub status: String,
    pub book_id: String,
    pub title: String,
    pub spine_count: usize,
    pub toc: Vec<EpubTocItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct EpubChapter {
    pub title: String,
    pub html: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct EpubMeta {
    pub book_id: String,
    pub format: BookFormat,
    pub title: String,
    pub spine_count: usize,
    pub toc: Vec<EpubTocItem>,
    pub bookmarks: Vec<Bookmark>,
    pub highlights: Vec<Highlight>,
    /// 上次阅读位置（CFI）；首次打开为空
    pub progress_cfi: Option<String>,
}

/// 打开 EPUB：解析包结构、登记书库、建立阅读会话
#[tauri::command(async)]
pub fn novel_open_epub(filepath: &str) -> Result<OpenEpubResult, String> {
    let mut doc = EpubDoc::new(filepath).map_err(|e| format!("无法解析 EPUB：{e}"))?;
    let title = doc
        .get_title()
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| {
            Path::new(filepath)
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "未命名".to_string())
        });

    let spine_count = doc.spine.len();
    let toc = build_toc(&mut doc, spine_count);

    let book_id = add_nov_record(filepath, None);
    // 书名搜索统一走 `name` 字段：EPUB 以包内元数据 title 为准
    set_nov_name(&book_id, &title);
    // P2-3：抽取作者（dc:creator）
    if let Some(author) = doc.mdata("creator").map(|m| m.value.clone()) {
        set_nov_author(&book_id, &author);
    }
    // P2-3：抽取封面存到 covers 目录（失败不影响打开书籍）
    if let Some((bytes, mime)) = doc.get_cover() {
        save_epub_cover(&book_id, &bytes, &mime);
    }
    let session = EpubSession {
        book_id: book_id.clone(),
        path: filepath.to_string(),
        title: title.clone(),
        spine_count,
        toc: toc.clone(),
    };

    crate::novel::replace_opened_book(OpenedBook::Epub(session));
    *OPENED_EPUB.lock().unwrap() = Some(EpubFile {
        book_id: book_id.clone(),
        doc,
    });

    Ok(OpenEpubResult {
        status: "ok".to_string(),
        book_id,
        title,
        spine_count,
        toc,
    })
}

/// P2-3：把 EPUB 封面字节写入 covers 目录（文件名 = {book_id}.{扩展名}）
fn save_epub_cover(book_id: &str, bytes: &[u8], mime: &str) {
    const MAX_COVER_BYTES: usize = 4 * 1024 * 1024;
    if bytes.is_empty() || bytes.len() > MAX_COVER_BYTES {
        return;
    }
    let ext = match mime {
        "image/png" => "png",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" | "image/svg" => "svg",
        _ => "jpg",
    };
    let Some(dir) = super::config::novel::covers_dir() else {
        return;
    };
    let file_name = format!("{book_id}.{ext}");
    if std::fs::write(dir.join(&file_name), bytes).is_ok() {
        super::config::novel::set_nov_cover(book_id, &file_name);
    }
}

/// 扁平化目录树并映射到 spine 索引；`map_uri` 由调用方注入便于单测
fn flatten_toc(toc: &[NavPoint], map_uri: &dyn Fn(&PathBuf) -> Option<usize>) -> Vec<EpubTocItem> {
    fn walk(
        np: &NavPoint,
        map_uri: &dyn Fn(&PathBuf) -> Option<usize>,
        out: &mut Vec<EpubTocItem>,
    ) {
        // 目录 href 可能带 #fragment（指向文档内锚点），先去掉再定位 spine
        let without_frag = strip_fragment(&np.content);
        if let Some(idx) = map_uri(&without_frag) {
            let title = np.label.trim().to_string();
            if !title.is_empty() {
                out.push(EpubTocItem {
                    title,
                    spine_idx: idx,
                });
            }
        }
        for c in &np.children {
            walk(c, map_uri, out);
        }
    }
    let mut out = Vec::new();
    for np in toc {
        walk(np, map_uri, &mut out);
    }
    out
}

/// 去掉路径中的 `#fragment` 部分
fn strip_fragment(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    match s.split_once('#') {
        Some((before, _)) => PathBuf::from(before),
        None => path.to_path_buf(),
    }
}

/// 解析 EPUB3 nav 导航文档中的 `<a href>标题</a>`，扁平化并映射到 spine 索引。
/// href 相对 nav 文档所在目录解析；跳过外链 / 纯锚点 / 空标题。
fn parse_nav_toc(
    nav_html: &str,
    nav_dir: &Path,
    map_uri: &dyn Fn(&PathBuf) -> Option<usize>,
) -> Vec<EpubTocItem> {
    static RE_ANCHOR: OnceLock<Regex> = OnceLock::new();
    let re = RE_ANCHOR.get_or_init(|| {
        Regex::new(r#"(?is)<a\b[^>]*\bhref\s*=\s*("([^"]*)"|'([^']*)')[^>]*>(.*?)</a>"#).unwrap()
    });
    static RE_TAGS: OnceLock<Regex> = OnceLock::new();
    let re_tags = RE_TAGS.get_or_init(|| Regex::new(r#"<[^>]*>"#).unwrap());

    let mut out = Vec::new();
    for cap in re.captures_iter(nav_html) {
        let href = cap
            .get(2)
            .or_else(|| cap.get(3))
            .map(|m| m.as_str().trim())
            .unwrap_or("");
        let title = re_tags
            .replace_all(cap.get(4).map(|m| m.as_str()).unwrap_or(""), "")
            .trim()
            .to_string();
        if href.is_empty() || title.is_empty() {
            continue;
        }
        if href.split(':').next().map(|s| {
            matches!(
                s.to_ascii_lowercase().as_str(),
                "http" | "https" | "mailto" | "tel"
            )
        }) == Some(true)
        {
            continue;
        }
        // 去掉 fragment，按 nav 目录归一化相对路径后映射 spine
        let no_frag = href.split('#').next().unwrap_or("");
        if no_frag.is_empty() {
            continue;
        }
        let decoded = percent_encoding::percent_decode_str(no_frag)
            .decode_utf8_lossy()
            .to_string();
        let path = resolve_relative(nav_dir, &decoded);
        if let Some(idx) = map_uri(&path) {
            out.push(EpubTocItem {
                title,
                spine_idx: idx,
            });
        }
    }
    out
}

/// 相对路径归一化（处理 `..` / `.` / 根相对 `/xxx`）
fn resolve_relative(base_dir: &Path, href: &str) -> PathBuf {
    let joined = if let Some(stripped) = href.strip_prefix('/') {
        PathBuf::from(stripped)
    } else {
        base_dir.join(href)
    };
    let mut comps: Vec<String> = Vec::new();
    for seg in joined.to_string_lossy().replace('\\', "/").split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                comps.pop();
            }
            s => comps.push(s.to_string()),
        }
    }
    PathBuf::from(comps.join("/"))
}

/// 构建扁平化目录：优先 NCX（crate 内建），其次 EPUB3 nav 文档，最后按 spine 兜底
fn build_toc(doc: &mut EpubDoc<BufReader<std::fs::File>>, spine_count: usize) -> Vec<EpubTocItem> {
    let mut toc = {
        let map_uri = |uri: &PathBuf| doc.resource_uri_to_chapter(uri);
        flatten_toc(&doc.toc, &map_uri)
    };
    if toc.is_empty() {
        // EPUB3 的导航文档（nav）不进 EpubDoc::toc（crate 只解析 EPUB2 NCX），单独解析
        let nav_path = doc
            .get_nav_id()
            .and_then(|id| doc.resources.get(&id).map(|r| r.path.clone()));
        if let Some(nav_path) = nav_path {
            let nav_dir = nav_path
                .parent()
                .map(|p| p.to_path_buf())
                .unwrap_or_default();
            if let Some(nav_html) = doc.get_resource_str_by_path(&nav_path) {
                let map_uri = |uri: &PathBuf| doc.resource_uri_to_chapter(uri);
                toc = parse_nav_toc(&nav_html, &nav_dir, &map_uri);
            }
        }
    }
    if toc.is_empty() && spine_count > 0 {
        // 无目录的 EPUB：按 spine 生成默认章节名
        toc = (0..spine_count)
            .map(|i| EpubTocItem {
                title: format!("第 {} 节", i + 1),
                spine_idx: i,
            })
            .collect();
    }
    toc
}

/// 读取某 spine 章节的标题、消毒后的 HTML
#[tauri::command(async)]
pub fn novel_epub_chapter(spine_idx: usize) -> Result<EpubChapter, String> {
    let (book_id, spine_idx, title) = crate::novel::with_opened_book(|book| {
        let epub = book.as_epub().ok_or("当前不是 EPUB 会话")?;
        if spine_idx >= epub.spine_count {
            return Err("超出章节范围".to_string());
        }
        let title = epub
            .toc
            .iter()
            .find(|t| t.spine_idx == spine_idx)
            .map(|t| t.title.clone())
            .unwrap_or_else(|| format!("第 {} 节", spine_idx + 1));
        Ok((epub.book_id.clone(), spine_idx, title))
    })?;

    let html = {
        let mut guard = OPENED_EPUB.lock().unwrap();
        let file = guard.as_mut().ok_or("还没有打开该小说")?;
        if file.book_id != book_id {
            return Err("EPUB 会话已失效，请重新打开".to_string());
        }
        let doc_path = spine_doc_path(&mut file.doc, spine_idx)?;
        let raw = file
            .doc
            .get_resource_str_by_path(&doc_path)
            .ok_or("读取章节内容失败")?;
        sanitize_chapter(&raw, &book_id, Path::new(&doc_path))?
    };

    Ok(EpubChapter { title, html })
}

/// spine 索引 -> 章节文档 OPF 相对路径
fn spine_doc_path(
    doc: &mut EpubDoc<BufReader<std::fs::File>>,
    spine_idx: usize,
) -> Result<String, String> {
    let idref = doc
        .spine
        .get(spine_idx)
        .ok_or("超出章节范围")?
        .idref
        .clone();
    let path = doc
        .resources
        .get(&idref)
        .map(|r| r.path.to_string_lossy().replace('\\', "/"))
        .ok_or("章节资源缺失")?;
    Ok(path)
}

/// 打开 EPUB 所需的全部元数据（一次 IPC 返回）
#[tauri::command(async)]
pub fn novel_epub_get_meta() -> Result<EpubMeta, String> {
    let (book_id, title, spine_count, toc) = crate::novel::with_opened_book(|book| {
        let epub = book.as_epub().ok_or("当前不是 EPUB 会话")?;
        Ok((
            epub.book_id.clone(),
            epub.title.clone(),
            epub.spine_count,
            epub.toc.clone(),
        ))
    })?;
    Ok(EpubMeta {
        book_id: book_id.clone(),
        format: BookFormat::Epub,
        title,
        spine_count,
        toc,
        bookmarks: get_nov_bookmarks(&book_id),
        highlights: get_nov_highlights(&book_id),
        progress_cfi: get_nov_epub_progress(&book_id),
    })
}

/// 保存 EPUB 阅读位置（高频写：防抖落盘）；`pct` 同步书库展示进度
#[tauri::command(async)]
pub fn novel_epub_set_progress(cfi: String, pct: Option<u32>) -> Result<(), String> {
    let book_id = crate::novel::with_opened_book(|book| {
        let epub = book.as_epub().ok_or("当前不是 EPUB 会话")?;
        Ok(epub.book_id.clone())
    })?;
    set_nov_epub_progress(&book_id, &cfi, pct)
}

/// 关闭当前书籍会话（前端 close 时调用；及时释放文件句柄，
/// 避免 Windows 上文件被占用影响后续重定位）
#[tauri::command(async)]
pub fn novel_close_book() {
    crate::novel::clear_opened_book();
    *OPENED_EPUB.lock().unwrap() = None;
}

/// `epub` 自定义协议请求处理：`/{book_id}/{资源路径}`
pub fn handle_epub_resource(request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let decoded = percent_encoding::percent_decode_str(request.uri().path())
        .decode_utf8_lossy()
        .to_string();
    let rest = decoded.strip_prefix('/').unwrap_or(&decoded);
    let Some((book_id, res_path)) = rest.split_once('/') else {
        return http_response(StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec());
    };
    let res_path = res_path.replace('\\', "/");
    // 显式拒绝目录穿越片段
    if res_path.split('/').any(|seg| seg == ".." || seg.is_empty()) {
        return http_response(StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec());
    }

    let mut guard = OPENED_EPUB.lock().unwrap();
    let Some(file) = guard.as_mut() else {
        return http_response(StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec());
    };
    if file.book_id != book_id {
        return http_response(StatusCode::FORBIDDEN, "text/plain", b"forbidden".to_vec());
    }
    match file.doc.get_resource_by_path(&res_path) {
        Some(bytes) => {
            let mime = file
                .doc
                .get_resource_mime_by_path(&res_path)
                .unwrap_or_else(|| "application/octet-stream".to_string());
            http_response(StatusCode::OK, &mime, bytes)
        }
        None => http_response(StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec()),
    }
}

fn http_response(status: StatusCode, mime: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .body(body)
        .unwrap_or_else(|_| Response::new(b"error".to_vec()))
}

/// 章节消毒：默认白名单 + 允许 `epub` 协议 + 相对 URL 以章节所在目录为基址重写
fn sanitize_chapter(raw: &str, book_id: &str, doc_path: &Path) -> Result<String, String> {
    let dir = doc_path
        .parent()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();
    let base_str = if dir.is_empty() {
        format!("{}/", epub_url_base(book_id))
    } else {
        format!("{}/{}/", epub_url_base(book_id), dir)
    };
    let base = url::Url::parse(&base_str).map_err(|e| format!("资源基址错误：{e}"))?;

    let mut schemes = HashSet::new();
    for s in ["http", "https", "mailto", "ftp", "ftps", "tel", "epub"] {
        schemes.insert(s);
    }

    Ok(ammonia::Builder::default()
        .url_schemes(schemes)
        .url_relative(ammonia::UrlRelative::RewriteWithBase(base))
        .add_generic_attributes(["class"])
        .clean(raw)
        .to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map_ok(path: &PathBuf) -> Option<usize> {
        match path.to_string_lossy().as_ref() {
            "OEBPS/chap1.xhtml" => Some(0),
            "OEBPS/chap2.xhtml" => Some(1),
            _ => None,
        }
    }

    fn nav(label: &str, content: &str, children: Vec<NavPoint>) -> NavPoint {
        NavPoint {
            label: label.to_string(),
            content: PathBuf::from(content),
            children,
            play_order: None,
        }
    }

    #[test]
    fn flatten_toc_maps_and_flattens() {
        let toc = vec![nav(
            "目录",
            "OEBPS/nav.xhtml",
            vec![
                nav("第一章", "OEBPS/chap1.xhtml#sec1", vec![]),
                nav("第二章", "OEBPS/chap2.xhtml", vec![]),
                nav("未知", "OEBPS/missing.xhtml", vec![]),
                nav("", "OEBPS/chap1.xhtml", vec![]),
            ],
        )];
        let items = flatten_toc(&toc, &map_ok);
        // 只保留能映射到 spine 且标题非空的项；fragment 被剥离
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].title, "第一章");
        assert_eq!(items[0].spine_idx, 0);
        assert_eq!(items[1].title, "第二章");
        assert_eq!(items[1].spine_idx, 1);
    }

    #[test]
    fn sanitize_chapter_strips_script_and_rewrites_resources() {
        let raw = r#"<html><head><style>p{color:red}</style><script>alert(1)</script></head>
<body onload="evil()"><p>正文<img src="images/pic.png" alt="图" onerror="evil()"><a href="http://example.com">链接</a></p></body></html>"#;
        let cleaned = sanitize_chapter(raw, "bk1", Path::new("OEBPS/text/chap1.xhtml")).unwrap();
        assert!(!cleaned.contains("script"));
        assert!(!cleaned.contains("alert"));
        assert!(!cleaned.contains("color:red"));
        assert!(!cleaned.contains("onload"));
        assert!(!cleaned.contains("onerror"));
        // 相对资源被重写为 epub 协议 URL（带章节所在目录）
        let base = epub_url_base("bk1");
        assert!(cleaned.contains(&format!("{base}/OEBPS/text/images/pic.png")));
        // 外链保留
        assert!(cleaned.contains("http://example.com"));
    }

    #[test]
    fn epub_url_base_follows_platform_scheme() {
        let base = epub_url_base("bk1");
        #[cfg(target_os = "windows")]
        assert_eq!(base, "http://epub.localhost/bk1");
        #[cfg(not(target_os = "windows"))]
        assert_eq!(base, "epub://bk1");
    }

    #[test]
    fn handle_epub_resource_rejects_traversal_and_unknown() {
        // 无会话时一律 404
        *OPENED_EPUB.lock().unwrap() = None;
        let req = Request::builder()
            .uri("http://epub.localhost/bk1/OEBPS/images/pic.png")
            .body(Vec::new())
            .unwrap();
        assert_eq!(handle_epub_resource(req).status(), StatusCode::NOT_FOUND);

        let req = Request::builder()
            .uri("http://epub.localhost/bk1/../secret.png")
            .body(Vec::new())
            .unwrap();
        assert_eq!(handle_epub_resource(req).status(), StatusCode::NOT_FOUND);
    }

    // ---- 真实 EPUB 夹具端到端：写最小 EPUB3 包 → 解析 → 消毒 → 资源定位 ----

    /// 1x1 透明 PNG
    const PNG_1PX: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
        0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00,
        0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];

    fn write_zip_entry(w: &mut zip::ZipWriter<std::fs::File>, name: &str, data: &str) {
        use std::io::Write;
        w.start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        w.write_all(data.as_bytes()).unwrap();
    }

    fn write_zip_bytes(w: &mut zip::ZipWriter<std::fs::File>, name: &str, data: &[u8]) {
        use std::io::Write;
        w.start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        w.write_all(data).unwrap();
    }

    fn build_fixture_epub(dir: &Path) -> PathBuf {
        let path = dir.join("fixture.epub");
        let file = std::fs::File::create(&path).unwrap();
        let mut w = zip::ZipWriter::new(file);
        // mimetype 必须是第一个条目且不压缩
        w.start_file(
            "mimetype",
            zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored),
        )
        .unwrap();
        std::io::Write::write_all(&mut w, b"application/epub+zip").unwrap();

        write_zip_entry(
            &mut w,
            "META-INF/container.xml",
            r#"<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>"#,
        );
        write_zip_entry(
            &mut w,
            "OEBPS/content.opf",
            r#"<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>测试书</dc:title>
    <dc:identifier id="uid">urn:uuid:12345678-1234-4123-8123-123456789abc</dc:identifier>
    <dc:language>zh</dc:language>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="chap1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="chap2.xhtml" media-type="application/xhtml+xml"/>
    <item id="img" href="images/pic.png" media-type="image/png"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
    <itemref idref="c2"/>
  </spine>
</package>"#,
        );
        write_zip_entry(
            &mut w,
            "OEBPS/nav.xhtml",
            r#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>目录</title></head>
<body><nav epub:type="toc"><ol>
  <li><a href="chap1.xhtml#s1">第一章</a></li>
  <li><a href="chap2.xhtml">第二章</a></li>
</ol></nav></body></html>"#,
        );
        write_zip_entry(
            &mut w,
            "OEBPS/chap1.xhtml",
            r#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>c1</title></head>
<body><h1>第一章</h1><p>你好，世界。<img src="images/pic.png" alt="图"/></p><script>alert(1)</script></body>
</html>"#,
        );
        write_zip_entry(
            &mut w,
            "OEBPS/chap2.xhtml",
            r#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>c2</title></head><body><p>第二章内容</p></body></html>"#,
        );
        write_zip_bytes(&mut w, "OEBPS/images/pic.png", PNG_1PX);
        w.finish().unwrap();
        path
    }

    #[test]
    fn parse_nav_toc_resolves_relative_paths_and_skips_links() {
        let nav = r##"<nav epub:type="toc"><ol>
          <li><a href="chap1.xhtml#s1">第一章</a></li>
          <li><a href="chap2.xhtml">第二章</a></li>
          <li><a href="https://example.com">外链</a></li>
          <li><a href="#top">纯锚点</a></li>
          <li><a href="missing.xhtml">缺失</a></li>
        </ol></nav>"##;
        let items = parse_nav_toc(nav, Path::new("OEBPS"), &map_ok);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].title, "第一章");
        assert_eq!(items[0].spine_idx, 0);
        assert_eq!(items[1].title, "第二章");
        assert_eq!(items[1].spine_idx, 1);
    }

    #[test]
    fn resolve_relative_normalizes_dot_segments() {
        assert_eq!(
            resolve_relative(Path::new("OEBPS/text"), "../images/a.png"),
            PathBuf::from("OEBPS/images/a.png")
        );
        assert_eq!(
            resolve_relative(Path::new("OEBPS"), "/other/b.xhtml"),
            PathBuf::from("other/b.xhtml")
        );
        assert_eq!(
            resolve_relative(Path::new("OEBPS"), "./c.xhtml"),
            PathBuf::from("OEBPS/c.xhtml")
        );
    }

    #[test]
    fn epub_fixture_end_to_end() {
        let dir = std::env::temp_dir().join(format!("xunyou-epub-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = build_fixture_epub(&dir);

        let mut doc = EpubDoc::new(&path).expect("解析夹具 EPUB 失败");
        assert_eq!(doc.get_title().as_deref(), Some("测试书"));
        assert_eq!(doc.spine.len(), 2);

        // 目录解析（EPUB3 nav）+ spine 映射 —— 与命令同路径（build_toc）
        let spine_count = doc.spine.len();
        let toc = build_toc(&mut doc, spine_count);
        assert_eq!(toc.len(), 2, "toc: {toc:?}");
        assert_eq!(toc[0].title, "第一章");
        assert_eq!(toc[0].spine_idx, 0);
        assert_eq!(toc[1].title, "第二章");
        assert_eq!(toc[1].spine_idx, 1);

        // 章节读取 + 消毒 + 资源重写
        let doc_path = spine_doc_path(&mut doc, 0).unwrap();
        assert_eq!(doc_path, "OEBPS/chap1.xhtml");
        let raw = doc.get_resource_str_by_path(&doc_path).expect("读章节失败");
        let cleaned = sanitize_chapter(&raw, "bk1", Path::new(&doc_path)).unwrap();
        assert!(cleaned.contains("第一章"));
        assert!(!cleaned.contains("alert"));
        assert!(cleaned.contains(&format!("{}/OEBPS/images/pic.png", epub_url_base("bk1"))));

        // 资源回源查找（协议处理器同路径）
        let bytes = doc
            .get_resource_by_path("OEBPS/images/pic.png")
            .expect("图片资源缺失");
        assert_eq!(bytes.len(), PNG_1PX.len());
        assert_eq!(
            doc.get_resource_mime_by_path("OEBPS/images/pic.png")
                .as_deref(),
            Some("image/png")
        );

        std::fs::remove_dir_all(&dir).ok();
    }
}
