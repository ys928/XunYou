use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Arc;

use super::{get_config, with_config, with_config_deferred};

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct Bookmark {
    pub id: String,       //识别该书签的唯一id
    pub label: String,    //该标签的额外标注信息
    pub chapter: u64,     //所属章节
    pub line: u64,        //所属行
    pub datetime: String, //创建日期
    pub content: String,  //简短内容，用于快捷展示
}

#[derive(Debug, Default, Clone, Deserialize, Serialize)]
pub struct Chapter {
    /// 每章标题
    pub title: String,
    /// 每章内容，按行分割（Arc 共享，克隆章节时只增引用计数）
    pub lines: Vec<Arc<str>>,
}

#[derive(Debug, Default, Clone, Deserialize, Serialize)]
pub struct Progress {
    /// 章节索引
    pub chapter: u64,
    /// 章节内的行数
    pub line: u64,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct NovelInfo {
    pub path: String,
    pub name: String,
    pub bookmarks: Vec<Bookmark>,
    pub record: Progress,
    #[serde(default)]
    pub encoding: Option<String>,
}

/// 所有记录（阅读进度/书签/编码记忆）均以 path 为唯一键匹配，
/// name 仅作展示用途，避免同名不同目录的文件互相污染。
fn get_novel_record(path: &str) -> Option<NovelInfo> {
    let cfg = get_config();
    for r in cfg.record {
        if r.path == path {
            return Some(r);
        }
    }
    None
}

#[tauri::command(async)]
pub fn cfg_nov_get_records() -> Vec<NovelInfo> {
    let cfg = get_config();
    cfg.record
}

/// 将指定路径的小说添加到配置文件历史记录中
pub fn add_nov_record(path: &str, encoding: Option<&str>) {
    let name = Path::new(path)
        .file_stem()
        .unwrap()
        .to_string_lossy()
        .to_string();

    with_config(move |cfg| {
        let pos = cfg.record.iter().position(|r| r.path == path);
        if pos.is_none() {
            cfg.record.push(NovelInfo {
                path: path.to_string(),
                name,
                bookmarks: Vec::new(),
                record: Progress::default(),
                encoding: encoding.map(|s| s.to_string()),
            });
        } else if let Some(enc) = encoding {
            let rec = &mut cfg.record[pos.unwrap()];
            rec.encoding = Some(enc.to_string());
        }
    });
}

pub fn get_nov_encoding(path: &str) -> Option<String> {
    get_novel_record(path)?.encoding
}

/// 删除指定路径的小说记录
#[tauri::command(async)]
pub fn cfg_nov_del_record(path: &str) {
    with_config(|cfg| {
        let pos = cfg.record.iter().position(|r| r.path == path);
        if pos.is_some() {
            cfg.record.remove(pos.unwrap());
        }
    });
}

/// 记录小说的阅读进度（高频写：只更新内存缓存，防抖落盘）
pub fn set_nov_progress(path: &str, record: Progress) -> Result<(), String> {
    with_config_deferred(|cfg| {
        let nov = cfg.record.iter_mut().find(|r| r.path == path);
        match nov {
            Some(nov) => nov.record = record,
            None => return Err("没有找到该小说".to_string()),
        }
        Ok(())
    })
}

/// 读取小说的阅读进度
pub fn get_nov_progress(path: &str) -> Result<Progress, &'static str> {
    let nov = get_novel_record(path);
    if nov.is_none() {
        return Err("没有找到该小说");
    }

    let nov = nov.unwrap();
    Ok(nov.record)
}

pub fn get_nov_bookmarks(path: &str) -> Vec<Bookmark> {
    let nov = get_novel_record(path);
    if nov.is_none() {
        return Vec::new();
    }
    return nov.unwrap().bookmarks;
}

pub fn add_nov_bookmark(path: &str, bookmark: Bookmark) {
    with_config(|cfg| {
        if let Some(nov) = cfg.record.iter_mut().find(|r| r.path == path) {
            nov.bookmarks.push(bookmark);
        }
    });
}

pub fn del_nov_bookmark(path: &str, id: &str) {
    with_config(|cfg| {
        if let Some(nov) = cfg.record.iter_mut().find(|r| r.path == path) {
            let pos = nov.bookmarks.iter().position(|b| b.id == id);
            if pos.is_some() {
                nov.bookmarks.remove(pos.unwrap());
            }
        }
    });
}
