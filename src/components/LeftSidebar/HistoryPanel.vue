<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core';
import { computed, onMounted, onUnmounted, reactive, Ref, ref, watch } from 'vue';
import { useNovelStore } from '../../store/novel';
import { useLibraryStore } from '../../store/library';
import { Novel, LibraryRecord } from '../../api/novel';
import { ElScrollbar, ElInput, ElMessage } from 'element-plus';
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
const show_records_novel = reactive([]) as Array<LibraryRecord>;
const importing = ref(false);
const is_show_menu = ref(false);
let cur_index: number;

function on_document_click(e: MouseEvent) {
    if (dev_menu.value !== undefined && dev_menu.value !== null && !dev_menu.value.contains(e.target)) {
        is_show_menu.value = false;
    }
}

function dclick_novel(index: number) {
    const item = show_records_novel[index];
    if (!item) return;
    // 文件丢失：双击进入重定位流程（保留进度与书签）
    if (item.path_missing) {
        void relocate(item);
        return;
    }
    novel_store.open(item.path);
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
    search_fun(search_input.value);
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
        search_fun(search_input.value);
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

onMounted(async () => {
    await refresh_records();

    ref_div_history_list.value.oncontextmenu = (e: MouseEvent) => {
        let index = -1;
        const all_history_item = ref_div_history_list.value.querySelectorAll(".panel-item");

        for (let i = 0; i < all_history_item.length; i++) {
            if (all_history_item[i].contains(e.target as Node)) {
                dev_menu.value.style.left = e.pageX + "px";
                dev_menu.value.style.top = e.pageY + "px";
                is_show_menu.value = true;
                index = i;
            }
        }
        if (index === -1) {
            cur_index = -1;
            is_show_menu.value = false;
        } else {
            cur_index = index;
        }
    }
    document.addEventListener("click", on_document_click);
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
    if (cur_index == -1) return;
    // cur_index 是过滤后展示列表中的位置，直接用它索引全量列表在搜索状态下会删错记录，
    // 因此先取展示列表中的目标记录，再按 book_id 同步移除两份列表中的对应项
    const target = show_records_novel[cur_index];
    if (!target) return;

    await invoke("cfg_nov_del_record", {
        bookId: target.book_id
    });

    const idx_all = records_novel.indexOf(target);
    if (idx_all !== -1) records_novel.splice(idx_all, 1);
    show_records_novel.splice(cur_index, 1);
    is_show_menu.value = false;
    cur_index = -1;
}

function relocate_record() {
    if (cur_index == -1) return;
    const target = show_records_novel[cur_index];
    is_show_menu.value = false;
    cur_index = -1;
    if (!target) return;
    void relocate(target);
}

// 书名搜索：统一以记录 `name` 字段过滤（EPUB 已在打开时同步包内 title）
function search_fun(v: string) {
    if (v.length === 0) {
        show_records_novel.length = 0;
        show_records_novel.push(...records_novel);
    } else {
        show_records_novel.length = 0;
        show_records_novel.push(...records_novel.filter(e => e.name!.includes(v)));
    }
}
</script>

<template>
    <div class="HistoryPanel panel-shell">
        <div class="panel-title">{{ panel_title }}</div>
        <div class="panel-search">
            <el-input v-model="search_input" @input="search_fun" placeholder="搜索书名" clearable size="small" />
        </div>
        <div class="panel-import">
            <button class="import-btn" :disabled="importing" title="多选 TXT / EPUB 一次加入书库" @click="import_books">
                {{ importing ? '导入中…' : '导入书籍' }}
            </button>
        </div>
        <div class="panel-list">
            <el-scrollbar>
                <div ref="ref_div_history_list">
                    <div
                        v-for="(item, index) in show_records_novel"
                        :key="item.book_id + index"
                        class="panel-item"
                        :class="{ 'is-active': novel_store.path === item.path }"
                        @dblclick="dclick_novel(index)"
                        :title="item.name"
                    >
                        <div class="item-line">
                            <span class="fmt-badge" :class="item.format">{{ item.format === 'epub' ? 'EPUB' : 'TXT' }}</span>
                            <span class="item-name">{{ item.name }}</span>
                            <span v-if="item.path_missing" class="missing-badge">文件丢失</span>
                        </div>
                        <div v-if="item.progress_pct != null && item.progress_pct > 0" class="item-progress">
                            <div class="bar">
                                <div class="fill" :style="{ width: item.progress_pct + '%' }" />
                            </div>
                            <span class="pct">{{ item.progress_pct }}%</span>
                        </div>
                    </div>
                    <div v-if="show_records_novel.length === 0" class="panel-empty">
                        {{ empty_text }}
                    </div>
                </div>
            </el-scrollbar>
        </div>
        <div class="ctx-menu" ref="dev_menu" v-show="is_show_menu">
            <div class="item" @click="relocate_record">重新定位</div>
            <div class="item" @click="del_record">删除记录</div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.HistoryPanel {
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

    .panel-item {
        white-space: normal;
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
}
</style>
