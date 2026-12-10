<script setup lang="ts">
import { ref } from 'vue';
import { Novel } from '../../api/novel';
import { useLibraryStore } from '../../store/library';
import { ElMessage, ElMessageBox } from 'element-plus';
import * as dialog from '@tauri-apps/plugin-dialog';

const library_store = useLibraryStore();
const busy = ref(false);

// 导出：整份配置（书库、进度、书签、设置）写为 JSON 备份文件
async function export_backup() {
    if (busy.value) return;
    const path = await dialog.save({
        defaultPath: 'xunyou-backup.json',
        filters: [{ name: '寻幽备份', extensions: ['json'] }],
    });
    if (!path) return;
    busy.value = true;
    try {
        await Novel.backup_export(path);
        ElMessage.success('备份已导出');
    } catch (e) {
        await dialog.message(String(e), { title: '导出失败', kind: 'error' });
    } finally {
        busy.value = false;
    }
}

// 导入：全量替换当前配置（二次确认后执行）
async function import_backup() {
    if (busy.value) return;
    const selected = await dialog.open({
        multiple: false,
        filters: [{ name: '寻幽备份', extensions: ['json'] }],
    });
    if (!selected || Array.isArray(selected)) return;
    const ret = await ElMessageBox.confirm(
        '导入将全量替换当前配置（包括书库、阅读进度、书签与设置），且不可恢复。确定继续？',
        '导入备份',
        {
            confirmButtonText: '导入',
            cancelButtonText: '取消',
            type: 'warning',
        },
    );
    if (ret !== 'confirm') return;
    busy.value = true;
    try {
        const count = await Novel.backup_import(selected);
        library_store.bump();
        ElMessage.success(count > 0 ? `已导入 ${count} 本书籍记录` : '已导入（书库为空）');
    } catch (e) {
        await dialog.message(String(e), { title: '导入失败', kind: 'error' });
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <div class="Toolbox">
        <div class="tools-group">
            <div class="tool-card">
                <div class="tool-name">备份个人数据</div>
                <div class="tool-desc">导出书库、阅读进度、书签与设置为 JSON 文件</div>
                <button class="tool-btn" :disabled="busy" @click="export_backup">导出备份</button>
            </div>
            <div class="tool-card">
                <div class="tool-name">从备份恢复</div>
                <div class="tool-desc">导入备份并全量替换当前配置（导入前会二次确认）</div>
                <button class="tool-btn" :disabled="busy" @click="import_backup">导入备份</button>
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.Toolbox {
    flex: 1;
    min-height: 0;
    overflow-y: auto;

    .tools-group {
        padding: 4px 12px 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }

    .tool-card {
        padding: 12px;
        border-radius: var(--radius-md);
        border: 1px solid var(--border-color);
        background: var(--surface-raised);
        display: flex;
        flex-direction: column;
        gap: 6px;

        .tool-name {
            font-size: 13px;
            color: var(--text-color);
            font-weight: 500;
        }

        .tool-desc {
            font-size: 12px;
            color: var(--text-color1);
            line-height: 1.5;
        }

        .tool-btn {
            margin-top: 4px;
            padding: 6px 0;
            border: 1px solid var(--border-color);
            border-radius: var(--radius-sm);
            background: var(--surface);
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
}
</style>
