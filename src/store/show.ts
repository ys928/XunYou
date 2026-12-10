import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useShowStore = defineStore('show', () => {
    // 中心提示信息
    const show_prompt = ref(true);

    // 中心加载动图
    const show_loading = ref(false);

    // M5 沉浸式阅读：隐藏顶栏 / 侧栏 / 状态栏，单击阅读区切换
    const immersive = ref(false);

    function set_prompt(show: boolean) {
        show_prompt.value = show;
    }

    function set_loading(show: boolean) {
        show_loading.value = show;
    }

    function set_immersive(show: boolean) {
        immersive.value = show;
    }

    function toggle_immersive() {
        immersive.value = !immersive.value;
    }

    return { show_loading, show_prompt, immersive, set_loading, set_prompt, set_immersive, toggle_immersive };
})
