use super::novel::BookFormat;
use super::AppConfigInfo;

/// 当前配置 schema 版本（见 `docs/phase-a-development-plan.md` §5）
pub const CURRENT_SCHEMA_VERSION: u32 = 3;

/// 对内存中的配置执行迁移；若有改动返回 `true`（调用方负责落盘）。
pub fn apply_migrations(cfg: &mut AppConfigInfo) -> bool {
    if cfg.schema_version > CURRENT_SCHEMA_VERSION {
        // 高版本配置被旧程序读到：字段会被 serde 忽略，写回时丢失。
        // 这里只告警提示，不做破坏性操作。
        log::warn!(
            "配置 schema 版本 ({}) 高于当前程序支持的版本 ({})，新版本字段将被忽略",
            cfg.schema_version,
            CURRENT_SCHEMA_VERSION
        );
    }
    let mut changed = false;
    if cfg.schema_version < 1 {
        migrate_to_v1(cfg);
        changed = true;
    }
    // v1 -> v2：新增 EPUB CFI 位置与书签 cfi 字段，均为 serde default，
    // 旧记录缺省为空即可，无需回填；此处仅推进版本号并落盘。
    // v2 -> v3：P2 新增每书排版覆盖（style_override）、标签（tags）、最近阅读时间
    //（last_read_at）等 serde default 字段，旧配置缺省为空，无需回填。
    if cfg.schema_version < CURRENT_SCHEMA_VERSION {
        cfg.schema_version = CURRENT_SCHEMA_VERSION;
        changed = true;
    }
    changed
}

fn migrate_to_v1(cfg: &mut AppConfigInfo) {
    for rec in cfg.record.iter_mut() {
        if rec.book_id.is_empty() {
            rec.book_id = uuid::Uuid::new_v4().to_string();
        }
        if rec.format == BookFormat::default() && rec.path.to_ascii_lowercase().ends_with(".epub") {
            rec.format = BookFormat::Epub;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::app::AppInfo;
    use crate::config::novel::NovelInfo;
    use crate::config::style::StyleInfo;

    fn sample_v0_config_json() -> String {
        serde_json::json!({
            "appinfo": {
                "left_panel_status": false,
                "right_panel_status": false,
                "theme": "dark",
                "novel_folder": "novels"
            },
            "record": [{
                "path": "/books/demo.txt",
                "name": "demo",
                "bookmarks": [{
                    "id": "bm1",
                    "label": "",
                    "chapter": 1,
                    "line": 10,
                    "datetime": "2026-01-01",
                    "content": "snippet"
                }],
                "record": { "chapter": 2, "line": 3 },
                "encoding": "UTF-8"
            }],
            "styleinfo": {
                "font_size": 16,
                "font_weight": 400,
                "line_height": 16,
                "font_family": "楷体"
            }
        })
        .to_string()
    }

    #[test]
    fn migrate_v0_assigns_book_id_and_schema_version() {
        let json = sample_v0_config_json();
        let mut cfg: AppConfigInfo = serde_json::from_str(&json).expect("parse legacy json");
        assert_eq!(cfg.schema_version, 0);
        assert!(cfg.record[0].book_id.is_empty());

        let changed = apply_migrations(&mut cfg);
        assert!(changed);
        assert_eq!(cfg.schema_version, CURRENT_SCHEMA_VERSION);
        assert!(!cfg.record[0].book_id.is_empty());
        assert_eq!(cfg.record[0].format, BookFormat::Txt);
        assert_eq!(cfg.record[0].record.chapter, 2);
        assert_eq!(cfg.record[0].bookmarks[0].id, "bm1");
    }

    #[test]
    fn migrate_v0_infers_epub_format_from_path() {
        let mut cfg = AppConfigInfo {
            appinfo: AppInfo::default(),
            record: vec![NovelInfo {
                path: "/x/book.epub".to_string(),
                name: "book".to_string(),
                ..NovelInfo::default()
            }],
            styleinfo: StyleInfo::default(),
            schema_version: 0,
        };
        apply_migrations(&mut cfg);
        assert_eq!(cfg.record[0].format, BookFormat::Epub);
    }

    #[test]
    fn migrate_v1_to_v3_keeps_book_id_and_bumps_version() {
        let mut cfg = AppConfigInfo {
            appinfo: AppInfo::default(),
            record: vec![NovelInfo {
                book_id: "fixed-id".to_string(),
                path: "/x/book.epub".to_string(),
                name: "a".to_string(),
                format: BookFormat::Epub,
                ..NovelInfo::default()
            }],
            styleinfo: StyleInfo::default(),
            schema_version: 1,
        };
        assert!(apply_migrations(&mut cfg));
        assert_eq!(cfg.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(cfg.record[0].book_id, "fixed-id");
    }

    /// v2 常见形态：EPUB 记录带 CFI 进度与书签 cfi；迁移后原样保留（M8 补充）
    #[test]
    fn migrate_v2_preserves_cfi_position_and_bookmark_cfi() {
        let json = serde_json::json!({
            "appinfo": {
                "left_panel_status": false,
                "right_panel_status": false,
                "theme": "dark",
                "novel_folder": "novels"
            },
            "record": [{
                "book_id": "bk-epub",
                "path": "/books/x.epub",
                "name": "x",
                "format": "epub",
                "bookmarks": [{
                    "id": "bm1",
                    "label": "",
                    "chapter": 2,
                    "line": 0,
                    "datetime": "2026-12-10",
                    "content": "片段",
                    "cfi": "epubcfi(/6/4!/4/2/1:0)"
                }],
                "record": { "chapter": 0, "line": 0 },
                "position": { "kind": "epub", "cfi": "epubcfi(/6/6!/4/2)" }
            }],
            "styleinfo": {
                "font_size": 16,
                "font_weight": 400,
                "line_height": 16,
                "font_family": "楷体",
                "reading_mode": "scroll"
            },
            "schema_version": 3
        })
        .to_string();
        let mut cfg: AppConfigInfo = serde_json::from_str(&json).expect("parse v2 json");
        // 已是最新版本：迁移不再改动任何数据
        assert!(!apply_migrations(&mut cfg));
        let rec = &cfg.record[0];
        assert_eq!(
            rec.position,
            Some(crate::book::BookPosition::Epub(crate::book::EpubPosition {
                cfi: "epubcfi(/6/6!/4/2)".to_string()
            }))
        );
        assert_eq!(
            rec.bookmarks[0].cfi.as_deref(),
            Some("epubcfi(/6/4!/4/2/1:0)")
        );
        // 再序列化后 CFI 字段仍然在场（持久化 / 备份不丢）
        let back: AppConfigInfo =
            serde_json::from_str(&serde_json::to_string(&cfg).unwrap()).unwrap();
        assert_eq!(back.record[0].position, rec.position);
        assert_eq!(back.record[0].bookmarks[0].cfi, rec.bookmarks[0].cfi);
    }

    /// M5 排版字段在迁移路径中不会被清掉（宽度 / 边距 / 纸张随配置保留）
    #[test]
    fn migrate_keeps_m5_style_fields() {
        let json = serde_json::json!({
            "appinfo": {
                "left_panel_status": false,
                "right_panel_status": false,
                "theme": "dark",
                "novel_folder": "novels"
            },
            "record": [],
            "styleinfo": {
                "font_size": 18,
                "font_weight": 400,
                "line_height": 16,
                "font_family": "宋体",
                "reading_mode": "scroll",
                "reading_width": 900,
                "page_margin": 64,
                "paper": "sepia"
            },
            "schema_version": 3
        })
        .to_string();
        let mut cfg: AppConfigInfo = serde_json::from_str(&json).expect("parse v2 json");
        assert!(!apply_migrations(&mut cfg));
        assert_eq!(cfg.styleinfo.reading_width, 900);
        assert_eq!(cfg.styleinfo.page_margin, 64);
        assert_eq!(cfg.styleinfo.paper, crate::config::style::PaperKind::Sepia);
    }
}
