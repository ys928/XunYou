<script setup lang="ts">
import TopBar from './components/TopBar.vue';
import ReaderControls from './components/ReaderControls.vue';
import EncodingPicker from './components/EncodingPicker.vue';
import SettingsDrawer from './components/RightSidebar/SettingsDrawer.vue';
import { onBeforeMount, onMounted, onUnmounted } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { useStyleStore } from './store/style';
import { useCursorStore } from './store/cursor';
import { useLayoutStore } from './store/layout';
import { useChromeAutoHide } from './composables/useChromeAutoHide';

type app_style = {
  font_size: number,
  font_weight: number,
  line_height: number,
  font_family: string,
  reading_mode: 'paged' | 'scroll',
  reading_width?: number,
  page_margin?: number,
  paper?: 'default' | 'sepia' | 'green' | 'dark',
  paragraph_spacing?: number,
  text_indent?: number,
  text_align?: 'left' | 'justify',
}

const style_store = useStyleStore();
const cursor_store = useCursorStore();
const layout_store = useLayoutStore();
// P1-3：专注模式下 chrome 悬停唤出（顶 / 底热区短暂显示，超时隐藏）
const { chrome_top, chrome_bottom } = useChromeAutoHide();

function on_document_keydown(e: KeyboardEvent) {
  if ((e.key === 'f' || e.key === 'F') && e.ctrlKey) {
    e.preventDefault();
  }
  if ((e.key === 'p' || e.key === 'P') && e.ctrlKey) {
    e.preventDefault();
  }
  if ((e.key === 'X' || e.key === 'x') && e.ctrlKey && e.shiftKey) {
    e.preventDefault();
  }
  // P1-1：Ctrl+, 打开/关闭阅读设置抽屉（输入状态下不劫持）
  if ((e.key === ',' || e.key === '<') && e.ctrlKey && !e.altKey && !e.metaKey) {
    if (isTypingTarget(e.target)) return;
    e.preventDefault();
    layout_store.toggle_settings();
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return !!target.closest('input, textarea, .el-dialog, .el-message-box, [contenteditable="true"]');
}

onBeforeMount(async () => {
  const setting = await invoke<app_style>("cfg_app_get_style", {});
  style_store.set(
    setting.font_size,
    setting.font_weight,
    setting.font_family,
    setting.line_height,
    setting.reading_mode ?? 'paged',
    setting.reading_width ?? 780,
    setting.page_margin ?? 40,
    setting.paper ?? 'default',
    setting.paragraph_spacing ?? 7,
    setting.text_indent ?? 20,
    setting.text_align ?? 'left'
  );
});

onMounted(() => {
  document.oncontextmenu = () => {
    return false;
  }
  document.addEventListener("keydown", on_document_keydown);
});

onUnmounted(() => {
  document.removeEventListener("keydown", on_document_keydown);
});
</script>

<template>
  <div class="MainWindow" :style="{ cursor: cursor_store.style }">
    <!-- P1-3：专注模式下 TopBar / 左侧导航随顶部热区悬停短暂显示 -->
    <TopBar v-show="chrome_top" />
    <div class="MainPanel">
      <router-view name="LeftSidebar" v-slot="{ Component }">
        <component :is="Component" v-show="chrome_top" />
      </router-view>
      <router-view v-slot="{ Component }">
        <component :is="Component" />
      </router-view>
      <SettingsDrawer v-show="!layout_store.focusMode" />
    </div>
    <!-- 底部控制条随底部热区悬停显示 -->
    <ReaderControls v-show="chrome_bottom" />
    <EncodingPicker />
  </div>
</template>

<style scoped lang="scss">
.MainWindow {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
  background: var(--base-bgc);
  overflow: hidden;
  user-select: none;

  .MainPanel {
    flex: 1;
    min-height: 0;
    width: 100%;
    display: flex;
    background: var(--base-bgc1);
  }
}
</style>
