/**
 * EPUB CFI（子集）生成与解析 —— 阶段 A M2
 *
 * 形态：`epubcfi(/6/{spine步}!/{章内步}:{偏移})`
 * - spine 步：`/6/{2*(spineIdx+1)}`（按 EPUB CFI 规范，spine 项为偶数步）
 * - 章内步：从章节内容根元素出发，元素节点步 = 2*(元素序号+1)（序号为
 *   同类型兄弟中的 1-based 序），文本节点步 = 2*(文本序号)-1，其后
 *   `:{offset}` 为 UTF-16 字符偏移
 *
 * 生成与解析都在同一渲染 DOM 上进行，保证打开/恢复往返一致；
 * 不涉及 EPUB 源文档的 XML 结构，避免与渲染后 DOM 不一致。
 */

/** 由章节根内的某文本位置生成完整 CFI */
export function build_cfi(root: Element, node: Node, offset: number, spine_idx: number): string | null {
	const inner = chapter_path(root, node, offset);
	if (inner === null) return null;
	return `epubcfi(/6/${2 * (spine_idx + 1)}!/${inner})`;
}

/** 生成指向「章节根内某元素起点」的 CFI（元素步路径，无文本偏移） */
export function build_cfi_for_element(root: Element, el: Element, spine_idx: number): string | null {
	const steps: string[] = [];
	let cur: Node = el;
	while (cur !== root) {
		if (cur.nodeType !== Node.ELEMENT_NODE) return null;
		const parent = cur.parentNode;
		if (!parent) return null;
		steps.unshift(String(2 * (element_index(cur) + 1)));
		cur = parent;
	}
	const inner = steps.join('/');
	return cfi_from_steps(spine_idx, inner);
}

/** 由 spine 索引 + 章内步进串（如 `4/2` 或 `4/2/6:12`）拼出完整 CFI */
export function cfi_from_steps(spine_idx: number, inner: string): string {
	return `epubcfi(/6/${2 * (spine_idx + 1)}!/${inner})`;
}

/** 章内路径：`4/2/6:12` 这样的步进串 */
function chapter_path(root: Element, node: Node, offset: number): string | null {
	if (!root.contains(node)) return null;
	const steps: string[] = [];

	let cur: Node = node;
	if (cur.nodeType === Node.TEXT_NODE) {
		// 文本步：2*(1-based 序) - 1，后接字符偏移
		steps.unshift(`${2 * (text_index(cur) + 1) - 1}:${offset}`);
		const parent = cur.parentNode;
		if (!parent) return null;
		cur = parent;
	}
	while (cur !== root) {
		if (cur.nodeType !== Node.ELEMENT_NODE) return null;
		const parent = cur.parentNode;
		if (!parent) return null;
		steps.unshift(String(2 * (element_index(cur) + 1)));
		cur = parent;
	}
	return steps.join('/');
}

function element_index(node: Node): number {
	const parent = node.parentNode;
	if (!parent) return 0;
	let i = 0;
	for (const child of parent.childNodes) {
		if (child.nodeType === Node.ELEMENT_NODE) {
			if (child === node) break;
			i += 1;
		}
	}
	return i;
}

function text_index(node: Node): number {
	const parent = node.parentNode;
	if (!parent) return 0;
	let i = 0;
	for (const child of parent.childNodes) {
		if (child.nodeType === Node.TEXT_NODE) {
			if (child === node) break;
			i += 1;
		}
	}
	return i;
}

export type CfiPoint = { node: Text; offset: number };

/** 解析 CFI 到章节根内某文本位置；无法解析时返回 null */
export function resolve_cfi(root: Element, cfi: string): CfiPoint | null {
	const bang = cfi.indexOf('!');
	if (bang < 0) return null;
	const path = cfi.slice(bang + 1).replace(/^\//, '');
	if (!path) return null;

	let cur: Node = root;
	let offset = 0;
	for (const raw_step of path.split('/')) {
		const m = raw_step.match(/^(\d+)(?::(\d+))?$/);
		if (!m) return null;
		const step = parseInt(m[1], 10);
		if (m[2] !== undefined) offset = parseInt(m[2], 10);
		if (step % 2 === 0) {
			// 元素步
			const el = (cur as Element).children?.[step / 2 - 1];
			if (!el) return null;
			cur = el;
		} else {
			// 文本步（末步）
			const texts = text_nodes(cur as Element);
			const t = texts[(step + 1) / 2 - 1];
			if (!t) return null;
			return { node: t, offset };
		}
	}
	// 步进结束于元素：取其第一个文本节点
	const texts = text_nodes(cur as Element);
	if (texts.length === 0) return null;
	return { node: texts[0], offset: 0 };
}

function text_nodes(el: Element): Text[] {
	const out: Text[] = [];
	for (const child of el.childNodes) {
		if (child.nodeType === Node.TEXT_NODE) {
			out.push(child as Text);
		}
	}
	return out;
}

/** 从 CFI 中解析 spine 索引；结构不完整时返回 null */
export function spine_idx_from_cfi(cfi: string): number | null {
	const m = cfi.match(/epubcfi\(\/6\/(\d+)/);
	if (!m) return null;
	const step = parseInt(m[1], 10);
	if (step % 2 !== 0 || step <= 0) return null;
	return step / 2 - 1;
}

/**
 * 比较两个 CFI 在章节内的先后（仅比较 `!` 之后的章内路径）。
 * 返回 -1 / 0 / 1：a 在 b 之前 / 相同位置 / a 在 b 之后。
 * 步进按数值比较（避免 "10" < "9" 的字符串陷阱）；路径前缀视为更早。
 */
export function cfi_inner_compare(a: string, b: string): number {
	const pa = inner_steps(a);
	const pb = inner_steps(b);
	const n = Math.max(pa.length, pb.length);
	for (let i = 0; i < n; i++) {
		const sa = pa[i];
		const sb = pb[i];
		if (!sa) return -1;
		if (!sb) return 1;
		if (sa.step !== sb.step) return sa.step < sb.step ? -1 : 1;
		if (sa.offset !== sb.offset) return (sa.offset ?? 0) < (sb.offset ?? 0) ? -1 : 1;
	}
	return 0;
}

type InnerStep = { step: number; offset?: number };

function inner_steps(cfi: string): InnerStep[] {
	const bang = cfi.indexOf('!');
	if (bang < 0) return [];
	const path = cfi.slice(bang + 1).replace(/^\//, '');
	if (!path) return [];
	const out: InnerStep[] = [];
	for (const raw of path.split('/')) {
		const m = raw.match(/^(\d+)(?::(\d+))?$/);
		if (!m) continue;
		out.push({
			step: parseInt(m[1], 10),
			offset: m[2] !== undefined ? parseInt(m[2], 10) : undefined,
		});
	}
	return out;
}
