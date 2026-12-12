export type PageBlock = {
	kind: 'title' | 'line' | 'html';
	text: string;
	lineIndex: number;
	continued: boolean;
};

export type ReaderPage = {
	blocks: PageBlock[];
	startLine: number;
	endLine: number;
	/** 本章正文（按行拼接）上的起始字符偏移，用于重排后定位 */
	startChar: number;
	endChar: number;
	title: string;
};

export function emptyPage(title = ''): ReaderPage {
	return {
		blocks: [],
		startLine: 0,
		endLine: 0,
		startChar: 0,
		endChar: 0,
		title,
	};
}

/** 段落行在章内正文中的起始字符偏移（各行长度直接累加，无分隔符） */
import { chapterQueuesFromAnchor, type PageTopAnchor } from './pageAnchor';

export function lineCharOffset(lines: string[], line: number): number {
	let o = 0;
	for (let i = 0; i < line && i < lines.length; i++) {
		o += lines[i].length;
	}
	return o;
}

export function blockCharRange(
	block: PageBlock,
	lines: string[],
	lineStarts: number[],
): { start: number; end: number } | null {
	if (block.kind !== 'line' || block.lineIndex < 0 || block.lineIndex >= lines.length) return null;
	const base = lineStarts[block.lineIndex];
	const fullLen = lines[block.lineIndex].length;
	const start = block.continued ? base + fullLen - block.text.length : base;
	return { start, end: start + block.text.length };
}

function pushPage(pages: ReaderPage[], blocks: PageBlock[], title: string, lines: string[], lineStarts: number[]) {
	if (!blocks.length) return;
	const lineBlocks = blocks.filter((b) => b.kind === 'line');
	const startLine = lineBlocks.length ? lineBlocks[0].lineIndex : 0;
	const endLine = lineBlocks.length ? lineBlocks[lineBlocks.length - 1].lineIndex : startLine;
	let startChar = Number.POSITIVE_INFINITY;
	let endChar = 0;
	let hasChar = false;
	for (const b of blocks) {
		const r = blockCharRange(b, lines, lineStarts);
		if (!r) continue;
		hasChar = true;
		startChar = Math.min(startChar, r.start);
		endChar = Math.max(endChar, r.end);
	}
	if (!hasChar) {
		startChar = lineStarts[startLine] ?? 0;
		endChar = startChar;
	}
	pages.push({
		blocks: blocks.slice(),
		startLine,
		endLine,
		startChar,
		endChar,
		title,
	});
}

export function preferBreak(text: string, idx: number): number {
	if (idx <= 0 || idx >= text.length) return idx;
	const from = Math.max(0, idx - 24);
	const window = text.slice(from, idx);
	const punct = /[。！？；，、…,:.!?;\s」』》"'”’]/;
	for (let i = window.length - 1; i >= Math.max(0, window.length - 18); i--) {
		if (punct.test(window[i])) {
			return from + i + 1;
		}
	}
	return idx;
}

function makeEl(block: PageBlock): HTMLElement {
	const el = document.createElement('div');
	el.className = block.kind === 'title' ? 'title' : block.continued ? 'line continued' : 'line';
	el.textContent = block.text;
	return el;
}

/**
 * 二分找出 text 的最长前缀，使 el 放入 container 后总高度不超过 maxHeight。
 * 调用方负责把 el 已放入 container。
 */
export function takeFittingText(container: HTMLElement, el: HTMLElement, text: string, maxHeight: number): number {
	let lo = 0;
	let hi = text.length;
	let best = 0;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		el.textContent = text.slice(0, mid);
		if (container.scrollHeight <= maxHeight + 1) {
			best = mid;
			lo = mid + 1;
		} else {
			hi = mid - 1;
		}
	}
	return best;
}

function buildLineStarts(lines: string[]): number[] {
	const lineStarts: number[] = [];
	let o = 0;
	for (const ln of lines) {
		lineStarts.push(o);
		o += ln.length;
	}
	return lineStarts;
}

export type PaginateChapterResult = {
	pages: ReaderPage[];
	/** 锚点所在页在 pages 中的索引（该页页顶即锚点） */
	anchorPageIndex: number;
};

/**
 * 对给定块队列按页高装箱（调用前 measurer 应为空）。
 */
export function paginateBlockQueue(
	measurer: HTMLElement,
	queue: PageBlock[],
	pageHeight: number,
	title: string,
	lines: string[],
	lineStarts: number[],
): ReaderPage[] {
	const pages: ReaderPage[] = [];
	if (pageHeight <= 8) {
		if (!queue.length) return pages;
		pushPage(pages, queue.slice(), title, lines, lineStarts);
		return pages;
	}

	measurer.innerHTML = '';
	const work = queue.slice();
	let acc: PageBlock[] = [];

	const flush = () => {
		pushPage(pages, acc, title, lines, lineStarts);
		acc = [];
		measurer.innerHTML = '';
	};

	const pageUsed = () => measurer.scrollHeight;

	while (work.length) {
		const block = work.shift() as PageBlock;
		const el = makeEl(block);
		measurer.appendChild(el);

		if (pageUsed() <= pageHeight + 1) {
			acc.push(block);
			continue;
		}

		if (acc.length) {
			measurer.removeChild(el);
			flush();
			work.unshift(block);
			continue;
		}

		if (block.kind === 'title') {
			acc.push(block);
			flush();
			continue;
		}

		const n = takeFittingText(measurer, el, block.text, pageHeight);
		let cut = n > 0 ? preferBreak(block.text, n) : 1;
		if (cut <= 0) cut = Math.max(n, 1);
		if (cut > block.text.length) cut = block.text.length;
		if (cut >= block.text.length) {
			acc.push(block);
			flush();
			continue;
		}

		const head: PageBlock = {
			kind: 'line',
			text: block.text.slice(0, cut),
			lineIndex: block.lineIndex,
			continued: block.continued,
		};
		const tail: PageBlock = {
			kind: 'line',
			text: block.text.slice(cut),
			lineIndex: block.lineIndex,
			continued: true,
		};
		el.textContent = head.text;
		acc.push(head);
		flush();
		work.unshift(tail);
	}

	flush();
	return pages;
}

/**
 * 从锚点强制开页：当前页页顶 = 锚点，翻页仍可使用完整章节目录。
 */
export function paginateChapterWithAnchor(
	measurer: HTMLElement,
	title: string,
	lines: string[],
	pageHeight: number,
	anchor: PageTopAnchor,
): PaginateChapterResult {
	const lineStarts = buildLineStarts(lines);
	if (pageHeight <= 8) {
		const pages = paginateChapter(measurer, title, lines, pageHeight);
		return { pages, anchorPageIndex: 0 };
	}

	const { before, from } = chapterQueuesFromAnchor(title, lines, anchor);
	const pagesBefore = before.length ? paginateBlockQueue(measurer, before, pageHeight, title, lines, lineStarts) : [];
	const pagesAfter = from.length
		? paginateBlockQueue(measurer, from, pageHeight, title, lines, lineStarts)
		: [emptyPage(title)];

	const pages = [...pagesBefore, ...pagesAfter];
	const anchorPageIndex = Math.min(pagesBefore.length, Math.max(0, pages.length - 1));
	return { pages: pages.length ? pages : [emptyPage(title)], anchorPageIndex };
}

/**
 * 把当前章节按可视高度切成多页。measurer 必须与正文同宽、同样式，且不能放在 3D/overflow 裁剪容器里。
 */
export function paginateChapter(
	measurer: HTMLElement,
	title: string,
	lines: string[],
	pageHeight: number,
): ReaderPage[] {
	const lineStarts = buildLineStarts(lines);
	if (pageHeight <= 8) {
		const pages: ReaderPage[] = [];
		const blocks: PageBlock[] = [{ kind: 'title', text: title, lineIndex: -1, continued: false }];
		lines.forEach((text, lineIndex) => {
			blocks.push({ kind: 'line', text, lineIndex, continued: false });
		});
		pushPage(pages, blocks, title, lines, lineStarts);
		return pages.length ? pages : [emptyPage(title)];
	}

	const queue: PageBlock[] = [{ kind: 'title', text: title, lineIndex: -1, continued: false }];
	for (let i = 0; i < lines.length; i++) {
		queue.push({ kind: 'line', text: lines[i], lineIndex: i, continued: false });
	}

	const pages = paginateBlockQueue(measurer, queue, pageHeight, title, lines, lineStarts);
	if (!pages.length) {
		pages.push({
			blocks: [{ kind: 'title', text: title, lineIndex: -1, continued: false }],
			startLine: 0,
			endLine: 0,
			startChar: 0,
			endChar: 0,
			title,
		});
	}
	return pages;
}

/** 重排后按章内字符偏移定位页（与 EPUB 的 findEpubPageByCfi 同思路） */
export function findPageByCharOffset(pages: ReaderPage[], charOffset: number): number {
	if (!pages.length) return 0;
	let idx = 0;
	for (let i = 0; i < pages.length; i++) {
		if (pages[i].startChar <= charOffset) {
			idx = i;
		} else {
			break;
		}
	}
	return idx;
}

export function findPageByLine(pages: ReaderPage[], line: number): number {
	if (!pages.length) return 0;
	for (let i = 0; i < pages.length; i++) {
		if (pages[i].blocks.some((b) => b.kind === 'line' && b.lineIndex === line)) {
			return i;
		}
	}
	if (line <= pages[0].startLine) return 0;
	return pages.length - 1;
}

export function calcBookPager(
	chapterIdx: number,
	pageIdx: number,
	currentChapterPages: number,
	lineCounts: number[],
	parasPerPage: number,
) {
	const ppp = Math.max(parasPerPage, 0.25);
	const est = (n: number) => (n <= 0 ? 1 : Math.max(1, Math.ceil(n / ppp)));

	let before = 0;
	for (let i = 0; i < chapterIdx; i++) {
		before += est(lineCounts[i] ?? 0);
	}

	let remaining = Math.max(0, currentChapterPages - pageIdx - 1);
	for (let i = chapterIdx + 1; i < lineCounts.length; i++) {
		remaining += est(lineCounts[i] ?? 0);
	}

	const bookPage = before + pageIdx + 1;
	return {
		remainingPages: remaining,
		bookPage,
		bookPages: bookPage + remaining,
	};
}
