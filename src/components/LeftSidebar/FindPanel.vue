<script setup lang="ts">
import { Ref, onMounted, ref } from 'vue';
import { useNovelStore } from '../../store/novel';
import { Novel } from '../../api/novel';
import { ContentHit, search_epub } from '../../reader/search';
import { ElMessage, ElScrollbar, ElInput, ElButton, ElIcon } from 'element-plus';
import { Search } from '@element-plus/icons-vue';

const novel_store = useNovelStore();
const query = ref('');
const show_loading = ref(false);
const searched = ref(false);
const results = ref([]) as Ref<Array<ContentHit>>;
const input_el = ref();

onMounted(() => {
	// 面板随 Ctrl+F 打开，直接聚焦输入框
	input_el.value?.focus();
});

async function run_search() {
	const q = query.value.trim();
	if (!novel_store.isopen) {
		ElMessage.info('请先打开小说');
		return;
	}
	if (!q) return;
	show_loading.value = true;
	try {
		if (novel_store.format === 'epub') {
			results.value = await search_epub(q, novel_store.spine_count);
		} else {
			const hits = await Novel.search_txt(q);
			results.value = hits.map((h) => ({ ...h, chapter_title: chapter_title_of(h.chapter) }));
		}
	} catch (e) {
		results.value = [];
		ElMessage.error(String(e));
	} finally {
		searched.value = true;
		show_loading.value = false;
	}
}

function chapter_title_of(idx: number): string {
	const item = novel_store.cata.find((c) => c.idx === idx);
	return item?.title || `第 ${idx + 1} 章`;
}

async function jump(hit: ContentHit) {
	if (novel_store.format === 'epub') {
		if (!hit.cfi) return;
		// 恢复序号触发阅读器按 CFI 恢复（同章内跳转同样生效）
		novel_store.set_epub_restore(hit.cfi);
		novel_store.epub_cfi = hit.cfi;
		await novel_store.set_show_chapter(hit.chapter);
	} else {
		await novel_store.call_jump_fun(hit.chapter, hit.line);
	}
}

// 命中上下文按关键词分词展示（高亮）
function context_parts(hit: ContentHit): Array<{ text: string; hit: boolean }> {
	const q = query.value.trim();
	if (!q) return [{ text: hit.context, hit: false }];
	const parts: Array<{ text: string; hit: boolean }> = [];
	const lower_ctx = hit.context.toLowerCase();
	const lower_q = q.toLowerCase();
	let from = 0;
	while (from < hit.context.length) {
		const at = lower_ctx.indexOf(lower_q, from);
		if (at < 0) {
			parts.push({ text: hit.context.slice(from), hit: false });
			break;
		}
		if (at > from) parts.push({ text: hit.context.slice(from, at), hit: false });
		parts.push({ text: hit.context.slice(at, at + q.length), hit: true });
		from = at + q.length;
	}
	return parts;
}
</script>

<template>
	<div class="FindPanel panel-shell">
		<div class="panel-title">正文搜索</div>
		<div class="panel-search">
			<el-input
				ref="input_el"
				v-model="query"
				class="panel-search-input panel-search-field"
				placeholder="Ctrl+F 搜索正文"
				clearable
				@keydown.enter="run_search"
			/>
			<el-button class="go-btn" :loading="show_loading" @click="run_search">
				<el-icon><Search /></el-icon>
			</el-button>
		</div>
		<div class="panel-list find_list" v-loading="show_loading">
			<el-scrollbar>
				<div
					v-for="(item, index) in results"
					:key="index"
					class="panel-item hit"
					@click="jump(item)"
					:title="chapter_title_of(item.chapter)"
				>
					<div class="hit-title">{{ chapter_title_of(item.chapter) }}</div>
					<div class="hit-context">
						<template v-for="(p, i) in context_parts(item)" :key="i">
							<mark v-if="p.hit">{{ p.text }}</mark>
							<template v-else>{{ p.text }}</template>
						</template>
					</div>
				</div>
				<div v-if="!show_loading && results.length === 0" class="panel-empty">
					<template v-if="!novel_store.isopen">打开小说后可搜索正文</template>
					<template v-else-if="searched">没有找到「{{ query.trim() }}」</template>
					<template v-else>输入关键词回车搜索全书正文</template>
				</div>
			</el-scrollbar>
		</div>
	</div>
</template>

<style scoped lang="scss">
.FindPanel {
	.panel-search {
		display: flex;
		align-items: stretch;
		gap: 8px;

		.panel-search-field {
			flex: 1;
			min-width: 0;
		}

		.go-btn {
			flex-shrink: 0;
			min-width: 38px;
			height: auto;
			min-height: 36px;
			padding: 0 12px;
			margin: 0;
		}
	}

	.hit {
		display: flex;
		flex-direction: column;
		gap: 4px;
		cursor: pointer;

		.hit-title {
			font-size: 11px;
			color: var(--text-color1);
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.hit-context {
			font-size: 12px;
			color: var(--text-color);
			line-height: 1.5;
			word-break: break-all;
			display: -webkit-box;
			-webkit-line-clamp: 2;
			-webkit-box-orient: vertical;
			overflow: hidden;

			mark {
				background: var(--accent-soft, rgba(255, 208, 75, 0.35));
				color: inherit;
				padding: 0 1px;
				border-radius: 2px;
			}
		}
	}
}
</style>
