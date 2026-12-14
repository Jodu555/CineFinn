<template>
	<div v-if="!betaEnabled" class="container text-center mt-5">
		<h1 class="text-danger-emphasis">Work in Progress...</h1>
		<p class="text-secondary">Sync rooms are currently in beta. Enable beta features in your settings to use them.</p>
	</div>
	<NuxtPage v-else />
</template>

<script setup lang="ts">
import type { SyncMessage } from '@cinefinn/types/socket';

definePageMeta({
	middleware: ['sync'],
});

const authStore = useAuthStore();
const syncStore = useSyncStore();

const betaEnabled = computed(() => authStore.user?.settings?.enableBetaFeatures?.value === true);

let socket: ReturnType<typeof useSocket> | null = null;
let authFailureHandled = false;

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

const refreshRooms = async () => {
	refreshTimer = null;
	if (authStore.loggedIn === false) return;
	await syncStore.loadRooms();
};

const onRoomsUpdate = () => {
	if (refreshTimer) clearTimeout(refreshTimer);
	refreshTimer = setTimeout(() => {
		void refreshRooms();
	}, 200);
};

const onSyncMessage = ({ type, message }: SyncMessage) => {
	const { $swal } = useNuxtApp();
	$swal.fire({
		toast: true,
		position: 'top-end',
		showConfirmButton: false,
		timer: 3000,
		icon: type,
		title: message,
		timerProgressBar: true,
	});
};

const isAuthConnectError = (error: Error) => {
	const message = typeof error?.message === 'string' ? error.message : '';
	return /unauthorized|auth-token|uniqueid/i.test(message);
};

/**
 * A rejected Socket.IO handshake is not recoverable by retrying. Clear the
 * stale session and return to login instead of leaving the sync UI in an
 * endless "Reconnecting..." loop.
 */
const onConnectError = (error: Error) => {
	if (!isAuthConnectError(error) || authFailureHandled) return;
	authFailureHandled = true;

	const { $swal } = useNuxtApp();
	$swal.fire({
		toast: true,
		position: 'top-end',
		showConfirmButton: false,
		timer: 4000,
		icon: 'info',
		title: 'Your session expired. Please log in again.',
		timerProgressBar: true,
	});

	syncStore.$reset();
	try {
		socket?.disconnect();
	} catch {
		// The socket may already be disconnected.
	}
	useAuthCookie().value = '';
	authStore.$reset();
	useIndexStore().$reset();
	void useRouter().replace('/login');
};

onMounted(() => {
	socket = useSocket();
	socket.on('sync-update-rooms', onRoomsUpdate);
	socket.on('sync-message', onSyncMessage);
	socket.on('connect_error', onConnectError);
});

onBeforeUnmount(() => {
	socket?.off('sync-update-rooms', onRoomsUpdate);
	socket?.off('sync-message', onSyncMessage);
	socket?.off('connect_error', onConnectError);
	if (refreshTimer) {
		clearTimeout(refreshTimer);
		refreshTimer = null;
	}
	socket = null;
});
</script>
