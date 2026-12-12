import { invoke } from '@tauri-apps/api/core';
type Chapter = {
	/// 每章标题
	title: string;
	/// 每章内容，按行分割
	lines: Array<string>;
};

type Record = {
	/// 每章标题
	chapter: number;
	/// 每章内容，按行分割
	line: number;
	/// 阅读进度百分比（0-100，M6 书库展示）
	pct?: number | null;
};

export type Bookmark = {
	id: string; //识别该书签的唯一id
	label: string; //该标签的额外标注信息
	chapter: number; //所属章节（EPUB 下为 spine 索引）
	line: number; //所属行（EPUB 下不使用）
	datetime: string; //创建日期
	content: string; //简短文章内容
	cfi?: string | null; //EPUB 书签的 CFI 定位
};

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

export type CataItem = {
	title: string;
	idx: number;
};

export type EncodingPreview = {
	encoding: string;
	display_name: string;
	preview: string;
	recommended: boolean;
};

export type OpenTxtResult = {
	status: 'ok' | 'need_pick';
	book_id: string;
	encoding: string | null;
	auto_detected: boolean;
	previews: EncodingPreview[];
};

export function encoding_display_name(encoding: string): string {
	switch (encoding) {
		case 'GB18030':
			return 'GB18030（简体中文）';
		case 'Big5':
			return 'Big5（繁体中文）';
		case 'UTF-16LE':
			return 'UTF-16 LE';
		case 'UTF-16BE':
			return 'UTF-16 BE';
		case 'windows-1252':
			return 'Windows-1252';
		default:
			return encoding || 'UTF-8';
	}
}

export type BookFormat = 'txt' | 'epub';

/// 书库记录（后端 NovelInfo 的前端投影，仅含列表展示所需字段）
export type LibraryRecord = {
	book_id: string;
	path: string;
	name: string;
	format: BookFormat;
	path_missing?: boolean;
	progress_pct?: number | null;
	author?: string | null;
	cover_path?: string | null;
	last_read_at?: number | null;
	tags?: string[];
	/** P2-6：跨书书签列表需要完整书签数据（cfg_nov_get_records 返回全量 NovelInfo） */
	bookmarks?: Bookmark[];
	highlights?: Highlight[];
};

export type NovelMeta = {
	book_id: string;
	format: BookFormat;
	progress: Record;
	num_chapters: number;
	cata: CataItem[];
	bookmarks: Bookmark[];
	highlights: Highlight[];
	chapter_line_counts: number[];
};

export type OpenEpubResult = {
	status: 'ok';
	book_id: string;
	title: string;
	spine_count: number;
	toc: EpubTocItem[];
};

export type EpubTocItem = {
	title: string;
	spine_idx: number;
};

export type EpubChapter = {
	title: string;
	html: string;
};

/// P2-2：每书独立排版设置（可选字段与全局默认 merge，None 表示继续跟随全局）
export type StyleOverride = {
	font_size?: number | null;
	font_weight?: number | null;
	line_height?: number | null;
	font_family?: string | null;
	reading_mode?: 'paged' | 'scroll' | null;
	reading_width?: number | null;
	page_margin?: number | null;
	paper?: 'default' | 'classic' | 'sepia' | 'parchment' | 'green' | 'darkgreen' | 'dark' | 'custom' | null;
	paragraph_spacing?: number | null;
	text_indent?: number | null;
	text_align?: 'left' | 'justify' | null;
	custom_bg?: string | null;
	custom_fg?: string | null;
};

export type EpubMeta = {
	book_id: string;
	format: BookFormat;
	title: string;
	spine_count: number;
	toc: EpubTocItem[];
	bookmarks: Bookmark[];
	highlights: Highlight[];
	progress_cfi: string | null;
};

export type SearchHit = {
	chapter: number; //章节索引（EPUB 下为 spine 索引）
	line: number; //章内行号（EPUB 下不使用）
	context: string; //命中上下文（含关键词的截断窗口）
};

export class Novel {
	static async open_txt(filepath: string, encoding?: string | null): Promise<OpenTxtResult> {
		return await invoke<OpenTxtResult>('novel_open_txt', {
			filepath,
			encoding: encoding ?? null,
		});
	}

	static async preview_encodings(filepath: string): Promise<EncodingPreview[]> {
		return await invoke<EncodingPreview[]>('novel_preview_encodings', { filepath });
	}

	static async get_chapter(idx: number) {
		return await invoke<Chapter>('novel_get_chapter', { idx: idx });
	}

	static async get_meta() {
		return await invoke<NovelMeta>('novel_get_meta');
	}

	static async add_bookmark(mark: Bookmark) {
		return await invoke<boolean>('novel_add_bookmark', { mark: mark });
	}

	static async add_highlight(mark: Highlight) {
		return await invoke<void>('novel_add_highlight', { mark });
	}

	static async del_highlight(id: string) {
		return await invoke<void>('novel_del_highlight', { id });
	}

	static async edit_highlight(bookId: string, id: string, label: string): Promise<boolean> {
		return await invoke<boolean>('cfg_nov_edit_highlight', { bookId, id, label });
	}

	static async save_record(record: Record) {
		return await invoke<boolean>('novel_set_progress', { record: record });
	}

	static async open_epub(filepath: string): Promise<OpenEpubResult> {
		return await invoke<OpenEpubResult>('novel_open_epub', { filepath });
	}

	static async epub_get_meta(): Promise<EpubMeta> {
		return await invoke<EpubMeta>('novel_epub_get_meta');
	}

	static async epub_chapter(spine_idx: number): Promise<EpubChapter> {
		return await invoke<EpubChapter>('novel_epub_chapter', { spineIdx: spine_idx });
	}

	static async epub_set_progress(cfi: string, pct?: number | null) {
		return await invoke('novel_epub_set_progress', { cfi, pct: pct ?? null });
	}

	static async search_txt(query: string): Promise<SearchHit[]> {
		return await invoke<SearchHit[]>('novel_search_txt', { query });
	}

	/// 批量导入书籍（M6：多选 TXT / EPUB），返回导入后的完整书库列表
	static async batch_add(paths: string[]): Promise<LibraryRecord[]> {
		return await invoke<LibraryRecord[]>('cfg_nov_add_records', { paths });
	}

	/// 展开导入路径：文件保留；文件夹仅扫描直接子级 TXT / EPUB
	static async expand_import_paths(paths: string[]): Promise<string[]> {
		return await invoke<string[]>('cfg_nov_expand_import_paths', { paths });
	}

	/// 按已确认的书籍文件路径写入书库（不再做文件夹展开）
	static async add_book_files(paths: string[]): Promise<LibraryRecord[]> {
		return await invoke<LibraryRecord[]>('cfg_nov_add_book_files', { paths });
	}

	/// 检查书库记录的文件是否仍然存在，返回带 path_missing 标记的全量列表（M7）
	static async check_missing(): Promise<LibraryRecord[]> {
		return await invoke<LibraryRecord[]>('cfg_nov_check_missing', {});
	}

	/// P2-3：读取封面（data URL）；无封面返回 null
	static async get_cover(bookId: string): Promise<string | null> {
		return await invoke<string | null>('cfg_nov_get_cover', { bookId });
	}

	/// P2-4：覆盖某本书的标签集合
	static async set_tags(bookId: string, tags: string[]): Promise<void> {
		return await invoke('cfg_nov_set_tags', { bookId, tags });
	}

	/// P2-4：书库中所有出现过的标签（去重排序）
	static async all_tags(): Promise<string[]> {
		return await invoke<string[]>('cfg_nov_all_tags');
	}

	/// P2-5：批量移出书库；deleteFiles 为 true 时同时删除本地文件（文案必须明确区分）
	static async remove_records(bookIds: string[], deleteFiles: boolean): Promise<number> {
		return await invoke<number>('cfg_nov_remove_records', { bookIds, deleteFiles });
	}

	/// P2-6：编辑书签备注
	static async edit_bookmark(bookId: string, id: string, label: string): Promise<boolean> {
		return await invoke<boolean>('cfg_nov_edit_bookmark', { bookId, id, label });
	}

	/// 重定位：把记录指向新路径，保留进度与书签（M7）
	static async relocate(bookId: string, newPath: string): Promise<LibraryRecord> {
		return await invoke<LibraryRecord>('cfg_nov_relocate', { bookId, newPath });
	}

	/// 导出配置备份（全量 JSON）（M7）
	static async backup_export(path: string): Promise<void> {
		return await invoke('cfg_backup_export', { path });
	}

	/// 导入配置备份（全量替换，M7）；返回导入的书记录数
	static async backup_import(path: string): Promise<number> {
		return await invoke<number>('cfg_backup_import', { path });
	}

	/// P2-2：读取某本书的独立排版设置（无则为 null）
	static async get_style_override(bookId: string): Promise<StyleOverride | null> {
		return await invoke<StyleOverride | null>('cfg_nov_get_style_override', { bookId });
	}

	/// P2-2：写入 / 清除（传 null）某本书的独立排版设置
	static async set_style_override(bookId: string, over: StyleOverride | null): Promise<void> {
		return await invoke('cfg_nov_set_style_override', { bookId, over: over ?? null });
	}
}
