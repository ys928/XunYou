use serde::{Deserialize, Serialize};

use super::{get_config, with_config};

/// 阅读模式偏好（M1 定型，M3 接入阅读器切换）：
/// 分页（含 3D 翻页）/ 滚动。3D 仅分页模式可用（见 docs/requirements.md §4.3）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ReadingMode {
    #[default]
    Paged,
    Scroll,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct StyleInfo {
    pub font_size: u32,      //字体大小
    pub font_weight: u32,    //字体粗细
    pub line_height: u32,    //行高,除以10
    pub font_family: String, //字体
    /// 阅读模式偏好；旧配置缺省时视为分页
    #[serde(default)]
    pub reading_mode: ReadingMode,
}
impl Default for StyleInfo {
    fn default() -> Self {
        Self {
            font_size: 16,
            font_weight: 400,
            line_height: 16,
            font_family: "楷体".to_string(),
            reading_mode: ReadingMode::default(),
        }
    }
}

#[tauri::command(async)]
pub fn cfg_app_get_style() -> StyleInfo {
    let cfg = get_config();
    cfg.styleinfo
}

#[tauri::command(async)]
pub fn cfg_app_set_style(style: StyleInfo) {
    with_config(|cfg| cfg.styleinfo = style);
}
