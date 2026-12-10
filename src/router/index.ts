import { createMemoryHistory, createRouter } from 'vue-router'
import LeftSidbarView from '../views/LeftSidebarView.vue'
import CenterView from '../views/CenterView.vue'

// P0-4：右侧固定栏已移除；阅读设置改为 App.vue 中的 SettingsDrawer（按需展开）
const router = createRouter({
    history: createMemoryHistory(),
    routes: [
        {
            path: '/',
            components: {
                default: CenterView,
                LeftSidebar: LeftSidbarView,
            }
        }
    ],
})

export default router;
