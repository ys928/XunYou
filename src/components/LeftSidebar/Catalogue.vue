<script setup lang="ts">
import { ComputedRef, Ref, computed, nextTick, onMounted, ref, watch } from 'vue';
import { useNovelStore } from '../../store/novel';
import { CataItem } from '../../api/novel';
import { ElInput } from 'element-plus';
import { Aim } from '@element-plus/icons-vue';

// P1-2：目录体验 —— 单击跳转、当前章高亮、「定位当前」、大目录虚拟滚动
// 章节数超过阈值启用虚拟列表（windowing），万章级目录滚动不卡死
const VIRTUAL_THRESHOLD = 500;
// 固定行高：.cata-item 高 34px + 上下 margin 2px*2（见样式）
const ITEM_H = 38;
// 上下多渲染的缓冲行数，避免快速滚动露白
const OVERSCAN = 10;

const search_input = ref('');
const novel_store = useNovelStore();

// 过滤后的目录（computed 依赖 cata 与搜索词，打开书 / 搜索均自动更新）
const show_novel_cata = computed(() => {
	const cata = novel_store.cata;
	const kw = search_input.value.trim();
	if (!kw) return cata;
	return cata.filter((e) => e.title?.includes(kw));
}) as ComputedRef<Array<CataItem>>;

const viewport = ref() as Ref<HTMLElement>;
const viewport_h = ref(400);

function on_viewport_scroll() {
	viewport_h.value = viewport.value?.clientHeight || viewport_h.value;
	viewport_scroll_top.value = viewport.value?.scrollTop || 0;
}

const viewport_scroll_top = ref(0);

const use_virtual = computed(() => show_novel_cata.value.length > VIRTUAL_THRESHOLD);
const total_height = computed(() => show_novel_cata.value.length * ITEM_H);

// 可视窗口内的条目（含缓冲）；非虚拟模式渲染全部
const virtual_start = computed(() => {
	if (!use_virtual.value) return 0;
	return Math.max(0, Math.floor(viewport_scroll_top.value / ITEM_H) - OVERSCAN);
});
const virtual_end = computed(() => {
	const len = show_novel_cata.value.length;
	if (!use_virtual.value) return len;
	return Math.min(len, Math.ceil((viewport_scroll_top.value + viewport_h.value) / ITEM_H) + OVERSCAN);
});
const visible_items = computed(() => {
	if (!use_virtual.value) {
		return show_novel_cata.value.map((item, index) => ({ item, index }));
	}
	const arr: Array<{ item: CataItem; index: number }> = [];
	for (let i = virtual_start.value; i < virtual_end.value; i++) {
		arr.push({ item: show_novel_cata.value[i], index: i });
	}
	return arr;
});

function click_cata_item(item: CataItem) {
	// 用 item.idx（章节 / spine 索引）跳转，目录过滤后的列表位置不等于章节索引
	novel_store.call_jump_fun(item.idx, 0);
}

const is_current = (item: CataItem) => novel_store.cur_ch_idx === item.idx;

// 「定位当前」：把当前章滚到可视区中部。
// 虚拟模式按固定行高换算 scrollTop（scrollToIndex）；非虚拟模式用 scrollIntoView。
function locate_current() {
	const list = show_novel_cata.value;
	if (!list.length) return;
	const idx = list.findIndex((e) => e.idx === novel_store.cur_ch_idx);
	if (idx < 0) return;
	if (use_virtual.value) {
		const el = viewport.value;
		if (!el) return;
		const target = Math.max(0, idx * ITEM_H - (el.clientHeight - ITEM_H) / 2);
		el.scrollTop = target;
		viewport_scroll_top.value = el.scrollTop;
	} else {
		void nextTick().then(() => {
			viewport.value?.querySelector<HTMLElement>('.panel-item.is-active')?.scrollIntoView({ block: 'center' });
		});
	}
}

// 打开书 / 章节变化 / 目录更新后自动跟随当前章（仅在未搜索过滤时）
watch(
	[() => novel_store.cata, () => novel_store.cur_ch_idx],
	() => {
		if (!novel_store.isopen || search_input.value) return;
		locate_current();
	},
);

// 初始挂载后按当前章定位一次（续读场景）
onMounted(() => {
	viewport_h.value = viewport.value?.clientHeight || 400;
	locate_current();
});

function search_fun() {
	// computed 过滤自动生效；输入变化后回到顶部避免停留在超出范围的滚动位置
	viewport_scroll_top.value = 0;
	if (viewport.value) viewport.value.scrollTop = 0;
}
</script>

<template>
	<div class="Catalogue panel-shell">
		<div class="panel-title">
			目录
			<button class="locate-btn" title="定位当前章节" @click="locate_current">
				<el-icon size="13"><Aim /></el-icon>
				<span>定位当前</span>
			</button>
		</div>
		<div class="panel-search">
			<el-input
				v-model="search_input"
				class="panel-search-input"
				placeholder="搜索章节"
				clearable
				@input="search_fun"
			/>
		</div>
		<div class="panel-list cata-list" ref="viewport" @scroll="on_viewport_scroll">
			<!-- 虚拟模式：占位总高 + 绝对定位窗口切片 -->
			<template v-if="use_virtual">
				<div class="cata-spacer" :style="{ height: total_height + 'px' }">
					<div
						class="cata-window"
						:style="{ top: virtual_start * ITEM_H + 'px' }"
					>
						<div
							v-for="{ item } in visible_items"
							:key="item.idx"
							class="panel-item cata-item"
							:class="{ 'is-active': is_current(item) }"
							@click="click_cata_item(item)"
							:title="item.title"
						>
							{{ item.title }}
						</div>
					</div>
				</div>
			</template>
			<!-- 常规模式：直接渲染 -->
			<template v-else>
				<div
					v-for="item in show_novel_cata"
					:key="item.idx"
					class="panel-item cata-item"
					:class="{ 'is-active': is_current(item) }"
					@click="click_cata_item(item)"
					:title="item.title"
				>
					{{ item.title }}
				</div>
			</template>
			<div v-if="show_novel_cata.length === 0" class="panel-empty">
				{{ novel_store.isopen ? '没有匹配的章节' : '打开小说后显示目录' }}
			</div>
		</div>
	</div>
</template>

<style scoped lang="scss">
.Catalogue {
	.locate-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin-left: 8px;
		padding: 2px 8px;
		border: 1px solid var(--border-color);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-color1);
		font-size: 11px;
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

// 虚拟滚动要求固定行高：覆盖 .panel-item 的 min-height，统一 34px + 2px 上下 margin
.cata-list {
	overflow-y: auto;
	overflow-x: hidden;
	position: relative;

	.cata-item {
		height: 34px;
		margin: 2px 0;
		padding: 0 10px;
		display: flex;
		align-items: center;
	}
}

.cata-spacer {
	position: relative;
}

.cata-window {
	position: absolute;
	left: 0;
	right: 0;
}
</style>
