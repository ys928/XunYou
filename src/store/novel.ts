import { defineStore } from 'pinia';
import { computed, reactive, Ref, ref, nextTick } from 'vue';
import { Bookmark, BookFormat, CataItem, EncodingPreview, encoding_display_name, Highlight, Novel } from '../api/novel';
import { highlightJumpTarget } from '../reader/highlights';
import { invoke } from '@tauri-apps/api/core';
import { useShowStore } from './show';
import { useStyleStore } from './style';
import { ElMessage } from 'element-plus';
import * as dialog from '@tauri-apps/plugin-dialog';
import * as fs from '@tauri-apps/plugin-fs';
import { spine_idx_from_cfi } from '../reader/cfi';

type Chapter = {
	/// 每章标题
	title: string;
	/// 每章内容，按行分割
	lines: Array<string>;
};

export const useNovelStore = defineStore('novel', () => {
	const show_store = useShowStore();
	const style_store = useStyleStore();

	// 当前是否已经打开小说
	const isopen = ref(false);

	// 当前小说名
	const name = ref('');

	// 小说所在路径
	const path = ref('');

	// 书籍稳定身份（与路径无关）
	const book_id = ref('');

	// 当前书籍格式（M1 仅 txt 可打开；M2 接入 epub）
	const format = ref<BookFormat>('txt');

	// EPUB：当前章节渲染 HTML（滚动阅读）
	const show_html = ref('');

	// EPUB：当前阅读位置 CFI（由 EpubView 计算并回写）
	const epub_cfi = ref('');

	// EPUB：待恢复的 CFI（打开/跳转书签时置位，由 EpubView 消费）
	const epub_restore = ref<string | null>(null);

	// 恢复序号：每次置入待恢复 CFI 时递增，用于同章内跳转也能触发阅读器恢复
	// （章节 HTML 不变时 show_html watch 不会触发）
	const epub_restore_seq = ref(0);

	function set_epub_restore(cfi: string | null) {
		epub_restore.value = cfi;
		epub_restore_seq.value += 1;
	}

	// EPUB：spine 章节总数
	const spine_count = ref(0);

	// 当前文本编码
	const encoding = ref('UTF-8');

	const encoding_dialog = reactive({
		visible: false,
		filepath: '',
		previews: [] as EncodingPreview[],
	});
	let applying_encoding = false;

	// 当前显示的章节索引
	const cur_ch_idx = ref(0);

	// 小说目录
	const cata = ref([]) as Ref<Array<CataItem>>;

	// 小说章节数量
	let num_chapters = 0;

	// 各章段落行数
	const chapter_line_counts = ref<number[]>([]);

	// 章节内行数索引
	const cur_line_idx = ref(0);

	// 分页信息（由阅读器根据可视行数计算）
	const chapter_page = ref(0);
	const chapter_page_count = ref(0);
	const remaining_pages = ref(0);
	const book_page = ref(0);
	const book_pages = ref(0);

	//当前显示的章节内容
	const show_chapter = ref({ title: '', lines: [] }) as Ref<Chapter>;

	// 书签
	const bookmark = ref([]) as Ref<Array<Bookmark>>;

	// 正文高亮标注
	const highlight = ref([]) as Ref<Array<Highlight>>;

	// 跳转函数
	let jump_novel_fun: (chap: number, line: number) => void | Promise<void> = () => {};

	function show_encoding_dialog(filepath: string, previews: EncodingPreview[]) {
		encoding_dialog.filepath = filepath;
		encoding_dialog.previews = previews;
		encoding_dialog.visible = true;
	}

	function close_encoding_dialog() {
		encoding_dialog.visible = false;
		if (applying_encoding) {
			return;
		}
		if (!isopen.value) {
			show_store.set_prompt(true);
		}
	}

	async function apply_encoding(enc: string) {
		const filepath = encoding_dialog.filepath;
		applying_encoding = true;
		encoding_dialog.visible = false;
		try {
			if (!filepath) {
				return false;
			}
			return await open(filepath, enc);
		} finally {
			applying_encoding = false;
		}
	}

	async function show_encoding_picker() {
		if (!path.value) {
			return;
		}
		show_store.set_loading(true);
		try {
			const previews = await Novel.preview_encodings(path.value);
			show_encoding_dialog(path.value, previews);
		} catch (e) {
			await dialog.message(String(e), { title: '无法预览编码', kind: 'warning' });
		}
		show_store.set_loading(false);
	}

	async function finish_open() {
		// 一次 IPC 取回打开所需的全部元数据，替代原先 4~5 次串行往返
		const meta = await Novel.get_meta();
		cur_ch_idx.value = meta.progress.chapter ?? 0;
		cur_line_idx.value = meta.progress.line ?? 0;
		try {
			show_chapter.value = await Novel.get_chapter(cur_ch_idx.value);
		} catch {
			cur_ch_idx.value = 0;
			cur_line_idx.value = 0;
			show_chapter.value = await Novel.get_chapter(0);
		}
		show_store.set_prompt(false);
		num_chapters = meta.num_chapters;
		book_id.value = meta.book_id;
		format.value = meta.format;
		cata.value = meta.cata;
		bookmark.value = meta.bookmarks;
		highlight.value = meta.highlights ?? [];
		chapter_line_counts.value = meta.chapter_line_counts ?? [];
		isopen.value = true;
		// P2-2：应用本书独立排版（与全局默认 merge；无覆盖则保持全局编辑模式）
		try {
			const over = await Novel.get_style_override(meta.book_id);
			await style_store.enter_book_style(meta.book_id, over);
		} catch {
			// 读取失败不阻塞开书
		}
		await nextTick();
		await call_jump_fun(cur_ch_idx.value, cur_line_idx.value);
		show_store.set_loading(false);
		return true;
	}

	// 打开小说
	async function open(filepath: string, forced_encoding?: string) {
		const b = await fs.exists(filepath);
		if (!b) {
			await dialog.message('文件不存在！可在「历史记录」中右键该书重新定位路径。', {
				title: '打开失败',
				kind: 'warning',
			});
			return false;
		}
		if (filepath.toLowerCase().endsWith('.epub')) {
			return await open_epub(filepath);
		}
		show_store.set_loading(true);

		if (filepath.endsWith('.txt')) {
			try {
				const ret = await Novel.open_txt(filepath, forced_encoding);
				if (ret.status === 'need_pick') {
					show_store.set_loading(false);
					show_encoding_dialog(filepath, ret.previews);
					return false;
				}
				path.value = filepath;
				book_id.value = ret.book_id;
				const com_path = filepath.replaceAll('\\', '/');
				const idx = com_path.lastIndexOf('/');
				const filename = com_path.substring(idx + 1);
				name.value = filename.substring(0, filename.lastIndexOf('.'));
				encoding.value = ret.encoding || 'UTF-8';
				const ok = await finish_open();
				if (ok && ret.auto_detected && encoding.value !== 'UTF-8') {
					ElMessage.success(`已按 ${encoding_display_name(encoding.value)} 打开`);
				}
				return ok;
			} catch (e) {
				show_store.set_loading(false);
				if (!isopen.value) {
					show_store.set_prompt(true);
				}
				await dialog.message(String(e), { title: '打开失败', kind: 'error' });
				return false;
			}
		}
		show_store.set_loading(false);
		return false;
	}

	// 打开 EPUB：解析包结构 → 取目录/书签/进度 → 加载起始章节
	async function open_epub(filepath: string) {
		show_store.set_loading(true);
		try {
			const ret = await Novel.open_epub(filepath);
			path.value = filepath;
			book_id.value = ret.book_id;
			name.value = ret.title;
			format.value = 'epub';

			const meta = await Novel.epub_get_meta();
			cata.value = meta.toc.map((t) => ({ title: t.title, idx: t.spine_idx }));
			bookmark.value = meta.bookmarks;
			highlight.value = meta.highlights ?? [];
			spine_count.value = meta.spine_count;

			const restore = meta.progress_cfi || '';
			const start_ch = (restore ? spine_idx_from_cfi(restore) : null) ?? 0;
			epub_cfi.value = restore;
			await load_epub_chapter(start_ch);
			set_epub_restore(restore || null);

			show_store.set_prompt(false);
			isopen.value = true;
			// P2-2：应用本书独立排版（与全局默认 merge；无覆盖则保持全局编辑模式）
			try {
				const over = await Novel.get_style_override(ret.book_id);
				await style_store.enter_book_style(ret.book_id, over);
			} catch {
				// 读取失败不阻塞开书
			}
			set_pager_state({
				chapterPage: start_ch + 1,
				chapterPageCount: 1,
				remainingPages: 0,
				bookPage: start_ch + 1,
				bookPages: meta.spine_count,
			});
			show_store.set_loading(false);
			return true;
		} catch (e) {
			show_store.set_loading(false);
			if (!isopen.value) {
				show_store.set_prompt(true);
			}
			await dialog.message(String(e), { title: '打开失败', kind: 'error' });
			return false;
		}
	}

	// 加载 EPUB 指定 spine 章节并刷新状态栏
	async function load_epub_chapter(idx: number) {
		const ch = await Novel.epub_chapter(idx);
		cur_ch_idx.value = idx;
		show_html.value = ch.html;
		set_pager_state({
			chapterPage: idx + 1,
			chapterPageCount: 1,
			remainingPages: 0,
			bookPage: idx + 1,
			bookPages: spine_count.value,
		});
	}

	// EpubView 回写当前 CFI 并防抖持久化（滚动高频写走后端防抖）
	function set_epub_cfi(cfi: string) {
		epub_cfi.value = cfi;
		void save_record();
	}

	// 取走待恢复的 CFI（只消费一次）
	function consume_epub_restore(): string | null {
		const cfi = epub_restore.value;
		epub_restore.value = null;
		return cfi;
	}

	async function close() {
		isopen.value = false;
		// 释放后端会话（EPUB 文件句柄等）
		await invoke('novel_close_book').catch(() => {});
		book_id.value = '';
		format.value = 'txt';
		show_html.value = '';
		epub_cfi.value = '';
		epub_restore.value = null;
		spine_count.value = 0;
		encoding.value = 'UTF-8';
		cata.value = [];
		chapter_line_counts.value = [];
		show_chapter.value.lines = [];
		show_chapter.value.title = '';
		chapter_page.value = 0;
		chapter_page_count.value = 0;
		remaining_pages.value = 0;
		book_page.value = 0;
		book_pages.value = 0;
		// P2-2：关书后回退到全局排版
		book_style_reset();
	}

	function book_style_reset() {
		style_store.book_style_active = null;
		void style_store.reload_global().catch(() => {});
	}

	function set_pager_state(state: {
		chapterPage: number;
		chapterPageCount: number;
		remainingPages: number;
		bookPage: number;
		bookPages: number;
	}) {
		chapter_page.value = state.chapterPage;
		chapter_page_count.value = state.chapterPageCount;
		remaining_pages.value = state.remainingPages;
		book_page.value = state.bookPage;
		book_pages.value = state.bookPages;
	}

	async function add_bookmark(mark: Bookmark) {
		const m = { ...mark };
		bookmark.value.push(m);
		console.log(bookmark.value);

		await Novel.add_bookmark(m);
	}

	async function del_bookmark(index: number) {
		await invoke('novel_del_bookmark', {
			id: bookmark.value[index].id,
		});
		bookmark.value.splice(index, 1);
	}

	async function add_highlight(mark: Highlight) {
		const m = { ...mark };
		highlight.value.push(m);
		await Novel.add_highlight(m);
	}

	async function del_highlight(index: number) {
		await Novel.del_highlight(highlight.value[index].id);
		highlight.value.splice(index, 1);
	}

	function highlights_in_chapter(chapter: number): Highlight[] {
		return highlight.value.filter((h) => h.chapter === chapter);
	}

	async function next_chapter() {
		if (format.value === 'epub') {
			if (cur_ch_idx.value >= spine_count.value - 1) {
				return false;
			}
			epub_cfi.value = '';
			await load_epub_chapter(cur_ch_idx.value + 1);
			save_record();
			return true;
		}
		if (cur_ch_idx.value >= num_chapters - 1) {
			return false;
		}
		show_chapter.value = await Novel.get_chapter(cur_ch_idx.value + 1);
		cur_ch_idx.value += 1;
		save_record();
		return true;
	}

	async function prev_chapter() {
		if (format.value === 'epub') {
			if (cur_ch_idx.value <= 0) {
				return false;
			}
			epub_cfi.value = '';
			await load_epub_chapter(cur_ch_idx.value - 1);
			save_record();
			return true;
		}
		if (cur_ch_idx.value > 0) {
			show_chapter.value = await Novel.get_chapter(cur_ch_idx.value - 1);
			cur_ch_idx.value -= 1;
			save_record();
			return true;
		}
		return false;
	}

	async function set_show_chapter(chap: number) {
		if (format.value === 'epub') {
			epub_cfi.value = '';
			await load_epub_chapter(chap);
			return;
		}
		show_chapter.value = await Novel.get_chapter(chap);
		cur_ch_idx.value = chap;
		save_record();
	}

	async function set_jump_fun(fun_jump: (chap: number, line: number) => Promise<void>) {
		jump_novel_fun = fun_jump;
	}

	async function call_jump_fun(chap: number, line: number) {
		await jump_novel_fun(chap, line);
		save_record();
	}

	async function set_line(line: number) {
		cur_line_idx.value = line;
		await save_record();
	}

	// M6：书库列表展示的阅读进度百分比（0-100）
	// 分页模式有全书页码估计，滚动模式按章节进度折算
	function txt_progress_pct(): number | null {
		if (!isopen.value) return null;
		if (book_pages.value > 0 && book_page.value > 0) {
			return Math.min(100, Math.round((book_page.value / book_pages.value) * 100));
		}
		const total = Math.max(1, chapter_line_counts.value.length);
		return Math.min(100, Math.round(((cur_ch_idx.value + 1) / total) * 100));
	}

	function epub_progress_pct(): number | null {
		if (!isopen.value || spine_count.value <= 0) return null;
		const ch = spine_idx_from_cfi(epub_cfi.value) ?? cur_ch_idx.value;
		return Math.min(100, Math.round(((ch + 1) / spine_count.value) * 100));
	}

	// P0-6：全书进度统一出口（底栏控制条 / 书架 / 历史共用同一算法）
	const progress_pct = computed<number>(() => {
		if (!isopen.value) return 0;
		if (format.value === 'epub') {
			return epub_progress_pct() ?? 0;
		}
		return txt_progress_pct() ?? 0;
	});

	// P0-6：按全书百分比跳转（P0 最小集：点击落点跳到对应章首）。
	// 统一走现有跳转 API（call_jump_fun / EPUB 章节加载 + CFI 恢复），禁止只改 UI 百分比
	async function jump_to_pct(pct: number) {
		if (!isopen.value) return;
		const p = Math.max(0, Math.min(100, pct));
		if (format.value === 'epub') {
			if (spine_count.value <= 0) return;
			const idx = Math.min(spine_count.value - 1, Math.floor((p / 100) * spine_count.value));
			await set_show_chapter(idx);
			return;
		}
		const total = chapter_line_counts.value.length;
		if (total <= 0) return;
		const idx = Math.min(total - 1, Math.floor((p / 100) * total));
		await call_jump_fun(idx, 0);
	}

	// P1-5：全书百分比 → 目标章节标题（进度条拖动预览用）。
	// 与 jump_to_pct / progress_pct 共用同一套位置换算，保证预览与落地一致
	function chapter_label_at_pct(pct: number): string {
		if (!isopen.value) return '';
		const p = Math.max(0, Math.min(100, pct));
		if (format.value === 'epub') {
			if (spine_count.value <= 0) return '';
			const idx = Math.min(spine_count.value - 1, Math.floor((p / 100) * spine_count.value));
			return cata.value.find((c) => c.idx === idx)?.title || `第 ${idx + 1} 节`;
		}
		const total = chapter_line_counts.value.length;
		if (total <= 0) return '';
		const idx = Math.min(total - 1, Math.floor((p / 100) * total));
		const item = cata.value.find((c) => c.idx === idx);
		return item?.title || `第 ${idx + 1} 章`;
	}

	async function save_record() {
		if (format.value === 'epub') {
			if (!epub_cfi.value) return;
			await Novel.epub_set_progress(epub_cfi.value, epub_progress_pct());
			return;
		}
		await Novel.save_record({
			chapter: cur_ch_idx.value,
			line: cur_line_idx.value,
			pct: txt_progress_pct(),
		});
	}

	async function jump_to_bookmark(index: number) {
		const bm = bookmark.value[index];
		if (format.value === 'epub') {
			// 先同步位置再加载章节，保证滚动回顶后进度指向书签处
			epub_cfi.value = bm.cfi || '';
			await load_epub_chapter(bm.chapter);
			set_epub_restore(bm.cfi || null);
			return;
		}
		call_jump_fun(bookmark.value[index].chapter, bookmark.value[index].line);
	}

	async function jump_to_highlight(index: number) {
		const h = highlight.value[index];
		const target = highlightJumpTarget(h);
		if (format.value === 'epub') {
			epub_cfi.value = target.cfi || '';
			await load_epub_chapter(target.chapter);
			set_epub_restore(target.cfi || null);
			return;
		}
		const lines = show_chapter.value.lines;
		const start = h.start_char ?? 0;
		let line = 0;
		let acc = 0;
		for (let i = 0; i < lines.length; i++) {
			const next = acc + lines[i].length;
			if (start < next) {
				line = i;
				break;
			}
			acc = next;
			line = i;
		}
		await call_jump_fun(target.chapter, line);
	}

	return {
		name,
		path,
		book_id,
		format,
		show_html,
		epub_cfi,
		epub_restore,
		epub_restore_seq,
		set_epub_restore,
		spine_count,
		set_epub_cfi,
		consume_epub_restore,
		encoding,
		encoding_dialog,
		cur_ch_idx,
		cur_line_idx,
		show_chapter,
		bookmark,
		highlight,
		isopen,
		cata,
		chapter_line_counts,
		chapter_page,
		chapter_page_count,
		remaining_pages,
		book_page,
		book_pages,
		progress_pct,
		jump_to_pct,
		chapter_label_at_pct,
		set_pager_state,
		set_line,
		open,
		close,
		jump_to_bookmark,
		jump_to_highlight,
		add_bookmark,
		del_bookmark,
		add_highlight,
		del_highlight,
		highlights_in_chapter,
		next_chapter,
		prev_chapter,
		set_show_chapter,
		set_jump_fun,
		call_jump_fun,
		show_encoding_picker,
		apply_encoding,
		close_encoding_dialog,
	};
});
