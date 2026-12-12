<script setup lang="ts">
</script>

<template>
  <div class="Init_info">
    <div class="shortcuts">
      <div class="row"><span class="keys">Ctrl + O</span><span class="desc">打开书籍</span></div>
      <div class="row"><span class="keys">Ctrl + X</span><span class="desc">关闭当前</span></div>
      <div class="row"><span class="keys">← / ↑</span><span class="desc">上一页</span></div>
      <div class="row"><span class="keys">→ / ↓</span><span class="desc">下一页</span></div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.Init_info {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
  background: var(--page-bg);

  .shortcuts {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .row {
    display: flex;
    align-items: baseline;
    gap: 20px;
    font-size: 13px;
    line-height: 1.4;
  }

  .keys {
    flex: 0 0 7.75rem;
    text-align: right;
    color: var(--text-color1);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .desc {
    flex: 0 0 auto;
    text-align: left;
    color: var(--text-color);
    white-space: nowrap;
  }
}
</style>
