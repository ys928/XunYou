<script setup lang="ts">
import { computed, Ref, ref } from 'vue';
import { useCursorStore } from '../store/cursor';
import { useNovelStore } from '../store/novel';
import { ElIcon } from 'element-plus';
import { ArrowLeft, ArrowRight } from '@element-plus/icons-vue';

const cursor_store = useCursorStore();
const novel_store = useNovelStore();

const bar_el = ref() as Ref<HTMLElement>;

// 章节标题：TXT 用 show_chapter，EPUB 用目录中当前 spine 的标题
const chapter_label = computed(() => {
	if (!novel_store.isopen) return '';
	if (novel_store.format === 'epub') {
		return novel_store.cata.find((c) => c.idx === novel_store.cur_ch_idx)?.title || '未命名章节';
	}
	return novel_store.show_chapter.title || '未命名章节';
});

// P0-6：全书进度统一从 novel store 取（与书架 / 历史列表同源）
const progress = computed(() => novel_store.progress_pct);

const can_prev = computed(() => {
	if (!novel_store.isopen) return false;
	return novel_store.cur_ch_idx > 0;
});

const total_chapters = computed(() => {
	if (!novel_store.isopen) return 0;
	return novel_store.format === 'epub' ? novel_store.spine_count : novel_store.chapter_line_counts.length;
});

const can_next = computed(() => {
	if (!novel_store.isopen) return false;
	return novel_store.cur_ch_idx < total_chapters.value - 1;
});

// P0 最小集：进度条点击跳转（拖动预览放 P1）
function on_bar_click(e: MouseEvent) {
	if (!novel_store.isopen) return;
	const rect = bar_el.value.getBoundingClientRect();
	if (rect.width <= 0) return;
	const ratio = (e.clientX - rect.left) / rect.width;
	void novel_store.jump_to_pct(ratio * 100);
}
</script>

<template>
	<div @mouseenter="cursor_store.set_style('default')" class="ReaderControls">
		<template v-if="novel_store.isopen">
			<div class="side">
				<button class="ch-btn" :disabled="!can_prev" title="上一章" @click="novel_store.prev_chapter()">
					<el-icon size="13"><ArrowLeft /></el-icon>
					<span>上一章</span>
				</button>
			</div>
			<div class="center">
				<span class="chapter" :title="chapter_label">{{ chapter_label }}</span>
				<div
					class="progress"
					ref="bar_el"
					:title="`全书进度 ${progress}% · 点击跳转`"
					@click="on_bar_click"
				>
					<div class="track">
						<div class="fill" :style="{ width: progress + '%' }" />
					</div>
				</div>
				<span class="pct">{{ progress }}%</span>
			</div>
			<div class="side right">
				<button class="ch-btn" :disabled="!can_next" title="下一章" @click="novel_store.next_chapter()">
					<span>下一章</span>
					<el-icon size="13"><ArrowRight /></el-icon>
				</button>
			</div>
		</template>
		<template v-else>
			<span class="muted">准备就绪 · Ctrl+O 打开小说</span>
		</template>
	</div>
</template>

<style scoped lang="scss">
.ReaderControls {
	height: var(--statusbar-h);
	min-height: var(--statusbar-h);
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 0 10px;
	font-size: 11px;
	background: var(--base-bgc);
	border-top: 1px solid var(--border-color);
	color: var(--text-color1);

	.side {
		flex-shrink: 0;

		&.right {
			margin-left: auto;
		}
	}

	.ch-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 2px 8px;
		border: none;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-color1);
		font-size: 11px;
		cursor: pointer;
		transition: background-color 0.15s var(--ease), color 0.15s var(--ease);

		&:hover:not(:disabled) {
			background: var(--hover-color);
			color: var(--text-color);
		}

		&:disabled {
			opacity: 0.35;
			cursor: default;
		}
	}

	.center {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.chapter {
		flex-shrink: 0;
		max-width: 40%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-color1);
	}

	.progress {
		flex: 1;
		min-width: 80px;
		height: 12px;
		display: flex;
		align-items: center;
		cursor: pointer;

		.track {
			width: 100%;
			height: 3px;
			border-radius: 999px;
			background: var(--track-color);
			overflow: hidden;
		}

		.fill {
			height: 100%;
			border-radius: inherit;
			background: var(--accent);
			transition: width 0.25s var(--ease);
			pointer-events: none;
		}
	}

	.pct {
		flex-shrink: 0;
		width: 32px;
		text-align: right;
		font-variant-numeric: tabular-nums;
		color: var(--text-color);
	}

	.muted {
		flex: 1;
		text-align: center;
		color: var(--text-color1);
	}
}
</style>
