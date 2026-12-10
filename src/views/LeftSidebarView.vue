<script setup lang="ts">
import { Ref, onMounted, onUnmounted, ref, watch } from 'vue';
import HistoryPanel from '../components/LeftSidebar/HistoryPanel.vue';
import DiscoverPanel from '../components/LeftSidebar/DiscoverPanel.vue';
import AppSettingsPanel from '../components/LeftSidebar/AppSettingsPanel.vue';
import Catalogue from '../components/LeftSidebar/Catalogue.vue';
import Bookmark from '../components/LeftSidebar/Bookmark.vue';
import FindPanel from '../components/LeftSidebar/FindPanel.vue';
import { useCursorStore } from '../store/cursor';
import { useLayoutStore, NavTab } from '../store/layout';
import { useNovelStore } from '../store/novel';
import { ElIcon } from 'element-plus';
import {
    Reading,
    Compass,
    Clock,
    CollectionTag,
    Tickets,
    Search,
    Setting,
    Fold,
    Expand,
} from '@element-plus/icons-vue';

const cursor_store = useCursorStore();
const layout_store = useLayoutStore();
const novel_store = useNovelStore();

const div_divid_line = ref();
const div_content = ref() as Ref<HTMLElement>;

// P0-3：左侧统一导航 —— 一级 NavRail（可折叠）+ 二级内容区（可独立关闭、可拖宽）
// 旧「历史 / 目录 / 书签 / 搜索 / 工具箱」图标栏按新信息架构重组：
// - 书架 / 历史 共用 LibraryRecord 数据源（HistoryPanel variant）
// - 目录 / 搜索 为阅读态附加面板，仅在打开书后出现在 Rail
// - 工具箱并入「设置」二级面板（AppSettingsPanel）

let drag_posX = 0;
let drag_startW = 0;
let drag_active = false;

function on_document_mousedown(e: MouseEvent) {
	if (e.target === div_divid_line.value) {
		drag_active = true;
		div_divid_line.value.style.opacity = '1';
		cursor_store.set_change(false);
		drag_posX = e.pageX;
		drag_startW = layout_store.secondaryWidth;
	}
}

function on_document_mouseup(_e: MouseEvent) {
	drag_active = false;
	cursor_store.set_change(true);
	if (div_divid_line.value) {
		div_divid_line.value.style.opacity = '0';
	}
}

function on_document_mousemove(e: MouseEvent) {
	if (drag_active) {
		const diffX = e.pageX - drag_posX;
		const w = Math.min(420, Math.max(180, drag_startW + diffX));
		layout_store.secondaryWidth = w;
	}
}

onMounted(() => {
	document.addEventListener('mousedown', on_document_mousedown);
	document.addEventListener('mouseup', on_document_mouseup);
	document.addEventListener('mousemove', on_document_mousemove);
	document.addEventListener('keydown', on_document_keydown);
	div_divid_line.value.addEventListener('mouseenter', () => {
		if (cursor_store.need_change) {
			cursor_store.set_style('ew-resize');
			div_divid_line.value.style.opacity = '1';
		}
	});
	div_divid_line.value.addEventListener('mouseleave', () => {
		if (cursor_store.need_change) {
			div_divid_line.value.style.opacity = '0';
		}
	});
});

onUnmounted(() => {
	document.removeEventListener('mousedown', on_document_mousedown);
	document.removeEventListener('mouseup', on_document_mouseup);
	document.removeEventListener('mousemove', on_document_mousemove);
	document.removeEventListener('keydown', on_document_keydown);
});

// Ctrl+F 打开正文搜索面板；Ctrl+J 打开/关闭目录面板；输入状态下不劫持
function on_document_keydown(e: KeyboardEvent) {
	if (isTypingTarget(e.target)) return;
	if ((e.key === 'f' || e.key === 'F') && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
		e.preventDefault();
		layout_store.open_secondary('find');
		return;
	}
	// P1-2：Ctrl+J 目录开关（与 Rail 点击行为一致：已开目录再按收起）
	if ((e.key === 'j' || e.key === 'J') && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
		e.preventDefault();
		if (layout_store.navTab === 'toc' && layout_store.secondaryOpen) {
			layout_store.close_secondary();
		} else {
			layout_store.open_secondary('toc');
		}
	}
}

function isTypingTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return !!target.closest('input, textarea, .el-dialog, .el-message-box, [contenteditable="true"]');
}

function left_panel_mo() {
	if (cursor_store.need_change) {
		cursor_store.set_style('default');
	}
}

// Rail 点击：同 tab 再点收起二级面板，否则切换并展开
function on_rail_click(tab: NavTab) {
	if (layout_store.navTab === tab && layout_store.secondaryOpen) {
		layout_store.close_secondary();
	} else {
		layout_store.open_secondary(tab);
	}
}

function is_active(tab: NavTab) {
	return layout_store.secondaryOpen && layout_store.navTab === tab;
}

// 打开书 → 左二级默认「目录」；关闭书 → 从阅读态面板回落到书架
watch(
	() => novel_store.isopen,
	(open) => {
		if (open) {
			layout_store.open_secondary('toc');
		} else if (layout_store.navTab === 'toc' || layout_store.navTab === 'find') {
			layout_store.set_nav_tab('library');
		}
	},
);
</script>

<template>
	<div class="LeftSidbarView" @mouseover="left_panel_mo">
		<nav class="NavRail" :class="{ collapsed: layout_store.navCollapsed }">
			<div class="group">
				<button class="item" :class="{ active: is_active('library') }" title="书架" @click="on_rail_click('library')">
					<el-icon size="18"><Reading /></el-icon>
					<span class="label">书架</span>
				</button>
				<button class="item" :class="{ active: is_active('discover') }" title="发现" @click="on_rail_click('discover')">
					<el-icon size="18"><Compass /></el-icon>
					<span class="label">发现</span>
				</button>
				<button class="item" :class="{ active: is_active('history') }" title="历史" @click="on_rail_click('history')">
					<el-icon size="18"><Clock /></el-icon>
					<span class="label">历史</span>
				</button>
				<button class="item" :class="{ active: is_active('bookmark') }" title="书签" @click="on_rail_click('bookmark')">
					<el-icon size="18"><CollectionTag /></el-icon>
					<span class="label">书签</span>
				</button>
				<template v-if="novel_store.isopen">
					<button class="item" :class="{ active: is_active('toc') }" title="目录" @click="on_rail_click('toc')">
						<el-icon size="18"><Tickets /></el-icon>
						<span class="label">目录</span>
					</button>
					<button class="item" :class="{ active: is_active('find') }" title="正文搜索（Ctrl+F）" @click="on_rail_click('find')">
						<el-icon size="18"><Search /></el-icon>
						<span class="label">搜索</span>
					</button>
				</template>
			</div>
			<div class="group bottom">
				<button class="item" :class="{ active: is_active('settings') }" title="设置" @click="on_rail_click('settings')">
					<el-icon size="18"><Setting /></el-icon>
					<span class="label">设置</span>
				</button>
				<button
					class="item collapse"
					:title="layout_store.navCollapsed ? '展开导航' : '折叠导航'"
					@click="layout_store.toggle_nav_collapsed()"
				>
					<el-icon size="18"><Expand v-if="layout_store.navCollapsed" /><Fold v-else /></el-icon>
					<span v-if="!layout_store.navCollapsed" class="label">折叠</span>
				</button>
			</div>
		</nav>
		<div
			class="SecondaryPane"
			v-show="layout_store.secondaryOpen"
			ref="div_content"
			:style="{ width: layout_store.secondaryWidth + 'px' }"
		>
			<HistoryPanel v-if="layout_store.navTab === 'library'" variant="shelf" />
			<DiscoverPanel v-else-if="layout_store.navTab === 'discover'" />
			<HistoryPanel v-else-if="layout_store.navTab === 'history'" variant="history" />
			<Bookmark v-else-if="layout_store.navTab === 'bookmark'" />
			<AppSettingsPanel v-else-if="layout_store.navTab === 'settings'" />
			<Catalogue v-else-if="layout_store.navTab === 'toc'" />
			<FindPanel v-else-if="layout_store.navTab === 'find'" />
		</div>
		<div v-show="layout_store.secondaryOpen" class="divid_line" ref="div_divid_line" />
	</div>
</template>

<style scoped lang="scss">
.LeftSidbarView {
	display: flex;
	position: relative;
	z-index: 2;
	border-right: 1px solid var(--border-color);
	background: var(--surface);

	.NavRail {
		width: 104px;
		padding: 10px 8px;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 8px;
		background: var(--base-bgc);
		border-right: 1px solid var(--border-subtle);
		transition: width 0.18s var(--ease);
		overflow: hidden;

		&.collapsed {
			width: var(--toolbar-w);

			.item {
				justify-content: center;

				.label {
					display: none;
				}
			}
		}

		.group {
			display: flex;
			flex-direction: column;
			gap: 4px;
		}

		.item {
			height: 34px;
			padding: 0 10px;
			border: none;
			border-radius: var(--radius-sm);
			background: transparent;
			color: var(--text-color1);
			font-size: 13px;
			display: inline-flex;
			align-items: center;
			gap: 8px;
			white-space: nowrap;
			cursor: pointer;
			transition:
				background-color 0.18s var(--ease),
				color 0.18s var(--ease);

			.label {
				overflow: hidden;
				text-overflow: ellipsis;
			}

			&:hover {
				background: var(--hover-color);
				color: var(--text-color);
			}

			&.active {
				background: var(--active-color);
				color: var(--accent-strong);
				box-shadow: inset 2px 0 0 var(--accent);
			}

			&.collapse {
				color: var(--text-color1);
				opacity: 0.85;
			}
		}
	}

	.SecondaryPane {
		height: 100%;
		min-width: 180px;
		max-width: 420px;
		flex-shrink: 0;
		animation: panel-enter 0.2s var(--ease);
		box-shadow: var(--shadow-sm);
	}

	.divid_line {
		width: 3px;
		margin-left: -1.5px;
		background: var(--accent);
		opacity: 0;
		transition: opacity 0.15s var(--ease);
		cursor: ew-resize;
	}
}
</style>
