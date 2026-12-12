<script setup lang="ts">
import { useSelectionActionMenu } from '../../composables/useSelectionActionMenu';

const props = defineProps<{
	getRoot: () => HTMLElement | null;
}>();

const emit = defineEmits<{
	bookmark: [];
	highlight: [];
}>();

const { menuRef, visible, hide, menuStyle } = useSelectionActionMenu(() => props.getRoot());

function onBookmark() {
	hide();
	emit('bookmark');
}

function onHighlight() {
	hide();
	emit('highlight');
}

defineExpose({ hide });
</script>

<template>
	<div
		v-show="visible"
		ref="menuRef"
		class="ctx-menu selection-action-menu"
		:style="menuStyle()"
		@mousedown.prevent
	>
		<div class="item" @click="onBookmark">添加书签</div>
		<div class="item" @click="onHighlight">添加高亮</div>
	</div>
</template>

<style scoped>
.selection-action-menu {
	z-index: 1100;
}
</style>