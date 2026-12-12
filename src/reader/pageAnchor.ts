import type { PageBlock, ReaderPage } from './paginate';

export type PageTopAnchor = { kind: 'title' } | { kind: 'line'; lineIndex: number; offsetInLine: number };

/** 按阅读锚点拆成「锚点之前」与「从锚点开始（含）」两段块队列 */
export function chapterQueuesFromAnchor(
	title: string,
	lines: string[],
	anchor: PageTopAnchor,
): { before: PageBlock[]; from: PageBlock[] } {
	if (anchor.kind === 'title') {
		const full: PageBlock[] = [{ kind: 'title', text: title, lineIndex: -1, continued: false }];
		for (let i = 0; i < lines.length; i++) {
			full.push({ kind: 'line', text: lines[i], lineIndex: i, continued: false });
		}
		return { before: [], from: full };
	}

	const before: PageBlock[] = [{ kind: 'title', text: title, lineIndex: -1, continued: false }];
	for (let i = 0; i < anchor.lineIndex; i++) {
		before.push({ kind: 'line', text: lines[i], lineIndex: i, continued: false });
	}

	const lineText = lines[anchor.lineIndex] ?? '';
	const head = lineText.slice(0, anchor.offsetInLine);
	const tail = lineText.slice(anchor.offsetInLine);

	if (head.length > 0) {
		before.push({
			kind: 'line',
			text: head,
			lineIndex: anchor.lineIndex,
			continued: false,
		});
	}

	const from: PageBlock[] = [];
	if (tail.length > 0) {
		from.push({
			kind: 'line',
			text: tail,
			lineIndex: anchor.lineIndex,
			continued: anchor.offsetInLine > 0,
		});
	}
	for (let i = anchor.lineIndex + 1; i < lines.length; i++) {
		from.push({ kind: 'line', text: lines[i], lineIndex: i, continued: false });
	}

	return { before, from };
}
import { findEpubPageByCfi } from './epubPaginate';

export function lineBlockTopAnchor(block: PageBlock, lines: string[]): PageTopAnchor {
	const full = lines[block.lineIndex] ?? block.text;
	const offsetInLine = block.continued ? Math.max(0, full.length - block.text.length) : 0;
	return { kind: 'line', lineIndex: block.lineIndex, offsetInLine };
}

export function topAnchorFromPage(page: ReaderPage, lines: string[]): PageTopAnchor | null {
	for (const b of page.blocks) {
		if (b.kind === 'title') return { kind: 'title' };
		if (b.kind === 'line') return lineBlockTopAnchor(b, lines);
	}
	return null;
}

/** 从当前正在展示的 sheet-body DOM 读取页顶首行 */
export function capturePageTopAnchorFromDom(body: HTMLElement | undefined, lines: string[]): PageTopAnchor | null {
	if (!body) return null;
	for (const child of Array.from(body.children)) {
		if (!(child instanceof HTMLElement)) continue;
		if (child.classList.contains('title')) return { kind: 'title' };
		if (child.classList.contains('line')) {
			const lineIndex = Number(child.dataset.line);
			if (Number.isNaN(lineIndex)) continue;
			const continued = child.classList.contains('continued');
			const text = child.textContent ?? '';
			const full = lines[lineIndex] ?? text;
			const offsetInLine = continued ? Math.max(0, full.length - text.length) : 0;
			return { kind: 'line', lineIndex, offsetInLine };
		}
	}
	return null;
}

export function topAnchorsEqual(a: PageTopAnchor | null, b: PageTopAnchor | null): boolean {
	if (!a || !b) return false;
	if (a.kind !== b.kind) return false;
	if (a.kind === 'title' && b.kind === 'title') return true;
	if (a.kind === 'line' && b.kind === 'line') {
		return a.lineIndex === b.lineIndex && a.offsetInLine === b.offsetInLine;
	}
	return false;
}

/** 重分页后：找到页顶首行与目标锚点完全一致的页 */
export function findPageByTopAnchor(pages: ReaderPage[], anchor: PageTopAnchor | null, lines: string[]): number {
	if (!pages.length) return 0;
	if (!anchor) return 0;

	for (let i = 0; i < pages.length; i++) {
		if (topAnchorsEqual(topAnchorFromPage(pages[i], lines), anchor)) return i;
	}

	if (anchor.kind === 'line') {
		let best = 0;
		let bestScore = Number.POSITIVE_INFINITY;
		for (let i = 0; i < pages.length; i++) {
			const top = topAnchorFromPage(pages[i], lines);
			if (top?.kind !== 'line' || top.lineIndex !== anchor.lineIndex) continue;
			const score = Math.abs(top.offsetInLine - anchor.offsetInLine);
			if (score < bestScore) {
				bestScore = score;
				best = i;
			}
		}
		if (bestScore < Number.POSITIVE_INFINITY) return best;
	}

	if (anchor.kind === 'title') {
		for (let i = 0; i < pages.length; i++) {
			if (topAnchorFromPage(pages[i], lines)?.kind === 'title') return i;
		}
	}

	return 0;
}

export function anchorFromLineJump(line: number): PageTopAnchor {
	return { kind: 'line', lineIndex: line, offsetInLine: 0 };
}

/** EPUB 分页：优先匹配页顶 CFI 完全一致，否则回退到「不晚于目标」的页 */
export function findEpubPageByTopCfi(startCfis: Array<string | null>, cfi: string): number {
	if (!cfi) return 0;
	for (let i = 0; i < startCfis.length; i++) {
		if (startCfis[i] === cfi) return i;
	}
	return findEpubPageByCfi(startCfis, cfi);
}
