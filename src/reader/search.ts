/**
 * 正文搜索（阶段 A M4）
 *
 * TXT 命中由后端返回（章节行已在内存）；EPUB 在前端遍历 spine 章节：
 * 解析消毒后的章节 HTML，按文本节点大小写不敏感查找，命中位置直接
 * 生成 CFI（与 EpubView 的 CFI 体系一致），跳转时零换算。
 */

import { Novel } from '../api/novel';
import { build_cfi } from './cfi';

export type ContentHit = {
	/** 章节索引（EPUB 下为 spine 索引） */
	chapter: number;
	/** 章内行号（仅 TXT；EPUB 恒为 0） */
	line: number;
	/** 命中上下文（含关键词的截断窗口） */
	context: string;
	/** EPUB 命中定位 CFI；TXT 为空 */
	cfi?: string | null;
	/** 所在章节标题 */
	chapter_title?: string;
};

export const SEARCH_LIMIT = 500;

const CONTEXT_RADIUS = 24;

/** 截取以命中点为中心的展示上下文 */
function clip_context(text: string, start: number, len: number): string {
	const from = Math.max(0, start - CONTEXT_RADIUS);
	const to = Math.min(text.length, start + len + CONTEXT_RADIUS);
	let out = '';
	if (from > 0) out += '…';
	out += text.slice(from, to);
	if (to < text.length) out += '…';
	return out;
}

/** EPUB 全文搜索：逐章拉取消毒 HTML 并在前端匹配 */
export async function search_epub(query: string, spine_count: number, limit = SEARCH_LIMIT): Promise<ContentHit[]> {
	const q = query.trim().toLowerCase();
	if (!q) return [];
	const hits: ContentHit[] = [];
	const scratch = document.createElement('div');
	for (let spine_idx = 0; spine_idx < spine_count && hits.length < limit; spine_idx++) {
		let chapter;
		try {
			chapter = await Novel.epub_chapter(spine_idx);
		} catch {
			// 单章读取失败不阻断全书搜索
			continue;
		}
		scratch.innerHTML = chapter.html;
		const walker = document.createTreeWalker(scratch, NodeFilter.SHOW_TEXT, {
			acceptNode: (n) => (n.textContent && n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
		});
		while (walker.nextNode() && hits.length < limit) {
			const t = walker.currentNode as Text;
			const text = t.textContent ?? '';
			const lower = text.toLowerCase();
			let from = 0;
			while (hits.length < limit) {
				const at = lower.indexOf(q, from);
				if (at < 0) break;
				hits.push({
					chapter: spine_idx,
					line: 0,
					context: clip_context(text, at, q.length),
					cfi: build_cfi(scratch, t, at, spine_idx),
					chapter_title: chapter.title,
				});
				from = at + Math.max(q.length, 1);
			}
		}
		scratch.innerHTML = '';
	}
	return hits;
}
