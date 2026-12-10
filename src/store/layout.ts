import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

// 一级导航 tab：
// - 常驻五项：library 书架 / discover 发现（占位）/ history 历史 / bookmark 书签 / settings 设置
// - 阅读态附加面板：toc 目录 / find 正文搜索（挂在左二级，不作为一级导航常驻项）
export type NavTab = 'library' | 'discover' | 'history' | 'bookmark' | 'settings' | 'toc' | 'find';

const CORE_TABS: Array<NavTab> = ['library', 'discover', 'history', 'bookmark', 'settings'];

const KEY_NAV_TAB = 'xunyou.layout.navTab';
const KEY_NAV_COLLAPSED = 'xunyou.layout.navCollapsed';
const KEY_SECONDARY_OPEN = 'xunyou.layout.secondaryOpen';
const KEY_SECONDARY_WIDTH = 'xunyou.layout.secondaryWidth';
const KEY_TURN_ZONE_ENABLED = 'xunyou.layout.turnZoneEnabled';
const KEY_TURN_ZONE_WIDTH = 'xunyou.layout.turnZoneWidth';
const KEY_CHROME_AUTOHIDE = 'xunyou.layout.chromeAutoHide';

function load_nav_tab(): NavTab {
    try {
        const saved = localStorage.getItem(KEY_NAV_TAB) as NavTab | null;
        // toc / find 是阅读态面板，启动时（未打开书）回落到书架
        if (saved && CORE_TABS.includes(saved)) return saved;
    } catch {
        // localStorage 不可用时走默认值
    }
    return 'library';
}

function load_bool(key: string, fallback: boolean): boolean {
    try {
        const saved = localStorage.getItem(key);
        if (saved === '1') return true;
        if (saved === '0') return false;
    } catch {
        // ignore
    }
    return fallback;
}

function save_bool(key: string, value: boolean) {
    try {
        localStorage.setItem(key, value ? '1' : '0');
    } catch {
        // ignore
    }
}

function load_number(key: string, fallback: number): number {
    try {
        const saved = localStorage.getItem(key);
        if (saved !== null) {
            const n = Number(saved);
            if (Number.isFinite(n)) return n;
        }
    } catch {
        // ignore
    }
    return fallback;
}

// P0-1：应用工作状态与布局骨架状态显式建模
// - TopBar + (NavRail + SecondaryPane) + Reader + SettingsDrawer 的显隐 / 宽度都从这里取
// - 布局偏好（navTab / navCollapsed / secondaryOpen）本地持久化，刷新后恢复
export const useLayoutStore = defineStore('layout', () => {
    // 当前一级导航（含阅读态附加面板 toc / find）
    const navTab = ref<NavTab>(load_nav_tab());

    // 左侧二级内容区是否展开（可独立关闭，释放阅读宽度）
    const secondaryOpen = ref(load_bool(KEY_SECONDARY_OPEN, true));

    // NavRail 折叠：只保留图标列
    const navCollapsed = ref(load_bool(KEY_NAV_COLLAPSED, false));

    // 右侧阅读设置抽屉（P0-4 落地 UI，同一时间最多一个右抽屉）
    const settingsOpen = ref(false);

    // 专注阅读模式：隐藏 TopBar / 左侧导航 / 底部控制条（原 show.immersive 语义）
    const focusMode = ref(false);

    // 左侧二级面板宽度（px，拖拽分隔线调整）
    const secondaryWidth = ref(load_number(KEY_SECONDARY_WIDTH, 240));

    // P1-6：翻页热区（左右竖条）可关闭 / 可调宽（px）
    const turnZoneEnabled = ref(load_bool(KEY_TURN_ZONE_ENABLED, true));
    const turnZoneWidth = ref(load_number(KEY_TURN_ZONE_WIDTH, 72));

    // P1-6：阅读态 chrome 自动隐藏（顶 / 底热区悬停唤出，静止超时隐藏）
    // 专注模式（focusMode）下无论该开关如何都启用悬停唤出
    const chromeAutoHide = ref(load_bool(KEY_CHROME_AUTOHIDE, false));

    watch(
        [navTab, secondaryOpen, navCollapsed, secondaryWidth, turnZoneEnabled, turnZoneWidth, chromeAutoHide],
        () => {
            save_bool(KEY_NAV_COLLAPSED, navCollapsed.value);
            save_bool(KEY_SECONDARY_OPEN, secondaryOpen.value);
            save_bool(KEY_TURN_ZONE_ENABLED, turnZoneEnabled.value);
            save_bool(KEY_CHROME_AUTOHIDE, chromeAutoHide.value);
            try {
                localStorage.setItem(KEY_NAV_TAB, navTab.value);
                localStorage.setItem(KEY_SECONDARY_WIDTH, String(secondaryWidth.value));
                localStorage.setItem(KEY_TURN_ZONE_WIDTH, String(turnZoneWidth.value));
            } catch {
                // ignore
            }
        },
    );

    function set_nav_tab(tab: NavTab) {
        navTab.value = tab;
    }

    function open_secondary(tab?: NavTab) {
        if (tab) navTab.value = tab;
        secondaryOpen.value = true;
    }

    function close_secondary() {
        secondaryOpen.value = false;
    }

    function toggle_secondary() {
        secondaryOpen.value = !secondaryOpen.value;
    }

    function toggle_nav_collapsed() {
        navCollapsed.value = !navCollapsed.value;
    }

    function set_settings_open(open: boolean) {
        settingsOpen.value = open;
    }

    function toggle_settings() {
        settingsOpen.value = !settingsOpen.value;
    }

    function set_focus_mode(on: boolean) {
        focusMode.value = on;
    }

    function toggle_focus_mode() {
        focusMode.value = !focusMode.value;
    }

    return {
        navTab,
        secondaryOpen,
        navCollapsed,
        settingsOpen,
        focusMode,
        secondaryWidth,
        turnZoneEnabled,
        turnZoneWidth,
        chromeAutoHide,
        set_nav_tab,
        open_secondary,
        close_secondary,
        toggle_secondary,
        toggle_nav_collapsed,
        set_settings_open,
        toggle_settings,
        set_focus_mode,
        toggle_focus_mode,
    };
});
