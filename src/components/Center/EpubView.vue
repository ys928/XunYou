<script setup lang="ts">
import { Ref, computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useNovelStore } from '../../store/novel';
import { useStyleStore } from '../../store/style';
import { useShowStore } from '../../store/show';
import { useAutoReadStore } from '../../store/autoread';
import { useLayoutStore } from '../../store/layout';
import { build_cfi, resolve_cfi } from '../../reader/cfi';
import { Bookmark } from '../../api/novel';
import { epubChapterHtmlWithHighlights } from '../../reader/highlights';
import { useHighlightCapture } from '../../composables/useHighlightCapture';
import { useHotkeys } from '../../composables/useHotkeys';
import { ElMessage, ElInput, ElDialog, ElButton } from 'element-plus';

const SAVE_DEBOUNCE_MS = 500;
const RESIZE_WAIT_MS = 200;
const CHROME_SETTLE_MS = 320;
const TOP_MARGIN_PX = 8;

const novel_store = useNovelStore();
const style_store = useStyleStore();
const show_store = useShowStore();
const layout_store = useLayoutStore();

const scroller = ref() as Ref<HTMLElement>;
const content = ref() as Ref<HTMLElement>;

let saveTimer: number | undefined;
let resizeTimer: number | undefined;
let resizeObserver: ResizeObserver | null = null;
let chromeSettleTimer: number | undefined;
let programmaticScroll = false;

const chapter_title = computed(() => {
	const item = novel_store.cata.find((c) => c.idx === novel_store.cur_ch_idx);
	return item?.title || novel_store.name;
});

const display_html = computed(() =>
	epubChapterHtmlWithHighlights(novel_store.show_html, novel_store.highlight, novel_store.cur_ch_idx),
);

const {
	show_dialog: highlight_dialog,
	draft_label: highlight_label,
	draft_preview: highlight_preview,
	begin_highlight,
	confirm_highlight,
	cancel_highlight,
} = useHighlightCapture(() => content.value);

// ---- 书签（右键添加） ----
const dev_menu = ref() as Ref<HTMLElement>;
const is_show_menu = ref(false);
const show_edit_remark = ref(false);
const bookmark_form = reactive({
	id: '',
	chapter: 0,
	line: 0,
	label: '',
	datetime: '',
	content: '',
	cfi: null as string | null,
});

function on_document_click(e: MouseEvent) {
	if (dev_menu.value && !dev_menu.value.contains(e.target as Node)) {
		is_show_menu.value = false;
	}
}

onMounted(() => {
	novel_store.set_jump_fun(fun_jump);
	document.addEventListener('click', on_document_click);
	void nextTick().then(() => restore_pending());
	const sc = scroller.value;
	if (sc) {
		resizeObserver = new ResizeObserver(() => {
			if (programmaticScroll || !novel_store.isopen) return;
			const cfi = novel_store.epub_cfi || current_cfi();
			if (!cfi) return;
			if (resizeTimer) clearTimeout(resizeTimer);
			resizeTimer = window.setTimeout(() => {
				void restore_scroll_cfi(cfi);
			}, RESIZE_WAIT_MS);
		});
		resizeObserver.observe(sc);
	}
});

async function restore_scroll_cfi(cfi: string) {
	if (!scroller.value || !content.value) return;
	const target = resolve_cfi(content.value, cfi);
	if (!target) return;
	programmaticScroll = true;
	scroll_to_point(target.node, target.offset);
	await nextTick();
	programmaticScroll = false;
}

watch(
	() => layout_store.focusMode,
	() => {
		if (!novel_store.isopen || novel_store.format !== 'epub') return;
		const cfi = novel_store.epub_cfi || current_cfi();
		if (!cfi) return;
		if (chromeSettleTimer) clearTimeout(chromeSettleTimer);
		chromeSettleTimer = window.setTimeout(() => {
			void restore_scroll_cfi(cfi);
		}, CHROME_SETTLE_MS);
	},
);

onUnmounted(() => {
	document.removeEventListener('click', on_document_click);
	resizeObserver?.disconnect();
	if (resizeTimer) clearTimeout(resizeTimer);
	if (chromeSettleTimer) clearTimeout(chromeSettleTimer);
	if (saveTimer) clearTimeout(saveTimer);
	// P2-7：注销自动阅读步进
	unregister_auto_step();
	// 切换阅读模式 / 关闭时冲刷当前位置，保证滚动 → 分页切换不丢进度
	if (novel_store.isopen && novel_store.format === 'epub') {
		compute_and_save_cfi();
	}
});

// P2-7：自动阅读步进（EPUB 滚动模式：匀速向下滚一屏的 12%，到章末自动进入下一章）
const auto_read_store = useAutoReadStore();
const unregister_auto_step = auto_read_store.register_step(() => {
	const sc = scroller.value;
	if (!sc) return;
	const atBottom = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
	if (atBottom) {
		void novel_store.next_chapter();
	} else {
		sc.scrollBy({ top: Math.max(48, sc.clientHeight * 0.12), behavior: 'smooth' });
	}
});

watch(
	() => novel_store.show_html,
	() => {
		void nextTick().then(() => restore_pending());
	},
);

// 显式位置跳转（搜索命中 / 书签，含同章内跳转）：章节 HTML 不变时也能恢复
watch(
	() => novel_store.epub_restore_seq,
	() => {
		if (!novel_store.isopen || novel_store.format !== 'epub') return;
		void nextTick().then(() => restore_pending());
	},
);

// 章节内容更新后：优先恢复待恢复 CFI（打开续读/跳转书签），否则回到顶部
async function restore_pending() {
	if (!scroller.value || !content.value) return;
	const cfi = novel_store.consume_epub_restore();
	if (cfi) {
		const target = resolve_cfi(content.value, cfi);
		if (target) {
			programmaticScroll = true;
			scroll_to_point(target.node, target.offset);
			await nextTick();
			programmaticScroll = false;
			novel_store.set_epub_cfi(cfi);
			return;
		}
	}
	programmaticScroll = true;
	scroller.value.scrollTop = 0;
	await nextTick();
	programmaticScroll = false;
	compute_and_save_cfi();
}

function scroll_to_point(node: Text, offset: number) {
	const sc = scroller.value;
	const range = document.createRange();
	const len = node.textContent?.length ?? 0;
	try {
		const at = Math.max(0, Math.min(offset, len));
		range.setStart(node, at);
		range.setEnd(node, at);
	} catch {
		range.selectNodeContents(node);
	}
	const rect = range.getClientRects()[0] || node.parentElement?.getBoundingClientRect();
	if (!rect) return;
	const scTop = sc.getBoundingClientRect().top;
	sc.scrollTop += rect.top - scTop - TOP_MARGIN_PX;
}

// 当前可视区顶部所在的文本位置 → CFI
function current_cfi(): string | null {
	const root = content.value;
	const sc = scroller.value;
	if (!root || !sc || !novel_store.isopen) return null;
	const scTop = sc.getBoundingClientRect().top;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode: (n) => (n.textContent && n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
	});
	while (walker.nextNode()) {
		const t = walker.currentNode as Text;
		const range = document.createRange();
		range.selectNodeContents(t);
		const rects = Array.from(range.getClientRects());
		if (rects.some((r) => r.height > 0 && r.bottom > scTop + 1)) {
			const inner = build_cfi(root, t, 0, novel_store.cur_ch_idx);
			return inner;
		}
	}
	return null;
}

function compute_and_save_cfi() {
	const cfi = current_cfi();
	if (cfi) novel_store.set_epub_cfi(cfi);
}

function on_scroll() {
	if (programmaticScroll) return;
	if (saveTimer) clearTimeout(saveTimer);
	saveTimer = window.setTimeout(() => compute_and_save_cfi(), SAVE_DEBOUNCE_MS);
}

// P1-4：EPUB 滚动阅读键统一走 useHotkeys 注册表（滚动到边界时切换章节）
const { register } = useHotkeys();

register({
	id: 'reader.epub-scroll.right',
	keys: '→ / PageDown',
	label: '下翻一屏（EPUB 滚动）',
	combo: { key: 'ArrowRight' },
	handler: () => void epub_scroll_key_action('ArrowRight'),
});
register({
	id: 'reader.epub-scroll.pagedown',
	combo: { key: 'PageDown' },
	handler: () => void epub_scroll_key_action('PageDown'),
});
register({
	id: 'reader.epub-scroll.left',
	combo: { key: 'ArrowLeft' },
	handler: () => void epub_scroll_key_action('ArrowLeft'),
});
register({
	id: 'reader.epub-scroll.pageup',
	combo: { key: 'PageUp' },
	handler: () => void epub_scroll_key_action('PageUp'),
});
register({
	id: 'reader.epub-scroll.down',
	combo: { key: 'ArrowDown' },
	handler: () => void epub_scroll_key_action('ArrowDown'),
});
register({
	id: 'reader.epub-scroll.up',
	combo: { key: 'ArrowUp' },
	handler: () => void epub_scroll_key_action('ArrowUp'),
});
register({
	id: 'reader.epub-scroll.space',
	combo: { key: ' ' },
	skipInteractive: true,
	handler: () => void epub_scroll_key_action('ArrowRight'),
});

// 键盘：滚动到边界时切换章节（滚动阅读为主路径），章内按键滚动
function epub_scroll_key_action(key: string) {
	if (!novel_store.isopen || novel_store.format !== 'epub') return;
	const sc = scroller.value;
	if (!sc) return;
	const atBottom = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
	const atTop = sc.scrollTop <= 2;
	if (['ArrowRight', 'PageDown'].includes(key)) {
		if (atBottom) {
			void novel_store.next_chapter();
		} else {
			sc.scrollBy({ top: sc.clientHeight * 0.9 });
		}
	} else if (['ArrowLeft', 'PageUp'].includes(key)) {
		if (atTop) {
			void novel_store.prev_chapter();
		} else {
			sc.scrollBy({ top: -sc.clientHeight * 0.9 });
		}
	} else if (key === 'ArrowDown') {
		if (atBottom) {
			void novel_store.next_chapter();
		} else {
			sc.scrollBy({ top: 64 });
		}
	} else if (key === 'ArrowUp') {
		if (atTop) {
			void novel_store.prev_chapter();
		} else {
			sc.scrollBy({ top: -64 });
		}
	}
}

// 目录 / 章节跳转统一入口
async function fun_jump(chap: number, _line: number) {
	show_store.set_prompt(false);
	await novel_store.set_show_chapter(chap);
}

// 章节内锚点链接避免触发协议导航（脚注跳转后续里程碑再做）
function on_content_click(e: MouseEvent) {
	const a = (e.target as HTMLElement).closest('a');
	if (a) e.preventDefault();
}

// ---- 右键书签 ----
function on_context_menu(e: MouseEvent) {
	if (!dev_menu.value) return;
	dev_menu.value.style.left = e.pageX + 'px';
	dev_menu.value.style.top = e.pageY + 'px';
	is_show_menu.value = true;
}

function getCurrentDateTime() {
	const d = new Date();
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function generateUUID() {
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
		const r = (Math.random() * 16) | 0;
		const v = c === 'x' ? r : (r & 0x3) | 0x8;
		return v.toString(16);
	});
}

function fun_add_bookmark() {
	const sel = (window.getSelection()?.toString() || '').trim();
	bookmark_form.id = generateUUID();
	bookmark_form.chapter = novel_store.cur_ch_idx;
	bookmark_form.line = 0;
	bookmark_form.datetime = getCurrentDateTime();
	bookmark_form.content = sel.slice(0, 50) || chapter_title.value;
	bookmark_form.cfi = novel_store.epub_cfi || null;
	show_edit_remark.value = true;
	is_show_menu.value = false;
}

async function on_positive_click() {
	const mark: Bookmark = {
		id: bookmark_form.id,
		chapter: bookmark_form.chapter,
		line: bookmark_form.line,
		label: bookmark_form.label,
		datetime: bookmark_form.datetime,
		content: bookmark_form.content,
		cfi: bookmark_form.cfi,
	};
	await novel_store.add_bookmark(mark);
	bookmark_form.label = '';
	ElMessage.success('成功添加书签!');
	show_edit_remark.value = false;
}

function on_negative_click() {
	show_edit_remark.value = false;
	ElMessage.info('已取消添加书签');
}
</script>

<template>
	<div class="EpubView">
		<div class="epub-stage" v-show="novel_store.isopen">
			<div class="epub-scroller" ref="scroller" @scroll="on_scroll">
				<div class="epub-page">
					<div class="epub-chapter-title">{{ chapter_title }}</div>
					<div
						class="epub-content"
						ref="content"
						:style="style_store.style"
						v-html="display_html"
						@click="on_content_click"
						@contextmenu="on_context_menu"
					/>
				</div>
			</div>
		</div>
		<div class="ctx-menu" ref="dev_menu" v-show="is_show_menu">
			<div class="item" @click="fun_add_bookmark">添加书签</div>
			<div class="item" @click="begin_highlight">添加高亮</div>
		</div>
		<el-dialog v-model="highlight_dialog" width="420" class="bookmark-dialog">
			<template #header>
				<div>高亮标注</div>
			</template>
			<p class="hl-preview">{{ highlight_preview }}</p>
			<el-input placeholder="备注（可选）" v-model="highlight_label" />
			<template #footer>
				<div class="dialog-footer">
					<el-button @click="cancel_highlight">取消</el-button>
					<el-button type="primary" @click="confirm_highlight">确定</el-button>
				</div>
			</template>
		</el-dialog>
		<el-dialog v-model="show_edit_remark" width="420" class="bookmark-dialog">
			<template #header>
				<div>书签备注</div>
			</template>
			<el-input placeholder="填写书签备注（可选）" v-model="bookmark_form.label" />
			<template #footer>
				<div class="dialog-footer">
					<el-button @click="on_negative_click">取消</el-button>
					<el-button type="primary" @click="on_positive_click">确定</el-button>
				</div>
			</template>
		</el-dialog>
	</div>
</template>

<style scoped lang="scss">
.EpubView {
	height: 100%;
	overflow: hidden;
	background: var(--page-bg);
}

.epub-stage {
	height: 100%;
}

.epub-scroller {
	height: 100%;
	overflow-y: auto;
	overflow-x: hidden;
}

.epub-page {
	max-width: var(--reading-w, 780px);
	margin: 0 auto;
	padding: 24px var(--reading-pad, 40px) 64px;
}

.epub-chapter-title {
	font-size: 12px;
	letter-spacing: 0.12em;
	color: var(--text-color1);
	text-align: center;
	margin-bottom: 18px;
	user-select: none;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.epub-content {
	color: var(--page-fg, var(--text-c3));
	// P1-1：正文对齐
	text-align: var(--para-align, left);

	// 章节为消毒后的 HTML，统一按阅读器排版覆盖出版样式
	:deep(p) {
		margin: var(--para-gap, 0.8em) 0;
		text-indent: var(--para-indent, 2em);
		word-break: break-word;
	}

	:deep(h1),
	:deep(h2),
	:deep(h3),
	:deep(h4),
	:deep(h5),
	:deep(h6) {
		margin: 1.2em 0 0.6em;
		text-align: center;
		font-weight: inherit;
		color: var(--page-fg, var(--text-c3));
	}

	:deep(img) {
		max-width: 100%;
		height: auto;
		display: block;
		margin: 1em auto;
	}

	:deep(blockquote) {
		margin: 1em 2em;
		opacity: 0.9;
	}

	:deep(ol),
	:deep(ul) {
		margin: 0.8em 0;
		padding-left: 2em;
	}

	:deep(a) {
		color: inherit;
		text-decoration: underline;
		cursor: default;
	}

	:deep(table) {
		border-collapse: collapse;
		margin: 1em 0;
	}

	:deep(td),
	:deep(th) {
		border: 1px solid var(--border-subtle);
		padding: 4px 8px;
	}

	:deep(hr) {
		border: none;
		border-top: 1px solid var(--border-subtle);
		margin: 1.5em auto;
		width: 60%;
	}

	::selection {
		background: var(--selected-color);
	}

	:deep(.xy-highlight) {
		background: color-mix(in srgb, var(--accent) 35%, transparent);
		border-radius: 2px;
		padding: 0 1px;
	}
}

.hl-preview {
	margin: 0 0 10px;
	font-size: 13px;
	line-height: 1.5;
	color: var(--text-color1);
	max-height: 96px;
	overflow: hidden;
}
</style>
