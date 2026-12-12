<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';
import { useLayoutStore } from '../store/layout';
import { useNovelStore } from '../store/novel';

const layout_store = useLayoutStore();
const novel_store = useNovelStore();

const toast_show = ref(false);
const toast_title = ref('');
const toast_hint = ref('');

let toast_timer: number | undefined;

function clear_toast_timer() {
	if (toast_timer !== undefined) {
		window.clearTimeout(toast_timer);
		toast_timer = undefined;
	}
}

function flash_toast(entering: boolean) {
	clear_toast_timer();
	if (entering) {
		toast_title.value = '专注阅读';
		toast_hint.value = 'Esc 或单击正文退出';
	} else {
		toast_title.value = '已退出专注';
		toast_hint.value = '';
	}
	toast_show.value = true;
	toast_timer = window.setTimeout(() => {
		toast_show.value = false;
		toast_timer = undefined;
	}, entering ? 2600 : 1600);
}

watch(
	() => layout_store.focusMode,
	(on) => {
		flash_toast(on);
	},
);

onUnmounted(clear_toast_timer);
</script>

<template>
	<!-- 切换专注时短暂提示；专注中保留低干扰角标 -->
	<Transition name="focus-toast">
		<div v-if="toast_show" class="focus-toast" role="status" aria-live="polite">
			<span class="focus-toast-enter" v-if="toast_hint">已进入</span>
			<span class="focus-toast-main">{{ toast_title }}</span>
			<template v-if="toast_hint">
				<span class="focus-toast-sep" aria-hidden="true">·</span>
				<span class="focus-toast-sub">{{ toast_hint }}</span>
			</template>
		</div>
	</Transition>
	<Transition name="focus-badge">
		<div
			v-if="layout_store.focusMode && novel_store.isopen"
			class="focus-badge"
			title="专注阅读 · Esc 或单击正文退出 · 顶部 / 底部边缘唤出菜单"
		>
			<span class="focus-badge-dot" aria-hidden="true" />
			<span>专注</span>
		</div>
	</Transition>
</template>

<style scoped lang="scss">
.focus-toast {
	position: fixed;
	left: 50%;
	top: 14%;
	transform: translateX(-50%);
	z-index: 120;
	display: inline-flex;
	flex-wrap: wrap;
	align-items: baseline;
	justify-content: center;
	gap: 0 5px;
	max-width: min(360px, calc(100vw - 40px));
	padding: 7px 14px;
	border-radius: var(--radius-md);
	/* 用前景色微量染色，避免与 --page-bg 纸张融成一团；亮纸略深、暗纸略浅 */
	background: color-mix(in srgb, var(--text-color) 7%, transparent);
	border: 1px solid color-mix(in srgb, var(--text-color) 9%, transparent);
	box-shadow: 0 1px 10px -4px color-mix(in srgb, var(--text-color) 10%, transparent);
	pointer-events: none;
	font-family: var(--font-ui);
	font-size: 12px;
	line-height: 1.35;
	letter-spacing: 0.01em;
}

.focus-toast-enter {
	color: var(--text-color1);
	font-weight: 400;
}

.focus-toast-main {
	color: var(--text-color);
	font-weight: 500;
}

.focus-toast-sep {
	color: var(--text-color1);
	opacity: 0.55;
	font-weight: 300;
}

.focus-toast-sub {
	color: var(--text-color1);
	font-weight: 400;
}

.focus-badge {
	position: fixed;
	right: 16px;
	bottom: 14px;
	z-index: 15;
	display: inline-flex;
	align-items: center;
	gap: 5px;
	padding: 2px 0;
	font-size: 10px;
	color: var(--text-color1);
	pointer-events: none;
	opacity: 0.38;
	font-family: var(--font-ui);
	user-select: none;
}

.focus-badge-dot {
	width: 4px;
	height: 4px;
	border-radius: 50%;
	background: var(--text-color1);
	opacity: 0.7;
}

.focus-toast-enter-active,
.focus-toast-leave-active {
	transition: opacity 0.28s var(--ease);
}

.focus-toast-enter-from,
.focus-toast-leave-to {
	opacity: 0;
}

.focus-badge-enter-active,
.focus-badge-leave-active {
	transition: opacity 0.35s var(--ease);
}

.focus-badge-enter-from,
.focus-badge-leave-to {
	opacity: 0;
}
</style>