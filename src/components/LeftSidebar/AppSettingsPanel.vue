<script setup lang="ts">
// P0-3：应用设置面板 —— 一级导航「设置」的二级内容
// 当前包含原「工具箱」的数据备份能力；阅读排版设置在右侧设置抽屉（P0-4 起为唯一入口）
import Toolbox from './Toolbox.vue';
import { useLayoutStore } from '../../store/layout';
import { ElIcon } from 'element-plus';
import { Setting } from '@element-plus/icons-vue';

const layout_store = useLayoutStore();
</script>

<template>
    <div class="AppSettingsPanel panel-shell">
        <div class="panel-title">应用设置</div>
        <div class="section-label">阅读排版</div>
        <div class="drawer-entry">
            <button class="entry-btn" @click="layout_store.set_settings_open(true)">
                <el-icon size="14"><Setting /></el-icon>
                <span>打开阅读设置抽屉</span>
            </button>
        </div>
        <div class="section-label">数据备份</div>
        <Toolbox />
    </div>
</template>

<style scoped lang="scss">
.AppSettingsPanel {
    .section-label {
        flex-shrink: 0;
        padding: 2px 16px 6px;
        font-size: 11px;
        letter-spacing: 0.06em;
        color: var(--text-color1);
    }

    .drawer-entry {
        flex-shrink: 0;
        padding: 0 12px 10px;

        .entry-btn {
            width: 100%;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            padding: 6px 0;
            border: 1px solid var(--border-color);
            border-radius: var(--radius-sm);
            background: var(--surface-raised);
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
}
</style>

