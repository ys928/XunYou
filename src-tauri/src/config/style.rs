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

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize, Debug)]
pub struct StyleInfo {
    pub font_size: u32,      //字体大小
    pub font_weight: u32,    //字体粗细
    pub line_height: u32,    //行高,除以10
    pub font_family: String, //字体
    /// 阅读模式偏好；旧配置缺省时视为分页
    #[serde(default)]
    pub reading_mode: ReadingMode,
    /// 阅读区宽度（px，M5）；旧配置缺省 780
    #[serde(default = "default_reading_width")]
    pub reading_width: u32,
    /// 页边距（px，M5）；旧配置缺省 40
    #[serde(default = "default_page_margin")]
    pub page_margin: u32,
    /// 纸张背景（M5）：default 跟随主题 / sepia 护眼黄 / green 护眼绿 / dark 夜间纸张
    #[serde(default)]
    pub paper: PaperKind,
    /// 段距（P1-1，0.1em 为单位，默认 7 = 0.7em，与旧版 .line margin 一致）
    #[serde(default = "default_paragraph_spacing")]
    pub paragraph_spacing: u32,
    /// 首行缩进（P1-1，0.1em 为单位，默认 20 = 2em）
    #[serde(default = "default_text_indent")]
    pub text_indent: u32,
    /// 正文对齐（P1-1）：left 左对齐（旧行为）/ justify 两端对齐
    #[serde(default)]
    pub text_align: TextAlign,
    /// P2-1：纸张为 custom 时的自定义背景色（#RRGGBB）
    #[serde(default)]
    pub custom_bg: Option<String>,
    /// P2-1：纸张为 custom 时的自定义字色（#RRGGBB）
    #[serde(default)]
    pub custom_fg: Option<String>,
}

fn default_reading_width() -> u32 {
    780
}

fn default_page_margin() -> u32 {
    40
}

fn default_paragraph_spacing() -> u32 {
    7
}

fn default_text_indent() -> u32 {
    20
}

/// 阅读纸张预设（P2-1 主题系统完善；需求 §4.4 背景色 / 护眼色）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum PaperKind {
    /// 跟随明暗主题
    #[default]
    Default,
    /// 经典白纸
    Classic,
    /// 护眼黄（暖色）
    Sepia,
    /// 羊皮纸
    Parchment,
    /// 护眼绿
    Green,
    /// 墨绿（深绿底）
    DarkGreen,
    /// 夜间纸张：无论主题明暗，阅读区固定深色
    Dark,
    /// 自定义背景与字色（取 custom_bg / custom_fg）
    Custom,
}

/// 正文对齐（P1-1）。left 保持旧版浏览器默认行为
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum TextAlign {
    #[default]
    Left,
    Justify,
}

impl Default for StyleInfo {
    fn default() -> Self {
        Self {
            font_size: 16,
            font_weight: 400,
            line_height: 16,
            font_family: "楷体".to_string(),
            reading_mode: ReadingMode::default(),
            reading_width: default_reading_width(),
            page_margin: default_page_margin(),
            paper: PaperKind::default(),
            paragraph_spacing: default_paragraph_spacing(),
            text_indent: default_text_indent(),
            text_align: TextAlign::default(),
            custom_bg: None,
            custom_fg: None,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_style_without_m5_fields_gets_defaults() {
        // M5 之前的旧配置 JSON：无 reading_width / page_margin / paper
        let json = r#"{
            "font_size": 18,
            "font_weight": 500,
            "line_height": 18,
            "font_family": "宋体"
        }"#;
        let style: StyleInfo = serde_json::from_str(json).expect("parse legacy style");
        assert_eq!(style.reading_width, 780);
        assert_eq!(style.page_margin, 40);
        assert_eq!(style.paper, PaperKind::Default);
        assert_eq!(style.reading_mode, ReadingMode::Paged);
        // P1-1 新增排版字段的旧配置默认值
        assert_eq!(style.paragraph_spacing, 7);
        assert_eq!(style.text_indent, 20);
        assert_eq!(style.text_align, TextAlign::Left);
    }

    #[test]
    fn style_roundtrip_keeps_layout_fields() {
        let style = StyleInfo {
            reading_width: 900,
            page_margin: 64,
            paper: PaperKind::Sepia,
            paragraph_spacing: 12,
            text_indent: 0,
            text_align: TextAlign::Justify,
            ..StyleInfo::default()
        };
        let json = serde_json::to_string(&style).unwrap();
        let back: StyleInfo = serde_json::from_str(&json).unwrap();
        assert_eq!(back, style);
    }

    #[test]
    fn unknown_paper_falls_back_is_rejected_not_panic() {
        // 未知纸张取值应当被拒绝而不是静默改成 default，避免静默改用户设置
        let json = r#"{
            "font_size": 16,
            "font_weight": 400,
            "line_height": 16,
            "font_family": "楷体",
            "paper": "blue"
        }"#;
        assert!(serde_json::from_str::<StyleInfo>(json).is_err());
    }

    #[test]
    fn paper_theme_variants_parse() {
        // P2-1：新增纸张预设可解析（旧配置不受影响）
        for paper in ["classic", "parchment", "darkgreen"] {
            let json = format!(
                r#"{{ "font_size": 16, "font_weight": 400, "line_height": 16, "font_family": "楷体", "paper": "{paper}" }}"#
            );
            let style: StyleInfo = serde_json::from_str(&json).expect("parse paper preset");
            assert_eq!(style.custom_bg, None);
            assert_eq!(style.custom_fg, None);
        }
    }

    #[test]
    fn custom_paper_roundtrip_keeps_colors() {
        // P2-1：自定义背景与字色随配置持久化
        let style = StyleInfo {
            paper: PaperKind::Custom,
            custom_bg: Some("#20242b".to_string()),
            custom_fg: Some("#cdd3de".to_string()),
            ..StyleInfo::default()
        };
        let json = serde_json::to_string(&style).unwrap();
        let back: StyleInfo = serde_json::from_str(&json).unwrap();
        assert_eq!(back.paper, PaperKind::Custom);
        assert_eq!(back.custom_bg.as_deref(), Some("#20242b"));
        assert_eq!(back.custom_fg.as_deref(), Some("#cdd3de"));
    }
}
