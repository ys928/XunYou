import { onMounted, onUnmounted, reactive, ref } from 'vue';

const MENU_APPROX_WIDTH = 132;
const MENU_GAP = 8;

export function useSelectionActionMenu(getContentRoot: () => HTMLElement | null) {
	const menuRef = ref<HTMLElement | null>(null);
	const visible = ref(false);
	const pos = reactive({ left: 0, top: 0, placement: 'below' as 'above' | 'below' });

	/** 左键在阅读区内按下，视为可能正在拖选（此期间不展示菜单） */
	let selectingInReader = false;

	function hide() {
		visible.value = false;
	}

	function updateFromSelection(): boolean {
		const root = getContentRoot();
		if (!root) return false;
		const sel = window.getSelection();
		if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
		const range = sel.getRangeAt(0);
		if (!root.contains(range.commonAncestorContainer)) return false;
		const text = sel.toString().trim();
		if (!text) return false;

		const rect = range.getBoundingClientRect();
		if (rect.width === 0 && rect.height === 0) return false;

		let left = rect.left + rect.width / 2 - MENU_APPROX_WIDTH / 2;
		left = Math.max(8, Math.min(window.innerWidth - MENU_APPROX_WIDTH - 8, left));

		const belowTop = rect.bottom + MENU_GAP;
		const aboveTop = rect.top - MENU_GAP;
		const preferBelow = belowTop + 72 < window.innerHeight;
		pos.placement = preferBelow ? 'below' : 'above';
		pos.left = left;
		pos.top = preferBelow ? belowTop : aboveTop;
		return true;
	}

	function showIfSelectionDone() {
		if (updateFromSelection()) visible.value = true;
		else hide();
	}

	function onMouseDown(e: MouseEvent) {
		if (menuRef.value?.contains(e.target as Node)) return;
		const root = getContentRoot();
		if (root?.contains(e.target as Node) && e.button === 0) {
			selectingInReader = true;
			hide();
			return;
		}
		if (visible.value) hide();
	}

	function onMouseUp(e: MouseEvent) {
		if (e.button !== 0) return;
		const endedInReader = selectingInReader;
		selectingInReader = false;
		if (!endedInReader) return;
		// 选区在 mouseup 之后才稳定，双 rAF 再读一次
		requestAnimationFrame(() => {
			requestAnimationFrame(() => showIfSelectionDone());
		});
	}

	function onSelectionChange() {
		// 拖拽过程中 selectionchange 会连续触发，这里只负责「选区没了就收起」
		if (selectingInReader) return;
		const sel = window.getSelection();
		if (!sel || sel.isCollapsed || !sel.toString().trim()) {
			hide();
		}
	}

	function onScroll() {
		if (visible.value) hide();
	}

	onMounted(() => {
		document.addEventListener('mousedown', onMouseDown, true);
		document.addEventListener('mouseup', onMouseUp, true);
		document.addEventListener('selectionchange', onSelectionChange);
		document.addEventListener('scroll', onScroll, true);
	});

	onUnmounted(() => {
		document.removeEventListener('mousedown', onMouseDown, true);
		document.removeEventListener('mouseup', onMouseUp, true);
		document.removeEventListener('selectionchange', onSelectionChange);
		document.removeEventListener('scroll', onScroll, true);
	});

	return {
		menuRef,
		visible,
		pos,
		hide,
		menuStyle: () => ({
			left: `${pos.left}px`,
			top: `${pos.top}px`,
			transform: pos.placement === 'above' ? 'translateY(-100%)' : undefined,
		}),
	};
}
