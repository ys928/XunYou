import { invoke } from '@tauri-apps/api/core';
import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { Novel, StyleOverride } from '../api/novel'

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
    // P2-2：本书排版作用范围 —— 非空表示正在为该 book_id 编辑独立设置（编辑写入覆盖，
    // 全局配置不动）；空表示全局模式。null 时 save() 写全局，非空时 save() 写覆盖。
    const book_style_active = ref<string | null>(null);
    // P2-2：进入本书模式时的全局快照，save() 时 diff 出真正被改动的字段
    let global_snapshot: Record<string, unknown> = {};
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
        if (book_style_active.value) {
            // P2-2：本书模式 —— 与进入时的全局快照 diff，只把改过的字段写进覆盖，
            // 未改字段保持 None 继续跟随全局默认
            const snap = global_snapshot;
            const over: StyleOverride = {};
            const put = (k: string, v: unknown) => {
                if (snap[k] !== v) (over as Record<string, unknown>)[k] = v;
            };
            put('font_size', font_size.value);
            put('font_weight', font_weight.value);
            put('line_height', line_height.value);
            put('font_family', font_family.value);
            put('reading_mode', reading_mode.value);
            put('reading_width', reading_width.value);
            put('page_margin', page_margin.value);
            put('paper', paper.value);
            put('paragraph_spacing', paragraph_spacing.value);
            put('text_indent', text_indent.value);
            put('text_align', text_align.value);
            put('custom_bg', custom_bg.value);
            put('custom_fg', custom_fg.value);
            void Novel.set_style_override(book_style_active.value, over);
            return;
        }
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

    // ---- P2-2：每书独立排版（作用范围切换 / 覆盖 merge / 全局恢复） ----

    type StyleVals = {
        font_size: number; font_weight: number; line_height: number; font_family: string;
        reading_mode: ReadingMode; reading_width: number; page_margin: number; paper: PaperKind;
        paragraph_spacing: number; text_indent: number; text_align: TextAlign;
        custom_bg: string; custom_fg: string;
    };

    // 把可选字段应用到当前排版（None 字段跳过，保持现值）；不落盘
    function apply_values(vals: StyleOverride) {
        if (vals.font_size != null) font_size.value = vals.font_size;
        if (vals.font_weight != null) font_weight.value = vals.font_weight;
        if (vals.line_height != null) line_height.value = vals.line_height;
        if (vals.font_family != null) font_family.value = vals.font_family;
        if (vals.reading_mode != null) reading_mode.value = vals.reading_mode;
        if (vals.reading_width != null) reading_width.value = vals.reading_width;
        if (vals.page_margin != null) page_margin.value = vals.page_margin;
        if (vals.paper != null) paper.value = vals.paper;
        if (vals.paragraph_spacing != null) paragraph_spacing.value = vals.paragraph_spacing;
        if (vals.text_indent != null) text_indent.value = vals.text_indent;
        if (vals.text_align != null) text_align.value = vals.text_align;
        if (vals.custom_bg != null) custom_bg.value = vals.custom_bg;
        if (vals.custom_fg != null) custom_fg.value = vals.custom_fg;
        render();
        apply_page_vars();
    }

    // 从后端读取全局样式（不做任何持久化）
    async function fetch_global(): Promise<StyleVals> {
        const s = await invoke<app_style_payload>("cfg_app_get_style", {});
        return {
            font_size: s.font_size,
            font_weight: s.font_weight,
            line_height: s.line_height,
            font_family: s.font_family,
            reading_mode: s.reading_mode ?? 'paged',
            reading_width: s.reading_width ?? 780,
            page_margin: s.page_margin ?? 40,
            paper: s.paper ?? 'default',
            paragraph_spacing: s.paragraph_spacing ?? 7,
            text_indent: s.text_indent ?? 20,
            text_align: s.text_align ?? 'left',
            custom_bg: s.custom_bg ?? '#20242b',
            custom_fg: s.custom_fg ?? '#cdd3de',
        };
    }

    type app_style_payload = {
        font_size: number; font_weight: number; line_height: number; font_family: string;
        reading_mode?: ReadingMode; reading_width?: number; page_margin?: number; paper?: PaperKind;
        paragraph_spacing?: number; text_indent?: number; text_align?: TextAlign;
        custom_bg?: string | null; custom_fg?: string | null;
    };

    // 打开书时调用：记录全局基线；若该书有覆盖则 merge 应用并进入本书模式
    async function enter_book_style(book_id: string, over: StyleOverride | null) {
        global_snapshot = { ...(await fetch_global()) };
        if (over) {
            book_style_active.value = book_id;
            apply_values(over);
        } else {
            book_style_active.value = null;
        }
    }

    // 抽屉内切换「本书独立排版」：开 —— 以全局为基线开始记覆盖；关 —— 回退到全局值（覆盖保留）
    async function set_book_mode(on: boolean, book_id: string) {
        if (on) {
            global_snapshot = { ...(await fetch_global()) };
            book_style_active.value = book_id;
        } else {
            book_style_active.value = null;
            await reload_global();
        }
    }

    // 关书 / 清除覆盖后：从后端恢复全局排版（不写盘）
    async function reload_global() {
        apply_values(await fetch_global());
    }

    // 清除本书覆盖：后端置空 + 回退全局
    async function clear_book_style(book_id: string) {
        await Novel.set_style_override(book_id, null);
        book_style_active.value = null;
        await reload_global();
    }

    return {
        font_family, font_size, font_weight, line_height, reading_mode,
        reading_width, page_margin, paper,
        paragraph_spacing, text_indent, text_align,
        custom_bg, custom_fg,
        book_style_active,
        style, set, set_reading_mode, set_font_size, set_font_family, set_font_weight,
        set_line_height, set_reading_width, set_page_margin, set_paper,
        set_paragraph_spacing, set_text_indent, set_text_align, set_custom_colors,
        enter_book_style, set_book_mode, reload_global, clear_book_style,
        apply_page_vars, save
    }
})
