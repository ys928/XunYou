import { getCurrentScope, onScopeDispose } from 'vue';

// P1-4：快捷键统一注册表
// - 所有快捷键在此集中注册，由唯一的 document keydown 监听分发，
//   不因组件挂载顺序失效（后注册的同 id 定义覆盖先注册的）
// - 输入框 / 文本域 / 对话框内不劫持
// - 修饰键精确匹配：Ctrl+F 不会误触 Shift+Ctrl+F
// - 设置页可展示只读键位表（DEFAULT_HOTKEY_TABLE）与冲突提示（detect_hotkey_conflicts）

export type HotkeyCombo = {
	/** 键名：'f' / 'ArrowLeft' / ' '（空格）/ ',' / 'F11' / 'Escape' */
	key: string;
	ctrl?: boolean;
	shift?: boolean;
	alt?: boolean;
};

export type HotkeyDef = {
	/** 唯一 id；重复注册覆盖旧定义 */
	id: string;
	/** 设置页展示用键位（如 'Ctrl+F'）；次级组合键可省略（不进键位表） */
	keys?: string;
	/** 设置页展示用说明；次级组合键可省略 */
	label?: string;
	combo: HotkeyCombo;
	handler: (e: KeyboardEvent) => void;
	/** 输入保护与修饰键匹配之外的额外触发条件 */
	when?: () => boolean;
	/** 目标是按钮等可激活元素时跳过（Space 会同时触发聚焦按钮的 click） */
	skipInteractive?: boolean;
};

function normalize_key(key: string): string {
	return key === ' ' ? 'space' : key.toLowerCase();
}

function combo_signature(combo: HotkeyCombo): string {
	const parts = [
		combo.ctrl ? 'ctrl' : '',
		combo.shift ? 'shift' : '',
		combo.alt ? 'alt' : '',
		normalize_key(combo.key),
	];
	return parts.filter(Boolean).join('+');
}

export function isTypingTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return !!target.closest('input, textarea, .el-dialog, .el-message-box, [contenteditable="true"]');
}

function isInteractiveTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return !!target.closest('button, a, [role="button"], input, textarea, select');
}

// 模块级注册表与唯一监听（App 生命周期内常驻）
const registry = new Map<string, HotkeyDef>();
let installed = false;

// P2-10：用户自定义键位覆盖（id → combo），localStorage 持久化；
// 分发与展示统一走 effective_combo，未覆盖的键位使用默认定义
const OVERRIDE_KEY = 'xunyou.hotkeys.v1';
const overrides = new Map<string, HotkeyCombo>();

function is_valid_combo(c: unknown): c is HotkeyCombo {
	if (!c || typeof c !== 'object') return false;
	const o = c as Record<string, unknown>;
	return typeof o.key === 'string' && o.key.length > 0;
}

function load_overrides() {
	try {
		const raw = localStorage.getItem(OVERRIDE_KEY);
		if (!raw) return;
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		for (const [id, combo] of Object.entries(parsed)) {
			if (is_valid_combo(combo)) overrides.set(id, combo);
		}
	} catch {
		// ignore
	}
}
load_overrides();

function persist_overrides() {
	try {
		localStorage.setItem(OVERRIDE_KEY, JSON.stringify(Object.fromEntries(overrides)));
	} catch {
		// ignore
	}
}

function effective_combo(def: HotkeyDef): HotkeyCombo {
	return overrides.get(def.id) ?? def.combo;
}

/** P2-10：设置页展示用 —— 键位组合 → 可读文本（'Ctrl+F' / 'Space' / '←'） */
export function format_combo(c: HotkeyCombo): string {
	const KEY_LABELS: Record<string, string> = {
		' ': 'Space',
		Escape: 'Esc',
		ArrowLeft: '←',
		ArrowRight: '→',
		ArrowUp: '↑',
		ArrowDown: '↓',
		Enter: 'Enter',
		Tab: 'Tab',
	};
	const parts: string[] = [];
	if (c.ctrl) parts.push('Ctrl');
	if (c.shift) parts.push('Shift');
	if (c.alt) parts.push('Alt');
	const key = KEY_LABELS[c.key] ?? (c.key.length === 1 ? c.key.toUpperCase() : c.key);
	parts.push(key);
	return parts.join('+');
}

/** P2-10：读取某条快捷键的当前生效定义（默认或用户覆盖） */
export function get_hotkey_override(id: string): HotkeyCombo | null {
	return overrides.get(id) ?? null;
}

/** P2-10：写入 / 清除（传 null）某条快捷键的自定义键位 */
export function set_hotkey_override(id: string, combo: HotkeyCombo | null) {
	if (combo === null) {
		overrides.delete(id);
	} else if (is_valid_combo(combo)) {
		overrides.set(id, combo);
	} else {
		return;
	}
	persist_overrides();
}

/** P2-10：设置页展示用 —— 列出注册表中全部快捷键（含覆盖状态与生效组合） */
export function list_hotkeys(): Array<{
	id: string;
	keys?: string;
	label?: string;
	combo: HotkeyCombo;
	overridden: boolean;
}> {
	return [...registry.values()].map((def) => ({
		id: def.id,
		keys: def.keys,
		label: def.label,
		combo: effective_combo(def),
		overridden: overrides.has(def.id),
	}));
}

function install() {
	if (installed) return;
	installed = true;
	document.addEventListener(
		'keydown',
		(e: KeyboardEvent) => {
			if (e.defaultPrevented) return;
			if (isTypingTarget(e.target)) return;
			// Mac 修饰键不在本应用快捷键表内（Windows 桌面应用），带 meta 直接忽略
			if (e.metaKey) return;
			const sig = combo_signature({
				key: e.key,
				ctrl: e.ctrlKey,
				shift: e.shiftKey,
				alt: e.altKey,
			});
			for (const def of registry.values()) {
				// P2-10：使用生效组合（含用户覆盖），键位自定义即时分发
				if (combo_signature(effective_combo(def)) !== sig) continue;
				if (def.when && !def.when()) continue;
				if (def.skipInteractive && isInteractiveTarget(e.target)) continue;
				e.preventDefault();
				def.handler(e);
				// 同一按键只分发给第一个匹配的定义，避免重复触发
				return;
			}
		},
		{ capture: true },
	);
}

export function useHotkeys() {
	install();

	function register(def: HotkeyDef): () => void {
		registry.set(def.id, def);
		const unregister = () => {
			if (registry.get(def.id) === def) registry.delete(def.id);
		};
		// 在组件 setup 内注册时随作用域自动注销（阅读器按格式/模式切换挂载）
		if (getCurrentScope()) {
			onScopeDispose(unregister);
		}
		return unregister;
	}

	return { register };
}

/** 取消某个已注册定义（供非 setup 场景手动管理） */
export function unregister_hotkey(id: string) {
	registry.delete(id);
}

/** 设置页展示用：默认键位表（只读） */
export const DEFAULT_HOTKEY_TABLE: Array<{ keys: string; label: string }> = [
	{ keys: '← / →', label: '翻页（上一页 / 下一页）' },
	{ keys: '↑ / ↓', label: '上下滚动' },
	{ keys: 'Space', label: '下一页' },
	{ keys: 'Ctrl+O', label: '打开 / 导入书籍' },
	{ keys: 'Ctrl+X', label: '关闭当前书籍' },
	{ keys: 'Ctrl+F', label: '正文搜索' },
	{ keys: 'Ctrl+B', label: '在当前位置添加书签' },
	{ keys: 'Ctrl+J', label: '目录面板' },
	{ keys: 'Ctrl+,', label: '阅读设置' },
	{ keys: 'F11', label: '全屏切换' },
	{ keys: 'Esc', label: '关闭抽屉 / 退出专注' },
];

/** 设置页展示用：检测注册表中同一键位的重复定义（按生效组合，含用户覆盖，冲突提示） */
export function detect_hotkey_conflicts(): Array<{ keys: string; ids: string[] }> {
	const by_sig = new Map<string, string[]>();
	for (const def of registry.values()) {
		const sig = combo_signature(effective_combo(def));
		const ids = by_sig.get(sig) ?? [];
		ids.push(def.id);
		by_sig.set(sig, ids);
	}
	const conflicts: Array<{ keys: string; ids: string[] }> = [];
	for (const [sig, ids] of by_sig) {
		if (ids.length > 1) {
			conflicts.push({ keys: sig, ids });
		}
	}
	return conflicts;
}
