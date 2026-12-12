<script setup lang="ts">
import { computed, onBeforeMount, ref, watch } from 'vue';
import { useStyleStore, PAPER_OPTIONS, PaperKind, TextAlign } from '../../store/style';
import { useLayoutStore } from '../../store/layout';
import { useNovelStore } from '../../store/novel';
import { useAutoReadStore } from '../../store/autoread';
import { Novel } from '../../api/novel';
import { ElInputNumber, ElSelect, ElOption, ElSlider, ElSwitch, ElIcon, ElColorPicker, ElMessage } from 'element-plus';
import { Close } from '@element-plus/icons-vue';

const style_store = useStyleStore();
const layout_store = useLayoutStore();
const novel_store = useNovelStore();

const fonts = [
	{ value: '楷体', label: '楷体' },
	{ value: '宋体', label: '宋体' },
	{ value: '仿宋', label: '仿宋' },
	{ value: '黑体', label: '黑体' },
];

const align_options: Array<{ value: TextAlign; label: string }> = [
	{ value: 'left', label: '左对齐' },
	{ value: 'justify', label: '两端对齐' },
];

const font_size = ref(0);
const font_weight = ref(0);
const line_height = ref(0);
const font_family = ref('');
const reading_mode = ref<'paged' | 'scroll'>('paged');
const reading_width = ref(780);
const page_margin = ref(40);
const paper = ref<PaperKind>('default');
// P2-1：纸张为 custom 时的自定义背景 / 字色
const custom_bg = ref('#20242b');
const custom_fg = ref('#cdd3de');
// P2-1：段距 / 首行缩进 / 对齐（0.1em 为单位的展示换算在模板层做）
const paragraph_spacing = ref(7);
const text_indent = ref(20);
const text_align = ref<TextAlign>('left');
// P2-2：本书独立排版开关（仅打开书后可用）
const book_mode = computed({
	get: () => !!novel_store.isopen && !!style_store.book_style_active,
	set: (on: boolean) => {
		if (!novel_store.isopen) return;
		void style_store.set_book_mode(on, novel_store.book_id);
	},
});
// P2-2：当前书籍是否存在已保存的独立设置（决定「清除」按钮显隐）
const has_book_override = ref(false);

// 打开书 / 切书 / 关书时同步「清除」按钮状态
watch(
	() => [novel_store.isopen, novel_store.book_id] as const,
	async ([open, book_id]) => {
		if (!open || !book_id) {
			has_book_override.value = false;
			return;
		}
		try {
			has_book_override.value = !!(await Novel.get_style_override(book_id));
		} catch {
			has_book_override.value = false;
		}
	},
	{ immediate: true },
);

async function clear_book_override() {
	if (!novel_store.isopen) return;
	await style_store.clear_book_style(novel_store.book_id);
	has_book_override.value = false;
	ElMessage.success('已恢复跟随全局排版');
}

// P2-2：store 值被外部改变（开书应用覆盖 / 清除覆盖 / 关书回退全局）时，
// 反向同步抽屉控件。仅当值确实不同才回写，避免与下方 watch 形成回环。
watch(
	() => [
		style_store.font_size,
		style_store.font_weight,
		style_store.line_height,
		style_store.font_family,
		style_store.reading_mode,
		style_store.reading_width,
		style_store.page_margin,
		style_store.paper,
		style_store.paragraph_spacing,
		style_store.text_indent,
		style_store.text_align,
		style_store.custom_bg,
		style_store.custom_fg,
	],
	([fs, fw, lh, ff, rm, rw, pm, pp, ps, ti, ta, cb, cf]) => {
		if (fs !== font_size.value) font_size.value = fs as number;
		if (fw !== font_weight.value) font_weight.value = fw as number;
		if (lh !== line_height.value) line_height.value = lh as number;
		if (ff !== font_family.value) font_family.value = ff as string;
		if (rm !== reading_mode.value) reading_mode.value = rm as 'paged' | 'scroll';
		if (rw !== reading_width.value) reading_width.value = rw as number;
		if (pm !== page_margin.value) page_margin.value = pm as number;
		if (pp !== paper.value) paper.value = pp as PaperKind;
		if (ps !== paragraph_spacing.value) paragraph_spacing.value = ps as number;
		if (ti !== text_indent.value) text_indent.value = ti as number;
		if (ta !== text_align.value) text_align.value = ta as TextAlign;
		if (cb !== custom_bg.value) custom_bg.value = cb as string;
		if (cf !== custom_fg.value) custom_fg.value = cf as string;
	},
);
// P2-7：自动阅读（开关 + 速度）
const auto_read_store = useAutoReadStore();
const auto_read = computed({
	get: () => auto_read_store.enabled,
	set: (on: boolean) => auto_read_store.set_enabled(on),
});
const auto_read_speed = computed({
	get: () => auto_read_store.speed,
	set: (v: number) => auto_read_store.set_speed(v),
});
// P1-6：鼠标交互配置（layout store 本地持久化）
const turn_zone_enabled = ref(layout_store.turnZoneEnabled);
const turn_zone_width = ref(layout_store.turnZoneWidth);
const chrome_autohide = ref(layout_store.chromeAutoHide);

watch(turn_zone_enabled, (v) => {
	layout_store.turnZoneEnabled = v;
});
watch(turn_zone_width, (v) => {
	layout_store.turnZoneWidth = v;
});
watch(chrome_autohide, (v) => {
	layout_store.chromeAutoHide = v;
});

watch(reading_mode, (mode) => {
	style_store.set_reading_mode(mode);
});

watch(font_size, () => {
	style_store.set_font_size(font_size.value);
	style_store.save();
});
watch(font_weight, () => {
	style_store.set_font_weight(font_weight.value);
	style_store.save();
});
watch(line_height, () => {
	style_store.set_line_height(line_height.value);
	style_store.save();
});
watch(font_family, () => {
	style_store.set_font_family(font_family.value);
	style_store.save();
});
watch(reading_width, () => {
	style_store.set_reading_width(reading_width.value);
});
watch(page_margin, () => {
	style_store.set_page_margin(page_margin.value);
});
watch(paper, () => {
	style_store.set_paper(paper.value);
});
watch(custom_bg, () => {
	style_store.set_custom_colors(custom_bg.value, null);
});
watch(custom_fg, () => {
	style_store.set_custom_colors(null, custom_fg.value);
});
watch(paragraph_spacing, () => {
	style_store.set_paragraph_spacing(paragraph_spacing.value);
});
watch(text_indent, () => {
	style_store.set_text_indent(text_indent.value);
});
watch(text_align, () => {
	style_store.set_text_align(text_align.value);
});

onBeforeMount(() => {
	font_size.value = style_store.font_size;
	font_family.value = style_store.font_family;
	font_weight.value = style_store.font_weight;
	line_height.value = style_store.line_height;
	reading_mode.value = style_store.reading_mode;
	reading_width.value = style_store.reading_width;
	page_margin.value = style_store.page_margin;
	paper.value = style_store.paper;
	custom_bg.value = style_store.custom_bg;
	custom_fg.value = style_store.custom_fg;
	paragraph_spacing.value = style_store.paragraph_spacing;
	text_indent.value = style_store.text_indent;
	text_align.value = style_store.text_align;
});

function close() {
	layout_store.set_settings_open(false);
}
</script>

<template>
	<aside class="SettingsDrawer" v-show="layout_store.settingsOpen">
		<div class="panel-head">
			<span class="panel-title">阅读设置</span>
			<button class="close-btn" title="关闭" @click="close">
				<el-icon size="15"><Close /></el-icon>
			</button>
		</div>
		<div class="set_list">
			<!-- P2-2：排版作用范围（全局 / 本书独立） -->
			<div class="set_card" v-if="novel_store.isopen">
				<div class="label auto-row">
					<span>本书独立排版</span>
					<el-switch v-model="book_mode" class="setting-switch" />
				</div>
				<div class="hint">
					{{ book_mode ? '当前编辑仅对本书生效，全局默认不变' : '当前编辑写入全局默认排版' }}
				</div>
				<button v-if="has_book_override" class="enc-btn" @click="clear_book_override">
					清除本书设置，恢复跟随全局
				</button>
			</div>
			<div class="set_card">
				<div class="label">字体大小</div>
				<el-input-number
					v-model="font_size"
					:min="10"
					:max="25"
					class="setting-input-number"
					controls-position="right"
				/>
			</div>
			<div class="set_card">
				<div class="label">字体粗细</div>
				<el-input-number
					v-model="font_weight"
					:min="100"
					:max="900"
					:step="100"
					step-strictly
					class="setting-input-number"
					controls-position="right"
				/>
			</div>
			<div class="set_card">
				<div class="label">行高</div>
				<el-input-number
					v-model="line_height"
					:min="10"
					:max="25"
					:step="1"
					step-strictly
					class="setting-input-number"
					controls-position="right"
				/>
			</div>
			<div class="set_card">
				<div class="label">阅读模式</div>
				<el-select v-model="reading_mode" placeholder="选择阅读模式" class="setting-select">
					<el-option label="分页（3D 翻页）" value="paged" />
					<el-option label="滚动" value="scroll" />
				</el-select>
			</div>
			<div class="set_card">
				<div class="label">正文字体</div>
				<el-select v-model="font_family" placeholder="选择字体" class="setting-select">
					<el-option v-for="item in fonts" :key="item.value" :label="item.label" :value="item.value" />
				</el-select>
			</div>
			<div class="set_card">
				<div class="label">纸张主题</div>
				<el-select v-model="paper" placeholder="选择纸张" class="setting-select">
					<el-option v-for="item in PAPER_OPTIONS" :key="item.value" :label="item.label" :value="item.value" />
				</el-select>
			</div>
			<!-- P2-1：自定义纸张配色（背景 + 字色） -->
			<div class="set_card" v-if="paper === 'custom'">
				<div class="label auto-row">
					<span>自定义背景</span>
					<el-color-picker v-model="custom_bg" size="small" />
				</div>
				<div class="label auto-row">
					<span>自定义字色</span>
					<el-color-picker v-model="custom_fg" size="small" />
				</div>
				<div class="hint">字色留空时按背景亮度自动取深 / 浅色</div>
			</div>
			<div class="set_card">
				<div class="label">阅读区宽度（{{ reading_width }}px）</div>
				<el-slider v-model="reading_width" class="setting-slider" :min="520" :max="1200" :step="20" />
			</div>
			<div class="set_card">
				<div class="label">页边距（{{ page_margin }}px）</div>
				<el-slider v-model="page_margin" class="setting-slider" :min="8" :max="96" :step="4" />
			</div>
			<div class="set_card">
				<div class="label">段距（{{ (paragraph_spacing / 10).toFixed(1) }}em）</div>
				<el-slider v-model="paragraph_spacing" class="setting-slider" :min="0" :max="20" :step="1" />
			</div>
			<div class="set_card">
				<div class="label">首行缩进（{{ (text_indent / 10).toFixed(1) }}em）</div>
				<el-slider v-model="text_indent" class="setting-slider" :min="0" :max="40" :step="5" />
			</div>
			<div class="set_card">
				<div class="label">正文对齐</div>
				<el-select v-model="text_align" placeholder="选择对齐方式" class="setting-select">
					<el-option v-for="item in align_options" :key="item.value" :label="item.label" :value="item.value" />
				</el-select>
			</div>
			<!-- P2-7：自动阅读（滚动定时滚 / 分页定时翻，速度可调） -->
			<div class="set_card">
				<div class="label auto-row">
					<span>自动阅读</span>
					<el-switch v-model="auto_read" class="setting-switch" :disabled="!novel_store.isopen" title="打开书后可用" />
				</div>
				<template v-if="auto_read">
					<el-slider v-model="auto_read_speed" class="setting-slider" :min="0.5" :max="15" :step="0.5" />
					<div class="hint">每步 {{ auto_read_speed }} 秒：滚动模式匀速下滚，分页模式定时翻页</div>
				</template>
				<div v-else class="hint">打开书籍后可开启，滚动 / 分页模式分别自动滚动或翻页</div>
			</div>
			<!-- P1-6：鼠标低干扰交互配置 -->
			<div class="set_card">
				<div class="label auto-row">
					<span>翻页热区（左右边缘点击翻页）</span>
					<el-switch v-model="turn_zone_enabled" class="setting-switch" />
				</div>
				<template v-if="turn_zone_enabled">
					<el-slider v-model="turn_zone_width" class="setting-slider" :min="24" :max="160" :step="8" />
					<div class="hint">热区宽度 {{ turn_zone_width }}px；存在选中文本时热区不翻页</div>
				</template>
			</div>
			<div class="set_card">
				<div class="label auto-row">
					<span>自动隐藏界面（悬停唤出）</span>
					<el-switch v-model="chrome_autohide" class="setting-switch" />
				</div>
				<div class="hint">打开书后自动隐藏顶栏 / 导航 / 底栏，鼠标移到顶部或底部边缘唤出</div>
			</div>
			<!-- P0-6：编码入口从底栏迁到设置（次要位置），仅 TXT 生效 -->
			<div class="set_card" v-if="novel_store.isopen && novel_store.format === 'txt'">
				<div class="label">文件编码</div>
				<button
					class="enc-btn"
					:title="'当前编码 ' + novel_store.encoding + ' · 显示乱码时可点击更换'"
					@click="novel_store.show_encoding_picker()"
				>
					{{ novel_store.encoding }} · 点击更换
				</button>
			</div>
		</div>
	</aside>
</template>

<style scoped lang="scss">
.SettingsDrawer {
	width: 300px;
	flex-shrink: 0;
	min-width: 300px;
	height: 100%;
	display: flex;
	flex-direction: column;
	background: var(--surface);
	border-left: 1px solid var(--border-color);
	animation: panel-enter-right 0.2s var(--ease);

	.panel-head {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 16px 10px;

		.panel-title {
			font-size: 13px;
			font-weight: 500;
			letter-spacing: 0.04em;
			color: var(--text-color);
		}

		.close-btn {
			width: 26px;
			height: 26px;
			border: none;
			border-radius: var(--radius-sm);
			background: transparent;
			color: var(--text-color1);
			display: inline-flex;
			align-items: center;
			justify-content: center;
			cursor: pointer;
			transition:
				background-color 0.15s var(--ease),
				color 0.15s var(--ease);

			&:hover {
				background: var(--hover-color);
				color: var(--text-color);
			}
		}
	}

	.set_list {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 4px 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.set_card {
		padding: 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-color);
		background: var(--surface-raised);
		display: flex;
		flex-direction: column;
		gap: 8px;

		.label {
			font-size: 12px;
			color: var(--text-color1);
			letter-spacing: 0.04em;

			&.auto-row {
				display: flex;
				align-items: center;
				justify-content: space-between;
			}
		}

		.hint {
			font-size: 11px;
			color: var(--text-color1);
			opacity: 0.75;
			line-height: 1.5;
		}

		:deep(.setting-input-number) {
			width: 100%;

			.el-input__wrapper {
				min-height: 36px;
				padding: 2px 40px 2px 12px;
			}

			.el-input__inner {
				font-size: 13px;
				text-align: left;
			}

			.el-input-number__decrease,
			.el-input-number__increase {
				width: 34px;
			}
		}

		:deep(.setting-select) {
			width: 100%;

			.el-select__wrapper {
				min-height: 36px;
				padding: 4px 12px;
				font-size: 13px;
			}
		}

		:deep(.setting-switch) {
			flex-shrink: 0;
			height: 22px;

			.el-switch__core {
				min-width: 40px;
				height: 22px;
			}

			.el-switch__action {
				width: 18px;
				height: 18px;
			}
		}

		:deep(.setting-slider) {
			--el-slider-height: 5px;
			--el-slider-button-size: 14px;
			padding: 8px 4px 2px;
		}
	}

	.enc-btn {
		width: 100%;
		padding: 6px 0;
		border: 1px solid var(--border-color);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text-color1);
		font-size: 12px;
		cursor: pointer;
		transition:
			background-color 0.18s var(--ease),
			color 0.18s var(--ease);

		&:hover {
			background: var(--hover-color);
			color: var(--text-color);
		}
	}
}
</style>
