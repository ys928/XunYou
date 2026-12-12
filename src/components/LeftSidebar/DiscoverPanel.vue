<script setup lang="ts">
// P0-3 / P2-9：「发现」占位页 —— 在线书源 / 资源入口预留说明，避免空按钮显得半成品；
// 提供本地导入快捷入口，未打开书也能从发现页一步进入书架。
import { ref } from 'vue';
import { useLibraryStore } from '../../store/library';
import { useLayoutStore } from '../../store/layout';
import { ElMessage, ElIcon } from 'element-plus';
import * as dialog from '@tauri-apps/plugin-dialog';
import { import_to_library, import_result_message } from '../../composables/useBookImport';

const library_store = useLibraryStore();
const layout_store = useLayoutStore();
const importing = ref(false);

async function import_books() {
    if (importing.value) return;
    importing.value = true;
    try {
        const outcome = await import_to_library('library');
        if (!outcome) return;
        library_store.bump();
        const msg = import_result_message(outcome.added);
        if (outcome.added > 0) ElMessage.success(`${msg}，已为你打开书架`);
        else ElMessage.info(msg);
        layout_store.open_secondary('library');
    } catch (e) {
        await dialog.message(String(e), { title: '导入失败', kind: 'error' });
    } finally {
        importing.value = false;
    }
}
</script>

<template>
    <div class="DiscoverPanel panel-shell">
        <div class="panel-title">发现</div>
        <div class="discover-body">
            <div class="discover-icon">
                <el-icon size="28">
                    <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                        <path
                            d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-5.5-2.5l4.16-9.9c.2-.48.9-.48 1.1 0l4.16 9.9c.21.5-.3.99-.79.77L11 15.5l-3.71 1.77c-.49.22-1-.27-.79-.77z"
                            fill="currentColor"
                        />
                    </svg>
                </el-icon>
            </div>
            <div class="discover-title">在线书源即将到来</div>
            <div class="discover-desc">
                发现页计划提供在线书源与资源入口，目前仍在规划中。<br>
                现阶段可以先导入本地 TXT / EPUB 书籍开始阅读：
            </div>
            <button class="discover-import" :disabled="importing" @click="import_books">
                {{ importing ? '导入中…' : '导入' }}
            </button>
            <button class="discover-shelf" @click="layout_store.open_secondary('library')">打开书架</button>
        </div>
    </div>
</template>

<style scoped lang="scss">
.DiscoverPanel {
    .discover-body {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
        padding: 24px 20px;
        text-align: center;
    }

    .discover-icon {
        color: var(--text-color1);
        opacity: 0.6;
    }

    .discover-title {
        font-size: 13px;
        font-weight: 500;
        color: var(--text-color);
    }

    .discover-desc {
        font-size: 12px;
        line-height: 1.7;
        color: var(--text-color1);
    }

    .discover-import {
        margin-top: 6px;
        padding: 6px 18px;
        border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--border-color));
        border-radius: var(--radius-sm);
        background: var(--accent-soft);
        color: var(--accent-strong);
        font-size: 12px;
        cursor: pointer;
        transition: background-color 0.18s var(--ease), color 0.18s var(--ease);

        &:hover:not(:disabled) {
            background: color-mix(in srgb, var(--accent) 24%, transparent);
        }

        &:disabled {
            opacity: 0.6;
            cursor: default;
        }
    }

    .discover-shelf {
        padding: 5px 14px;
        border: none;
        background: transparent;
        color: var(--text-color1);
        font-size: 12px;
        cursor: pointer;
        text-decoration: underline;
        text-underline-offset: 3px;

        &:hover {
            color: var(--accent-strong);
        }
    }
}
</style>