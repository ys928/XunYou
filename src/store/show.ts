import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useLayoutStore } from './layout'

export const useShowStore = defineStore('show', () => {
    // 中心提示信息
    const show_prompt = ref(true);

    // 中心加载动图
    const show_loading = ref(false);

    // M5 沉浸式阅读 → P0-1 演进为 layout.focusMode。
    // immersive 保留为兼容别名（读 / 写都代理到 layout store），旧调用点逐步迁移后移除
    const layout_store = useLayoutStore();
    const immersive = computed(() => layout_store.focusMode);

    function set_prompt(show: boolean) {
        show_prompt.value = show;
    }

    function set_loading(show: boolean) {
        show_loading.value = show;
    }

    function set_immersive(show: boolean) {
        layout_store.set_focus_mode(show);
    }

    function toggle_immersive() {
        layout_store.toggle_focus_mode();
    }

    return { show_loading, show_prompt, immersive, set_loading, set_prompt, set_immersive, toggle_immersive };
})
