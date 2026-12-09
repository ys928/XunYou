//! 阅读会话抽象（阶段 A M1）
//!
//! 统一 TXT / EPUB 两种格式的「已打开书」会话与位置模型：
//! - TXT：章节索引 + 章内行号（现有模型）
//! - EPUB：标准 EPUB CFI（M2 实现解析与读写，此处先定型接口）
//!
//! 后续 M2（EPUB 闭环）、M3（滚动/分页切换保持同一逻辑位置）都以
//! `OpenedBook` + `BookPosition` 为契约扩展，不再各写一套。

use serde::{Deserialize, Serialize};

use crate::config::novel::{BookFormat, Progress};
use crate::novel::Novel;

/// TXT 阅读位置：章节索引 + 章内行号
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct TxtPosition {
    pub chapter: u64,
    pub line: u64,
}

/// EPUB 阅读位置：标准 EPUB CFI 字符串（M2 起用于进度 / 书签持久化）
#[allow(dead_code)] // M1 定型接口，M2 接入 EPUB 后启用
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EpubPosition {
    pub cfi: String,
}

/// 统一阅读位置。带 `kind` 标签序列化，便于将来直接存入配置 / 备份包。
#[allow(dead_code)] // M1 定型接口，M2/M3（进度持久化、模式切换）启用
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum BookPosition {
    Txt(TxtPosition),
    Epub(EpubPosition),
}

impl From<TxtPosition> for BookPosition {
    fn from(p: TxtPosition) -> Self {
        BookPosition::Txt(p)
    }
}

impl From<EpubPosition> for BookPosition {
    fn from(p: EpubPosition) -> Self {
        BookPosition::Epub(p)
    }
}

/// TXT 位置与现有持久化 `Progress`（chapter + line）同形，可无损互转
impl From<&Progress> for TxtPosition {
    fn from(p: &Progress) -> Self {
        TxtPosition {
            chapter: p.chapter,
            line: p.line,
        }
    }
}

impl From<TxtPosition> for Progress {
    fn from(p: TxtPosition) -> Self {
        Progress {
            chapter: p.chapter,
            line: p.line,
        }
    }
}

/// EPUB 目录项（扁平化后的导航点）：标题 + 对应 spine 索引
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EpubTocItem {
    pub title: String,
    pub spine_idx: usize,
}

/// EPUB 阅读会话：M2 起携带解析结果，配合 `epub.rs` 的文件句柄完成内容/资源加载
#[derive(Debug, Default, Clone)]
pub struct EpubSession {
    pub book_id: String,
    /// 原文件路径（仅作定位/展示，M7 重定位时使用）
    #[allow(dead_code)]
    pub path: String,
    pub title: String,
    /// spine 中的章节数
    pub spine_count: usize,
    /// 目录（按文档顺序扁平化）
    pub toc: Vec<EpubTocItem>,
}

/// 已打开书籍的阅读会话：Rust 侧统一的「当前在读书」抽象
#[derive(Debug, Clone)]
pub enum OpenedBook {
    Txt(Novel),
    /// EPUB 会话（M2 起由 epub.rs 构造）
    Epub(EpubSession),
}

impl OpenedBook {
    /// 书籍稳定身份（与路径无关），进度 / 书签读写均以它为主键
    pub fn book_id(&self) -> &str {
        match self {
            OpenedBook::Txt(n) => &n.book_id,
            OpenedBook::Epub(e) => &e.book_id,
        }
    }

    pub fn format(&self) -> BookFormat {
        match self {
            OpenedBook::Txt(_) => BookFormat::Txt,
            OpenedBook::Epub(_) => BookFormat::Epub,
        }
    }

    /// 章节行模型为 TXT 专属；EPUB 会话返回 `None`
    pub fn as_txt(&self) -> Option<&Novel> {
        match self {
            OpenedBook::Txt(n) => Some(n),
            OpenedBook::Epub(_) => None,
        }
    }

    /// EPUB 会话访问
    pub fn as_epub(&self) -> Option<&EpubSession> {
        match self {
            OpenedBook::Txt(_) => None,
            OpenedBook::Epub(e) => Some(e),
        }
    }

    #[allow(dead_code)] // M1 定型接口，M2 后按需启用
    pub fn as_txt_mut(&mut self) -> Option<&mut Novel> {
        match self {
            OpenedBook::Txt(n) => Some(n),
            OpenedBook::Epub(_) => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn book_position_txt_serde_roundtrip() {
        let pos = BookPosition::Txt(TxtPosition {
            chapter: 3,
            line: 42,
        });
        let json = serde_json::to_string(&pos).unwrap();
        assert_eq!(json, r#"{"kind":"txt","chapter":3,"line":42}"#);
        let back: BookPosition = serde_json::from_str(&json).unwrap();
        assert_eq!(back, pos);
    }

    #[test]
    fn book_position_epub_serde_roundtrip() {
        let pos = BookPosition::Epub(EpubPosition {
            cfi: "epubcfi(/6/4!/4/2)".to_string(),
        });
        let json = serde_json::to_string(&pos).unwrap();
        assert_eq!(json, r#"{"kind":"epub","cfi":"epubcfi(/6/4!/4/2)"}"#);
        let back: BookPosition = serde_json::from_str(&json).unwrap();
        assert_eq!(back, pos);
    }

    #[test]
    fn txt_position_progress_conversion_lossless() {
        let progress = Progress {
            chapter: 2,
            line: 9,
        };
        let pos = TxtPosition::from(&progress);
        assert_eq!(
            pos,
            TxtPosition {
                chapter: 2,
                line: 9
            }
        );
        assert_eq!(Progress::from(pos), progress);
        assert!(matches!(BookPosition::from(pos), BookPosition::Txt(_)));
    }

    #[test]
    fn opened_book_dispatches_by_format() {
        let txt = OpenedBook::Txt(Novel {
            book_id: "id-txt".to_string(),
            ..Novel::default()
        });
        assert_eq!(txt.format(), BookFormat::Txt);
        assert_eq!(txt.book_id(), "id-txt");
        assert!(txt.as_txt().is_some());

        let epub = OpenedBook::Epub(EpubSession {
            book_id: "id-epub".to_string(),
            ..EpubSession::default()
        });
        assert_eq!(epub.format(), BookFormat::Epub);
        assert_eq!(epub.book_id(), "id-epub");
        assert!(epub.as_txt().is_none());
    }
}
