import { invoke } from "@tauri-apps/api/core";
type Chapter = {
    /// 每章标题
    title: string,
    /// 每章内容，按行分割
    lines: Array<string>,
}

type Record = {
    /// 每章标题
    chapter: number,
    /// 每章内容，按行分割
    line: number,
}

export type Bookmark = {
    id: string, //识别该书签的唯一id
    label: string, //该标签的额外标注信息
    chapter: number, //所属章节（EPUB 下为 spine 索引）
    line: number, //所属行（EPUB 下不使用）
    datetime: string, //创建日期
    content: string, //简短文章内容
    cfi?: string | null, //EPUB 书签的 CFI 定位
}

export type CataItem = {
    title: string,
    idx: number
}

export type EncodingPreview = {
    encoding: string,
    display_name: string,
    preview: string,
    recommended: boolean,
}

export type OpenTxtResult = {
    status: "ok" | "need_pick",
    book_id: string,
    encoding: string | null,
    auto_detected: boolean,
    previews: EncodingPreview[],
}

export function encoding_display_name(encoding: string): string {
    switch (encoding) {
        case "GB18030": return "GB18030（简体中文）";
        case "Big5": return "Big5（繁体中文）";
        case "UTF-16LE": return "UTF-16 LE";
        case "UTF-16BE": return "UTF-16 BE";
        case "windows-1252": return "Windows-1252";
        default: return encoding || "UTF-8";
    }
}

export type BookFormat = 'txt' | 'epub';

export type NovelMeta = {
    book_id: string,
    format: BookFormat,
    progress: Record,
    num_chapters: number,
    cata: CataItem[],
    bookmarks: Bookmark[],
    chapter_line_counts: number[],
}

export type OpenEpubResult = {
    status: "ok",
    book_id: string,
    title: string,
    spine_count: number,
    toc: EpubTocItem[],
}

export type EpubTocItem = {
    title: string,
    spine_idx: number,
}

export type EpubChapter = {
    title: string,
    html: string,
}

export type EpubMeta = {
    book_id: string,
    format: BookFormat,
    title: string,
    spine_count: number,
    toc: EpubTocItem[],
    bookmarks: Bookmark[],
    progress_cfi: string | null,
}

export class Novel {
    static async open_txt(filepath: string, encoding?: string | null): Promise<OpenTxtResult> {
        return await invoke<OpenTxtResult>("novel_open_txt", {
            filepath,
            encoding: encoding ?? null,
        });
    }

    static async preview_encodings(filepath: string): Promise<EncodingPreview[]> {
        return await invoke<EncodingPreview[]>("novel_preview_encodings", { filepath });
    }

    static async get_chapter(idx: number) {
        return await invoke<Chapter>("novel_get_chapter", { idx: idx });
    }

    static async get_meta() {
        return await invoke<NovelMeta>("novel_get_meta");
    }

    static async add_bookmark(mark: Bookmark) {
        return await invoke<boolean>("novel_add_bookmark", { mark: mark });
    }

    static async save_record(record: Record) {
        return await invoke<boolean>("novel_set_progress", { record: record });
    }

    static async open_epub(filepath: string): Promise<OpenEpubResult> {
        return await invoke<OpenEpubResult>("novel_open_epub", { filepath });
    }

    static async epub_get_meta(): Promise<EpubMeta> {
        return await invoke<EpubMeta>("novel_epub_get_meta");
    }

    static async epub_chapter(spine_idx: number): Promise<EpubChapter> {
        return await invoke<EpubChapter>("novel_epub_chapter", { spineIdx: spine_idx });
    }

    static async epub_set_progress(cfi: string) {
        return await invoke("novel_epub_set_progress", { cfi });
    }
}
