use serde::{Deserialize, Serialize};

use super::{get_config, with_config};

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct StyleInfo {
    pub font_size: u32,      //字体大小
    pub font_weight: u32,    //字体粗细
    pub line_height: u32,    //行高,除以10
    pub font_family: String, //字体
}
impl Default for StyleInfo {
    fn default() -> Self {
        Self {
            font_size: 16,
            font_weight: 400,
            line_height: 16,
            font_family: "楷体".to_string(),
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
