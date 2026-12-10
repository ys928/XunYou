<script setup lang="ts">
import Titlebar from './components/Titlebar.vue';
import Statusbar from './components/Statusbar.vue';
import EncodingPicker from './components/EncodingPicker.vue';
import { onBeforeMount, onMounted, onUnmounted } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { useStyleStore } from './store/style';
import { useCursorStore } from './store/cursor';
import { useLayoutStore } from './store/layout';

type app_style = {
  font_size: number,
  font_weight: number,
  line_height: number,
  font_family: string,
  reading_mode: 'paged' | 'scroll',
  reading_width?: number,
  page_margin?: number,
  paper?: 'default' | 'sepia' | 'green' | 'dark',
}

const style_store = useStyleStore();
const cursor_store = useCursorStore();
const layout_store = useLayoutStore();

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
    setting.paper ?? 'default'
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
    <Titlebar v-show="!layout_store.focusMode" name="寻幽" />
    <div class="MainPanel">
      <router-view name="LeftSidebar" v-slot="{ Component }">
        <component :is="Component" v-show="!layout_store.focusMode" />
      </router-view>
      <router-view v-slot="{ Component }">
        <component :is="Component" />
      </router-view>
      <router-view name="RightSidebar" v-slot="{ Component }">
        <component :is="Component" v-show="!layout_store.focusMode" />
      </router-view>
    </div>
    <Statusbar v-show="!layout_store.focusMode" />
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
