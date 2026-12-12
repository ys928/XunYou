<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import * as dialog from '@tauri-apps/plugin-dialog';
import { useNovelStore } from '../../store/novel';
import { useLibraryStore } from '../../store/library';
import { Novel, Highlight, LibraryRecord } from '../../api/novel';
import {
	exportHighlightsJson,
	exportHighlightsMarkdown,
	exportHighlightsTxt,
	type ExportBookMeta,
} from '../../reader/highlights';
import {
	ElScrollbar,
	ElPopover,
	ElMessage,
	ElInput,
	ElDialog,
	ElButton,
	ElDropdown,
	ElDropdownMenu,
	ElDropdownItem,
} from 'element-plus';

const novel_store = useNovelStore();
const library_store = useLibraryStore();

const scope = ref<'book' | 'all'>(novel_store.isopen ? 'book' : 'all');

type AllItem = {
	book_id: string;
	book_name: string;
	path: string;
	path_missing: boolean;
	format: string;
	hl: Highlight;
};

const all_items = ref<AllItem[]>([]);
const records_cache = ref<LibraryRecord[]>([]);

async function refresh_all() {
	try {
		records_cache.value = await Novel.check_missing();
	} catch {
		records_cache.value = [];
		all_items.value = [];
		return;
	}
	const out: AllItem[] = [];
	for (const rec of records_cache.value) {
		for (const hl of rec.highlights ?? []) {
			out.push({
				book_id: rec.book_id,
				book_name: rec.name,
				path: rec.path,
				path_missing: !!rec.path_missing,
				format: rec.format,
				hl,
			});
		}
	}
	all_items.value = out;
}

const book_items = computed(() =>
	novel_store.highlight.map((hl) => ({
		book_id: novel_store.book_id,
		book_name: novel_store.name,
		path: novel_store.path,
		path_missing: false,
		format: novel_store.format,
		hl,
	})),
);

const items = computed(() => (scope.value === 'book' && novel_store.isopen ? book_items.value : all_items.value));

watch(
	[scope, () => novel_store.highlight, () => novel_store.isopen, () => library_store.version],
	() => {
		if (scope.value === 'all' || !novel_store.isopen) void refresh_all();
	},
	{ immediate: true },
);

watch(
	() => novel_store.isopen,
	(open) => {
		scope.value = open ? 'book' : 'all';
	},
);

const is_show_menu = ref(false);
const dev_menu = ref();
const menu_item = ref<AllItem | null>(null);

function on_item_menu(item: AllItem, e: MouseEvent) {
	menu_item.value = item;
	dev_menu.value.style.left = e.pageX + 'px';
	dev_menu.value.style.top = e.pageY + 'px';
	is_show_menu.value = true;
}

function on_document_click(e: MouseEvent) {
	if (dev_menu.value && !dev_menu.value.contains(e.target as Node)) {
		is_show_menu.value = false;
	}
}

onMounted(() => document.addEventListener('click', on_document_click));
onUnmounted(() => document.removeEventListener('click', on_document_click));

const pending_jump = ref<AllItem | null>(null);

async function jump(item: AllItem) {
	is_show_menu.value = false;
	if (novel_store.isopen && novel_store.book_id === item.book_id) {
		const idx = novel_store.highlight.findIndex((h) => h.id === item.hl.id);
		if (idx >= 0) await novel_store.jump_to_highlight(idx);
		return;
	}
	if (item.path_missing) {
		ElMessage.warning('该书籍文件已丢失，请在书架 / 历史中重新定位后再跳转');
		return;
	}
	pending_jump.value = item;
	await novel_store.open(item.path);
}

watch(
	() => novel_store.isopen,
	async (open) => {
		if (!open) return;
		const p = pending_jump.value;
		if (!p) return;
		pending_jump.value = null;
		if (novel_store.book_id !== p.book_id) return;
		await nextTick();
		const idx = novel_store.highlight.findIndex((h) => h.id === p.hl.id);
		if (idx >= 0) await novel_store.jump_to_highlight(idx);
	},
);

const edit_dialog = reactive({
	visible: false,
	book_id: '',
	id: '',
	label: '',
});

function open_edit() {
	const it = menu_item.value;
	if (!it) return;
	is_show_menu.value = false;
	edit_dialog.book_id = it.book_id;
	edit_dialog.id = it.hl.id;
	edit_dialog.label = it.hl.label || '';
	edit_dialog.visible = true;
}

async function save_edit() {
	const ok = await Novel.edit_highlight(edit_dialog.book_id, edit_dialog.id, edit_dialog.label);
	if (!ok) {
		ElMessage.error('标注不存在或已被删除');
	} else {
		const in_store = novel_store.highlight.find((h) => h.id === edit_dialog.id);
		if (in_store) in_store.label = edit_dialog.label;
		const in_all = all_items.value.find((x) => x.hl.id === edit_dialog.id);
		if (in_all) in_all.hl.label = edit_dialog.label;
		ElMessage.success('备注已更新');
	}
	edit_dialog.visible = false;
}

async function del_mark() {
	const it = menu_item.value;
	if (!it) return;
	is_show_menu.value = false;
	if (novel_store.isopen && novel_store.book_id === it.book_id) {
		const idx = novel_store.highlight.findIndex((h) => h.id === it.hl.id);
		if (idx >= 0) {
			await novel_store.del_highlight(idx);
			return;
		}
	}
	await invoke('cfg_nov_del_highlight', { bookId: it.book_id, id: it.hl.id });
	await refresh_all();
}

function chapter_title_for(rec: LibraryRecord, chapter: number): string {
	if (rec.format === 'epub') return `第 ${chapter + 1} 节`;
	return `第 ${chapter + 1} 章`;
}

function books_for_export() {
	if (scope.value === 'book' && novel_store.isopen) {
		const meta: ExportBookMeta = {
			book_id: novel_store.book_id,
			name: novel_store.name,
			path: novel_store.path,
			format: novel_store.format,
		};
		const chapterTitle = (ch: number) =>
			novel_store.cata.find((c) => c.idx === ch)?.title ||
			(novel_store.format === 'epub' ? `第 ${ch + 1} 节` : `第 ${ch + 1} 章`);
		return [{ meta, highlights: [...novel_store.highlight], chapterTitle }];
	}
	return records_cache.value.map((rec) => ({
		meta: {
			book_id: rec.book_id,
			name: rec.name,
			path: rec.path,
			format: rec.format,
		} as ExportBookMeta,
		highlights: [...(rec.highlights ?? [])],
		chapterTitle: (ch: number) => chapter_title_for(rec, ch),
	}));
}

const export_ext: Record<string, string> = { json: 'json', md: 'md', txt: 'txt' };

async function export_as(fmt: 'json' | 'md' | 'txt') {
	const books = books_for_export();
	const total = books.reduce((n, b) => n + b.highlights.length, 0);
	if (total === 0) {
		ElMessage.info('没有可导出的标注');
		return;
	}
	const defaultName =
		scope.value === 'book' && novel_store.isopen
			? `${novel_store.name}-annotations.${export_ext[fmt]}`
			: `xunyou-annotations.${export_ext[fmt]}`;
	const path = await dialog.save({
		defaultPath: defaultName,
		filters: [{ name: '标注导出', extensions: [export_ext[fmt]] }],
	});
	if (!path) return;
	const body =
		fmt === 'json'
			? exportHighlightsJson(books)
			: fmt === 'md'
				? exportHighlightsMarkdown(books)
				: exportHighlightsTxt(books);
	try {
		await writeTextFile(path, body);
		ElMessage.success('标注已导出');
	} catch (e) {
		await dialog.message(String(e), { title: '导出失败', kind: 'error' });
	}
}
</script>

<template>
	<div class="Highlight panel-shell">
		<div class="panel-title">
			<span>标注</span>
			<div class="scope-tabs">
				<button
					:class="{ on: scope === 'book' && novel_store.isopen }"
					:disabled="!novel_store.isopen"
					@click="scope = 'book'"
				>
					本书
				</button>
				<button :class="{ on: scope === 'all' }" @click="scope = 'all'">全部</button>
			</div>
			<el-dropdown trigger="click" @command="export_as">
				<button class="export-btn" type="button">导出</button>
				<template #dropdown>
					<el-dropdown-menu>
						<el-dropdown-item command="json">JSON</el-dropdown-item>
						<el-dropdown-item command="md">Markdown</el-dropdown-item>
						<el-dropdown-item command="txt">纯文本</el-dropdown-item>
					</el-dropdown-menu>
				</template>
			</el-dropdown>
		</div>
		<div class="panel-list content">
			<el-scrollbar>
				<template v-if="items.length">
					<el-popover
						v-for="item in items"
						:key="item.book_id + item.hl.id"
						placement="right"
						title="备注"
						:width="220"
						trigger="hover"
						:content="item.hl.label || '无备注'"
					>
						<template #reference>
							<div class="mark_item" @dblclick="jump(item)" @contextmenu.prevent="on_item_menu(item, $event)">
								<div class="label">{{ item.hl.content }}</div>
								<div v-if="scope === 'all'" class="book-name">{{ item.book_name }}</div>
								<div class="bottom">
									<span>第 {{ item.hl.chapter + 1 }} {{ item.format === 'epub' ? '节' : '章' }}</span>
									<span>{{ item.hl.datetime }}</span>
								</div>
							</div>
						</template>
					</el-popover>
				</template>
				<div v-else class="panel-empty">
					{{ scope === 'book' ? '暂无标注\n选中正文后会显示「添加高亮」' : '全部书籍暂无标注' }}
				</div>
			</el-scrollbar>
		</div>
		<div class="ctx-menu" ref="dev_menu" v-show="is_show_menu">
			<div class="item" @click="menu_item && jump(menu_item)">跳转到此</div>
			<div class="item" @click="open_edit">编辑备注</div>
			<div class="item" @click="del_mark">删除标注</div>
		</div>
		<el-dialog v-model="edit_dialog.visible" width="420" class="bookmark-dialog">
			<template #header>
				<div>编辑备注</div>
			</template>
			<el-input v-model="edit_dialog.label" placeholder="标注备注" maxlength="200" @keyup.enter="save_edit" />
			<template #footer>
				<div class="dialog-footer">
					<el-button @click="edit_dialog.visible = false">取消</el-button>
					<el-button type="primary" @click="save_edit">保存</el-button>
				</div>
			</template>
		</el-dialog>
	</div>
</template>

<style scoped lang="scss">
.Highlight {
	.panel-title {
		gap: 8px;
		flex-wrap: wrap;

		&::after {
			display: none;
		}
	}

	.scope-tabs {
		margin-left: auto;
		display: flex;
		border: 1px solid var(--border-color);
		border-radius: var(--radius-sm);
		overflow: hidden;

		button {
			padding: 2px 10px;
			border: none;
			background: var(--surface-raised);
			color: var(--text-color1);
			font-size: 11px;
			cursor: pointer;

			&:disabled {
				opacity: 0.4;
			}

			&.on {
				background: var(--active-color);
				color: var(--accent-strong);
			}
		}
	}

	.export-btn {
		padding: 2px 10px;
		border: 1px solid var(--border-color);
		border-radius: var(--radius-sm);
		background: var(--surface-raised);
		color: var(--text-color1);
		font-size: 11px;
		cursor: pointer;

		&:hover {
			background: var(--hover-color);
		}
	}

	.mark_item {
		margin: 4px 4px 8px;
		padding: 10px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-color);
		background: var(--surface-raised);
		cursor: pointer;
		color: var(--text-color1);

		.label {
			overflow: hidden;
			display: -webkit-box;
			-webkit-line-clamp: 3;
			-webkit-box-orient: vertical;
			font-size: 13px;
			color: var(--text-color);
			margin-bottom: 6px;
		}

		.book-name {
			font-size: 11px;
			color: var(--accent-strong);
			margin-bottom: 4px;
		}

		.bottom {
			display: flex;
			justify-content: space-between;
			font-size: 11px;
			opacity: 0.8;
		}
	}
}
</style>
