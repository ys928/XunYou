import * as dialog from '@tauri-apps/plugin-dialog';
import { Novel, LibraryRecord } from '../api/novel';
import { run_book_import, type BookImportMode } from './bookImportFlow';

export type BatchImportOutcome = {
	all: LibraryRecord[];
	added: number;
};

/** 统一「导入」：选择来源 → 多本时确认 → 写入书库 */
export async function import_to_library(mode: BookImportMode = 'library'): Promise<BatchImportOutcome | null> {
	const files = await run_book_import({ mode });
	if (!files || files.length === 0) return null;

	const before_list = await Novel.check_missing();
	const before = before_list.length;
	const all = await Novel.add_book_files(files);
	return {
		all,
		added: Math.max(0, all.length - before),
	};
}

export function import_result_message(added: number): string {
	if (added === 0) return '所选书籍均已在书库中';
	if (added === 1) return '已导入 1 本书籍';
	return `已导入 ${added} 本书籍`;
}

/** 打开书籍：走同一套导入向导，返回要打开的第一本路径（已按路径排序） */
export async function resolve_books_for_open(initialSelections?: string[]): Promise<string[] | null> {
	return run_book_import({
		mode: 'open',
		initialSelections,
	});
}

export async function warn_no_books() {
	await dialog.message('未找到 TXT / EPUB 文件', { title: '打开失败', kind: 'warning' });
}
