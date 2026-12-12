/**
 * EPUB 章内分页（阶段 A M3）
 *
 * 把消毒后的章节 HTML 按「可视高度」切片为若干页：
 * - 以顶层块元素为单位装箱，超出页高的单个文本块做字符级二分拆分；
 * - 每页记录一个起始 CFI（指向本章滚动 DOM 中的位置），用于：
 *   1) 分页 → 滚动 切换时恢复同一逻辑位置；
 *   2) 分页模式下把当前页换算成持久化进度（EPUB CFI）。
 *
 * 测量 DOM（measurer）与滚动视图的内容根结构一致（同一份消毒 HTML），
 * 因此这里生成的 CFI 可以直接被 `cfi.ts` 的 resolve 在真实视图 DOM 中解析。
 */

import type { ReaderPage } from './paginate';
import { preferBreak, takeFittingText } from './paginate';
import { cfi_inner_compare, resolve_cfi } from './cfi';

export type EpubPaginateResult = {
	pages: ReaderPage[];
	/** 每页起始位置的 CFI（与 pages 一一对应；无法定位时为 null） */
	startCfis: Array<string | null>;
	/** 锚点所在页索引（该页页顶 CFI = 锚点） */
	anchorPageIndex: number;
};

type Unit = {
	/** 该片段的 HTML（顶层元素 outerHTML；顶层裸文本用 span 包裹） */
	html: string;
	/** 片段起始位置 CFI（在滚动 DOM 坐标系中）；offset 为相对片段起点的字符偏移 */
	startCfi: (offset: number) => string | null;
	/** 是否可按字符拆分：要求片段只含一个非空文本节点 */
	splittable: boolean;
	/** splittable 时的全文（textContent） */
	text: string;
};

function paginateUnitQueue(
	measurer: HTMLElement,
	queue: Unit[],
	pageHeight: number,
	title: string,
): { pages: ReaderPage[]; startCfis: Array<string | null> } {
	const pages: ReaderPage[] = [];
	const startCfis: Array<string | null> = [];
	let acc: string[] = [];
	let curStartCfi: string | null = null;

	const flush = () => {
		if (!acc.length) return;
		pages.push({
			blocks: [{ kind: 'html', text: acc.join(''), lineIndex: -1, continued: false }],
			startLine: 0,
			endLine: 0,
			startChar: 0,
			endChar: 0,
			title,
		});
		startCfis.push(curStartCfi);
		acc = [];
		measurer.innerHTML = '';
	};

	const work = queue.slice();
	while (work.length) {
		const unit = work.shift() as Unit;
		const el = unitElement(unit) as HTMLElement | null;
		if (!el) continue;
		measurer.appendChild(el);

		if (measurer.scrollHeight <= pageHeight + 1) {
			if (!acc.length) curStartCfi = unit.startCfi(0);
			acc.push(el.outerHTML);
			continue;
		}

		if (acc.length) {
			measurer.removeChild(el);
			flush();
			work.unshift(unit);
			continue;
		}

		if (!unit.splittable) {
			curStartCfi = unit.startCfi(0);
			acc.push(unit.html);
			flush();
			continue;
		}

		const n = takeFittingText(measurer, el, unit.text, pageHeight);
		let cut = n > 0 ? preferBreak(unit.text, n) : 1;
		if (cut <= 0) cut = Math.max(n, 1);
		if (cut > unit.text.length) cut = unit.text.length;
		if (cut >= unit.text.length) {
			curStartCfi = unit.startCfi(0);
			acc.push(el.outerHTML);
			flush();
			continue;
		}

		el.textContent = unit.text.slice(0, cut);
		curStartCfi = unit.startCfi(0);
		acc.push(el.outerHTML);
		flush();
		work.unshift({
			html: elementHtml(unit.html, unit.text.slice(cut)),
			startCfi: (offset) => unit.startCfi(cut + offset),
			splittable: true,
			text: unit.text.slice(cut),
		});
	}
	flush();
	return { pages, startCfis };
}

function unitEndCfi(unit: Unit): string | null {
	if (!unit.splittable || !unit.text.length) return unit.startCfi(0);
	return unit.startCfi(unit.text.length);
}

/** 在单元链上按 CFI 拆成「锚点之前」与「从锚点开始」 */
function splitUnitsAtCfi(units: Unit[], root: HTMLElement, anchorCfi: string): { before: Unit[]; from: Unit[] } {
	const before: Unit[] = [];
	const from: Unit[] = [];
	let split = false;

	for (const unit of units) {
		if (split) {
			from.push(unit);
			continue;
		}

		const start = unit.startCfi(0);
		if (!start) {
			before.push(unit);
			continue;
		}

		const cmpStart = cfi_inner_compare(start, anchorCfi);
		if (cmpStart > 0) {
			from.push(unit);
			split = true;
			continue;
		}

		const end = unitEndCfi(unit);
		if (end && cfi_inner_compare(end, anchorCfi) <= 0) {
			before.push(unit);
			continue;
		}

		if (!unit.splittable || !unit.text.length) {
			from.push(unit);
			split = true;
			continue;
		}

		const pt = resolve_cfi(root, anchorCfi);
		let cut = 0;
		if (pt) {
			cut = cfiOffsetInUnit(unit, anchorCfi);
		}

		const head = unit.text.slice(0, cut);
		const tail = unit.text.slice(cut);
		if (head.trim().length > 0) {
			before.push({
				html: elementHtml(unit.html, head),
				startCfi: (offset) => unit.startCfi(offset),
				splittable: true,
				text: head,
			});
		}
		if (tail.length > 0) {
			from.push({
				html: elementHtml(unit.html, tail),
				startCfi: (offset) => unit.startCfi(cut + offset),
				splittable: true,
				text: tail,
			});
		}
		split = true;
	}

	return { before, from };
}

function cfiOffsetInUnit(unit: Unit, targetCfi: string): number {
	let lo = 0;
	let hi = unit.text.length;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		const c = unit.startCfi(mid);
		if (c && cfi_inner_compare(c, targetCfi) <= 0) lo = mid;
		else hi = mid - 1;
	}
	return lo;
}

export function paginateEpubChapter(
	measurer: HTMLElement,
	html: string,
	pageHeight: number,
	contentWidth: number,
	spineIdx: number,
	title: string,
	alignTopCfi?: string | null,
): EpubPaginateResult {
	if (pageHeight <= 8 || contentWidth <= 0) {
		return {
			pages: [wholeChapterPage(html, title)],
			startCfis: [null],
			anchorPageIndex: 0,
		};
	}

	measurer.innerHTML = html;
	const units = collectUnits(measurer, spineIdx);

	if (!alignTopCfi) {
		measurer.innerHTML = '';
		const packed = paginateUnitQueue(measurer, units, pageHeight, title);
		if (!packed.pages.length) {
			packed.pages.push(wholeChapterPage(html, title));
			packed.startCfis.push(null);
		}
		return { ...packed, anchorPageIndex: 0 };
	}

	const { before, from } = splitUnitsAtCfi(units, measurer, alignTopCfi);
	measurer.innerHTML = '';
	const pagesBefore = before.length
		? paginateUnitQueue(measurer, before, pageHeight, title)
		: { pages: [], startCfis: [] };
	const pagesAfter = from.length
		? paginateUnitQueue(measurer, from, pageHeight, title)
		: { pages: [wholeChapterPage('', title)], startCfis: [alignTopCfi] };

	const pages = [...pagesBefore.pages, ...pagesAfter.pages];
	const startCfis = [...pagesBefore.startCfis, ...pagesAfter.startCfis];
	const anchorPageIndex = Math.min(pagesBefore.pages.length, Math.max(0, pages.length - 1));

	if (!pages.length) {
		pages.push(wholeChapterPage(html, title));
		startCfis.push(null);
		return { pages, startCfis, anchorPageIndex: 0 };
	}

	return { pages, startCfis, anchorPageIndex };
}

/** 找到目标 CFI 所在页：最后一个起始位置不晚于目标的页 */
export function findEpubPageByCfi(startCfis: Array<string | null>, cfi: string): number {
	let idx = 0;
	for (let i = 0; i < startCfis.length; i++) {
		const pc = startCfis[i];
		if (pc === null) break;
		if (cfi_inner_compare(pc, cfi) <= 0) {
			idx = i;
		} else {
			break;
		}
	}
	return idx;
}

function wholeChapterPage(html: string, title: string): ReaderPage {
	return {
		blocks: [{ kind: 'html', text: html, lineIndex: -1, continued: false }],
		startLine: 0,
		endLine: 0,
		startChar: 0,
		endChar: 0,
		title,
	};
}

/** 从片段 HTML 解析出单个顶层元素用于测量 */
function unitElement(unit: Unit): Element | null {
	const tpl = document.createElement('template');
	tpl.innerHTML = unit.html;
	return tpl.content.firstElementChild;
}

/** 用新文本重建「单文本节点元素」的 HTML（保留原开标签属性） */
function elementHtml(originalHtml: string, text: string): string {
	const at = originalHtml.indexOf('>');
	if (at < 0) return originalHtml;
	const open = originalHtml.slice(0, at + 1);
	const tag = /^<\s*([a-zA-Z0-9:-]+)/.exec(open)?.[1] ?? 'div';
	return `${open}${escapeHtml(text)}</${tag}>`;
}

function escapeHtml(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** 在原始（未拆分）DOM 上收集切分单元，同时记录每个单元在滚动 DOM 中的 CFI 定位 */
function collectUnits(root: HTMLElement, spineIdx: number): Unit[] {
	const units: Unit[] = [];
	for (const node of Array.from(root.childNodes)) {
		if (node.nodeType === Node.TEXT_NODE) {
			const text = node.textContent ?? '';
			if (!text.trim()) continue;
			// 顶层裸文本：包一层 span 展示；CFI 直接指向原文本节点
			const step = 2 * (textIndexOf(root, node) + 1) - 1;
			units.push({
				html: `<span>${escapeHtml(text)}</span>`,
				startCfi: (offset) => cfiAt(spineIdx, '', step, offset),
				splittable: true,
				text,
			});
			continue;
		}
		if (node.nodeType !== Node.ELEMENT_NODE) continue;
		const el = node as Element;
		const elPath = elementPath(root, el);
		const onlyText = singleTextChild(el);
		if (onlyText) {
			const step = 2 * (textIndexOf(el, onlyText) + 1) - 1;
			units.push({
				html: el.outerHTML,
				startCfi: (offset) => cfiAt(spineIdx, elPath, step, offset),
				splittable: true,
				text: onlyText.textContent ?? '',
			});
		} else {
			units.push({
				html: el.outerHTML,
				startCfi: (offset) => cfiAt(spineIdx, elPath, null, offset),
				splittable: false,
				text: '',
			});
		}
	}
	return units;
}

/** 元素步路径（root 直属元素为空串） */
function elementPath(root: Element, el: Element): string {
	const steps: string[] = [];
	let cur: Node = el;
	while (cur !== root && cur.nodeType === Node.ELEMENT_NODE) {
		const parent = cur.parentNode;
		if (!parent) break;
		steps.unshift(String(2 * (elementIndexOf(parent, cur) + 1)));
		cur = parent;
	}
	return steps.join('/');
}

/** 单文本节点检测：返回那个非空文本节点（含嵌套内联元素的情况视为不可拆） */
function singleTextChild(el: Element): Text | null {
	let found: Text | null = null;
	for (const child of Array.from(el.childNodes)) {
		if (child.nodeType === Node.ELEMENT_NODE) return null;
		if (child.nodeType === Node.TEXT_NODE) {
			const t = child as Text;
			if (!t.textContent?.trim()) continue;
			if (found) return null;
			found = t;
		}
	}
	return found;
}

function elementIndexOf(parent: Node, node: Node): number {
	let i = 0;
	for (const child of parent.childNodes) {
		if (child.nodeType === Node.ELEMENT_NODE) {
			if (child === node) break;
			i += 1;
		}
	}
	return i;
}

function textIndexOf(parent: Node, node: Node): number {
	let i = 0;
	for (const child of parent.childNodes) {
		if (child.nodeType === Node.TEXT_NODE) {
			if (child === node) break;
			i += 1;
		}
	}
	return i;
}

/** 由 spine 索引 + 元素路径 + 可选文本步/偏移拼 CFI */
function cfiAt(spineIdx: number, elPath: string, textStep: number | null, offset: number): string | null {
	if (textStep !== null) {
		const inner = elPath ? `${elPath}/${textStep}:${offset}` : `${textStep}:${offset}`;
		return cfiFromSteps(spineIdx, inner);
	}
	if (elPath) {
		return cfiFromSteps(spineIdx, elPath);
	}
	return null;
}

function cfiFromSteps(spineIdx: number, inner: string): string {
	return `epubcfi(/6/${2 * (spineIdx + 1)}!/${inner})`;
}
