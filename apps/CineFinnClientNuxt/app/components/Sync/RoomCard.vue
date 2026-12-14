<template>
	<div class="card h-100 text-start">
		<div class="card-body d-flex flex-column">
			<div class="d-flex justify-content-between align-items-start gap-2 mb-2">
				<h3 class="card-title h5 mb-0">{{ seriesTitle }}</h3>
				<span class="badge text-bg-primary">#{{ room.ID }}</span>
			</div>
			<p class="card-text text-secondary small mb-2">
				Opened {{ ago || 'recently' }} with {{ room.members.length }}
				{{ room.members.length === 1 ? 'user' : 'users' }}
			</p>
			<p class="card-text small text-truncate mb-3" :title="memberNames">
				<font-awesome-icon icon="fa-solid fa-users" class="me-1" />
				{{ memberNames }}
			</p>
			<div class="mt-auto d-grid">
				<button type="button" class="btn btn-outline-success" :disabled="syncStore.detailLoading" @click="join">
					Join
				</button>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { SyncRoomListItemDTO } from '@cinefinn/types/socket';

const props = defineProps<{
	room: SyncRoomListItemDTO;
}>();

const indexStore = useIndexStore();
const syncStore = useSyncStore();

const ago = ref('');
let timer: ReturnType<typeof setInterval> | null = null;

const seriesTitle = computed(() => {
	if (!props.room.seriesID) return 'No series selected';
	return indexStore.seriesById.get(props.room.seriesID)?.title || 'Unknown series';
});

const memberNames = computed(() => {
	const names = props.room.members.map((member) => member.name).filter(Boolean);
	return names.length > 0 ? names.join(', ') : 'No members';
});

function timeAgo(timestamp: Date, locale = 'en') {
	const diff = (Date.now() - timestamp.getTime()) / 1000;
	const minutes = Math.floor(diff / 60);
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);
	const months = Math.floor(days / 30);
	const years = Math.floor(months / 12);
	const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

	if (years > 0) return rtf.format(-years, 'year');
	if (months > 0) return rtf.format(-months, 'month');
	if (days > 0) return rtf.format(-days, 'day');
	if (hours > 0) return rtf.format(-hours, 'hour');
	if (minutes > 0) return rtf.format(-minutes, 'minute');
	return rtf.format(-Math.round(diff), 'second');
}

function updateAgo() {
	ago.value = timeAgo(new Date(props.room.created_at));
}

async function join() {
	await syncStore.joinRoom(props.room.ID);
}

onMounted(() => {
	updateAgo();
	timer = setInterval(updateAgo, 5000);
});

onBeforeUnmount(() => {
	if (timer) clearInterval(timer);
	timer = null;
});
</script>
