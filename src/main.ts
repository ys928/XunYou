import { createApp } from 'vue';
import { createPinia } from 'pinia';
import router from './router';
import { ElLoading } from 'element-plus';
// 明暗模式 CSS 变量（与 TopBar 在 html 上切换的 dark class 联动）
import 'element-plus/theme-chalk/dark/css-vars.css';
import './style.css';
// P1-4：按需引入组件样式后，用语义色覆盖 Element Plus 设计令牌
import './element-plus-theme.css';
import App from './App.vue';

const pinia = createPinia();
const app = createApp(App);

app.use(pinia);
app.use(router);
app.directive('loading', ElLoading.directive);
app.mount('#app');
