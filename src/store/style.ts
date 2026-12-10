import { invoke } from '@tauri-apps/api/core';
import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export type ReadingMode = 'paged' | 'scroll';
export type PaperKind = 'default' | 'classic' | 'sepia' | 'parchment' | 'green' | 'darkgreen' | 'dark' | 'custom';
export type TextAlign = 'left' | 'justify';

// P2-1：主题系统完善 —— 经典白纸 / 暖色护眼 / 羊皮纸 / 墨绿 / 深色夜间 + 自定义
export const PAPER_OPTIONS: Array<{ value: PaperKind; label: string }> = [
	{ value: 'default', label: '跟随主题' },
	{ value: 'classic', label: '经典白纸' },
	{ value: 'sepia', label: '护眼黄' },
	{ value: 'parchment', label: '羊皮纸' },
	{ value: 'green', label: '护眼绿' },
	{ value: 'darkgreen', label: '墨绿' },
	{ value: 'dark', label: '夜间纸张' },
	{ value: 'custom', label: '自定义' },
];

// 各纸张预设的阅读区配色（--page-bg / --page-fg）；default 跟随主题，custom 走自定义色
const PAPER_COLORS: Record<Exclude<PaperKind, 'default' | 'custom'>, { bg: string; fg: string }> = {
	classic: { bg: '#ffffff', fg: '#2f3238' },
	sepia: { bg: '#f6eedd', fg: '#4a4238' },
	parchment: { bg: '#f1e4cd', fg: '#5b4a35' },
	green: { bg: '#dce8d4', fg: '#2f3d2f' },
	darkgreen: { bg: '#24312a', fg: '#b8cabb' },
	dark: { bg: '#17181a', fg: '#c9c9c9' },
};

// 校验 #RRGGBB 形式的自定义颜色；非法输入返回 null（回落到当前主题）
function normalize_hex_color(value: string | null | undefined): string | null {
	if (!value) return null;
	const v = value.trim();
	return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null;
}

export const useStyleStore = defineStore('style', () => {
    //字体大小
    const font_size = ref(16);
    //字体粗细
    const font_weight = ref(400);
    //字体
    const font_family = ref("宋体");
    //行高
    const line_height = ref(16);
    //阅读模式偏好：paged 分页（含 3D）/ scroll 滚动（M3 接入阅读器）
    const reading_mode = ref<ReadingMode>('paged');
    // M5：阅读区宽度（px）
    const reading_width = ref(780);
    // M5：页边距（px）
    const page_margin = ref(40);
    // M5：纸张背景预设
    const paper = ref<PaperKind>('default');
    // P1-1：段距（0.1em 为单位，7 = 0.7em）
    const paragraph_spacing = ref(7);
    // P1-1：首行缩进（0.1em 为单位，20 = 2em，0 表示无缩进）
    const text_indent = ref(20);
    // P1-1：正文对齐
    const text_align = ref<TextAlign>('left');
    // P2-1：纸张为 custom 时的自定义背景 / 字色
    const custom_bg = ref<string>('#20242b');
    const custom_fg = ref<string>('#cdd3de');
    //渲染样式
    const style = ref({
        fontSize: font_size.value + 'px',
        lineHeight: line_height.value / 10 + 'em',
        backgroundSize: '15px ' + line_height.value / 10 + 'em',
        fontFamily: font_family.value,
        fontWeight: font_weight.value,
    });

    function set(
        fsize: number,
        fweight: number,
        ffamily: string,
        lheight: number,
        rmode: ReadingMode = 'paged',
        rwidth = 780,
        pmargin = 40,
        ppaper: PaperKind = 'default',
        pspacing = 7,
        tindent = 20,
        talign: TextAlign = 'left',
        cbg?: string | null,
        cfg?: string | null
    ) {
        font_size.value = fsize;
        font_weight.value = fweight;
        font_family.value = ffamily;
        line_height.value = lheight;
        reading_mode.value = rmode;
        reading_width.value = rwidth;
        page_margin.value = pmargin;
        paper.value = ppaper;
        paragraph_spacing.value = pspacing;
        text_indent.value = tindent;
        text_align.value = talign;
        custom_bg.value = normalize_hex_color(cbg ?? undefined) ?? custom_bg.value;
        custom_fg.value = normalize_hex_color(cfg ?? undefined) ?? custom_fg.value;
        render();
        apply_page_vars();
    }

    function set_reading_mode(mode: ReadingMode) {
        reading_mode.value = mode;
        save();
    }

    function set_font_size(size: number) {
        font_size.value = size;
        render();
    }

    function set_font_family(family: string) {
        font_family.value = family;
        render();
    }

    function set_font_weight(weight: number) {
        font_weight.value = weight;
        render();
    }

    function set_line_height(height: number) {
        line_height.value = height;
        render();
    }

    function set_reading_width(width: number) {
        reading_width.value = width;
        save();
    }

    function set_page_margin(margin: number) {
        page_margin.value = margin;
        save();
    }

    function set_paper(kind: PaperKind) {
        paper.value = kind;
        save();
    }

    function set_paragraph_spacing(spacing: number) {
        paragraph_spacing.value = spacing;
        save();
    }

    function set_text_indent(indent: number) {
        text_indent.value = indent;
        save();
    }

    function set_text_align(align: TextAlign) {
        text_align.value = align;
        save();
    }

    // P2-1：自定义纸张配色（任一为空则该侧回落到当前主题）
    function set_custom_colors(bg: string | null, fg: string | null) {
        if (bg !== null) {
            const b = normalize_hex_color(bg);
            if (b) custom_bg.value = b;
        }
        if (fg !== null) {
            const f = normalize_hex_color(fg);
            if (f) custom_fg.value = f;
        }
        apply_page_vars();
        save();
    }

    function render() {
        style.value = {
            fontSize: font_size.value + 'px',
            lineHeight: line_height.value / 10 + 'em',
            backgroundSize: '15px ' + line_height.value / 10 + 'em',
            fontFamily: font_family.value,
            fontWeight: font_weight.value,
        };
    }

    // M5：把排版布局项同步为全局 CSS 变量（阅读区宽度 / 页边距 / 纸张配色）
    function apply_page_vars() {
        const root = document.documentElement;
        root.style.setProperty('--reading-w', `${reading_width.value}px`);
        root.style.setProperty('--reading-pad', `${page_margin.value}px`);
        // P1-1：段距 / 首行缩进 / 对齐（.line 与 EPUB 段落统一消费）
        root.style.setProperty('--para-gap', `${paragraph_spacing.value / 10}em`);
        root.style.setProperty('--para-indent', `${text_indent.value / 10}em`);
        root.style.setProperty('--para-align', text_align.value === 'justify' ? 'justify' : 'left');
        const preset = paper.value === 'default' ? null : paper.value === 'custom' ? null : PAPER_COLORS[paper.value];
        if (paper.value === 'custom') {
            // P2-1：自定义纸张 —— 背景必填，字色缺省时按背景亮度自动取深/浅字色
            const bg = normalize_hex_color(custom_bg.value);
            if (bg) {
                root.style.setProperty('--page-bg', bg);
                const fg = normalize_hex_color(custom_fg.value) ?? auto_fg_for(bg);
                root.style.setProperty('--page-fg', fg);
            } else {
                root.style.removeProperty('--page-bg');
                root.style.removeProperty('--page-fg');
            }
        } else if (preset) {
            root.style.setProperty('--page-bg', preset.bg);
            root.style.setProperty('--page-fg', preset.fg);
        } else {
            // 跟随主题：移除内联覆盖，回落到 style.css 的主题定义
            root.style.removeProperty('--page-bg');
            root.style.removeProperty('--page-fg');
        }
    }

    // 自定义背景未指定字色时按相对亮度自动选深 / 浅字，保证对比度
    function auto_fg_for(bg: string): string {
        const r = parseInt(bg.slice(1, 3), 16);
        const g = parseInt(bg.slice(3, 5), 16);
        const b = parseInt(bg.slice(5, 7), 16);
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        return lum > 140 ? '#2f3238' : '#d8d9dc';
    }

    function save() {
        invoke("cfg_app_set_style", {
            style: {
                font_size: font_size.value,
                font_weight: font_weight.value,
                line_height: line_height.value,
                font_family: font_family.value,
                reading_mode: reading_mode.value,
                reading_width: reading_width.value,
                page_margin: page_margin.value,
                paper: paper.value,
                paragraph_spacing: paragraph_spacing.value,
                text_indent: text_indent.value,
                text_align: text_align.value,
                custom_bg: custom_bg.value,
                custom_fg: custom_fg.value
            }
        });
    }

    // 排版项变化即时生效（含初始化）
    watch([reading_width, page_margin, paper, paragraph_spacing, text_indent, text_align, custom_bg, custom_fg], () => apply_page_vars(), { immediate: false });

    return {
        font_family, font_size, font_weight, line_height, reading_mode,
        reading_width, page_margin, paper,
        paragraph_spacing, text_indent, text_align,
        custom_bg, custom_fg,
        style, set, set_reading_mode, set_font_size, set_font_family, set_font_weight,
        set_line_height, set_reading_width, set_page_margin, set_paper,
        set_paragraph_spacing, set_text_indent, set_text_align, set_custom_colors,
        apply_page_vars, save
    }
})
