/** 书籍导入向导（由 BookImportFlow.vue 挂载后可用） */

export type BookImportMode = 'library' | 'open';

export type BookImportRunOptions = {
	mode: BookImportMode;
	/** 拖拽等场景：已有路径则跳过「选择来源」步 */
	initialSelections?: string[];
};

export type BookImportCandidate = {
	path: string;
	name: string;
	format: 'txt' | 'epub';
	in_library: boolean;
};

type Runner = (options: BookImportRunOptions) => Promise<string[] | null>;

let runner: Runner | undefined;

export function register_book_import_runner(fn: Runner) {
	runner = fn;
}

export function unregister_book_import_runner() {
	runner = undefined;
}

/** 解析并确认要导入的书籍文件路径；取消返回 null */
export async function run_book_import(options: BookImportRunOptions): Promise<string[] | null> {
	if (!runner) {
		throw new Error('BookImportFlow 未挂载');
	}
	return runner(options);
}

export function book_display_name(path: string): string {
	const normalized = path.replace(/\\/g, '/');
	const base = normalized.slice(normalized.lastIndexOf('/') + 1);
	const dot = base.lastIndexOf('.');
	return dot > 0 ? base.slice(0, dot) : base;
}

export function book_format(path: string): 'txt' | 'epub' | null {
	const lower = path.toLowerCase();
	if (lower.endsWith('.txt')) return 'txt';
	if (lower.endsWith('.epub')) return 'epub';
	return null;
}

export function is_book_file_path(path: string): boolean {
	return book_format(path) !== null;
}

export function is_folder_selection(path: string): boolean {
	return !is_book_file_path(path);
}
