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
import { cfi_inner_compare } from './cfi';

export type EpubPaginateResult = {
	pages: ReaderPage[];
	/** 每页起始位置的 CFI（与 pages 一一对应；无法定位时为 null） */
	startCfis: Array<string | null>;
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

export function paginateEpubChapter(
	measurer: HTMLElement,
	html: string,
	pageHeight: number,
	contentWidth: number,
	spineIdx: number,
	title: string,
): EpubPaginateResult {
	if (pageHeight <= 8 || contentWidth <= 0) {
		// 视口不可用时退化为整章单页，避免空屏
		return {
			pages: [wholeChapterPage(html, title)],
			startCfis: [null],
		};
	}

	// ---- 阶段一：在原始 DOM 上收集切分单元与其 CFI 定位信息 ----
	measurer.innerHTML = html;
	const units = collectUnits(measurer, spineIdx);

	// ---- 阶段二：清空后按页高装箱 ----
	measurer.innerHTML = '';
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
			title,
		});
		startCfis.push(curStartCfi);
		acc = [];
		measurer.innerHTML = '';
	};

	const queue = units.slice();
	while (queue.length) {
		const unit = queue.shift() as Unit;
		const el = unitElement(unit) as HTMLElement | null;
		if (!el) continue;
		measurer.appendChild(el);

		if (measurer.scrollHeight <= pageHeight + 1) {
			if (!acc.length) curStartCfi = unit.startCfi(0);
			acc.push(el.outerHTML);
			continue;
		}

		// 当前页已有内容：这一块整块挪到下一页
		if (acc.length) {
			measurer.removeChild(el);
			flush();
			queue.unshift(unit);
			continue;
		}

		// 空页都放不下：不可拆分的块整块成页（允许溢出），可拆分的按字符二分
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
		// 尾段作为新单元继续装箱，起始位置 = 原文本节点 cut 偏移处
		queue.unshift({
			html: elementHtml(unit.html, unit.text.slice(cut)),
			startCfi: (offset) => unit.startCfi(cut + offset),
			splittable: true,
			text: unit.text.slice(cut),
		});
	}
	flush();

	if (!pages.length) {
		pages.push(wholeChapterPage(html, title));
		startCfis.push(null);
	}
	return { pages, startCfis };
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
