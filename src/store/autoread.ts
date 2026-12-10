import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { useNovelStore } from './novel';

const KEY_ENABLED = 'xunyou.autoread.enabled';
const KEY_SPEED = 'xunyou.autoread.speed';

function load_enabled(): boolean {
    try {
        return localStorage.getItem(KEY_ENABLED) === '1';
    } catch {
        return false;
    }
}

function load_speed(): number {
    try {
        const n = Number(localStorage.getItem(KEY_SPEED));
        if (Number.isFinite(n) && n >= 0.5 && n <= 30) return n;
    } catch {
        // ignore
    }
    return 4;
}

// P2-7：自动阅读 —— 滚动模式定时滚动、分页模式定时翻页，速度可调。
// 阅读器组件通过 register_step 注册单步动作（最新注册者优先），
// 定时器统一由本 store 驱动：关书自动停止，开关与速度本地持久化。
export const useAutoReadStore = defineStore('autoread', () => {
    const novel_store = useNovelStore();

    const enabled = ref(load_enabled());
    // 速度：秒/步（滚动模式为每次滚动间隔，分页模式为每页停留时间）
    const speed = ref(load_speed());

    let timer: number | undefined;
    let step_fn: (() => void) | null = null;

    function register_step(fn: () => void): () => void {
        step_fn = fn;
        return () => {
            if (step_fn === fn) step_fn = null;
        };
    }

    function stop_timer() {
        if (timer !== undefined) {
            window.clearInterval(timer);
            timer = undefined;
        }
    }

    function start_timer() {
        stop_timer();
        timer = window.setInterval(() => {
            if (!novel_store.isopen || !step_fn) return;
            step_fn();
        }, Math.max(0.5, speed.value) * 1000);
    }

    watch([enabled, speed], () => {
        try {
            localStorage.setItem(KEY_ENABLED, enabled.value ? '1' : '0');
            localStorage.setItem(KEY_SPEED, String(speed.value));
        } catch {
            // ignore
        }
        if (enabled.value && novel_store.isopen) start_timer();
        else stop_timer();
    });

    // 关书即停（重开书后需手动/由开关重新启动）
    watch(
        () => novel_store.isopen,
        (open) => {
            if (!open) stop_timer();
            else if (enabled.value) start_timer();
        },
    );

    function set_enabled(on: boolean) {
        enabled.value = on;
    }

    function set_speed(v: number) {
        speed.value = Math.min(30, Math.max(0.5, v));
    }

    return { enabled, speed, register_step, set_enabled, set_speed };
});
