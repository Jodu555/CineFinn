<template>
	<div class="container">
		<br />

		<div class="d-flex justify-content-between">
			<button v-if="authStore.user.role >= 2" class="btn btn-outline-primary mb-5" @click="todoStore.addEmptyItem()">Add Item</button>

			<button class="btn btn-outline-warning mb-5" @click="todoStore.minimal = !todoStore.minimal">Minimal View</button>

			<button v-if="authStore.user.role >= 2" class="btn btn-outline-danger mb-5" @click="todoStore.rescrapeAllItems()">Rescrape All Items</button>
		</div>

		<div v-if="todoStore.loading" class="d-flex justify-content-center">
			<div class="spinner-border" role="status">
				<span class="visually-hidden">Loading...</span>
			</div>
		</div>

		<ul ref="todoList" class="list-group">
			<TodoItem
				v-for="element in todoStore.list"
				:key="element.ID"
				:element="element"
				:minimal="todoStore.minimal"
				:list-length="todoStore.list.length"
				:permitted-accounts="todoStore.permittedAccounts"
				:drag="todoStore.drag"
			/>
		</ul>
	</div>
</template>

<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';
import Sortable from 'sortablejs';

definePageMeta({
	middleware: ['auth'],
});

useSeoMeta({
	title: 'Cinema | Todo',
});

const authStore = useAuthStore();
const todoStore = useTodoStore();

await Promise.all([
	callOnce('loadTodoList', () => todoStore.loadTodoList(), { mode: 'navigation' }),
	callOnce('loadPermittedAccounts', () => todoStore.loadPermittedAccounts(), { mode: 'navigation' }),
]);

const todoList = useTemplateRef('todoList');
const disableDrag = useMediaQuery('(max-width: 579px)');
let sortable: Sortable | undefined;

onMounted(() => {
	if (!todoList.value) return;

	sortable = new Sortable(todoList.value, {
		animation: 200,
		disabled: disableDrag.value,
		ghostClass: 'ghost',
		onStart() {
			todoStore.drag = true;
		},
		onEnd({ from, item, oldIndex, newIndex }) {
			todoStore.drag = false;
			if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;

			// Undo Sortable's DOM move so Vue can reorder the keyed rows from the store.
			item.remove();
			from.insertBefore(item, from.children[oldIndex] ?? null);
			void todoStore.moveItem(oldIndex, newIndex);
		},
	});
});

watch(disableDrag, (disabled) => sortable?.option('disabled', disabled));
onBeforeUnmount(() => {
	sortable?.destroy();
	todoStore.drag = false;
});
</script>
