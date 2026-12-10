<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core';
import { computed, nextTick, onMounted, onUnmounted, reactive, Ref, ref, watch } from 'vue';
import { useNovelStore } from '../../store/novel';
import { useLibraryStore } from '../../store/library';
import { Novel, LibraryRecord } from '../../api/novel';
import { ElScrollbar, ElInput, ElSelect, ElOption, ElMessage, ElDialog, ElButton, ElMessageBox } from 'element-plus';
import * as dialog from '@tauri-apps/plugin-dialog';

const novel_store = useNovelStore();
const library_store = useLibraryStore();

// P0-3：同一份数据源在「书架」与「历史」两种语境下复用（仅标题与空态文案不同）
const props = withDefaults(defineProps<{ variant?: 'shelf' | 'history' }>(), { variant: 'history' });
const panel_title = computed(() => (props.variant === 'shelf' ? '书架' : '历史记录'));
const empty_text = computed(() =>
    props.variant === 'shelf' ? '书架空空如也\n导入或打开一本小说开始寻幽' : '暂无阅读记录\n导入或打开一本小说开始寻幽'
);

const ref_div_history_list = ref() as Ref<HTMLElement>;
const dev_menu = ref();
const search_input = ref('');
const records_novel = reactive([]) as Array<LibraryRecord>;
const importing = ref(false);
const is_show_menu = ref(false);
// 右键菜单当前目标记录（对象引用，避免搜索过滤下按索引取错）
let cur_item: LibraryRecord | null = null;

// P2-3：书架排序 / 视图（library store 持久化）
const view_mode = computed(() => library_store.viewMode);
const sort_kind = computed(() => library_store.sort);

// 展示列表 = 标签筛选 + 搜索过滤 + 排序（P2-3：最近阅读 / 书名 / 进度）
const visible_records = computed(() => {
    let list = [...records_novel];
    // P2-4：标签筛选
    if (library_store.filterTag) {
        list = list.filter((e) => (e.tags ?? []).includes(library_store.filterTag));
    }
    const kw = search_input.value.trim();
    if (kw) list = list.filter((e) => e.name.includes(kw));
    const s = sort_kind.value;
    return list.sort((a, b) => {
        if (s === 'title') return a.name.localeCompare(b.name, 'zh-Hans-CN');
        if (s === 'progress') return (b.progress_pct ?? 0) - (a.progress_pct ?? 0);
        return (b.last_read_at ?? 0) - (a.last_read_at ?? 0);
    });
});

// P2-3：封面缓存（book_id → data URL）；无封面用占位卡
const covers = reactive({} as Record<string, string>);
const cover_pending = new Set<string>();

async function ensure_cover(item: LibraryRecord) {
    if (!item.cover_path || covers[item.book_id] || cover_pending.has(item.book_id)) return;
    cover_pending.add(item.book_id);
    try {
        const url = await Novel.get_cover(item.book_id);
        if (url) covers[item.book_id] = url;
    } catch {
        // 读取失败保持占位
    } finally {
        cover_pending.delete(item.book_id);
    }
}

// 网格模式 / 列表变化时补拉封面
watch(
    () => [view_mode.value, visible_records.value] as const,
    ([mode, list]) => {
        if (mode !== 'grid') return;
        for (const item of list) void ensure_cover(item);
    },
    { immediate: true },
);

// 占位封面底色：按 book_id 稳定取色，观感统一且可区分
const COVER_TINTS = [
    ['#2f4368', '#659BEB'],
    ['#3d2f57', '#9d7beb'],
    ['#1f4d46', '#4fbf9f'],
    ['#54382a', '#d8a06a'],
    ['#4a2b3a', '#d87a9a'],
];
function cover_style(item: LibraryRecord) {
    let h = 0;
    for (const c of item.book_id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const [from, to] = COVER_TINTS[h % COVER_TINTS.length];
    return { background: `linear-gradient(150deg, ${from}, ${to})` };
}

// ---- P2-4：标签（多对多）管理与筛选 ----
const all_tags = ref<string[]>([]);
const filter_tag = computed(() => library_store.filterTag);
const tag_dialog = reactive({
    visible: false,
    book_id: '',
    book_name: '',
    selected: [] as string[],
    new_tag: '',
});

async function refresh_all_tags() {
    try {
        all_tags.value = await Novel.all_tags();
    } catch {
        all_tags.value = [];
    }
}

function open_tag_dialog(item: LibraryRecord) {
    tag_dialog.book_id = item.book_id;
    tag_dialog.book_name = item.name;
    tag_dialog.selected = [...(item.tags ?? [])];
    tag_dialog.new_tag = '';
    tag_dialog.visible = true;
}

function toggle_tag(tag: string) {
    const i = tag_dialog.selected.indexOf(tag);
    if (i === -1) tag_dialog.selected.push(tag);
    else tag_dialog.selected.splice(i, 1);
}

// 新建标签并直接勾选到当前书
function add_new_tag() {
    const t = tag_dialog.new_tag.trim();
    if (!t) return;
    if (!all_tags.value.includes(t)) all_tags.value.push(t);
    all_tags.value.sort();
    if (!tag_dialog.selected.includes(t)) tag_dialog.selected.push(t);
    tag_dialog.new_tag = '';
}

async function save_tags() {
    try {
        await Novel.set_tags(tag_dialog.book_id, tag_dialog.selected);
        const rec = records_novel.find((r) => r.book_id === tag_dialog.book_id);
        if (rec) rec.tags = [...tag_dialog.selected].sort();
        tag_dialog.visible = false;
        await refresh_all_tags();
    } catch (e) {
        await dialog.message(String(e), { title: '保存标签失败', kind: 'error' });
    }
}

// ---- P2-5：批量管理（多选移出书库 / 删除本地文件，两种操作严格区分） ----
const select_mode = ref(false);
const selected_ids = ref(new Set<string>());

function toggle_select(item: LibraryRecord) {
    const s = new Set(selected_ids.value);
    if (s.has(item.book_id)) s.delete(item.book_id);
    else s.add(item.book_id);
    selected_ids.value = s;
}

function exit_select_mode() {
    select_mode.value = false;
    selected_ids.value = new Set();
}

function toggle_manage_mode() {
    if (select_mode.value) exit_select_mode();
    else select_mode.value = true;
}

const selected_count = computed(() => selected_ids.value.size);

// 移出书库：只删库内记录，绝不碰磁盘文件
async function batch_remove() {
    const ids = [...selected_ids.value];
    if (ids.length === 0) return;
    const ret = await ElMessageBox.confirm(
        `将选中的 ${ids.length} 本书移出书库。书籍文件仍保留在磁盘上，进度与书签随之删除。`,
        '移出书库',
        { confirmButtonText: '仅移出记录', cancelButtonText: '取消', type: 'warning' },
    ).catch(() => null);
    if (!ret) return;
    try {
        const n = await Novel.remove_records(ids, false);
        await refresh_records();
        ElMessage.success(`已移出 ${n} 条记录（文件未删除）`);
        exit_select_mode();
    } catch (e) {
        await dialog.message(String(e), { title: '移出失败', kind: 'error' });
    }
}

// 删除文件：移出记录并删除磁盘文件（危险操作，二次确认文案明确）
async function batch_delete_files() {
    const ids = [...selected_ids.value];
    if (ids.length === 0) return;
    const ret = await ElMessageBox.confirm(
        `将选中的 ${ids.length} 本书移出书库，并从磁盘永久删除书籍文件（含其阅读进度与书签）。该操作不可恢复，确认继续？`,
        '删除本地文件',
        { confirmButtonText: '移出并删除文件', cancelButtonText: '取消', type: 'error' },
    ).catch(() => null);
    if (!ret) return;
    try {
        const n = await Novel.remove_records(ids, true);
        await refresh_records();
        ElMessage.success(`已移出 ${n} 条记录并删除本地文件`);
        exit_select_mode();
    } catch (e) {
        await dialog.message(String(e), { title: '删除完成（含失败项）', kind: 'warning' });
        await refresh_records();
        exit_select_mode();
    }
}

function on_document_click(e: MouseEvent) {
    if (dev_menu.value !== undefined && dev_menu.value !== null && !dev_menu.value.contains(e.target)) {
        is_show_menu.value = false;
    }
}

function dclick_novel(item: LibraryRecord) {
    // 多选模式下双击不打开书
    if (select_mode.value) return;
    // 文件丢失：双击进入重定位流程（保留进度与书签）
    if (item.path_missing) {
        void relocate(item);
        return;
    }
    novel_store.open(item.path);
}

// P2-5：多选模式下单击 = 选中/取消；普通模式单击无动作（双击打开）
function on_item_click(item: LibraryRecord) {
    if (!select_mode.value) return;
    toggle_select(item);
}

// M7 重定位：为丢失文件的记录重新指定路径，进度与书签按 book_id 保留
async function relocate(item: LibraryRecord) {
    const selected = await dialog.open({
        multiple: false,
        filters: [{ name: '电子书', extensions: ['txt', 'epub'] }],
        title: `重新定位「${item.name}」`,
    });
    if (!selected || Array.isArray(selected)) return;
    try {
        await Novel.relocate(item.book_id, selected);
        await refresh_records();
        ElMessage.success('已重新定位，进度与书签已保留');
        await novel_store.open(selected);
    } catch (e) {
        await dialog.message(String(e), { title: '重定位失败', kind: 'error' });
    }
}

async function refresh_records() {
    // M7：顺带检查文件是否仍存在，更新 path_missing 标记
    const record: Array<LibraryRecord> = await Novel.check_missing();
    records_novel.length = 0;
    records_novel.push(...record);
    void refresh_all_tags();
}

// M6：多选导入 TXT / EPUB，一次加入书库（不自动打开）
async function import_books() {
    if (importing.value) return;
    const selected = await dialog.open({
        multiple: true,
        filters: [{ name: '电子书', extensions: ['txt', 'epub'] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    if (paths.length === 0) return;
    importing.value = true;
    try {
        const before = records_novel.length;
        const all = await Novel.batch_add(paths);
        records_novel.length = 0;
        records_novel.push(...all);
        const added = all.length - before;
        if (added > 0) {
            ElMessage.success(added === 1 ? '已导入 1 本书籍' : `已导入 ${added} 本书籍`);
        } else {
            ElMessage.info('所选书籍均已在书库中');
        }
    } catch (e) {
        await dialog.message(String(e), { title: '导入失败', kind: 'error' });
    } finally {
        importing.value = false;
    }
}

// 右键菜单绑定：网格 / 列表切换后 DOM 重建，需要重挂
function attach_context_menu() {
    const host = ref_div_history_list.value;
    if (!host) return;
    host.oncontextmenu = (e: MouseEvent) => {
        const all_history_item = host.querySelectorAll("[data-record='1']");
        let hit: LibraryRecord | null = null;
        for (let i = 0; i < all_history_item.length; i++) {
            if (all_history_item[i].contains(e.target as Node)) {
                dev_menu.value.style.left = e.pageX + "px";
                dev_menu.value.style.top = e.pageY + "px";
                is_show_menu.value = true;
                const bookId = all_history_item[i].getAttribute('data-book-id');
                hit = records_novel.find((r) => r.book_id === bookId) ?? null;
            }
        }
        if (!hit) {
            cur_item = null;
            is_show_menu.value = false;
        } else {
            cur_item = hit;
        }
    }
}

onMounted(async () => {
    await refresh_records();
    attach_context_menu();
    document.addEventListener("click", on_document_click);
});

// 视图切换后重挂右键菜单
watch(view_mode, () => {
    void nextTick().then(attach_context_menu);
});

onUnmounted(() => {
    document.removeEventListener("click", on_document_click);
});

// 备份导入等外部变更书库后刷新列表
watch(
    () => library_store.version,
    () => {
        void refresh_records();
    },
);

async function del_record() {
    if (!cur_item) return;
    await invoke("cfg_nov_del_record", {
        bookId: cur_item.book_id
    });
    const idx_all = records_novel.indexOf(cur_item);
    if (idx_all !== -1) records_novel.splice(idx_all, 1);
    is_show_menu.value = false;
    cur_item = null;
}

function relocate_record() {
    if (!cur_item) return;
    const target = cur_item;
    is_show_menu.value = false;
    cur_item = null;
    void relocate(target);
}

// 右键菜单：设置标签
function open_tag_from_menu() {
    if (!cur_item) return;
    const target = cur_item;
    is_show_menu.value = false;
    cur_item = null;
    open_tag_dialog(target);
}
</script>

<template>
    <div class="HistoryPanel panel-shell">
        <!-- 书架：标题栏承载低频操作；历史：沿用纯标题 -->
        <div class="panel-title" :class="{ 'panel-title--actions': variant === 'shelf' }">
            <span class="panel-title-text">{{ panel_title }}</span>
            <template v-if="variant === 'shelf'">
                <span class="panel-title-rule" aria-hidden="true" />
                <div class="title-actions">
                    <button
                        type="button"
                        class="title-action"
                        :disabled="importing"
                        title="多选 TXT / EPUB 加入书库"
                        @click="import_books"
                    >
                        {{ importing ? '导入中…' : '导入' }}
                    </button>
                    <button
                        type="button"
                        class="title-action"
                        :class="{ active: select_mode }"
                        :title="select_mode ? '退出批量管理' : '批量移出或删除书籍'"
                        @click="toggle_manage_mode"
                    >
                        {{ select_mode ? '完成' : '管理' }}
                    </button>
                </div>
            </template>
        </div>
        <div class="panel-search" :class="{ 'panel-search--tight': variant === 'shelf' }">
            <el-input v-model="search_input" class="panel-search-input" placeholder="搜索书名" clearable />
        </div>
        <!-- 历史记录：导入仍用主按钮；书架入口已移到标题栏 -->
        <div v-if="variant !== 'shelf'" class="panel-import">
            <button class="import-btn" :disabled="importing" title="多选 TXT / EPUB 一次加入书库" @click="import_books">
                {{ importing ? '导入中…' : '导入书籍' }}
            </button>
        </div>
        <!-- 书架 · 管理模式：替换整理条，操作贴近列表 -->
        <div v-if="variant === 'shelf' && select_mode" class="manage-bar">
            <template v-if="selected_count > 0">
                <button type="button" class="batch-btn safe" @click="batch_remove">移出（{{ selected_count }}）</button>
                <button type="button" class="batch-btn danger" @click="batch_delete_files">删文件</button>
            </template>
            <span v-else class="batch-hint">点击书籍勾选，再进行批量操作</span>
            <button type="button" class="batch-btn ghost" @click="exit_select_mode">取消</button>
        </div>
        <!-- 书架 · 浏览模式：单行整理 + 标签仅在需要时出现 -->
        <div v-else-if="variant === 'shelf'" class="shelf-meta">
            <div class="shelf-meta-row">
                <span class="meta-label">排序</span>
                <el-select v-model="library_store.sort" class="panel-sort-select panel-sort-select--compact meta-sort">
                    <el-option label="最近阅读" value="recent" />
                    <el-option label="书名" value="title" />
                    <el-option label="进度" value="progress" />
                </el-select>
                <div class="view-toggle" role="group" aria-label="书架视图">
                    <button
                        type="button"
                        class="seg-btn"
                        :class="{ active: view_mode === 'list' }"
                        title="列表视图"
                        @click="library_store.viewMode = 'list'"
                    >
                        <el-icon :size="14"><svg viewBox="0 0 1024 1024"><path d="M384 192h576q16 0 16 16t-16 16H384q-16 0-16-16t16-16zm0 304h576q16 0 16 16t-16 16H384q-16 0-16-16t16-16zm0 304h576q16 0 16 16t-16 16H384q-16 0-16-16t16-16zM64 192h64v32H64v-32zm0 304h64v32H64v-32zm0 304h64v32H64v-32z" fill="currentColor"/></svg></el-icon>
                        <span>列表</span>
                    </button>
                    <button
                        type="button"
                        class="seg-btn"
                        :class="{ active: view_mode === 'grid' }"
                        title="网格视图"
                        @click="library_store.viewMode = 'grid'"
                    >
                        <el-icon :size="14"><svg viewBox="0 0 1024 1024"><path d="M448 128v320H128V128h320zm448 0v320H576V128h320zM448 576v320H128V576h320zm448 0v320H576V576h320z" fill="currentColor"/></svg></el-icon>
                        <span>网格</span>
                    </button>
                </div>
            </div>
            <div v-if="all_tags.length > 0" class="tag-filter tag-filter--scroll">
                <span class="meta-label tag-label">标签</span>
                <div class="tag-scroll">
                    <button class="tag-chip" :class="{ on: filter_tag === '' }" @click="library_store.filterTag = ''">全部</button>
                    <button
                        v-for="t in all_tags"
                        :key="t"
                        class="tag-chip"
                        :class="{ on: filter_tag === t }"
                        @click="library_store.filterTag = filter_tag === t ? '' : t"
                    >{{ t }}</button>
                </div>
            </div>
        </div>
        <div class="panel-list">
            <el-scrollbar>
                <!-- P2-3：网格视图（封面 + 作者 + 进度） -->
                <div v-if="variant === 'shelf' && view_mode === 'grid'" ref="ref_div_history_list" class="grid-list">
                    <div
                        v-for="item in visible_records"
                        :key="item.book_id"
                        class="grid-item"
                        :class="{ 'is-active': novel_store.path === item.path, 'is-selected': select_mode && selected_ids.has(item.book_id) }"
                        data-record="1"
                        :data-book-id="item.book_id"
                        :title="item.name + (item.author ? ' · ' + item.author : '')"
                        @click="on_item_click(item)"
                        @dblclick="dclick_novel(item)"
                    >
                        <span v-if="select_mode" class="sel-dot" :class="{ on: selected_ids.has(item.book_id) }" />
                        <div class="cover">
                            <img v-if="covers[item.book_id]" :src="covers[item.book_id]" alt="" draggable="false" />
                            <div v-else class="cover-fallback" :style="cover_style(item)">
                                <span class="fb-char">{{ item.name.slice(0, 1) }}</span>
                                <span class="fb-name">{{ item.name }}</span>
                            </div>
                            <span class="fmt-badge" :class="item.format">{{ item.format === 'epub' ? 'EPUB' : 'TXT' }}</span>
                        </div>
                        <div class="g-name">{{ item.name }}</div>
                        <div class="g-author">{{ item.author || '佚名' }}</div>
                        <div v-if="(item.tags ?? []).length" class="g-tags">
                            <span v-for="t in item.tags!.slice(0, 2)" :key="t" class="mini-tag">{{ t }}</span>
                        </div>
                        <div v-if="item.progress_pct != null && item.progress_pct > 0" class="item-progress">
                            <div class="bar"><div class="fill" :style="{ width: item.progress_pct + '%' }" /></div>
                            <span class="pct">{{ item.progress_pct }}%</span>
                        </div>
                    </div>
                    <div v-if="visible_records.length === 0" class="panel-empty">{{ empty_text }}</div>
                </div>
                <!-- 列表视图（历史面板沿用） -->
                <div v-else ref="ref_div_history_list">
                    <div
                        v-for="item in visible_records"
                        :key="item.book_id"
                        class="panel-item"
                        :class="{ 'is-active': novel_store.path === item.path, 'is-selected': select_mode && selected_ids.has(item.book_id) }"
                        data-record="1"
                        :data-book-id="item.book_id"
                        :title="item.name"
                        @click="on_item_click(item)"
                        @dblclick="dclick_novel(item)"
                    >
                        <div class="item-line">
                            <span v-if="select_mode" class="sel-dot" :class="{ on: selected_ids.has(item.book_id) }" />
                            <span class="fmt-badge" :class="item.format">{{ item.format === 'epub' ? 'EPUB' : 'TXT' }}</span>
                            <span class="item-name">{{ item.name }}</span>
                            <span v-if="item.path_missing" class="missing-badge">文件丢失</span>
                        </div>
                        <div v-if="variant === 'shelf' && item.author" class="item-author">{{ item.author }}</div>
                        <div v-if="variant === 'shelf' && (item.tags ?? []).length" class="item-tags">
                            <span v-for="t in item.tags!.slice(0, 3)" :key="t" class="mini-tag">{{ t }}</span>
                        </div>
                        <div v-if="item.progress_pct != null && item.progress_pct > 0" class="item-progress">
                            <div class="bar">
                                <div class="fill" :style="{ width: item.progress_pct + '%' }" />
                            </div>
                            <span class="pct">{{ item.progress_pct }}%</span>
                        </div>
                    </div>
                    <div v-if="visible_records.length === 0" class="panel-empty">
                        {{ empty_text }}
                    </div>
                </div>
            </el-scrollbar>
        </div>
        <div class="ctx-menu" ref="dev_menu" v-show="is_show_menu">
            <div class="item" @click="relocate_record">重新定位</div>
            <!-- P2-4：标签管理入口 -->
            <div class="item" @click="open_tag_from_menu">设置标签…</div>
            <div class="item" @click="del_record">删除记录</div>
        </div>
        <!-- P2-4：标签编辑弹窗（多选已有标签 + 新建标签） -->
        <el-dialog v-model="tag_dialog.visible" width="320" class="tag-dialog">
            <template #header>
                <div>设置标签 · {{ tag_dialog.book_name }}</div>
            </template>
            <div class="tag-pool">
                <button
                    v-for="t in all_tags"
                    :key="t"
                    class="tag-chip"
                    :class="{ on: tag_dialog.selected.includes(t) }"
                    @click="toggle_tag(t)"
                >{{ t }}</button>
                <span v-if="all_tags.length === 0" class="tag-empty">暂无标签，可在下方新建</span>
            </div>
            <div class="tag-new-row">
                <el-input v-model="tag_dialog.new_tag" size="small" placeholder="新标签名" maxlength="12" @keyup.enter="add_new_tag" />
                <el-button size="small" @click="add_new_tag">添加</el-button>
            </div>
            <template #footer>
                <div class="dialog-footer">
                    <el-button @click="tag_dialog.visible = false">取消</el-button>
                    <el-button type="primary" @click="save_tags">保存</el-button>
                </div>
            </template>
        </el-dialog>
    </div>
</template>

<style scoped lang="scss">
.HistoryPanel {
    .panel-title--actions {
        &::after {
            display: none;
        }

        .panel-title-rule {
            flex: 1;
            height: 1px;
            background: linear-gradient(90deg, var(--border-color), transparent);
        }

        .title-actions {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-shrink: 0;
        }

        .title-action {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 3px 10px;
            border: 1px solid var(--border-color);
            border-radius: var(--radius-sm);
            background: transparent;
            color: var(--text-color1);
            font-size: 11px;
            line-height: 1.2;
            cursor: pointer;
            transition:
                background-color 0.18s var(--ease),
                color 0.18s var(--ease),
                border-color 0.18s var(--ease);

            &:hover:not(:disabled) {
                background: var(--hover-color);
                color: var(--text-color);
            }

            &:disabled {
                opacity: 0.6;
                cursor: default;
            }

            &.active {
                background: var(--accent-soft);
                border-color: color-mix(in srgb, var(--accent) 55%, var(--border-color));
                color: var(--accent-strong);
            }
        }
    }

    .panel-search--tight {
        padding-bottom: 8px;
    }

    .panel-import {
        flex-shrink: 0;
        padding: 0 12px 10px;

        .import-btn {
            width: 100%;
            padding: 6px 0;
            border: 1px solid var(--border-color);
            border-radius: var(--radius-sm);
            background: var(--surface-raised);
            color: var(--text-color1);
            font-size: 12px;
            cursor: pointer;
            transition: background-color 0.18s var(--ease), color 0.18s var(--ease);

            &:hover:not(:disabled) {
                background: var(--hover-color);
                color: var(--text-color);
            }

            &:disabled {
                opacity: 0.6;
                cursor: default;
            }
        }
    }

    // 书架 · 浏览态：单行整理 + 可选标签横滑
    .shelf-meta {
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 0 12px 10px;
    }

    .shelf-meta-row {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
    }

    .meta-label {
        flex-shrink: 0;
        font-size: 11px;
        color: var(--text-color1);
        letter-spacing: 0.02em;
    }

    .meta-sort {
        flex: 1;
        min-width: 0;
    }

    .view-toggle {
        flex-shrink: 0;
        display: flex;
        border: 1px solid var(--border-color);
        border-radius: var(--radius-sm);
        overflow: hidden;
        background: var(--surface);

        .seg-btn {
            min-height: 32px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            padding: 0 8px;
            border: none;
            background: transparent;
            color: var(--text-color1);
            font-size: 11px;
            line-height: 1;
            cursor: pointer;
            transition:
                background-color 0.18s var(--ease),
                color 0.18s var(--ease);

            &:not(:last-child) {
                border-right: 1px solid var(--border-color);
            }

            &:hover {
                background: var(--hover-color);
                color: var(--text-color);
            }

            &.active {
                background: var(--active-color);
                color: var(--accent-strong);
            }
        }
    }

    .manage-bar {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 0 12px 10px;
        padding: 8px 10px;
        border-radius: var(--radius-sm);
        border: 1px solid color-mix(in srgb, var(--accent) 35%, var(--border-color));
        background: color-mix(in srgb, var(--accent-soft) 45%, var(--surface));

        .batch-hint {
            flex: 1;
            font-size: 11px;
            color: var(--text-color1);
        }

        .batch-btn {
            padding: 5px 10px;
            border-radius: var(--radius-sm);
            border: 1px solid var(--border-color);
            background: var(--surface-raised);
            color: var(--text-color1);
            font-size: 11px;
            cursor: pointer;
            white-space: nowrap;
            transition: background-color 0.15s var(--ease), color 0.15s var(--ease);

            &:hover {
                color: var(--text-color);
            }

            &.safe:hover {
                border-color: color-mix(in srgb, var(--accent) 55%, var(--border-color));
                color: var(--accent-strong);
            }

            &.danger {
                color: var(--error-color);

                &:hover {
                    background: color-mix(in srgb, var(--error-color) 14%, transparent);
                }
            }

            &.ghost {
                margin-left: auto;
            }
        }
    }

    // P2-4：标签筛选 chips 与标签徽标
    .tag-filter {
        flex-shrink: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        padding: 0 12px 10px;

        &--scroll {
            align-items: center;
            flex-wrap: nowrap;
            gap: 8px;
            padding: 0;
            min-width: 0;

            .tag-label {
                align-self: center;
            }

            .tag-scroll {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-wrap: nowrap;
                gap: 6px;
                overflow-x: auto;
                padding-bottom: 2px;
                scrollbar-width: thin;

                &::-webkit-scrollbar {
                    height: 4px;
                }

                &::-webkit-scrollbar-thumb {
                    background: var(--border-color);
                    border-radius: 999px;
                }
            }
        }
    }

    .tag-chip {
        padding: 2px 10px;
        border: 1px solid var(--border-color);
        border-radius: 999px;
        background: var(--surface-raised);
        color: var(--text-color1);
        font-size: 11px;
        cursor: pointer;
        transition: background-color 0.15s var(--ease), color 0.15s var(--ease), border-color 0.15s var(--ease);

        &:hover {
            color: var(--text-color);
        }

        &.on {
            background: var(--accent-soft);
            border-color: color-mix(in srgb, var(--accent) 55%, var(--border-color));
            color: var(--accent-strong);
        }
    }

    .mini-tag {
        display: inline-block;
        padding: 0 6px;
        border-radius: 999px;
        background: var(--accent-soft);
        color: var(--accent-strong);
        font-size: 9px;
        line-height: 16px;
        white-space: nowrap;
    }

    .item-tags,
    .g-tags {
        display: flex;
        gap: 4px;
        margin-top: 3px;
        overflow: hidden;
    }

    // P2-4：标签编辑弹窗
    .tag-pool {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 10px;

        .tag-empty {
            font-size: 11px;
            color: var(--text-color1);
        }
    }

    .tag-new-row {
        display: flex;
        gap: 8px;
        align-items: center;
    }

    // P2-5：多选标记与批量操作栏
    .sel-dot {
        flex-shrink: 0;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        border: 1px solid var(--border-color);
        background: var(--surface);
        display: inline-block;

        &.on {
            background: var(--accent);
            border-color: var(--accent);
            box-shadow: inset 0 0 0 3px var(--surface-raised);
        }
    }

    .grid-item.is-selected,
    .panel-item.is-selected {
        outline: 1px solid var(--accent);
        outline-offset: -1px;
    }

    .grid-item .sel-dot {
        position: absolute;
        top: 10px;
        left: 10px;
        z-index: 2;
    }

    .grid-item .cover {
        position: relative;
    }

    .panel-item {
        white-space: normal;

        .item-author {
            margin-top: 2px;
            font-size: 11px;
            color: var(--text-color1);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
    }

    .item-line {
        display: flex;
        align-items: center;
        gap: 6px;
        overflow: hidden;

        .fmt-badge {
            flex-shrink: 0;
            padding: 1px 6px;
            border-radius: 999px;
            font-size: 10px;
            letter-spacing: 0.04em;
            background: var(--accent-soft);
            color: var(--accent-strong);

            &.epub {
                background: var(--active-color);
            }
        }

        .item-name {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .missing-badge {
            flex-shrink: 0;
            padding: 1px 6px;
            border-radius: 999px;
            font-size: 10px;
            background: color-mix(in srgb, var(--error-color) 16%, transparent);
            color: var(--error-color);
        }
    }

    .item-progress {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 4px;

        .bar {
            flex: 1;
            height: 3px;
            border-radius: 999px;
            background: var(--track-color);
            overflow: hidden;

            .fill {
                height: 100%;
                border-radius: inherit;
                background: var(--accent);
                transition: width 0.25s var(--ease);
            }
        }

        .pct {
            flex-shrink: 0;
            font-size: 10px;
            font-variant-numeric: tabular-nums;
            color: var(--text-color1);
        }
    }

    // P2-3：网格视图
    .grid-list {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        padding: 2px 4px 8px;

        .grid-item {
            position: relative;
            cursor: pointer;
            border-radius: var(--radius-md);
            padding: 6px;
            transition: background-color 0.18s var(--ease);

            &:hover {
                background: var(--hover-color);
            }

            &.is-active {
                background: var(--active-color);
            }

            .cover {
                position: relative;
                aspect-ratio: 3 / 4;
                border-radius: var(--radius-sm);
                overflow: hidden;
                border: 1px solid var(--border-color);
                background: var(--surface-raised);

                img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    display: block;
                    user-select: none;
                    pointer-events: none;
                }

                .cover-fallback {
                    width: 100%;
                    height: 100%;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    gap: 6px;
                    padding: 8px;

                    .fb-char {
                        font-size: 26px;
                        font-weight: 500;
                        color: rgba(255, 255, 255, 0.92);
                    }

                    .fb-name {
                        max-width: 100%;
                        font-size: 10px;
                        line-height: 1.4;
                        color: rgba(255, 255, 255, 0.75);
                        overflow: hidden;
                        display: -webkit-box;
                        -webkit-line-clamp: 2;
                        -webkit-box-orient: vertical;
                    }
                }

                .fmt-badge {
                    position: absolute;
                    left: 4px;
                    bottom: 4px;
                    padding: 1px 6px;
                    border-radius: 999px;
                    font-size: 9px;
                    letter-spacing: 0.04em;
                    background: rgba(0, 0, 0, 0.45);
                    color: #fff;
                    backdrop-filter: blur(4px);
                }
            }

            .g-name {
                margin-top: 6px;
                font-size: 12px;
                color: var(--text-color);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .g-author {
                font-size: 10px;
                color: var(--text-color1);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .item-progress {
                margin-top: 4px;

                .pct {
                    font-size: 9px;
                }
            }
        }
    }
}
</style>
