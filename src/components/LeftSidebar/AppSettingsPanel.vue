<script setup lang="ts">
// P0-3：应用设置面板 —— 一级导航「设置」的二级内容
// 当前包含原「工具箱」的数据备份能力；阅读排版设置在右侧设置抽屉（P0-4 起为唯一入口）
// P1-4：快捷键只读键位表 + 冲突提示
// P2-10：快捷键自定义 —— 单击键位按钮捕获新组合，写入 localStorage 持久化，可恢复默认
import Toolbox from './Toolbox.vue';
import { useLayoutStore } from '../../store/layout';
import { useNovelStore } from '../../store/novel';
import { useStatsStore } from '../../store/stats';
import {
    list_hotkeys,
    format_combo,
    set_hotkey_override,
    detect_hotkey_conflicts,
    HotkeyCombo,
} from '../../composables/useHotkeys';
import { computed, onUnmounted, ref } from 'vue';
import { ElIcon, ElMessage } from 'element-plus';
import { Setting, Warning } from '@element-plus/icons-vue';

const layout_store = useLayoutStore();
const novel_store = useNovelStore();
// P2-8：阅读统计（今日时长 / 累计时长 / 当前书完成度）
const stats_store = useStatsStore();

// P2-10：可编辑键位列表（list_hotkeys 基于非响应式注册表，用 refresh 计数驱动刷新）
const refresh_tick = ref(0);
const hotkey_rows = computed(() => {
    void refresh_tick.value;
    return list_hotkeys().filter((h) => h.label || h.keys);
});
const conflicts = computed(() => {
    void refresh_tick.value;
    return detect_hotkey_conflicts();
});

// 捕获新键位状态
const capturing_id = ref<string | null>(null);

const MODIFIER_ONLY_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

function on_capture_keydown(e: KeyboardEvent) {
    if (!capturing_id.value) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') {
        capturing_id.value = null;
        return;
    }
    if (MODIFIER_ONLY_KEYS.has(e.key)) return; // 等待完整组合
    const combo: HotkeyCombo = {
        key: e.key,
        ctrl: e.ctrlKey,
        shift: e.shiftKey,
        alt: e.altKey,
    };
    set_hotkey_override(capturing_id.value, combo);
    capturing_id.value = null;
    refresh_tick.value += 1;
}

function start_capture(id: string) {
    capturing_id.value = id;
    window.addEventListener('keydown', on_capture_keydown, { capture: true });
}

function stop_capture() {
    capturing_id.value = null;
    window.removeEventListener('keydown', on_capture_keydown, { capture: true });
}

function reset_one(id: string) {
    set_hotkey_override(id, null);
    refresh_tick.value += 1;
}

function reset_all() {
    for (const row of hotkey_rows.value) {
        if (row.overridden) set_hotkey_override(row.id, null);
    }
    refresh_tick.value += 1;
    ElMessage.success('已恢复默认键位');
}

onUnmounted(stop_capture);
</script>

<template>
    <div class="AppSettingsPanel panel-shell">
        <div class="panel-title">应用设置</div>
        <!-- P2-8：阅读统计（本地聚合） -->
        <div class="section-label">阅读统计</div>
        <div class="stats-box">
            <div class="stat-row">
                <span class="stat-label">今日阅读</span>
                <span class="stat-value">{{ stats_store.today_label }}</span>
            </div>
            <div class="stat-row">
                <span class="stat-label">累计阅读</span>
                <span class="stat-value">{{ stats_store.total_label }}</span>
            </div>
            <div v-if="novel_store.isopen" class="stat-row">
                <span class="stat-label">{{ novel_store.name }} · 完成度</span>
                <span class="stat-value">{{ novel_store.progress_pct }}%</span>
            </div>
        </div>
        <div class="section-label">阅读排版</div>
        <div class="drawer-entry">
            <button class="entry-btn" @click="layout_store.set_settings_open(true)">
                <el-icon size="14"><Setting /></el-icon>
                <span>打开阅读设置抽屉</span>
            </button>
        </div>
        <!-- P2-10：快捷键自定义 -->
        <div class="section-label">
            快捷键
            <button v-if="hotkey_rows.some((r) => r.overridden)" class="reset-all" @click="reset_all">全部恢复默认</button>
        </div>
        <div class="hotkey-box">
            <div v-if="conflicts.length > 0" class="hotkey-conflict">
                <el-icon size="13"><Warning /></el-icon>
                <span>检测到 {{ conflicts.length }} 处键位冲突（{{ conflicts.map((c) => c.ids.join(', ')).join('；') }}），请调整键位</span>
            </div>
            <div v-for="row in hotkey_rows" :key="row.id" class="hotkey-row">
                <span class="hk-label">{{ row.label || row.id }}</span>
                <span class="hk-actions">
                    <button
                        class="hk-keys clickable"
                        :class="{ capturing: capturing_id === row.id, custom: row.overridden }"
                        :title="capturing_id === row.id ? '按下新的按键组合（Esc 取消）' : '点击修改键位'"
                        @click="capturing_id === row.id ? stop_capture() : start_capture(row.id)"
                    >
                        {{ capturing_id === row.id ? '按下新按键…' : format_combo(row.combo) }}
                    </button>
                    <button v-if="row.overridden" class="hk-reset" title="恢复默认" @click="reset_one(row.id)">↺</button>
                </span>
            </div>
            <div class="hotkey-note">点击右侧键位可自定义；Esc 取消修改</div>
        </div>
        <div class="section-label">数据备份</div>
        <Toolbox />
    </div>
</template>

<style scoped lang="scss">
.AppSettingsPanel {
    .section-label {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 2px 16px 6px;
        font-size: 11px;
        letter-spacing: 0.06em;
        color: var(--text-color1);

        .reset-all {
            border: none;
            background: transparent;
            color: var(--accent-strong);
            font-size: 11px;
            cursor: pointer;

            &:hover {
                text-decoration: underline;
            }
        }
    }

    // P2-8：阅读统计
    .stats-box {
        flex-shrink: 0;
        margin: 0 12px 10px;
        padding: 8px 12px;
        border: 1px solid var(--border-color);
        border-radius: var(--radius-md);
        background: var(--surface-raised);

        .stat-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 3px 0;
            font-size: 12px;
            color: var(--text-color1);

            .stat-label {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .stat-value {
                flex-shrink: 0;
                color: var(--text-color);
                font-variant-numeric: tabular-nums;
            }
        }
    }

    .drawer-entry {
        flex-shrink: 0;
        padding: 0 12px 10px;

        .entry-btn {
            width: 100%;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            padding: 6px 0;
            border: 1px solid var(--border-color);
            border-radius: var(--radius-sm);
            background: var(--surface-raised);
            color: var(--text-color1);
            font-size: 12px;
            cursor: pointer;
            transition: background-color 0.18s var(--ease), color 0.18s var(--ease);

            &:hover {
                background: var(--hover-color);
                color: var(--text-color);
            }
        }
    }

    .hotkey-box {
        flex-shrink: 0;
        margin: 0 12px 10px;
        padding: 6px 10px;
        border: 1px solid var(--border-color);
        border-radius: var(--radius-md);
        background: var(--surface-raised);

        .hotkey-conflict {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 4px 0;
            font-size: 11px;
            color: var(--warning-color, #d9a03c);
        }

        .hotkey-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 3px 0;
            font-size: 12px;
            color: var(--text-color1);

            .hk-label {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .hk-actions {
                flex-shrink: 0;
                display: inline-flex;
                align-items: center;
                gap: 4px;
            }

            .hk-keys {
                padding: 1px 8px;
                border: 1px solid var(--border-color);
                border-radius: var(--radius-sm);
                background: var(--surface);
                font-size: 11px;
                font-family: Consolas, monospace;
                color: var(--text-color);
                cursor: default;
                white-space: nowrap;

                &.clickable {
                    cursor: pointer;
                    transition: border-color 0.15s var(--ease), color 0.15s var(--ease);

                    &:hover {
                        border-color: color-mix(in srgb, var(--accent) 55%, var(--border-color));
                        color: var(--accent-strong);
                    }
                }

                &.custom {
                    border-color: color-mix(in srgb, var(--accent) 55%, var(--border-color));
                    color: var(--accent-strong);
                }

                &.capturing {
                    border-color: var(--accent);
                    color: var(--accent-strong);
                    animation: pulse-border 1s infinite;
                }
            }

            .hk-reset {
                width: 20px;
                height: 20px;
                border: 1px solid var(--border-color);
                border-radius: var(--radius-sm);
                background: var(--surface);
                color: var(--text-color1);
                font-size: 12px;
                line-height: 1;
                cursor: pointer;

                &:hover {
                    color: var(--text-color);
                }
            }
        }

        .hotkey-note {
            padding: 5px 0 2px;
            font-size: 11px;
            color: var(--text-color1);
            opacity: 0.75;
        }
    }
}

@keyframes pulse-border {
    0%,
    100% {
        border-color: var(--accent);
    }
    50% {
        border-color: color-mix(in srgb, var(--accent) 40%, transparent);
    }
}
</style>
