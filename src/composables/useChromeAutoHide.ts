import { ref, watch } from 'vue';
import { useLayoutStore } from '../store/layout';

// P1-3：专注模式下的 chrome 悬停唤出
// - 专注时默认隐藏 TopBar / 左侧导航 / 底部控制条
// - 鼠标移入顶部 / 底部热区短暂显示对应 chrome，静止超时后再次隐藏
// - 非专注态 chrome 常驻
// 热区监听挂在 document 上，只做「显隐」不拦截点击，与翻页热区（左右竖条）
// 互不冲突：上下横条只影响 chrome 显隐，左右竖条只负责翻页。

/** 顶部唤出热区高度（px，覆盖 TopBar 自身高度） */
const TOP_ZONE_PX = 56;
/** 底部唤出热区高度（px，覆盖 ReaderControls 自身高度） */
const BOTTOM_ZONE_PX = 64;
/** 显示后无后续移入动作的隐藏延时（ms） */
const HIDE_DELAY_MS = 2400;

// 模块级共享状态：App 只有一个，chrome 显隐全局唯一
const chrome_top = ref(true);
const chrome_bottom = ref(true);

let installed = false;
let hide_timer: number | undefined;

function clear_hide_timer() {
	if (hide_timer !== undefined) {
		window.clearTimeout(hide_timer);
		hide_timer = undefined;
	}
}

function schedule_hide() {
	clear_hide_timer();
	hide_timer = window.setTimeout(() => {
		chrome_top.value = false;
		chrome_bottom.value = false;
		hide_timer = undefined;
	}, HIDE_DELAY_MS);
}

export function useChromeAutoHide() {
	const layout_store = useLayoutStore();

	if (!installed) {
		installed = true;

		watch(
			() => layout_store.focusMode,
			(focus) => {
				if (focus) {
					// 进入专注：先全部隐藏，等鼠标移入热区再唤出
					chrome_top.value = false;
					chrome_bottom.value = false;
				} else {
					clear_hide_timer();
					chrome_top.value = true;
					chrome_bottom.value = true;
				}
			},
		);

		document.addEventListener('mousemove', (e: MouseEvent) => {
			if (!layout_store.focusMode) return;
			if (e.clientY <= TOP_ZONE_PX) {
				chrome_top.value = true;
				schedule_hide();
			} else if (e.clientY >= window.innerHeight - BOTTOM_ZONE_PX) {
				chrome_bottom.value = true;
				schedule_hide();
			}
		});
	}

	return { chrome_top, chrome_bottom };
}
