<script setup lang="ts">
/**
 * 统一导入向导：选择文件/文件夹 → 解析 → 多本时确认列表（分页）→ 返回最终路径
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
	register_book_import_runner,
	unregister_book_import_runner,
	type BookImportRunOptions,
	book_display_name,
	book_format,
	is_folder_selection,
} from '../../composables/bookImportFlow';
import { Novel } from '../../api/novel';
import * as dialog from '@tauri-apps/plugin-dialog';
import { ElDialog, ElButton, ElIcon, ElMessage } from 'element-plus';
import { Document, Folder, Delete, ArrowLeft, ArrowRight, FolderOpened } from '@element-plus/icons-vue';

const PAGE_SIZE = 50;

const source_visible = ref(false);
const confirm_visible = ref(false);

const mode = ref<'library' | 'open'>('library');
const source_paths = ref<string[]>([]);
const scanning = ref(false);

type Row = { path: string; name: string; format: 'txt' | 'epub'; in_library: boolean };
const confirm_rows = ref<Row[]>([]);
const confirm_page = ref(1);

let flow_resolve: ((files: string[] | null) => void) | null = null;
let skip_source_step = false;

function finish(result: string[] | null) {
	source_visible.value = false;
	confirm_visible.value = false;
	scanning.value = false;
	source_paths.value = [];
	confirm_rows.value = [];
	confirm_page.value = 1;
	skip_source_step = false;
	const r = flow_resolve;
	flow_resolve = null;
	r?.(result);
}

async function run_flow(options: BookImportRunOptions): Promise<string[] | null> {
	if (flow_resolve) {
		finish(null);
	}
	return new Promise((resolve) => {
		flow_resolve = resolve;
		mode.value = options.mode;
		skip_source_step = !!(options.initialSelections && options.initialSelections.length > 0);
		source_paths.value = options.initialSelections ? [...options.initialSelections] : [];
		confirm_page.value = 1;
		if (skip_source_step) {
			void proceed_from_sources();
		} else {
			source_visible.value = true;
		}
	});
}

onMounted(() => register_book_import_runner(run_flow));
onUnmounted(() => unregister_book_import_runner());

function cancel_all() {
	finish(null);
}

function remove_source_at(i: number) {
	source_paths.value.splice(i, 1);
}

async function add_files() {
	const selected = await dialog.open({
		multiple: true,
		title: '选择电子书文件',
		filters: [{ name: '电子书', extensions: ['txt', 'epub'] }],
	});
	if (selected === null) return;
	const paths = Array.isArray(selected) ? selected : [selected];
	merge_sources(paths);
}

async function add_folders() {
	const selected = await dialog.open({
		multiple: true,
		directory: true,
		title: '选择文件夹（仅扫描直接子级）',
	});
	if (selected === null) return;
	const paths = Array.isArray(selected) ? selected : [selected];
	merge_sources(paths);
}

function merge_sources(paths: string[]) {
	const set = new Set(source_paths.value);
	for (const p of paths) {
		if (!set.has(p)) {
			set.add(p);
			source_paths.value.push(p);
		}
	}
}

async function proceed_from_sources() {
	if (source_paths.value.length === 0) {
		ElMessage.info('请先添加文件或文件夹');
		return;
	}
	scanning.value = true;
	try {
		const files = await Novel.expand_import_paths(source_paths.value);
		if (files.length === 0) {
			await dialog.message('未找到 TXT / EPUB 文件。文件夹仅扫描直接子级。', {
				title: '没有可导入的书籍',
				kind: 'warning',
			});
			if (skip_source_step) finish(null);
			return;
		}
		if (files.length === 1) {
			source_visible.value = false;
			finish(files);
			return;
		}
		const lib = await Novel.check_missing();
		const in_lib = new Set(lib.map((r) => r.path));
		confirm_rows.value = files.map((path) => ({
			path,
			name: book_display_name(path),
			format: book_format(path) ?? 'txt',
			in_library: in_lib.has(path),
		}));
		confirm_page.value = 1;
		confirm_visible.value = true;
		source_visible.value = false;
	} catch (e) {
		await dialog.message(String(e), { title: '扫描失败', kind: 'error' });
		if (skip_source_step) finish(null);
	} finally {
		scanning.value = false;
	}
}

const confirm_total_pages = computed(() =>
	Math.max(1, Math.ceil(confirm_rows.value.length / PAGE_SIZE)),
);

const confirm_page_rows = computed(() => {
	const start = (confirm_page.value - 1) * PAGE_SIZE;
	return confirm_rows.value.slice(start, start + PAGE_SIZE);
});

watch(confirm_total_pages, (n) => {
	if (confirm_page.value > n) confirm_page.value = n;
});

const confirm_selected_count = computed(() => confirm_rows.value.length);

function remove_row(global_index: number) {
	confirm_rows.value.splice(global_index, 1);
	if (confirm_rows.value.length === 0) {
		ElMessage.info('列表已清空');
		cancel_all();
		return;
	}
	if (confirm_page.value > confirm_total_pages.value) {
		confirm_page.value = confirm_total_pages.value;
	}
}

function remove_row_on_page(page_index: number) {
	const global = (confirm_page.value - 1) * PAGE_SIZE + page_index;
	remove_row(global);
}

function confirm_import() {
	if (confirm_rows.value.length === 0) {
		cancel_all();
		return;
	}
	finish(confirm_rows.value.map((r) => r.path));
}

function source_label(path: string): string {
	const name = path.replace(/\\/g, '/').split('/').pop() ?? path;
	return is_folder_selection(path) ? `${name}/` : name;
}

function on_source_closed() {
	if (flow_resolve && !confirm_visible.value) cancel_all();
}

function on_confirm_closed() {
	if (flow_resolve) cancel_all();
}
</script>

<template>
	<!-- 步骤 1：选择来源（可多次添加文件 / 文件夹） -->
	<el-dialog
		v-model="source_visible"
		width="480"
		class="import-flow-dialog"
		:close-on-click-modal="false"
		:show-close="!scanning"
		@closed="on_source_closed"
	>
		<template #header>
			<div class="dlg-head">
				<span class="dlg-title">导入书籍</span>
				<span class="dlg-sub">可多次添加；文件夹仅扫描<strong>直接子级</strong>中的 TXT / EPUB</span>
			</div>
		</template>

		<div class="source-actions">
			<button type="button" class="pick-btn" :disabled="scanning" @click="add_files">
				<el-icon><Document /></el-icon>
				添加文件
			</button>
			<button type="button" class="pick-btn" :disabled="scanning" @click="add_folders">
				<el-icon><FolderOpened /></el-icon>
				添加文件夹
			</button>
		</div>

		<div v-if="source_paths.length === 0" class="source-empty">尚未选择任何来源</div>
		<ul v-else class="source-list">
			<li v-for="(p, i) in source_paths" :key="p" class="source-item">
				<el-icon class="src-icon">
					<Folder v-if="is_folder_selection(p)" />
					<Document v-else />
				</el-icon>
				<span class="src-path" :title="p">{{ source_label(p) }}</span>
				<button type="button" class="src-rm" :disabled="scanning" title="移除" @click="remove_source_at(i)">
					<el-icon><Delete /></el-icon>
				</button>
			</li>
		</ul>

		<template #footer>
			<div class="dlg-foot">
				<el-button :disabled="scanning" @click="cancel_all">取消</el-button>
				<el-button type="primary" :loading="scanning" @click="proceed_from_sources">继续</el-button>
			</div>
		</template>
	</el-dialog>

	<!-- 步骤 2：多本确认（分页，仅渲染当前页） -->
	<el-dialog
		v-model="confirm_visible"
		width="520"
		class="import-flow-dialog"
		:close-on-click-modal="false"
		@closed="on_confirm_closed"
	>
		<template #header>
			<div class="dlg-head">
				<span class="dlg-title">确认导入</span>
				<span class="dlg-sub">共 {{ confirm_rows.length }} 本，可移除不需要的项</span>
			</div>
		</template>

		<ul class="confirm-list">
			<li
				v-for="(row, idx) in confirm_page_rows"
				:key="row.path"
				class="confirm-item"
			>
				<span class="fmt" :class="row.format">{{ row.format === 'epub' ? 'EPUB' : 'TXT' }}</span>
				<div class="meta">
					<span class="name">{{ row.name }}</span>
					<span class="path" :title="row.path">{{ row.path }}</span>
				</div>
				<span v-if="row.in_library" class="tag-in-lib">已在书库</span>
				<button type="button" class="row-rm" title="不导入此项" @click="remove_row_on_page(idx)">
					<el-icon><Delete /></el-icon>
				</button>
			</li>
		</ul>

		<div v-if="confirm_total_pages > 1" class="pager">
			<button type="button" class="pager-btn" :disabled="confirm_page <= 1" @click="confirm_page--">
				<el-icon><ArrowLeft /></el-icon>
			</button>
			<span class="pager-text">第 {{ confirm_page }} / {{ confirm_total_pages }} 页</span>
			<button
				type="button"
				class="pager-btn"
				:disabled="confirm_page >= confirm_total_pages"
				@click="confirm_page++"
			>
				<el-icon><ArrowRight /></el-icon>
			</button>
		</div>

		<template #footer>
			<div class="dlg-foot">
				<el-button @click="cancel_all">取消</el-button>
				<el-button type="primary" @click="confirm_import">
					导入{{ confirm_selected_count > 0 ? `（${confirm_selected_count}）` : '' }}
				</el-button>
			</div>
		</template>
	</el-dialog>
</template>

<style scoped lang="scss">
.dlg-head {
	display: flex;
	flex-direction: column;
	gap: 4px;
	line-height: 1.35;

	.dlg-title {
		font-size: 15px;
		font-weight: 600;
		color: var(--text-color);
	}

	.dlg-sub {
		font-size: 12px;
		color: var(--text-color1);
		font-weight: 400;

		strong {
			color: var(--accent-strong);
			font-weight: 500;
		}
	}
}

.source-actions {
	display: flex;
	gap: 10px;
	margin-bottom: 14px;

	.pick-btn {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		padding: 10px 12px;
		border: 1px dashed color-mix(in srgb, var(--accent) 45%, var(--border-color));
		border-radius: var(--radius-md);
		background: color-mix(in srgb, var(--accent) 8%, transparent);
		color: var(--accent-strong);
		font-size: 13px;
		cursor: pointer;
		transition:
			background 0.18s var(--ease),
			border-color 0.18s var(--ease);

		&:hover:not(:disabled) {
			background: color-mix(in srgb, var(--accent) 16%, transparent);
			border-color: color-mix(in srgb, var(--accent) 60%, var(--border-color));
		}

		&:disabled {
			opacity: 0.55;
			cursor: default;
		}
	}
}

.source-empty {
	padding: 28px 12px;
	text-align: center;
	font-size: 12px;
	color: var(--text-color1);
	border: 1px solid var(--border-color);
	border-radius: var(--radius-md);
	background: var(--base-bgc);
}

.source-list {
	list-style: none;
	margin: 0;
	padding: 0;
	max-height: 240px;
	overflow-y: auto;
	border: 1px solid var(--border-color);
	border-radius: var(--radius-md);
	scrollbar-width: thin;

	.source-item {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-bottom: 1px solid color-mix(in srgb, var(--border-color) 70%, transparent);
		font-size: 12px;

		&:last-child {
			border-bottom: none;
		}
	}

	.src-icon {
		flex-shrink: 0;
		color: var(--text-color1);
	}

	.src-path {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-color);
	}

	.src-rm {
		flex-shrink: 0;
		border: none;
		background: transparent;
		color: var(--text-color1);
		cursor: pointer;
		padding: 4px;
		border-radius: var(--radius-sm);

		&:hover:not(:disabled) {
			color: var(--danger, #e06c75);
			background: color-mix(in srgb, var(--danger, #e06c75) 12%, transparent);
		}
	}
}

.confirm-list {
	list-style: none;
	margin: 0;
	padding: 0;
	min-height: 120px;
	max-height: 360px;
	overflow-y: auto;
	border: 1px solid var(--border-color);
	border-radius: var(--radius-md);
	scrollbar-width: thin;

	.confirm-item {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 12px;
		border-bottom: 1px solid color-mix(in srgb, var(--border-color) 65%, transparent);

		&:last-child {
			border-bottom: none;
		}
	}

	.fmt {
		flex-shrink: 0;
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 0.04em;
		padding: 2px 6px;
		border-radius: 4px;
		background: var(--base-bgc);
		color: var(--text-color1);

		&.epub {
			color: var(--accent-strong);
			background: var(--accent-soft);
		}
	}

	.meta {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.name {
		font-size: 13px;
		color: var(--text-color);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.path {
		font-size: 11px;
		color: var(--text-color1);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tag-in-lib {
		flex-shrink: 0;
		font-size: 10px;
		padding: 2px 6px;
		border-radius: 4px;
		background: color-mix(in srgb, var(--text-color1) 12%, transparent);
		color: var(--text-color1);
	}

	.row-rm {
		flex-shrink: 0;
		border: none;
		background: transparent;
		color: var(--text-color1);
		cursor: pointer;
		padding: 4px;

		&:hover {
			color: var(--danger, #e06c75);
		}
	}
}

.pager {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 12px;
	margin-top: 12px;

	.pager-text {
		font-size: 12px;
		color: var(--text-color1);
		min-width: 100px;
		text-align: center;
	}

	.pager-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		border: 1px solid var(--border-color);
		border-radius: var(--radius-sm);
		background: var(--base-bgc);
		color: var(--text-color);
		cursor: pointer;

		&:disabled {
			opacity: 0.4;
			cursor: default;
		}

		&:hover:not(:disabled) {
			border-color: color-mix(in srgb, var(--accent) 50%, var(--border-color));
			color: var(--accent-strong);
		}
	}
}

.dlg-foot {
	display: flex;
	justify-content: flex-end;
	gap: 8px;
}
</style>

<style lang="scss">
.import-flow-dialog.el-dialog {
	--el-dialog-padding-primary: 16px 18px 14px;
	background: var(--base-bgc1);
	border: 1px solid var(--border-color);
	border-radius: var(--radius-lg);
	box-shadow: 0 16px 48px color-mix(in srgb, #000 28%, transparent);

	.el-dialog__header {
		margin-right: 0;
		padding-bottom: 8px;
	}

	.el-dialog__body {
		padding-top: 4px;
	}

	.el-dialog__footer {
		padding-top: 8px;
	}
}
</style>