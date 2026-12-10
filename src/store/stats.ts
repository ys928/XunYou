import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { useNovelStore } from './novel';

const KEY = 'xunyou.stats.v1';
// 心跳粒度：每 15 秒累计一次（页面隐藏时暂停）
const HEARTBEAT_MS = 15_000;

type StatsData = {
    /** 按天累计的阅读秒数（key = YYYY-MM-DD） */
    days: Record<string, number>;
    /** 按书籍累计的阅读秒数 */
    books: Record<string, number>;
};

function empty_data(): StatsData {
    return { days: {}, books: {} };
}

function load(): StatsData {
    try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return empty_data();
        const parsed = JSON.parse(raw) as StatsData;
        return {
            days: parsed.days ?? {},
            books: parsed.books ?? {},
        };
    } catch {
        return empty_data();
    }
}

function today_key(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// P2-8：阅读统计 —— 本地聚合（localStorage），打开书且页面可见时按心跳累计。
// 不做任何网络上报；数据随浏览器存储清理而丢失属于可接受行为。
export const useStatsStore = defineStore('stats', () => {
    const novel_store = useNovelStore();

    const data = load();
    // 响应式出口：今日秒数（心跳时刷新）
    const today_seconds = ref(data.days[today_key()] ?? 0);
    const total_seconds = ref(Object.values(data.days).reduce((a, b) => a + b, 0));

    function persist() {
        try {
            localStorage.setItem(KEY, JSON.stringify(data));
        } catch {
            // ignore
        }
    }

    function tick() {
        if (!novel_store.isopen) return;
        if (document.visibilityState !== 'visible') return;
        const book_id = novel_store.book_id;
        if (!book_id) return;
        const day = today_key();
        data.days[day] = (data.days[day] ?? 0) + HEARTBEAT_MS / 1000;
        data.books[book_id] = (data.books[book_id] ?? 0) + HEARTBEAT_MS / 1000;
        today_seconds.value = data.days[day];
        total_seconds.value += HEARTBEAT_MS / 1000;
        persist();
    }

    let timer: number | undefined;
    function ensure_timer() {
        if (timer !== undefined) return;
        timer = window.setInterval(tick, HEARTBEAT_MS);
        // 页面隐藏期间错过的窗口期不补计；恢复可见时下个心跳自然恢复
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') tick();
        });
    }
    ensure_timer();

    function book_seconds(book_id: string): number {
        return data.books[book_id] ?? 0;
    }

    // 展示用：秒 → 「X 分钟」/「X 小时 Y 分钟」
    const today_label = computed(() => format_duration(today_seconds.value));
    const total_label = computed(() => format_duration(total_seconds.value));

    return { today_seconds, total_seconds, today_label, total_label, book_seconds };
});

export function format_duration(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    if (s < 60) return `${s} 秒`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} 分钟`;
    return `${Math.floor(m / 60)} 小时 ${m % 60} 分钟`;
}
