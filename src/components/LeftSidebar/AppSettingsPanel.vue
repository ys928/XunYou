<script setup lang="ts">
// P0-3：应用设置面板 —— 一级导航「设置」的二级内容
// 当前包含原「工具箱」的数据备份能力；阅读排版设置在右侧设置抽屉（P0-4 起为唯一入口）
// P1-4：新增快捷键只读键位表 + 冲突提示（自定义改键在 P2-10）
import Toolbox from './Toolbox.vue';
import { useLayoutStore } from '../../store/layout';
import { useNovelStore } from '../../store/novel';
import { useStatsStore } from '../../store/stats';
import { DEFAULT_HOTKEY_TABLE, detect_hotkey_conflicts } from '../../composables/useHotkeys';
import { computed } from 'vue';
import { ElIcon } from 'element-plus';
import { Setting, Warning } from '@element-plus/icons-vue';

const layout_store = useLayoutStore();
const novel_store = useNovelStore();
// P2-8：阅读统计（今日时长 / 累计时长 / 当前书完成度）
const stats_store = useStatsStore();

// 注册表冲突检测（实时）：正常情况下默认键位表互不冲突，出现重复注册时提示
const conflicts = computed(() => detect_hotkey_conflicts());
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
        <div class="section-label">快捷键</div>
        <div class="hotkey-box">
            <div v-if="conflicts.length > 0" class="hotkey-conflict">
                <el-icon size="13"><Warning /></el-icon>
                <span>检测到 {{ conflicts.length }} 处键位冲突（{{ conflicts.map((c) => c.ids.join(', ')).join('；') }}），请检查快捷键注册</span>
            </div>
            <div v-for="item in DEFAULT_HOTKEY_TABLE" :key="item.keys" class="hotkey-row">
                <span class="hk-label">{{ item.label }}</span>
                <span class="hk-keys">{{ item.keys }}</span>
            </div>
            <div class="hotkey-note">自定义键位将在后续版本提供</div>
        </div>
        <div class="section-label">数据备份</div>
        <Toolbox />
    </div>
</template>

<style scoped lang="scss">
.AppSettingsPanel {
    .section-label {
        flex-shrink: 0;
        padding: 2px 16px 6px;
        font-size: 11px;
        letter-spacing: 0.06em;
        color: var(--text-color1);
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

            .hk-keys {
                flex-shrink: 0;
                padding: 1px 8px;
                border: 1px solid var(--border-color);
                border-radius: var(--radius-sm);
                background: var(--surface);
                font-size: 11px;
                font-family: Consolas, monospace;
                color: var(--text-color);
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
</style>
