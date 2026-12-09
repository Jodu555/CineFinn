<template>
	<SocketConnection />
	<NuxtRouteAnnouncer />
	<!-- <NuxtLoadingIndicator :color="false" /> -->
	<NuxtLayout>
		<NuxtPage />
	</NuxtLayout>
</template>

<script lang="ts" setup>
//@ts-ignore
// import * as bootstrap from 'bootstrap';
// import 'bootstrap';
import { useDocumentVisibility } from '@vueuse/core';
import SocketConnection from '~/components/SocketConnection.client.vue';
const authToken = useCookie('auth-token', { watch: true });

const authStore = useAuthStore();
const globalStore = useGlobalStore();

await authStore.authenticate();

await globalStore.loadGlobals();

// have this here to setup the socketUniqeID state
useSocket();

useHead({
	bodyAttrs: {
		'data-bs-theme': 'dark',
	},
});

onMounted(() => {
	if (authStore.loggedIn) {
		umIdentify({
			UUID: authStore.user.UUID,
			username: authStore.user.username,
		});
	}
});

watch(
	() => authStore.user,
	(newValue) => {
		if (newValue !== null && newValue.UUID !== undefined && newValue.UUID !== '' && newValue.username != undefined) {
			umIdentify({
				UUID: newValue.UUID,
				username: newValue.username,
			});
		}
	},
);

//TODO: Is this useless because of the same logic in the useSocket function
// watch(
// 	() => authStore.authToken,
// 	async (newValue) => {
// 		if (newValue && newValue !== '' && newValue != null && newValue.trim() != '') {
// 			socketConnect();
// 			// connectSocket();
// 		} else {
// 			useSocket()?.disconnect();
// 			console.log('No auth token found');
// 		}
// 		// await useIndexStore().loadSeries();
// 	},
// 	{ immediate: true },
// );

const visibility = useDocumentVisibility();

watch(visibility, (newValue) => {
	if (newValue === 'visible') {
		if (useSocket().connected) return;
		socketConnect();
	}
});
</script>

<style lang="scss">
@use 'bootstrap/scss/bootstrap.scss';
</style>
