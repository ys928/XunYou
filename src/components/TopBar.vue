<script setup lang="ts">
import { computed, nextTick, onMounted, ref, Ref } from "vue";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { invoke } from "@tauri-apps/api/core";
import { useNovelStore } from "../store/novel";
import { useCursorStore } from "../store/cursor";
import { useLayoutStore } from "../store/layout";
import { Novel, LibraryRecord } from "../api/novel";
import { Sunny, Moon, Reading, Setting } from "@element-plus/icons-vue"
import { ElMessage, ElSwitch, ElIcon } from 'element-plus'

const appWindow = getCurrentWebviewWindow()
const novel_store = useNovelStore();
const cursor_store = useCursorStore();
const layout_store = useLayoutStore();
const style_mode = ref(false);

// 最近阅读列表（点击书名弹出）
const recent_records = ref([]) as Ref<Array<LibraryRecord>>;
const recent_loading = ref(false);
const recent_popover_visible = ref(false);

onMounted(async () => {
    await nextTick();
    const theme = await invoke("cfg_get_app_theme");
    if (theme == "dark") {
        style_mode.value = true;
    } else {
        style_mode.value = false;
    }
    loadTheme();
});

// 当前章节标题：TXT 用 show_chapter，EPUB 用目录中当前 spine 的标题
const chapter_title = computed(() => {
    if (!novel_store.isopen) return '';
    if (novel_store.format === 'epub') {
        return novel_store.cata.find(c => c.idx === novel_store.cur_ch_idx)?.title || '未命名章节';
    }
    return novel_store.show_chapter.title || '未命名章节';
});

// P0-2：「书架」按钮切到书架状态（左二级展示书架内容）
function go_library() {
    layout_store.open_secondary('library');
}

async function load_recent_records() {
    if (recent_loading.value) return;
    recent_loading.value = true;
    try {
        recent_records.value = await Novel.check_missing();
    } catch {
        recent_records.value = [];
    } finally {
        recent_loading.value = false;
    }
}

async function open_recent(item: LibraryRecord) {
    recent_popover_visible.value = false;
    if (item.path_missing) {
        ElMessage.warning('该书籍文件已丢失，请在书架 / 历史中右键重新定位');
        return;
    }
    await novel_store.open(item.path);
}

async function WinClose() {
    appWindow.close();
}
async function WinMin() {
    appWindow.minimize();
}
async function WinTogMax() {
    appWindow.toggleMaximize();
}

function loadTheme() {
    const existingLink = document.querySelector('#theme-style');
    if (existingLink) {
        existingLink.parentNode?.removeChild(existingLink);
    }
    const link = document.createElement('link');
    link.id = 'theme-style';
    link.rel = 'stylesheet';
    link.type = 'text/css';
    if (style_mode.value == false) {
        localStorage.setItem('style_mode', 'light');
        document.documentElement.classList.remove('dark');
        document.documentElement.classList.add('light');
        invoke("cfg_set_app_theme", { theme: 'light' });
    } else {
        localStorage.setItem('style_mode', 'dark');
        document.documentElement.classList.remove('light');
        document.documentElement.classList.add('dark');
        invoke("cfg_set_app_theme", { theme: 'dark' });
    }
    document.head.appendChild(link);
}

function change_theme() {
    if (style_mode.value == false) {
        ElMessage.success("白日模式");
    } else {
        ElMessage.success("黑夜模式");
    }
    loadTheme();
}
</script>

<template>
    <div class="TopBar" data-tauri-drag-region @mouseenter="cursor_store.set_style('default')">
        <div class="app_info">
            <img src="/src/assets/app-icon.png" alt="app-icon">
            <span data-tauri-drag-region class="brand">寻幽</span>
            <button
                class="shelf-btn"
                title="书架"
                @click="go_library"
            >
                <el-icon size="15"><Reading /></el-icon>
                <span>书架</span>
            </button>
        </div>
        <div data-tauri-drag-region class="app_title">
            <template v-if="novel_store.isopen">
                <el-popover
                    v-model:visible="recent_popover_visible"
                    placement="bottom"
                    :width="320"
                    trigger="click"
                    @show="load_recent_records"
                >
                    <template #reference>
                        <button class="book-title-btn" title="点击查看最近阅读">
                            <span class="novel-name">{{ novel_store.name }}</span>
                        </button>
                    </template>
                    <div class="recent-panel">
                        <div class="recent-head">最近阅读</div>
                        <div class="recent-list">
                            <div
                                v-for="item in recent_records"
                                :key="item.book_id"
                                class="recent-item"
                                :title="item.path"
                                @click="open_recent(item)"
                            >
                                <span class="fmt-badge" :class="item.format">{{ item.format === 'epub' ? 'EPUB' : 'TXT' }}</span>
                                <span class="item-name">{{ item.name }}</span>
                                <span v-if="item.progress_pct != null && item.progress_pct > 0" class="item-pct">{{ item.progress_pct }}%</span>
                            </div>
                            <div v-if="!recent_loading && recent_records.length === 0" class="recent-empty">
                                暂无阅读记录
                            </div>
                        </div>
                    </div>
                </el-popover>
                <span class="sep">›</span>
                <span class="chapter-name">{{ chapter_title }}</span>
            </template>
            <span v-else class="placeholder">静读一页书</span>
        </div>
        <div class="app_opt">
            <button
                class="opt-icon-btn"
                :class="{ active: layout_store.settingsOpen }"
                title="阅读设置"
                @click="layout_store.toggle_settings()"
            >
                <el-icon size="16"><Setting /></el-icon>
            </button>
            <el-switch
                v-model="style_mode"
                @change="change_theme"
                :active-action-icon="Moon"
                :inactive-action-icon="Sunny"
                class="theme-switch"
            />
            <div class="mmc">
                <button class="win-btn min" title="最小化" @click="WinMin">
                    <el-icon size="14">
                        <svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
                            <path d="M872 474H152c-4.4 0-8 3.6-8 8v60c0 4.4 3.6 8 8 8h720c4.4 0 8-3.6 8-8v-60c0-4.4-3.6-8-8-8z" fill="currentColor" />
                        </svg>
                    </el-icon>
                </button>
                <button class="win-btn max" title="最大化" @click="WinTogMax">
                    <el-icon size="14">
                        <svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">
                            <path d="M4.5 3A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13h7a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 11.5 3h-7zm0 1h7a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-7a.5.5 0 0 1 .5-.5z" fill="currentColor" />
                        </svg>
                    </el-icon>
                </button>
                <button class="win-btn close" title="关闭" @click="WinClose">
                    <el-icon size="14">
                        <svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
                            <path d="M289.94 256l95-95A24 24 0 0 0 351 127l-95 95l-95-95a24 24 0 0 0-34 34l95 95l-95 95a24 24 0 1 0 34 34l95-95l95 95a24 24 0 0 0 34-34z" fill="currentColor" />
                        </svg>
                    </el-icon>
                </button>
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.TopBar {
    height: var(--titlebar-h);
    min-height: var(--titlebar-h);
    padding: 0 4px 0 10px;
    display: grid;
    grid-template-columns: 1fr minmax(0, 2fr) 1fr;
    align-items: center;
    background: var(--base-bgc);
    border-bottom: 1px solid var(--border-color);

    .app_info {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;

        img {
            width: 20px;
            height: 20px;
            border-radius: 4px;
        }

        .brand {
            font-size: 13px;
            font-weight: 500;
            letter-spacing: 0.08em;
            color: var(--text-color);
        }

        .shelf-btn {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 3px 10px;
            border: none;
            border-radius: var(--radius-sm);
            background: transparent;
            color: var(--text-color1);
            font-size: 12px;
            cursor: pointer;
            transition: background-color 0.18s var(--ease), color 0.18s var(--ease);

            &:hover {
                background: var(--hover-color);
                color: var(--text-color);
            }
        }
    }

    .app_title {
        min-width: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        font-size: 12px;
        color: var(--text-color1);

        .book-title-btn {
            max-width: 260px;
            padding: 2px 8px;
            border: none;
            border-radius: var(--radius-sm);
            background: transparent;
            cursor: pointer;
            transition: background-color 0.18s var(--ease);

            &:hover {
                background: var(--hover-color);
            }
        }

        .novel-name {
            display: inline-block;
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            color: var(--text-color);
            font-weight: 500;
            font-size: 12px;
        }

        .sep {
            color: var(--text-color1);
            opacity: 0.6;
        }

        .chapter-name {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .placeholder {
            opacity: 0.7;
            letter-spacing: 0.08em;
        }
    }

    .app_opt {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;

        .opt-icon-btn {
            width: 28px;
            height: 28px;
            border: none;
            border-radius: var(--radius-sm);
            background: transparent;
            color: var(--text-color1);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: background-color 0.18s var(--ease), color 0.18s var(--ease);

            &:hover,
            &.active {
                background: var(--hover-color);
                color: var(--text-color);
            }
        }

        .theme-switch {
            --el-switch-on-color: #2a313b;
            --el-switch-off-color: #dfe4ea;
            height: 22px;
        }

        :deep(.el-switch__core) {
            border: 1px solid var(--border-color);
        }

        .mmc {
            display: flex;
            height: var(--titlebar-h);

            .win-btn {
                width: 42px;
                height: 100%;
                border: none;
                background: transparent;
                color: var(--text-color1);
                display: inline-flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                transition: background-color 0.15s var(--ease), color 0.15s var(--ease);

                &:hover {
                    background: var(--hover-color);
                    color: var(--text-color);
                }

                &.close:hover {
                    background: var(--error-color);
                    color: #fff;
                }
            }
        }
    }
}

.recent-panel {
    .recent-head {
        font-size: 12px;
        font-weight: 500;
        color: var(--text-color);
        padding: 2px 4px 8px;
    }

    .recent-list {
        max-height: 320px;
        overflow-y: auto;
    }

    .recent-item {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 7px 8px;
        border-radius: var(--radius-sm);
        cursor: pointer;
        color: var(--text-color1);
        font-size: 13px;
        transition: background-color 0.15s var(--ease), color 0.15s var(--ease);

        &:hover {
            background: var(--hover-color);
            color: var(--text-color);
        }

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
            flex: 1;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .item-pct {
            flex-shrink: 0;
            font-size: 11px;
            font-variant-numeric: tabular-nums;
            color: var(--text-color1);
        }
    }

    .recent-empty {
        padding: 16px 0;
        text-align: center;
        font-size: 12px;
        color: var(--text-color1);
    }
}
</style>
