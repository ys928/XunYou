import { lineCharOffset } from './paginate';
import { build_cfi, cfi_inner_compare, resolve_cfi, spine_idx_from_cfi } from './cfi';

export type Highlight = {
	id: string;
	label: string;
	chapter: number;
	datetime: string;
	content: string;
	start_char?: number | null;
	end_char?: number | null;
	cfi_start?: string | null;
	cfi_end?: string | null;
};

export function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function mergeRanges(ranges: Array<{ start: number; end: number }>): Array<{ start: number; end: number }> {
	if (!ranges.length) return [];
	const sorted = [...ranges].sort((a, b) => a.start - b.start);
	const out: Array<{ start: number; end: number }> = [{ ...sorted[0] }];
	for (let i = 1; i < sorted.length; i++) {
		const cur = sorted[i];
		const last = out[out.length - 1];
		if (cur.start <= last.end) {
			last.end = Math.max(last.end, cur.end);
		} else {
			out.push({ ...cur });
		}
	}
	return out;
}

/** 将章内 [segStart, segEnd) 与全局高亮区间求交，返回段内相对坐标 */
export function segmentHighlightRanges(
	segStart: number,
	segEnd: number,
	highlights: Highlight[],
): Array<{ start: number; end: number }> {
	const parts: Array<{ start: number; end: number }> = [];
	for (const h of highlights) {
		const hs = h.start_char ?? null;
		const he = h.end_char ?? null;
		if (hs === null || he === null || he <= hs) continue;
		const a = Math.max(segStart, hs);
		const b = Math.min(segEnd, he);
		if (a < b) parts.push({ start: a - segStart, end: b - segStart });
	}
	return mergeRanges(parts);
}

export function highlightSegmentHtml(text: string, localRanges: Array<{ start: number; end: number }>): string {
	if (!localRanges.length) return escapeHtml(text);
	let html = '';
	let pos = 0;
	for (const r of localRanges) {
		const s = Math.max(0, Math.min(text.length, r.start));
		const e = Math.max(s, Math.min(text.length, r.end));
		if (s > pos) html += escapeHtml(text.slice(pos, s));
		if (e > s) html += `<mark class="xy-highlight">${escapeHtml(text.slice(s, e))}</mark>`;
		pos = e;
	}
	if (pos < text.length) html += escapeHtml(text.slice(pos));
	return html;
}

export function lineCharStarts(lines: string[]): number[] {
	const starts: number[] = [];
	let o = 0;
	for (let i = 0; i < lines.length; i++) {
		starts.push(o);
		o += lines[i].length;
	}
	return starts;
}

function offsetInLineEl(lineEl: HTMLElement, container: Node, offset: number): number {
	const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
	let pos = 0;
	let node: Node | null = walker.nextNode();
	while (node) {
		if (node === container) return pos + offset;
		pos += node.textContent?.length ?? 0;
		node = walker.nextNode();
	}
	return pos + offset;
}

function lineIndexFromNode(container: HTMLElement, node: Node): number | null {
	const el =
		node.nodeType === Node.ELEMENT_NODE
			? (node as Element).closest('.line')
			: node.parentElement?.closest('.line');
	if (!el || !container.contains(el)) return null;
	const attr = (el as HTMLElement).dataset.line;
	if (attr === undefined) return null;
	const idx = Number(attr);
	return Number.isNaN(idx) ? null : idx;
}

/** 从阅读区选区解析 TXT 章内字符区间（与 paginate lineCharOffset 一致：行首尾相接无分隔符） */
/** 章内字符偏移对应的行索引（与 lineCharOffset 累加规则一致） */
export function txtLineIndexAtChar(lines: string[], charIndex: number): number {
	let acc = 0;
	for (let i = 0; i < lines.length; i++) {
		if (charIndex < acc + lines[i].length) return i;
		acc += lines[i].length;
	}
	return Math.max(0, lines.length - 1);
}

/** 从当前选区解析 TXT 书签锚点（行 + 摘要） */
export function txtBookmarkFromSelection(
	contentRoot: HTMLElement,
	lines: string[],
): { line: number; content: string } | null {
	const cap = captureTxtSelection(contentRoot, lines);
	if (!cap) return null;
	return {
		line: txtLineIndexAtChar(lines, cap.start),
		content: cap.text.slice(0, 50),
	};
}

export function captureTxtSelection(
	contentRoot: HTMLElement,
	lines: string[],
): { start: number; end: number; text: string } | null {
	const sel = window.getSelection();
	if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
	const range = sel.getRangeAt(0);
	if (!contentRoot.contains(range.commonAncestorContainer)) return null;

	const startLine = lineIndexFromNode(contentRoot, range.startContainer);
	const endLine = lineIndexFromNode(contentRoot, range.endContainer);
	if (startLine === null || endLine === null) return null;

	const startEl = contentRoot.querySelector(`.line[data-line="${startLine}"]`) as HTMLElement | null;
	const endEl = contentRoot.querySelector(`.line[data-line="${endLine}"]`) as HTMLElement | null;
	if (!startEl || !endEl) return null;

	const startInLine = offsetInLineEl(startEl, range.startContainer, range.startOffset);
	const endInLine = offsetInLineEl(endEl, range.endContainer, range.endOffset);
	let start = lineCharOffset(lines, startLine) + startInLine;
	let end = lineCharOffset(lines, endLine) + endInLine;
	if (start > end) [start, end] = [end, start];
	const text = sel.toString();
	if (!text.trim()) return null;
	return { start, end: Math.max(start + 1, end), text };
}

export function captureEpubSelection(
	root: HTMLElement,
	spine_idx: number,
): { cfi_start: string; cfi_end: string; text: string } | null {
	const sel = window.getSelection();
	if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
	const range = sel.getRangeAt(0);
	if (!root.contains(range.commonAncestorContainer)) return null;
	const text = sel.toString();
	if (!text.trim()) return null;
	const cfi_start = build_cfi(root, range.startContainer, range.startOffset, spine_idx);
	const cfi_end = build_cfi(root, range.endContainer, range.endOffset, spine_idx);
	if (!cfi_start || !cfi_end) return null;
	return { cfi_start, cfi_end, text };
}

function wrapRangeWithMark(range: Range, id: string): void {
	const mark = document.createElement('mark');
	mark.className = 'xy-highlight';
	mark.dataset.highlightId = id;
	try {
		range.surroundContents(mark);
	} catch {
		const frag = range.extractContents();
		mark.appendChild(frag);
		range.insertNode(mark);
	}
}

/** 在章节 HTML 上注入高亮（离线 DOM；调用方勿传未消毒的外部 HTML） */
export function injectEpubHighlights(html: string, chapterHighlights: Highlight[]): string {
	if (!chapterHighlights.length || !html.trim()) return html;
	const host = document.createElement('div');
	host.innerHTML = html;
	const sorted = [...chapterHighlights]
		.filter((h) => h.cfi_start && h.cfi_end)
		.sort((a, b) => cfi_inner_compare(b.cfi_end!, a.cfi_end!));
	for (const h of sorted) {
		const start = resolve_cfi(host, h.cfi_start!);
		const end = resolve_cfi(host, h.cfi_end!);
		if (!start || !end) continue;
		const range = document.createRange();
		try {
			range.setStart(start.node, start.offset);
			range.setEnd(end.node, end.offset);
		} catch {
			continue;
		}
		if (range.collapsed) continue;
		wrapRangeWithMark(range, h.id);
	}
	return host.innerHTML;
}

export function chapterHighlights(highlights: Highlight[], chapter: number): Highlight[] {
	return highlights.filter((h) => h.chapter === chapter);
}

export function epubChapterHtmlWithHighlights(html: string, highlights: Highlight[], chapter: number): string {
	return injectEpubHighlights(html, chapterHighlights(highlights, chapter));
}

export type ExportBookMeta = {
	book_id: string;
	name: string;
	path: string;
	format: string;
};

export function exportHighlightsJson(books: Array<{ meta: ExportBookMeta; highlights: Highlight[] }>): string {
	return JSON.stringify(
		{
			exported_at: new Date().toISOString(),
			version: 1,
			books: books.map((b) => ({ ...b.meta, highlights: b.highlights })),
		},
		null,
		2,
	);
}

export function exportHighlightsMarkdown(
	books: Array<{ meta: ExportBookMeta; highlights: Highlight[]; chapterTitle?: (ch: number) => string }>,
): string {
	const lines: string[] = ['# 寻幽 — 标注导出', ''];
	for (const b of books) {
		lines.push(`## ${b.meta.name}`, '');
		if (!b.highlights.length) {
			lines.push('_（无标注）_', '', '');
			continue;
		}
		const sorted = [...b.highlights].sort((a, b2) => a.chapter - b2.chapter || a.datetime.localeCompare(b2.datetime));
		for (const h of sorted) {
			const title = b.chapterTitle?.(h.chapter) ?? `第 ${h.chapter + 1} 章`;
			lines.push(`### ${title}`, '', `> ${h.content.replace(/\n/g, ' ')}`, '');
			if (h.label) lines.push(`**备注：** ${h.label}`, '');
			lines.push(`_— ${h.datetime}_`, '', '---', '');
		}
	}
	return lines.join('\n');
}

export function exportHighlightsTxt(
	books: Array<{ meta: ExportBookMeta; highlights: Highlight[]; chapterTitle?: (ch: number) => string }>,
): string {
	const lines: string[] = ['寻幽 — 标注导出', ''];
	for (const b of books) {
		lines.push(`【${b.meta.name}】`, '');
		if (!b.highlights.length) {
			lines.push('（无标注）', '');
			continue;
		}
		const sorted = [...b.highlights].sort((a, b2) => a.chapter - b2.chapter || a.datetime.localeCompare(b2.datetime));
		for (const h of sorted) {
			const title = b.chapterTitle?.(h.chapter) ?? `第 ${h.chapter + 1} 章`;
			lines.push(`[${title}] ${h.datetime}`);
			lines.push(`高亮：${h.content.replace(/\n/g, ' ')}`);
			if (h.label) lines.push(`备注：${h.label}`);
			lines.push('');
		}
		lines.push('');
	}
	return lines.join('\n');
}

/** 跳转用：取标注定位（TXT 行 / EPUB CFI 起点） */
export function highlightJumpTarget(h: Highlight): { chapter: number; line: number; cfi: string | null } {
	if (h.cfi_start) {
		const ch = spine_idx_from_cfi(h.cfi_start) ?? h.chapter;
		return { chapter: ch, line: 0, cfi: h.cfi_start };
	}
	return { chapter: h.chapter, line: 0, cfi: null };
}