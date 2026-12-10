import { defineStore } from 'pinia'
import { ref } from 'vue'

// 书库变更信号：备份导入 / 批量导入等改动画面的操作 bump 版本号，
// 历史面板 watch 该值刷新列表（避免面板间直接依赖）
export const useLibraryStore = defineStore('library', () => {
    const version = ref(0);

    function bump() {
        version.value += 1;
    }

    return { version, bump };
})
