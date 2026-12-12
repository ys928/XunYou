<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { useNovelStore } from '../../store/novel';
import { useLibraryStore } from '../../store/library';
import { Novel, Bookmark, LibraryRecord } from '../../api/novel';
import { ElScrollbar, ElPopover, ElMessage, ElInput, ElDialog, ElButton } from 'element-plus';

const novel_store = useNovelStore();
const library_store = useLibraryStore();

// P2-6：作用范围 —— book 当前书 / all 跨书列表
const scope = ref<'book' | 'all'>(novel_store.isopen ? 'book' : 'all');

type AllItem = {
    book_id: string;
    book_name: string;
    path: string;
    path_missing: boolean;
    bm: Bookmark;
};

const all_items = ref<AllItem[]>([]);

async function refresh_all() {
    let records: LibraryRecord[];
    try {
        records = await Novel.check_missing();
    } catch {
        all_items.value = [];
        return;
    }
    const out: AllItem[] = [];
    for (const rec of records) {
        for (const bm of rec.bookmarks ?? []) {
            out.push({
                book_id: rec.book_id,
                book_name: rec.name,
                path: rec.path,
                path_missing: !!rec.path_missing,
                bm,
            });
        }
    }
    // 按书籍分组排序，新书在前
    all_items.value = out;
}

// 当前书条目（实时响应书内书签增删）
const book_items = computed(() =>
    novel_store.bookmark.map((bm) => ({
        book_id: novel_store.book_id,
        book_name: novel_store.name,
        path: novel_store.path,
        path_missing: false,
        bm,
    })),
);

const items = computed(() => (scope.value === 'book' && novel_store.isopen ? book_items.value : all_items.value));

watch(
    [scope, () => novel_store.bookmark, () => novel_store.isopen, () => library_store.version],
    () => {
        if (scope.value === 'all' || !novel_store.isopen) void refresh_all();
    },
    { immediate: true },
);

// 打开书时默认展示本书书签；无书时自动切跨书视图
watch(
    () => novel_store.isopen,
    (open) => {
        scope.value = open ? 'book' : 'all';
    },
);

// ---- 右键菜单（逐条目触发） ----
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

// ---- 跳转 ----
const pending_jump = ref<AllItem | null>(null);

async function jump(item: AllItem) {
    is_show_menu.value = false;
    if (novel_store.isopen && novel_store.book_id === item.book_id) {
        const idx = novel_store.bookmark.findIndex((b) => b.id === item.bm.id);
        if (idx >= 0) await novel_store.jump_to_bookmark(idx);
        return;
    }
    if (item.path_missing) {
        ElMessage.warning('该书籍文件已丢失，请在书架 / 历史中重新定位后再跳转');
        return;
    }
    // 跨书跳转：先打开书，打开完成后再按书签 id 定位
    pending_jump.value = item;
    await novel_store.open(item.path);
}

// 打开完成后消费跨书跳转目标
watch(
    () => novel_store.isopen,
    async (open) => {
        if (!open) return;
        const p = pending_jump.value;
        if (!p) return;
        pending_jump.value = null;
        if (novel_store.book_id !== p.book_id) return;
        await nextTick();
        const idx = novel_store.bookmark.findIndex((b) => b.id === p.bm.id);
        if (idx >= 0) await novel_store.jump_to_bookmark(idx);
    },
);

// ---- 备注编辑 ----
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
    edit_dialog.id = it.bm.id;
    edit_dialog.label = it.bm.label || '';
    edit_dialog.visible = true;
}

async function save_edit() {
    const ok = await Novel.edit_bookmark(edit_dialog.book_id, edit_dialog.id, edit_dialog.label);
    if (!ok) {
        ElMessage.error('书签不存在或已被删除');
    } else {
        // 同步本地两份数据源
        const in_store = novel_store.bookmark.find((b) => b.id === edit_dialog.id);
        if (in_store) in_store.label = edit_dialog.label;
        const in_all = all_items.value.find((x) => x.bm.id === edit_dialog.id);
        if (in_all) in_all.bm.label = edit_dialog.label;
        ElMessage.success('备注已更新');
    }
    edit_dialog.visible = false;
}

// ---- 删除 ----
async function del_mark() {
    const it = menu_item.value;
    if (!it) return;
    is_show_menu.value = false;
    if (novel_store.isopen && novel_store.book_id === it.book_id) {
        const idx = novel_store.bookmark.findIndex((b) => b.id === it.bm.id);
        if (idx >= 0) {
            await novel_store.del_bookmark(idx);
            return;
        }
    }
    await invoke('cfg_nov_del_bookmark', { bookId: it.book_id, id: it.bm.id });
    await refresh_all();
}
</script>

<template>
    <div class="Bookmark panel-shell">
        <div class="panel-title">
            <span>书签</span>
            <!-- P2-6：本书 / 跨书范围切换 -->
            <div class="scope-tabs">
                <button :class="{ on: scope === 'book' && novel_store.isopen }" :disabled="!novel_store.isopen" @click="scope = 'book'">本书</button>
                <button :class="{ on: scope === 'all' }" @click="scope = 'all'">全部</button>
            </div>
        </div>
        <div class="panel-list content">
            <el-scrollbar>
                <template v-if="items.length">
                    <el-popover
                        v-for="item in items"
                        :key="item.book_id + item.bm.id"
                        placement="right"
                        title="备注"
                        :width="200"
                        trigger="hover"
                        :content="item.bm.label || '无备注'"
                    >
                        <template #reference>
                            <div class="mark_item" @dblclick="jump(item)" @contextmenu.prevent="on_item_menu(item, $event)">
                                <div class="label">{{ item.bm.content }}</div>
                                <div v-if="scope === 'all'" class="book-name">{{ item.book_name }}</div>
                                <div class="bottom">
                                    <span>第 {{ item.bm.chapter + 1 }} 章{{ novel_store.format === 'epub' ? '' : ' · 段 ' + (item.bm.line + 1) }}</span>
                                    <span>{{ item.bm.datetime }}</span>
                                </div>
                            </div>
                        </template>
                    </el-popover>
                </template>
                <div v-else class="panel-empty">
                    {{ scope === 'book' ? '暂无书签\nCtrl+B 或选中正文后添加' : '全部书籍暂无书签' }}
                </div>
            </el-scrollbar>
        </div>
        <div class="ctx-menu" ref="dev_menu" v-show="is_show_menu">
            <div class="item" @click="menu_item && jump(menu_item)">跳转到此</div>
            <div class="item" @click="open_edit">编辑备注</div>
            <div class="item" @click="del_mark">删除书签</div>
        </div>
        <el-dialog v-model="edit_dialog.visible" width="420" class="bookmark-dialog">
            <template #header>
                <div>编辑备注</div>
            </template>
            <el-input v-model="edit_dialog.label" placeholder="书签备注" maxlength="100" @keyup.enter="save_edit" />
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
.Bookmark {
    .panel-title {
        gap: 8px;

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
            transition: background-color 0.15s var(--ease), color 0.15s var(--ease);

            &:disabled {
                opacity: 0.4;
                cursor: default;
            }

            &:hover:not(:disabled) {
                color: var(--text-color);
            }

            &.on {
                background: var(--active-color);
                color: var(--accent-strong);
            }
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
        transition: border-color 0.18s var(--ease), background-color 0.18s var(--ease), color 0.18s var(--ease);

        &:hover {
            border-color: color-mix(in srgb, var(--accent) 45%, var(--border-color));
            background: var(--accent-soft);
            color: var(--text-color);
        }

        .label {
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
            font-size: 13px;
            color: var(--text-color);
            margin-bottom: 6px;
        }

        .book-name {
            font-size: 11px;
            color: var(--accent-strong);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            margin-bottom: 4px;
        }

        .bottom {
            display: flex;
            justify-content: space-between;
            gap: 8px;
            font-size: 11px;
            opacity: 0.8;
        }
    }
}
</style>
