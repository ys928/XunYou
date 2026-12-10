import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

// 书库变更信号：备份导入 / 批量导入等改动画面的操作 bump 版本号，
// 历史面板 watch 该值刷新列表（避免面板间直接依赖）
export const useLibraryStore = defineStore('library', () => {
    const version = ref(0);

    // P2-3：书架展示形态（列表 / 网格）与排序（最近阅读 / 书名 / 进度），本地持久化
    const viewMode = ref<'list' | 'grid'>(load_mode());
    const sort = ref<'recent' | 'title' | 'progress'>(load_sort());

    function load_mode(): 'list' | 'grid' {
        try {
            const v = localStorage.getItem('xunyou.shelf.viewMode');
            if (v === 'grid' || v === 'list') return v;
        } catch { /* ignore */ }
        return 'list';
    }

    function load_sort(): 'recent' | 'title' | 'progress' {
        try {
            const v = localStorage.getItem('xunyou.shelf.sort');
            if (v === 'recent' || v === 'title' || v === 'progress') return v;
        } catch { /* ignore */ }
        return 'recent';
    }

    watch([viewMode, sort], () => {
        try {
            localStorage.setItem('xunyou.shelf.viewMode', viewMode.value);
            localStorage.setItem('xunyou.shelf.sort', sort.value);
        } catch { /* ignore */ }
    });

    // P2-4：书架标签筛选（会话内状态，不持久化；空串 = 全部）
    const filterTag = ref('');

    function bump() {
        version.value += 1;
    }

    return { version, viewMode, sort, filterTag, bump };
})
