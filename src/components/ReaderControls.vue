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

// P1-5：进度条拖动 —— 按下即进入拖动态，移动实时预览目标章节，
// 松手统一走 novel_store.jump_to_pct 落地（与点击跳转同一出口）
const dragging = ref(false);
// 拖动中的临时位置（%）；非拖动态跟随真实进度
const drag_pct = ref(0);

const shown_pct = computed(() => (dragging.value ? drag_pct.value : progress.value));

// 拖动预览：目标章节名 + 百分比
const drag_preview = computed(() => {
	if (!dragging.value) return '';
	const label = novel_store.chapter_label_at_pct(drag_pct.value);
	return label ? `${label} · ${drag_pct.value}%` : `${drag_pct.value}%`;
});

function pct_from_event(e: PointerEvent | MouseEvent): number {
	const rect = bar_el.value.getBoundingClientRect();
	if (rect.width <= 0) return 0;
	const ratio = (e.clientX - rect.left) / rect.width;
	return Math.round(Math.max(0, Math.min(1, ratio)) * 100);
}

function on_bar_pointer_down(e: PointerEvent) {
	if (!novel_store.isopen) return;
	dragging.value = true;
	drag_pct.value = pct_from_event(e);
	// 捕获指针：移出进度条仍持续跟踪，松手在条外也能落地
	bar_el.value.setPointerCapture(e.pointerId);
}

function on_bar_pointer_move(e: PointerEvent) {
	if (!dragging.value) return;
	drag_pct.value = pct_from_event(e);
}

function on_bar_pointer_up(e: PointerEvent) {
	if (!dragging.value) return;
	const pct = pct_from_event(e);
	dragging.value = false;
	bar_el.value.releasePointerCapture(e.pointerId);
	void novel_store.jump_to_pct(pct);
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
					:title="`全书进度 ${progress}% · 拖动或点击跳转`"
					:class="{ dragging }"
					@pointerdown="on_bar_pointer_down"
					@pointermove="on_bar_pointer_move"
					@pointerup="on_bar_pointer_up"
					@pointercancel="on_bar_pointer_up"
				>
					<div class="track">
						<div class="fill" :style="{ width: shown_pct + '%' }" />
					</div>
					<!-- P1-5：拖动时的目标位置预览（章名 + 百分比） -->
					<div v-if="dragging" class="drag-preview">{{ drag_preview }}</div>
				</div>
				<span class="pct">{{ shown_pct }}%</span>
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
		transition:
			background-color 0.15s var(--ease),
			color 0.15s var(--ease);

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
		position: relative;
		touch-action: none;

		&.dragging {
			cursor: grabbing;
		}

		.track {
			width: 100%;
			height: 3px;
			border-radius: 999px;
			background: var(--track-color);
			overflow: hidden;
			transition: height 0.15s var(--ease);
		}

		&:hover .track,
		&.dragging .track {
			height: 5px;
		}

		.fill {
			height: 100%;
			border-radius: inherit;
			background: var(--accent);
			transition: width 0.25s var(--ease);
			pointer-events: none;
		}

		&.dragging .fill {
			// 拖动时填充条跟手，不要过渡动画
			transition: none;
		}

		// P1-5：拖动预览气泡（章名 + 百分比）
		.drag-preview {
			position: absolute;
			bottom: 16px;
			left: 50%;
			transform: translateX(-50%);
			max-width: 260px;
			padding: 3px 10px;
			border-radius: var(--radius-sm);
			background: var(--surface-raised, var(--base-bgc1));
			border: 1px solid var(--border-color);
			box-shadow: var(--shadow-sm);
			font-size: 11px;
			color: var(--text-color);
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
			pointer-events: none;
			z-index: 5;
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
