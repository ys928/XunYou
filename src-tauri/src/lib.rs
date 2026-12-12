// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/

mod book;
mod config;
mod epub;
mod novel;
mod txt_encoding;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    config::init_log();
    config::init_config_cache();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            config::app::cfg_get_app_theme,
            config::app::cfg_set_app_theme,
            config::app::cfg_set_novel_folder,
            config::app::cfg_get_novel_folder,
            config::novel::cfg_nov_del_record,
            config::novel::cfg_nov_remove_records,
            config::novel::cfg_nov_edit_bookmark,
            config::novel::cfg_nov_del_bookmark,
            config::novel::cfg_nov_edit_highlight,
            config::novel::cfg_nov_del_highlight,
            config::novel::cfg_nov_get_records,
            config::novel::cfg_nov_add_records,
            config::novel::cfg_nov_expand_import_paths,
            config::novel::cfg_nov_add_book_files,
            config::novel::cfg_nov_check_missing,
            config::novel::cfg_nov_relocate,
            config::novel::cfg_nov_get_cover,
            config::novel::cfg_nov_set_tags,
            config::novel::cfg_nov_all_tags,
            config::backup::cfg_backup_export,
            config::backup::cfg_backup_import,
            config::style::cfg_app_get_style,
            config::style::cfg_app_set_style,
            config::style::cfg_nov_get_style_override,
            config::style::cfg_nov_set_style_override,
            novel::novel_open_txt,
            novel::novel_preview_encodings,
            novel::novel_get_chapter,
            novel::novel_get_meta,
            novel::novel_get_progress,
            novel::novel_get_num_chapters,
            novel::novel_get_chapter_line_counts,
            novel::novel_get_cata,
            novel::novel_get_bookmark,
            novel::novel_add_bookmark,
            novel::novel_del_bookmark,
            novel::novel_add_highlight,
            novel::novel_del_highlight,
            novel::novel_set_progress,
            novel::novel_search_txt,
            epub::novel_open_epub,
            epub::novel_epub_chapter,
            epub::novel_epub_get_meta,
            epub::novel_epub_set_progress,
            epub::novel_close_book,
        ])
        // EPUB 内部资源（图片等）通过自定义协议回源，仅限当前打开书籍
        .register_uri_scheme_protocol("epub", |_ctx, request| epub::handle_epub_resource(request))
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_app, event| {
            // 退出前把防抖中未落盘的配置（如阅读进度）强制写盘
            if let tauri::RunEvent::Exit = event {
                config::flush_config();
            }
        });
}
