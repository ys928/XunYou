import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import type { Highlight } from '../api/novel';
import { useNovelStore } from '../store/novel';
import { captureEpubSelection, captureTxtSelection } from '../reader/highlights';

export function getCurrentDateTime() {
	const d = new Date();
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function generateUUID() {
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
		const r = (Math.random() * 16) | 0;
		const v = c === 'x' ? r : (r & 0x3) | 0x8;
		return v.toString(16);
	});
}

type PendingTxt = { kind: 'txt'; start: number; end: number; text: string };
type PendingEpub = { kind: 'epub'; cfi_start: string; cfi_end: string; text: string };
type Pending = PendingTxt | PendingEpub;

export function useHighlightCapture(getContentRoot: () => HTMLElement | null) {
	const novel_store = useNovelStore();
	const show_dialog = ref(false);
	const draft_label = ref('');
	const draft_preview = ref('');
	let pending: Pending | null = null;

	function begin_highlight() {
		const root = getContentRoot();
		if (!root) {
			ElMessage.info('请先打开书籍');
			return false;
		}
		if (novel_store.format === 'epub') {
			const cap = captureEpubSelection(root, novel_store.cur_ch_idx);
			if (!cap) {
				ElMessage.info('请先选中要高亮的正文');
				return false;
			}
			pending = { kind: 'epub', ...cap };
		} else {
			const cap = captureTxtSelection(root, novel_store.show_chapter.lines);
			if (!cap) {
				ElMessage.info('请先选中要高亮的正文');
				return false;
			}
			pending = { kind: 'txt', ...cap };
		}
		draft_label.value = '';
		draft_preview.value = pending.text.slice(0, 120);
		show_dialog.value = true;
		return true;
	}

	async function confirm_highlight() {
		if (!pending) return;
		const base: Highlight = {
			id: generateUUID(),
			label: draft_label.value.trim(),
			chapter: novel_store.cur_ch_idx,
			datetime: getCurrentDateTime(),
			content: pending.text.slice(0, 500),
			start_char: null,
			end_char: null,
			cfi_start: null,
			cfi_end: null,
		};
		if (pending.kind === 'txt') {
			base.start_char = pending.start;
			base.end_char = pending.end;
		} else {
			base.cfi_start = pending.cfi_start;
			base.cfi_end = pending.cfi_end;
		}
		await novel_store.add_highlight(base);
		ElMessage.success('已添加高亮');
		show_dialog.value = false;
		pending = null;
		window.getSelection()?.removeAllRanges();
	}

	function cancel_highlight() {
		show_dialog.value = false;
		pending = null;
	}

	return {
		show_dialog,
		draft_label,
		draft_preview,
		begin_highlight,
		confirm_highlight,
		cancel_highlight,
	};
}
