<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useStyleStore, PAPER_OPTIONS, PaperKind, ReadingMode } from '../../store/style';
import { ElIcon } from 'element-plus';

const style_store = useStyleStore();

const open = ref(false);
const panel = ref<HTMLElement>();

// 字体选项与右侧设置面板保持一致
const fonts = [
	{ value: '楷体', label: '楷体' },
	{ value: '宋体', label: '宋体' },
	{ value: '仿宋', label: '仿宋' },
	{ value: '黑体', label: '黑体' },
];

function toggle() {
	open.value = !open.value;
}

function on_document_click(e: MouseEvent) {
	if (!open.value || !panel.value) return;
	if (!panel.value.contains(e.target as Node)) {
		open.value = false;
	}
}

function on_font_size(v: number | undefined) {
	if (v === undefined) return;
	style_store.set_font_size(v);
	style_store.save();
}

function on_line_height(v: number | undefined) {
	if (v === undefined) return;
	style_store.set_line_height(v);
	style_store.save();
}

function on_font_family(v: string) {
	style_store.set_font_family(v);
	style_store.save();
}

function on_paper(v: PaperKind) {
	style_store.set_paper(v);
}

onMounted(() => {
	document.addEventListener('click', on_document_click);
});

onBeforeUnmount(() => {
	document.removeEventListener('click', on_document_click);
});
</script>

<template>
	<div class="reading-settings" ref="panel">
		<button class="fab" title="排版设置" @click="toggle">
			<el-icon size="18">
				<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
					<path
						d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3c-.46-4.17-3.77-7.48-7.94-7.94V1h-2v2.06C6.83 3.52 3.52 6.83 3.06 11H1v2h2.06c.46 4.17 3.77 7.48 7.94 7.94V23h2v-2.06c4.17-.46 7.48-3.77 7.94-7.94H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z"
						fill="currentColor"
					/>
				</svg>
			</el-icon>
		</button>
		<div v-show="open" class="panel">
			<div class="panel-head">排版</div>
			<div class="row">
				<span class="label">字号</span>
				<el-input-number :model-value="style_store.font_size" :min="10" :max="25" size="small" @change="on_font_size" />
			</div>
			<div class="row">
				<span class="label">行高</span>
				<el-input-number
					:model-value="style_store.line_height"
					:min="10"
					:max="25"
					size="small"
					@change="on_line_height"
				/>
			</div>
			<div class="row">
				<span class="label">字体</span>
				<el-select :model-value="style_store.font_family" size="small" @change="on_font_family">
					<el-option v-for="f in fonts" :key="f.value" :label="f.label" :value="f.value" />
				</el-select>
			</div>
			<div class="row">
				<span class="label">模式</span>
				<el-select :model-value="style_store.reading_mode" size="small" @change="(v: ReadingMode) => style_store.set_reading_mode(v)">
					<el-option label="分页" value="paged" />
					<el-option label="滚动" value="scroll" />
				</el-select>
			</div>
			<div class="row">
				<span class="label">纸张</span>
				<el-select :model-value="style_store.paper" size="small" @change="on_paper">
					<el-option v-for="p in PAPER_OPTIONS" :key="p.value" :label="p.label" :value="p.value" />
				</el-select>
			</div>
			<div class="row slider-row">
				<span class="label">宽度</span>
				<el-slider :model-value="style_store.reading_width" :min="520" :max="1200" :step="20" @change="(v: number) => style_store.set_reading_width(v)" />
			</div>
			<div class="row slider-row">
				<span class="label">边距</span>
				<el-slider :model-value="style_store.page_margin" :min="8" :max="96" :step="4" @change="(v: number) => style_store.set_page_margin(v)" />
			</div>
		</div>
	</div>
</template>

<style scoped lang="scss">
.reading-settings {
	position: absolute;
	right: 18px;
	bottom: 18px;
	z-index: 30;
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	gap: 8px;
}

.fab {
	width: 38px;
	height: 38px;
	border-radius: 50%;
	border: 1px solid var(--border-color);
	background: var(--surface-raised);
	color: var(--text-color1);
	display: inline-flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
	box-shadow: var(--shadow-md);
	transition:
		color 0.18s var(--ease),
		transform 0.18s var(--ease);

	&:hover {
		color: var(--text-color);
		transform: translateY(-1px);
	}
}

.panel {
	width: 240px;
	padding: 12px 14px;
	border-radius: var(--radius-lg);
	border: 1px solid var(--border-color);
	background: var(--surface-raised);
	box-shadow: var(--shadow-md);
	animation: fade-rise 0.18s var(--ease);

	.panel-head {
		font-size: 13px;
		font-weight: 500;
		color: var(--text-color);
		margin-bottom: 8px;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 8px 0;

		.label {
			flex-shrink: 0;
			width: 34px;
			font-size: 12px;
			color: var(--text-color1);
		}

		:deep(.el-input-number),
		:deep(.el-select) {
			flex: 1;
			width: 100%;
		}
	}

	.slider-row {
		:deep(.el-slider) {
			flex: 1;
		}
	}
}
</style>
