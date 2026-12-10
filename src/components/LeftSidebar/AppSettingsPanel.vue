<script setup lang="ts">
// P0-3：应用设置面板 —— 一级导航「设置」的二级内容
// 当前包含原「工具箱」的数据备份能力；阅读排版设置在右侧设置抽屉（P0-4 起为唯一入口）
import Toolbox from './Toolbox.vue';
</script>

<template>
    <div class="AppSettingsPanel panel-shell">
        <div class="panel-title">应用设置</div>
        <div class="section-label">数据备份</div>
        <Toolbox />
        <div class="settings-note">阅读排版设置位于右侧「设置」抽屉</div>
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

    .settings-note {
        padding: 0 16px 16px;
        font-size: 11px;
        line-height: 1.6;
        color: var(--text-color1);
        opacity: 0.8;
    }
}
</style>
