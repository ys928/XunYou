<script setup lang="ts">
import TopBar from './components/TopBar.vue';
import ReaderControls from './components/ReaderControls.vue';
import EncodingPicker from './components/EncodingPicker.vue';
import SettingsDrawer from './components/RightSidebar/SettingsDrawer.vue';
import BookmarkQuickAdd from './components/BookmarkQuickAdd.vue';
import BookImportFlow from './components/import/BookImportFlow.vue';
import FocusModeIndicator from './components/FocusModeIndicator.vue';
import { onBeforeMount, onMounted, onUnmounted, ref } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { useStyleStore } from './store/style';
import { useCursorStore } from './store/cursor';
import { useLayoutStore } from './store/layout';
import { useChromeAutoHide } from './composables/useChromeAutoHide';
import { useHotkeys } from './composables/useHotkeys';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';

type app_style = {
  font_size: number,
  font_weight: number,
  line_height: number,
  font_family: string,
  reading_mode: 'paged' | 'scroll',
  reading_width?: number,
  page_margin?: number,
  paper?: 'default' | 'classic' | 'sepia' | 'parchment' | 'green' | 'darkgreen' | 'dark' | 'custom',
  paragraph_spacing?: number,
  text_indent?: number,
  text_align?: 'left' | 'justify',
  custom_bg?: string | null,
  custom_fg?: string | null,
}

const style_store = useStyleStore();
const cursor_store = useCursorStore();
const layout_store = useLayoutStore();
// P2-6：一键加书签对话框
const bookmark_quick_add = ref<InstanceType<typeof BookmarkQuickAdd> | null>(null);
// P1-3：专注模式下 chrome 悬停唤出（顶 / 底热区短暂显示，超时隐藏）
const { chrome_top, chrome_bottom } = useChromeAutoHide();

// P1-4：全局默认快捷键统一注册（Ctrl+F / Ctrl+B / Ctrl+J / Ctrl+, / F11 / Esc）。
// 各阅读器的翻页 / 滚动键在对应阅读器组件内注册；输入框内不劫持由注册表统一处理。
const { register } = useHotkeys();

register({
  id: 'global.find',
  keys: 'Ctrl+F',
  label: '正文搜索',
  combo: { key: 'f', ctrl: true },
  handler: () => {
    // 开关语义：已处于搜索面板再按收起
    if (layout_store.navTab === 'find' && layout_store.secondaryOpen) {
      layout_store.close_secondary();
    } else {
      layout_store.open_secondary('find');
    }
  },
});

// P2-6：Ctrl+B 改为「在当前位置一键加书签」（弹备注输入框，可留空）；
// 书签面板从左侧导航栏进入
register({
  id: 'global.bookmark-add',
  keys: 'Ctrl+B',
  label: '在当前位置添加书签',
  combo: { key: 'b', ctrl: true },
  handler: () => bookmark_quick_add.value?.quick_add(),
});

register({
  id: 'global.toc',
  keys: 'Ctrl+J',
  label: '目录面板',
  combo: { key: 'j', ctrl: true },
  handler: () => {
    // 开关语义：已处于目录面板再按收起（与 Rail 点击行为一致）
    if (layout_store.navTab === 'toc' && layout_store.secondaryOpen) {
      layout_store.close_secondary();
    } else {
      layout_store.open_secondary('toc');
    }
  },
});

register({
  id: 'global.settings',
  keys: 'Ctrl+,',
  label: '阅读设置',
  combo: { key: ',', ctrl: true },
  handler: () => layout_store.toggle_settings(),
});

register({
  id: 'global.fullscreen',
  keys: 'F11',
  label: '全屏切换',
  combo: { key: 'F11' },
  handler: () => {
    const win = getCurrentWebviewWindow();
    void win.isFullscreen().then((fs) => win.setFullscreen(!fs));
  },
});

// Esc：先关右侧抽屉，再退专注
register({
  id: 'global.escape',
  keys: 'Esc',
  label: '关闭抽屉 / 退出专注',
  combo: { key: 'Escape' },
  handler: () => {
    if (layout_store.settingsOpen) {
      layout_store.set_settings_open(false);
      return;
    }
    if (layout_store.focusMode) {
      layout_store.set_focus_mode(false);
    }
  },
});

// 浏览器默认行为抑制（打印 / devtools 快捷键），不属于功能快捷键，不进设置页键位表
function on_document_keydown(e: KeyboardEvent) {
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
    setting.paper ?? 'default',
    setting.paragraph_spacing ?? 7,
    setting.text_indent ?? 20,
    setting.text_align ?? 'left',
    setting.custom_bg ?? null,
    setting.custom_fg ?? null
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
    <!-- P2-6：Ctrl+B 一键加书签 -->
    <BookmarkQuickAdd ref="bookmark_quick_add" />
    <BookImportFlow />
    <FocusModeIndicator />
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
