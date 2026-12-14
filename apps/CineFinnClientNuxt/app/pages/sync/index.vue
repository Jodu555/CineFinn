<template>
	<div class="container py-4">
		<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
			<div>
				<h1 class="h2 mb-1">Sync Rooms</h1>
				<p class="text-secondary mb-0">Watch together with friends and keep playback in sync.</p>
			</div>
			<span v-if="mounted" class="badge" :class="connected ? 'text-bg-success' : 'text-bg-warning'">
				{{ connected ? 'Connected' : 'Reconnecting...' }}
			</span>
		</div>

		<div v-if="syncStore.lastError" class="alert alert-danger d-flex justify-content-between align-items-center" role="alert">
			<span>{{ syncStore.lastError }}</span>
			<button type="button" class="btn-close" aria-label="Dismiss" @click="syncStore.lastError = ''"></button>
		</div>

		<div v-if="syncStore.listLoading" class="d-flex justify-content-center my-4">
			<div class="spinner-border" role="status">
				<span class="visually-hidden">Loading...</span>
			</div>
		</div>

		<div v-if="currentRoom" class="card mb-4 border-success">
			<div class="card-body d-flex flex-wrap justify-content-between align-items-center gap-3">
				<div>
					<h2 class="h5 mb-1">You are in room #{{ currentRoom.ID }}</h2>
					<p class="text-secondary mb-0">
						{{ currentRoom.members.length }}
						{{ currentRoom.members.length === 1 ? 'participant' : 'participants' }}
					</p>
				</div>
				<div class="d-flex gap-2">
					<NuxtLink class="btn btn-success" :to="`/sync/${currentRoom.ID}`">Return to room</NuxtLink>
					<button type="button" class="btn btn-outline-danger" @click="leaveCurrentRoom">Leave room</button>
				</div>
			</div>
		</div>

		<div v-if="!currentRoom" v-auto-animate class="row row-cols-1 row-cols-md-2 g-4 mb-4">
			<div class="col">
				<div class="card h-100">
					<div class="card-body">
						<form @submit.prevent="joinRoom">
							<h2 class="card-title h4">Join a Room</h2>
							<div class="mb-3">
								<label class="form-label" for="roomid">Room ID</label>
								<input
									id="roomid"
									v-model="roomInputID"
									type="text"
									inputmode="numeric"
									pattern="[0-9]*"
									class="form-control"
									placeholder="Room ID"
									aria-describedby="roomid-help"
								/>
								<div id="roomid-help" class="form-text">The numeric ID of the room you want to join.</div>
								<div v-if="joinError" class="text-danger small mt-1">{{ joinError }}</div>
							</div>
							<div class="d-grid">
								<button type="submit" class="btn btn-success" :disabled="syncStore.detailLoading || syncStore.listLoading">
									Join
								</button>
							</div>
						</form>
					</div>
				</div>
			</div>
			<div class="col">
				<div class="card h-100">
					<div class="card-body d-flex flex-column">
						<h2 class="card-title h4">Open Your Own</h2>
						<p class="card-text text-secondary">Open your own room to watch with friends.</p>
						<div class="mt-auto d-grid gap-2">
							<button
								type="button"
								class="btn btn-success"
								:disabled="syncStore.pendingCode !== '' || syncStore.listLoading"
								@click="createRoom"
							>
								<span v-if="syncStore.pendingCode" class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>
								{{ syncStore.pendingCode ? `Opening #${syncStore.pendingCode}...` : 'Open' }}
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>

		<h2 class="h4 mt-4 mb-3">Open Rooms</h2>
		<p v-if="!syncStore.listLoading && syncStore.roomList.length === 0" class="text-secondary">
			No rooms are open right now. Create one to get started.
		</p>
		<div v-auto-animate class="row row-cols-1 row-cols-sm-2 row-cols-md-3 row-cols-xxl-4 g-4">
			<div v-for="room in syncStore.roomList" :key="room.ID" class="col">
				<RoomCard :room="room" />
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import RoomCard from '~/components/Sync/RoomCard.vue';
import { normalizeSyncRoomCode } from '~/stores/sync.store';

const syncStore = useSyncStore();

if (import.meta.server || syncStore.roomList.length === 0) {
	await syncStore.loadRooms();
}

const currentRoom = computed(() => syncStore.currentRoom);

const roomInputID = ref('');
const joinError = ref('');
const mounted = ref(false);
const connected = ref(false);

let socket: ReturnType<typeof useSocket> | null = null;

const onConnect = () => {
	connected.value = true;
};
const onDisconnect = () => {
	connected.value = false;
};

async function joinRoom() {
	const normalized = normalizeSyncRoomCode(roomInputID.value);
	if (normalized == null) {
		joinError.value = 'Invalid Room ID!';
		return;
	}

	joinError.value = '';
	const joined = await syncStore.joinRoom(normalized);
	if (!joined) {
		joinError.value = syncStore.lastError || 'Could not join room';
	}
}

async function createRoom() {
	await syncStore.createRoom();
}

async function leaveCurrentRoom() {
	await syncStore.leaveRoom({ navigate: false });
}

onMounted(() => {
	mounted.value = true;
	socket = useSocket();
	connected.value = socket.connected;
	socket.on('connect', onConnect);
	socket.on('disconnect', onDisconnect);
});

onBeforeUnmount(() => {
	socket?.off('connect', onConnect);
	socket?.off('disconnect', onDisconnect);
	socket = null;
});
</script>
