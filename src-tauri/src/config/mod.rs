use app::AppInfo;
use log4rs::append::console::ConsoleAppender;
use log4rs::config::Appender;
use log4rs::config::Logger;
use log4rs::config::Root;
use log4rs::encode::pattern::PatternEncoder;
use novel::NovelInfo;
use serde::Deserialize;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use style::StyleInfo;

pub mod app;
pub mod backup;
pub mod migrate;
pub mod novel;
pub mod style;

#[derive(Clone, Serialize, Deserialize, Default, Debug)]
pub struct AppConfigInfo {
    pub appinfo: AppInfo,       //软件界面相关的配置信息
    pub record: Vec<NovelInfo>, //最近打开过的小说
    pub styleinfo: StyleInfo,   //相关的设置项
    /// 配置结构版本，见 docs/phase-a-development-plan.md
    #[serde(default)]
    pub schema_version: u32,
}

/// 全局配置锁：所有「读配置 → 修改 → 写回」的操作必须通过 with_config 在持锁下完成，
/// 避免并发命令（如翻页保存进度与添加书签同时到达）互相覆盖导致数据丢失。
static CFG_LOCK: Mutex<()> = Mutex::new(());

/// 进程内配置缓存：启动时读盘一次，之后所有读写都走缓存，
/// 写入时同步更新缓存并落盘，消除高频命令的重复磁盘 IO。
static CFG_CACHE: OnceLock<Mutex<AppConfigInfo>> = OnceLock::new();

/// 是否已有防抖落盘任务在排队
static CFG_FLUSH_PENDING: AtomicBool = AtomicBool::new(false);

/// 高频写入（翻页进度）的落盘防抖延迟
const PROGRESS_FLUSH_DELAY_MS: u64 = 750;

/// 启动时初始化配置缓存（只读盘一次）；必要时执行 schema 迁移并落盘
pub fn init_config_cache() {
    let mut cfg = load_config_from_disk();
    if migrate::apply_migrations(&mut cfg) {
        write_config_to_disk(&cfg);
    }
    let _ = CFG_CACHE.set(Mutex::new(cfg));
}

fn config_cache() -> &'static Mutex<AppConfigInfo> {
    CFG_CACHE.get_or_init(|| Mutex::new(load_config_from_disk()))
}

/// 生成备份文件名用的简单时间戳（Unix 秒）
fn unix_timestamp() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn load_config_from_disk() -> AppConfigInfo {
    let cfg_path = get_config_file_path();
    let cfg = match std::fs::read_to_string(&cfg_path) {
        Ok(s) => s,
        Err(e) => {
            log::warn!("读取配置文件失败：{e}，本次使用默认配置");
            return AppConfigInfo::default();
        }
    };
    match serde_json::from_str::<AppConfigInfo>(&cfg) {
        Ok(cfg) => cfg,
        Err(e) => {
            // 配置损坏时先把原文件留底再返回默认值，
            // 避免之后任何一次 set_config 把空配置写回、用户数据彻底丢失。
            if cfg.trim().is_empty() {
                // 首次运行时配置文件就是空的，属于正常情况
                log::info!("配置文件为空，使用默认配置");
            } else {
                let bak = format!("{}.bak-{}", cfg_path, unix_timestamp());
                match std::fs::rename(&cfg_path, &bak) {
                    Ok(_) => log::warn!("配置文件解析失败：{e}，原文件已备份为 {}", bak),
                    Err(be) => {
                        log::warn!("配置文件解析失败：{e}，且备份失败：{be}");
                    }
                }
            }
            AppConfigInfo::default()
        }
    }
}

/// 获取配置（读进程内缓存，不再每次读盘）
pub fn get_config() -> AppConfigInfo {
    config_cache()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

/// 更新缓存并立即落盘（低频写：主题/样式/书签等）
pub fn set_config(cfg: AppConfigInfo) {
    *config_cache().lock().unwrap_or_else(|e| e.into_inner()) = cfg.clone();
    write_config_to_disk(&cfg);
}

fn write_config_to_disk(cfg: &AppConfigInfo) {
    let cfg_path = get_config_file_path();
    let s = serde_json::to_string(cfg).unwrap();
    let tmp_path = format!("{}.tmp", cfg_path);
    if let Err(e) = std::fs::write(&tmp_path, s) {
        log::error!("写入配置临时文件失败：{e}");
        return;
    }
    // Windows 上 rename 不能直接覆盖已存在文件：
    // 先尝试 rename 原子替换，失败（通常是目标已存在）则删掉旧文件后再 rename。
    if std::fs::rename(&tmp_path, &cfg_path).is_err() {
        let _ = std::fs::remove_file(&cfg_path);
        if let Err(e) = std::fs::rename(&tmp_path, &cfg_path) {
            log::error!("替换配置文件失败：{e}");
            let _ = std::fs::remove_file(&tmp_path);
        }
    }
}

/// 在全局配置锁保护下对配置进行读改写（立即落盘）
pub fn with_config<T>(f: impl FnOnce(&mut AppConfigInfo) -> T) -> T {
    let _guard = CFG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut cfg = get_config();
    let ret = f(&mut cfg);
    set_config(cfg);
    ret
}

/// 在全局配置锁保护下对配置进行读改写，但只更新内存缓存，
/// 落盘由防抖定时器延迟合并执行（用于高频写，如翻页进度）。
pub fn with_config_deferred<T>(f: impl FnOnce(&mut AppConfigInfo) -> T) -> T {
    let _guard = CFG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let ret = {
        let mut cache = config_cache().lock().unwrap_or_else(|e| e.into_inner());
        let mut cfg = cache.clone();
        let r = f(&mut cfg);
        *cache = cfg;
        r
    };
    schedule_flush();
    ret
}

/// 防抖落盘：并发调用期间只挂一个定时任务，到期后统一写盘
fn schedule_flush() {
    if CFG_FLUSH_PENDING.swap(true, Ordering::SeqCst) {
        return; // 已有待执行的落盘任务，无需再挂
    }
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(PROGRESS_FLUSH_DELAY_MS));
        CFG_FLUSH_PENDING.store(false, Ordering::SeqCst);
        flush_config();
    });
}

/// 立即将缓存中的配置写盘（退出/关窗时调用，防止防抖中的进度丢失）
pub fn flush_config() {
    let _guard = CFG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let cfg = get_config();
    write_config_to_disk(&cfg);
}

/// 获取配置文件路径，不存在则创建空配置文件
fn get_config_file_path() -> String {
    let s = dirs::config_dir().unwrap();
    let p = s.as_path().join("xunyou");
    if !p.exists() {
        std::fs::create_dir_all(&p).unwrap();
    }
    let cfg_path = p.join("config.json");
    if !cfg_path.exists() {
        std::fs::write(&cfg_path, "").unwrap();
    }
    cfg_path.to_string_lossy().to_string()
}

/// config the log
pub fn init_log() {
    let con = ConsoleAppender::builder()
        .encoder(Box::new(PatternEncoder::new(
            "{d(%H:%M:%S)} {h([{l}])} {M}:{L} => {m}{n}",
        )))
        .build();

    let config = log4rs::Config::builder()
        .appender(Appender::builder().build("stdout", Box::new(con)))
        // Windows 上 tao 事件循环状态机不同步时会刷 WARN，属于上游已知误报，
        // 开发时 HMR / 窗口重新获得焦点就会触发，不影响功能。
        .logger(Logger::builder().build(
            "tao::platform_impl::platform::event_loop::runner",
            log::LevelFilter::Error,
        ))
        .build(
            Root::builder()
                .appender("stdout")
                .build(log::LevelFilter::Debug),
        )
        .unwrap();

    let _ = log4rs::init_config(config).unwrap();
}
