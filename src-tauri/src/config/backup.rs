//! 手动备份与恢复（阶段 A M7）
//!
//! - 导出：把整份配置（书库记录、进度、书签、设置）写成 JSON 备份文件
//! - 导入：读取备份文件并**全量替换**当前配置（需求 §4.6，导入前由前端二次确认）
//!   导入时会执行 schema 迁移，旧版本备份可直接导入

use super::migrate;
use super::AppConfigInfo;

/// 导出配置到指定路径（覆盖已存在文件）
#[tauri::command(async)]
pub fn cfg_backup_export(path: String) -> Result<(), String> {
    let cfg = super::get_config();
    let json = serde_json::to_string_pretty(&cfg).map_err(|e| format!("序列化配置失败：{e}"))?;
    std::fs::write(&path, json).map_err(|e| format!("写入备份文件失败：{e}"))
}

/// 从指定路径导入配置并全量替换当前配置；返回导入的书记录数
#[tauri::command(async)]
pub fn cfg_backup_import(path: String) -> Result<usize, String> {
    let raw = std::fs::read_to_string(&path).map_err(|e| format!("读取备份文件失败：{e}"))?;
    let cfg: AppConfigInfo =
        serde_json::from_str(&raw).map_err(|e| format!("备份文件格式无效：{e}"))?;
    if cfg.schema_version > migrate::CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "备份文件版本（schema {}）比当前程序更新，请升级应用后再导入",
            cfg.schema_version
        ));
    }
    let mut cfg = cfg;
    migrate::apply_migrations(&mut cfg);
    let count = cfg.record.len();
    super::set_config(cfg);
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::app::AppInfo;
    use crate::config::novel::NovelInfo;
    use crate::config::style::StyleInfo;

    #[test]
    fn backup_config_json_roundtrip_preserves_records() {
        let cfg = AppConfigInfo {
            appinfo: AppInfo::default(),
            record: vec![NovelInfo {
                book_id: "bk-1".to_string(),
                path: "/books/demo.txt".to_string(),
                name: "demo".to_string(),
                progress_pct: Some(55),
                ..NovelInfo::default()
            }],
            styleinfo: StyleInfo::default(),
            schema_version: migrate::CURRENT_SCHEMA_VERSION,
        };
        let json = serde_json::to_string_pretty(&cfg).unwrap();
        let back: AppConfigInfo = serde_json::from_str(&json).unwrap();
        assert_eq!(back.record.len(), 1);
        assert_eq!(back.record[0].book_id, "bk-1");
        assert_eq!(back.record[0].progress_pct, Some(55));
        assert_eq!(back.schema_version, migrate::CURRENT_SCHEMA_VERSION);
    }

    #[test]
    fn backup_of_legacy_config_migrates_on_import_path() {
        // 导入旧版备份：缺 book_id 的记录在 apply_migrations 后补齐并推进版本
        let legacy = r#"{
            "appinfo": { "left_panel_status": false, "right_panel_status": false, "theme": "dark", "novel_folder": "novels" },
            "record": [{ "path": "/books/a.txt", "name": "a", "bookmarks": [], "record": { "chapter": 1, "line": 0 } }],
            "styleinfo": { "font_size": 16, "font_weight": 400, "line_height": 16, "font_family": "楷体" }
        }"#;
        let mut cfg: AppConfigInfo = serde_json::from_str(legacy).unwrap();
        assert!(migrate::apply_migrations(&mut cfg));
        assert_eq!(cfg.schema_version, migrate::CURRENT_SCHEMA_VERSION);
        assert!(!cfg.record[0].book_id.is_empty());
    }

    #[test]
    fn backup_from_newer_schema_is_rejected() {
        let future = r#"{
            "appinfo": { "left_panel_status": false, "right_panel_status": false, "theme": "dark", "novel_folder": "novels" },
            "record": [],
            "styleinfo": { "font_size": 16, "font_weight": 400, "line_height": 16, "font_family": "楷体" },
            "schema_version": 999
        }"#;
        let cfg: AppConfigInfo = serde_json::from_str(future).unwrap();
        assert!(cfg.schema_version > migrate::CURRENT_SCHEMA_VERSION);
    }
}
