<script setup lang="ts">
import View from '../components/Center/View.vue';
import EpubView from '../components/Center/EpubView.vue';
import TxtScrollView from '../components/Center/TxtScrollView.vue';
import ShowInfo from '../components/Center/ShowInfo.vue';
import { computed, ref, onMounted, onUnmounted } from 'vue';
import { event } from '@tauri-apps/api';
import { useShowStore } from '../store/show';
import { useStyleStore } from '../store/style';
import { useCursorStore } from '../store/cursor';
import { useNovelStore } from '../store/novel';
import { Novel } from '../api/novel';
import { ElMessage, ElMessageBox } from 'element-plus';
import * as dialog from '@tauri-apps/plugin-dialog';
import * as fs from '@tauri-apps/plugin-fs';

const show_store = useShowStore();
const cursor_store = useCursorStore();
const novel_store = useNovelStore();
const style_store = useStyleStore();
const div_center_panel = ref();

let unlisten_drag_drop: (() => void) | null = null;

// M3：阅读器按「格式 × 阅读模式」选择
// - txt + 分页 → 3D 翻页（View）；txt + 滚动 → TxtScrollView
// - epub + 滚动 → EpubView（EPUB 主路径）；epub + 分页 → 章内切片 + 3D 外壳（View）
const reader_kind = computed(() => {
	const mode = style_store.reading_mode;
	if (novel_store.format === 'epub') {
		return mode === 'scroll' ? 'epub-scroll' : 'epub-paged';
	}
	return mode === 'scroll' ? 'txt-scroll' : 'txt-paged';
});

// 文件级快捷键（Ctrl+O / Ctrl+X）与拖拽打开对所有阅读格式通用，
// 放在 CenterView 以免阅读组件按格式切换时丢失监听
async function on_document_keydown(e: KeyboardEvent) {
	if (isTypingTarget(e.target)) return;
	if (e.key === 'Escape' && show_store.immersive) {
		show_store.set_immersive(false);
		return;
	}
	if (e.ctrlKey && e.key === 'o') {
		const selected = await dialog.open({
			multiple: true,
			filters: [
				{
					name: '电子书',
					extensions: ['txt', 'epub'],
				},
			],
		});
		if (selected === null) return;
		const paths = Array.isArray(selected) ? selected : [selected];
		if (paths.length === 0) return;
		// M6：多选一次打开 —— 全部加入书库，打开第一个文件
		if (paths.length > 1) {
			await Novel.batch_add(paths);
			ElMessage.success(`已加入 ${paths.length} 本书籍`);
		}
		await fun_open_book(paths[0]);
		return;
	}

	if (e.ctrlKey && e.key === 'x') {
		e.preventDefault();
		const ret = await ElMessageBox.confirm('确定要关闭当前小说？', '注意', {
			confirmButtonText: '关闭',
			cancelButtonText: '取消',
			type: 'warning',
		});
		if (ret == 'confirm') {
			await novel_store.close();
			show_store.set_prompt(true);
			ElMessage.success('关闭成功');
		}
	}
}

async function fun_open_book(path: string) {
	const b = await fs.exists(path);
	if (!b) {
		await dialog.message('文件不存在！', { title: '打开失败', kind: 'warning' });
		return;
	}
	const lower = path.toLowerCase();
	if (lower.endsWith('.txt') || lower.endsWith('.epub')) {
		await novel_store.open(path);
	} else {
		await dialog.message('不支持该类型文件！', { title: '打开失败', kind: 'warning' });
	}
}

function isTypingTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return !!target.closest('input, textarea, .el-dialog, .el-message-box, [contenteditable="true"]');
}

// M5 沉浸式：单击阅读区切换顶栏 / 侧栏 / 状态栏；Esc 退出
// 忽略交互元素（翻页热区 / 右键菜单 / 输入控件）与文本选择时的点击
function on_center_click(e: MouseEvent) {
	const target = e.target instanceof HTMLElement ? e.target : null;
	if (!target) return;
	if (target.closest('.turn-zone, .ctx-menu, .el-dialog, .el-message-box, button, a, input, textarea')) {
		return;
	}
	if (window.getSelection()?.toString()) return;
	show_store.toggle_immersive();
}

onMounted(async () => {
	div_center_panel.value.addEventListener('mouseenter', () => {
		if (cursor_store.need_change) {
			cursor_store.set_style('text');
		}
	});

	document.addEventListener('keydown', on_document_keydown);
	event
		.listen<Array<string>>('tauri://drag-drop', (e) => {
			const paths = (e.payload as any).paths as Array<string>;
			if (!paths || paths.length === 0) return;
			// M6：拖入多个文件 —— 全部加入书库，打开第一个
			if (paths.length > 1) {
				void Novel.batch_add(paths).then(() => {
					ElMessage.success(`已加入 ${paths.length} 本书籍`);
					void fun_open_book(paths[0]);
				});
				return;
			}
			void fun_open_book(paths[0]);
		})
		.then((unlisten) => {
			unlisten_drag_drop = unlisten;
		});
});

onUnmounted(() => {
	document.removeEventListener('keydown', on_document_keydown);
	unlisten_drag_drop?.();
	unlisten_drag_drop = null;
});
</script>

<template>
	<div class="CenterView" ref="div_center_panel" v-loading="show_store.show_loading" @click="on_center_click">
		<div class="reader-stage">
			<!-- P0-5：正文列居中且宽度受控（--reading-w + 页边距），
			     应用背景与阅读纸张背景分区呈现 -->
			<div class="reader-column">
				<TxtScrollView v-if="reader_kind === 'txt-scroll'" />
				<EpubView v-else-if="reader_kind === 'epub-scroll'" />
				<View v-else />
			</div>
		</div>
		<ShowInfo v-show="show_store.show_prompt" />
	</div>
</template>

<style scoped lang="scss">
.CenterView {
	position: relative;
	flex: 1;
	min-width: 0;
	height: 100%;
	background: var(--base-bgc1);

	.reader-stage {
		height: 100%;
		display: flex;
		justify-content: center;
	}

	.reader-column {
		height: 100%;
		width: min(100%, calc(var(--reading-w, 780px) + 2 * var(--reading-pad, 40px)));
		min-width: 0;
		background: var(--page-bg);
		box-shadow: var(--shadow-sm);
	}
}
</style>
