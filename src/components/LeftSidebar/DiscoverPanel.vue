<script setup lang="ts">
// P0-3：「发现」占位面板 —— 在线书源 / 资源入口预留，避免空按钮显得半成品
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
                发现页将提供在线书源与资源入口。<br>
                目前可先在「书架」导入本地 TXT / EPUB 书籍。
            </div>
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
        gap: 10px;
        padding: 24px;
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
}
</style>
