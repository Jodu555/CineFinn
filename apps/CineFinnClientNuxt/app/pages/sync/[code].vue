<template>
	<div class="container py-4">
		<div v-if="!room && loading" class="d-flex justify-content-center my-5">
			<div class="spinner-border" role="status">
				<span class="visually-hidden">Loading...</span>
			</div>
		</div>

		<template v-else>
			<div v-if="!room" class="alert alert-danger d-flex flex-wrap justify-content-between align-items-center gap-2">
				<span>{{ joinError || 'Room not found!' }}</span>
				<NuxtLink class="btn btn-sm btn-outline-light" to="/sync">Back to rooms</NuxtLink>
			</div>

			<template v-else>
				<div v-if="joinError" class="alert alert-danger d-flex justify-content-between align-items-center" role="alert">
					<span>{{ joinError }}</span>
					<button type="button" class="btn-close" aria-label="Dismiss" @click="joinError = ''"></button>
				</div>

				<div v-if="mounted && !connected" class="alert alert-warning d-flex align-items-center gap-2" role="status">
					<span class="spinner-border spinner-border-sm" aria-hidden="true"></span>
					<span>Connection lost. Reconnecting to the sync server...</span>
				</div>

				<div class="d-flex flex-wrap align-items-start gap-3 mb-4">
					<button type="button" class="btn btn-outline-danger" :disabled="leaving" @click="leaveCurrentRoom">
						<font-awesome-icon icon="fa-solid fa-door-open" class="me-1" />
						Leave Room
					</button>

					<div class="card flex-grow-1">
						<div class="card-body d-flex flex-wrap justify-content-between align-items-center gap-3">
							<div>
								<h1 class="h4 mb-1">Sync Room #{{ room.ID }}</h1>
								<p class="text-secondary mb-0">
									{{ room.members.length }}
									{{ room.members.length === 1 ? 'participant' : 'participants' }}
									<span v-if="joined"> &middot; You are in this room</span>
								</p>
							</div>
							<div class="d-flex align-items-center gap-2">
								<span v-if="mounted" class="badge" :class="connected ? 'text-bg-success' : 'text-bg-warning'">
									{{ connected ? 'Connected' : 'Reconnecting...' }}
								</span>
								<button v-if="joined" type="button" class="btn btn-outline-primary" @click="manageOpen = true">
									Manage
								</button>
							</div>
						</div>
					</div>
				</div>

				<Modal v-model="manageOpen" :title="`Sync Room ${room.ID} Manager`">
					<p class="text-warning small">
						Promoting a viewer transfers ownership to them and demotes everyone else, including you.
					</p>
					<div class="table-responsive">
						<table class="table table-sm align-middle mb-0">
							<thead>
								<tr>
									<th scope="col">User</th>
									<th scope="col">Role</th>
									<th scope="col" class="text-end">Action</th>
								</tr>
							</thead>
							<tbody>
								<tr v-for="member in room.members" :key="member.UUID">
									<td>{{ member.name || 'Unknown user' }}</td>
									<td>
										<span class="badge" :class="member.role === 1 ? 'text-bg-success' : 'text-bg-secondary'">
											{{ member.role === 1 ? 'Owner' : 'Viewer' }}
										</span>
									</td>
									<td class="text-end">
										<button
											v-if="syncStore.isOwner && member.role === 0"
											type="button"
											class="btn btn-sm btn-outline-success"
											:disabled="!connected || joining || syncStore.detailLoading"
											@click="promoteMember(member)"
										>
											Promote
										</button>
									</td>
								</tr>
							</tbody>
						</table>
					</div>
				</Modal>

				<div v-if="joined && syncStore.isOwner" class="card mb-4">
					<div class="card-body">
						<label class="form-label">Select a series</label>
						<AutoComplete
							:data="seriesOptions"
							:options="{ placeholder: 'Search for a series...', clearAfterSelect: true }"
							:select-fn="selectSeriesFromInput"
							:prefetch-fn="prefetchSeriesFromInput"
						/>
					</div>
				</div>

				<template v-if="room.seriesID">
					<div class="d-flex flex-wrap align-items-center gap-2 mb-2">
						<h2 class="h4 mb-0">{{ seriesTitle }}</h2>
						<span v-if="seriesLoading" class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
					</div>

					<fieldset
						v-if="joined && syncStore.isOwner"
						class="border-0 p-0 m-0"
						:disabled="!connected || joining || syncStore.detailLoading || seriesLoading"
					>
						<div v-if="indexStore.detailedMovies.length > 0" class="card mb-3">
							<div class="card-body">
								<h3 class="h6 text-secondary">Movies</h3>
								<div class="d-flex flex-wrap gap-2">
									<button
										v-for="movie in indexStore.detailedMovies"
										:key="movie.UUID"
										type="button"
										class="btn btn-sm"
										:class="currentMovie === movie.movie_IDX ? 'btn-primary' : 'btn-outline-primary'"
										@click="changeMovie(movie.movie_IDX)"
									>
										{{ movie.movie_IDX }}. {{ movie.primaryName }}
									</button>
								</div>
							</div>
						</div>

						<div v-if="indexStore.detailedSeasons.length > 0" class="card mb-3">
							<div class="card-body">
								<h3 class="h6 text-secondary">Seasons</h3>
								<div class="d-flex flex-wrap gap-2">
									<button
										v-for="season in indexStore.detailedSeasons"
										:key="season.UUID"
										type="button"
										class="btn btn-sm"
										:class="currentSeason === season.season_IDX ? 'btn-primary' : 'btn-outline-primary'"
										@click="changeSeason(season.season_IDX)"
									>
										Season {{ season.season_IDX }}
									</button>
								</div>

								<template v-if="currentSeason !== null">
									<h3 class="h6 text-secondary mt-3">Episodes</h3>
									<div v-if="episodesForSeason.length > 0" class="d-flex flex-wrap gap-2">
										<button
											v-for="episode in episodesForSeason"
											:key="episode.UUID"
											type="button"
											class="btn btn-sm"
											:class="currentEpisode === episode.episode_IDX ? 'btn-primary' : 'btn-outline-primary'"
											@click="changeEpisode(episode.episode_IDX)"
										>
											Episode {{ episode.episode_IDX }}
										</button>
									</div>
									<p v-else class="text-secondary small mb-0 mt-2">This season has no episodes.</p>
								</template>
							</div>
						</div>

						<div v-if="indexStore.selectedEntity && indexStore.selectedWatchableEntity">
							<EntityActionsInformation :switch-to="switchTo" :change-language="changeLanguage" />
						</div>
					</fieldset>

					<div v-else-if="joined && room.entityInfos" class="alert alert-secondary">
						The room owner controls the selection and playback. Your player follows them.
					</div>

					<div v-if="showPlayer" class="mt-3">
						<ClientOnly>
							<ExtendedVideo
								ref="playerRef"
								:video-src="videoSrc"
								:switch-to="switchTo"
								:send-video-time-update="sendVideoTimeUpdate"
								:in-sync-room="true"
								:can-play="canPlay"
								:events="playerEvents"
							/>
							<template #fallback>
								<div class="text-center text-secondary my-4">Loading player...</div>
							</template>
						</ClientOnly>
					</div>
					<div v-else class="alert alert-secondary mt-3">
						No video has been selected yet. The owner needs to choose a movie or episode.
					</div>
				</template>

				<div v-else class="alert alert-secondary">
					Waiting for the room owner to select a series.
				</div>
			</template>
		</template>
	</div>
</template>

<script setup lang="ts">
import type { WatchableEntity, DetailedEpisode, DetailedMovie, Langs } from '@cinefinn/types/models/media';
import type {
	SyncRoomDetailDTO,
	SyncRoomMemberDTO,
	SyncVideoActionPayload,
	SyncVideoChangePayload,
	SyncVideoInfoSnapshot,
} from '@cinefinn/types/socket';
import AutoComplete from '~/components/Layout/AutoComplete.vue';
import EntityActionsInformation from '~/components/SID/EntityActionsInformation.vue';
import ExtendedVideo from '~/components/ExtendedVideo.vue';
import Modal from '~/components/Modal.vue';
import { socketConnect } from '~/composables/useSocket';
import { normalizeSyncRoomCode } from '~/stores/sync.store';

definePageMeta({
	middleware: ['sync'],
});

interface SyncPlayerHandle {
	videoData: {
		currentTime: number;
		isPlaying: boolean;
		readyState: number;
	};
	videoLoading: boolean;
	trigger: (action: string, value: number | boolean, time?: number) => void;
}

const route = useRoute();
const authStore = useAuthStore();
const syncStore = useSyncStore();
const indexStore = useIndexStore();
const { $swal } = useNuxtApp();

/*
 * Preload the room detail during SSR so the metadata/member/series shell is
 * present in the server HTML. `useState` carries the exact same value into
 * hydration; joining and the player remain client-only.
 */
const initialCode = normalizeSyncRoomCode(route.params.code);
const initialRoomState = useState<{ room: SyncRoomDetailDTO | null; error: string; }>(
	`sync-room-initial-${initialCode ?? 'invalid'}`,
	() => ({ room: null, error: '' }),
);
if (import.meta.server) {
	if (initialCode == null) {
		initialRoomState.value = { room: null, error: 'Invalid Room ID!' };
	} else if (!initialRoomState.value.room && !initialRoomState.value.error) {
		const loaded = await syncStore.loadRoomInfo(initialCode, { silent: true });
		initialRoomState.value = {
			room: loaded,
			error: loaded ? '' : (syncStore.lastError || 'Room not found!'),
		};
	}
}

const code = computed(() => normalizeSyncRoomCode(route.params.code));
const room = computed<SyncRoomDetailDTO | null>(() => {
	const current = syncStore.currentRoom;
	if (current && current.ID === code.value) return current;
	const fallback = roomFallback.value;
	return fallback && fallback.ID === code.value ? fallback : null;
});

const mounted = ref(false);
const connected = ref(false);
const loading = ref(!initialRoomState.value.room && initialRoomState.value.error === '');
const joining = ref(false);
const leaving = ref(false);
const joinError = ref(initialRoomState.value.error);
const manageOpen = ref(false);
const activeCode = ref<string | null>(null);
const roomFallback = ref<SyncRoomDetailDTO | null>(initialRoomState.value.room);
const selectedSeason = ref<number | null>(null);
const playerRef = ref<SyncPlayerHandle | null>(null);

const joined = computed(() => activeCode.value !== null && activeCode.value === room.value?.ID);
const canPlay = computed(() => joined.value && syncStore.isOwner && connected.value && !joining.value);
const showPlayer = computed(() => !!room.value?.watchableEntityUUID);

const currentMovie = computed(() => room.value?.entityInfos?.movie ?? -1);
const currentEpisode = computed(() => room.value?.entityInfos?.episode ?? -1);
const currentSeason = computed(() => {
	if (selectedSeason.value !== null) return selectedSeason.value;
	const season = room.value?.entityInfos?.season;
	return season != null && season > 0 ? season : null;
});
const episodesForSeason = computed(() => {
	const season = currentSeason.value;
	if (season == null) return [];
	return indexStore.detailedSeasons.find((entry) => entry.season_IDX === season)?.episodes ?? [];
});

const seriesTitle = computed(() => {
	const seriesID = room.value?.seriesID;
	if (!seriesID) return '';
	return indexStore.seriesById.get(seriesID)?.title
		|| indexStore.detailedSerie?.title
		|| 'Unknown series';
});
const seriesLoading = computed(() => {
	const seriesID = room.value?.seriesID;
	if (!seriesID) return false;
	return indexStore.loading && indexStore.detailedSerie?.UUID !== seriesID;
});
const seriesOptions = computed(() => indexStore.series.map((series) => ({
	ID: series.UUID,
	value: series.title,
})));

const videoSrc = computed(() => {
	const uuid = room.value?.watchableEntityUUID;
	if (!uuid) return '';
	return `${useAPIURL()}/video/${uuid}?auth-token=${encodeURIComponent(authStore.authToken)}`;
});

type SyncSocket = ReturnType<typeof useSocket>;
let socket: SyncSocket | null = null;
let joinInFlight = false;
/** Invalidates async player waits and heads-up requests on room changes. */
let workToken = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function cancelPendingWork() {
	workToken++;
}

function errorMessage(err: unknown, fallback: string): string {
	const candidate = err as {
		data?: { message?: string; error?: { message?: string; } };
		message?: string;
	} | null | undefined;
	return candidate?.data?.message
		|| candidate?.data?.error?.message
		|| candidate?.message
		|| fallback;
}

function findWatchableEntity(uuid: string | null | undefined): WatchableEntity | null {
	if (!uuid) return null;
	for (const movie of indexStore.detailedMovies) {
		const found = movie.watchableEntitys.find((entity) => entity.UUID === uuid);
		if (found) return found;
	}
	for (const season of indexStore.detailedSeasons) {
		for (const episode of season.episodes) {
			const found = episode.watchableEntitys.find((entity) => entity.UUID === uuid);
			if (found) return found;
		}
	}
	return null;
}

function findEntityByCoordinates(infos: NonNullable<SyncRoomDetailDTO['entityInfos']>): DetailedMovie | DetailedEpisode | null {
	if (infos.movie > 0) {
		return indexStore.detailedMovies.find((movie) => movie.movie_IDX === infos.movie) ?? null;
	}
	if (infos.season > 0 && infos.episode > 0) {
		return indexStore.detailedSeasons
			.find((season) => season.season_IDX === infos.season)
			?.episodes.find((episode) => episode.episode_IDX === infos.episode) ?? null;
	}
	return null;
}

async function ensureSeriesLoaded(seriesID: string) {
	if (!seriesID) return;
	if (indexStore.detailedSerie?.UUID === seriesID) return;
	await indexStore.loadDetailedSeasonInfo(seriesID);
}

/**
 * Map the room's target `watchableEntityUUID` (preferred) or legacy
 * coordinates onto the index/player selection. The player's src itself always
 * comes from the room UUID, never from `route.query.id`.
 */
async function applyRoomSelection(current: SyncRoomDetailDTO | null) {
	if (!current || !current.seriesID) {
		indexStore.setSelectedWatchableEntityUUID(null);
		return;
	}

	await ensureSeriesLoaded(current.seriesID);
	const infos = current.entityInfos;
	const watchable = findWatchableEntity(current.watchableEntityUUID);

	if (watchable) {
		indexStore.setSelectedWatchableEntityUUID(watchable.watchable_UUID, watchable.lang);
		indexStore.setSelectedWatchableEntity(watchable);
	} else if (infos) {
		const entity = findEntityByCoordinates(infos);
		if (entity) {
			indexStore.setSelectedWatchableEntityUUID(entity.UUID, infos.lang);
		} else {
			indexStore.setSelectedWatchableEntityUUID(null);
		}
	} else {
		indexStore.setSelectedWatchableEntityUUID(null);
	}

	if (infos && infos.season > 0) {
		selectedSeason.value = infos.season;
	} else {
		selectedSeason.value = null;
	}
}

async function waitForPlayerReady(token: number, timeoutMs = 60_000): Promise<boolean> {
	const started = Date.now();
	while (Date.now() - started < timeoutMs) {
		if (!mounted.value || token !== workToken) return false;
		const player = playerRef.value;
		if (player && player.videoLoading === false && (player.videoData?.readyState ?? 0) >= 1) {
			return true;
		}
		await sleep(50);
	}
	return false;
}

async function runHeadsUp() {
	if (!import.meta.client || syncStore.isOwner) return;
	const current = syncStore.currentRoom;
	if (!current?.watchableEntityUUID) return;

	const token = ++workToken;
	const ready = await waitForPlayerReady(token);
	if (!ready || token !== workToken) return;

	try {
		const snapshot = await $fetch<SyncVideoInfoSnapshot>(
			`${useAPIURL()}/room/${encodeURIComponent(current.ID)}/headsup`,
			{ headers: { 'auth-token': authStore.authToken } },
		);
		if (token !== workToken) return;
		playerRef.value?.trigger('sync-playback', snapshot.isPlaying, snapshot.currentTime);
	} catch (err) {
		if (token !== workToken) return;
		$swal.fire({
			toast: true,
			position: 'top-end',
			showConfirmButton: false,
			timer: 4000,
			icon: 'info',
			title: errorMessage(err, 'Could not synchronize with the room owner'),
			timerProgressBar: true,
		});
	}
}

async function joinOnServer(nextCode: string, reconnect: boolean): Promise<boolean> {
	if (!reconnect && activeCode.value === nextCode) return true;
	if (joinInFlight || !socket?.connected || !authStore.loggedIn) return false;
	joinInFlight = true;
	joining.value = true;

	try {
		let ok = await syncStore.joinRoom(nextCode, {
			navigate: false,
			force: reconnect,
		});

		// During a reconnect the old connection's leave may still be in
		// flight. One short retry is enough to let it finish; a persistent
		// duplicate means another tab/socket owns this account's membership.
		if (!ok && syncStore.lastError === 'You are already in this room!') {
			await sleep(500);
			if (!socket?.connected) return false;
			ok = await syncStore.joinRoom(nextCode, { navigate: false, force: true });
		}

		if (!ok) {
			if (reconnect && socket?.connected) {
				const message = syncStore.lastError || 'Could not rejoin the room';
				syncStore.$reset();
				activeCode.value = null;
				roomFallback.value = null;
				joinError.value = '';
				$swal.fire({
					toast: true,
					position: 'top-end',
					showConfirmButton: false,
					timer: 5000,
					icon: 'error',
					title: message,
					timerProgressBar: true,
				});
				await useRouter().push('/sync');
			} else {
				joinError.value = syncStore.lastError || 'Could not join room';
			}
			return false;
		}

		activeCode.value = nextCode;
		roomFallback.value = syncStore.currentRoom;
		joinError.value = '';
		await applyRoomSelection(syncStore.currentRoom);
		void runHeadsUp();
		return true;
	} finally {
		joinInFlight = false;
		joining.value = false;
		loading.value = false;
	}
}

async function enterRoom(nextCode: string) {
	cancelPendingWork();
	loading.value = true;
	joinError.value = '';

	if (activeCode.value && activeCode.value !== nextCode) {
		await syncStore.leaveRoom({ navigate: false, reloadList: false });
		activeCode.value = null;
	} else if (syncStore.currentRoomID !== '-1' && syncStore.currentRoomID !== nextCode) {
		await syncStore.leaveRoom({ navigate: false, reloadList: false });
	}

	const detail = await syncStore.loadRoomInfo(nextCode);
	roomFallback.value = detail;
	loading.value = false;

	if (!detail) {
		joinError.value = syncStore.lastError || 'Room not found!';
		return;
	}

	if (!socket?.connected) {
		socketConnect();
		return;
	}

	await joinOnServer(nextCode, false);
}

const onSocketConnect = async () => {
	connected.value = true;
	const nextCode = code.value;
	if (!nextCode) return;

	if (activeCode.value) {
		await joinOnServer(activeCode.value, true);
	} else {
		await joinOnServer(nextCode, false);
	}
};

const onSocketDisconnect = () => {
	connected.value = false;
	cancelPendingWork();
};

async function leaveCurrentRoom() {
	leaving.value = true;
	cancelPendingWork();
	try {
		await syncStore.leaveRoom({ navigate: true, reloadList: true });
		activeCode.value = null;
		roomFallback.value = null;
	} finally {
		leaving.value = false;
	}
}

function promoteMember(member: SyncRoomMemberDTO) {
	void syncStore.promote(member.UUID).then((ok) => {
		if (!ok) return;
		$swal.fire({
			toast: true,
			position: 'top-end',
			showConfirmButton: false,
			timer: 3000,
			icon: 'success',
			title: `You Promoted ${member.name}`,
			timerProgressBar: true,
		});
	});
}

async function selectSeriesFromInput(seriesID: string) {
	if (!syncStore.isOwner || !connected.value || joining.value) return;
	cancelPendingWork();
	const ok = await syncStore.selectSeries(seriesID);
	if (!ok) return;
	selectedSeason.value = null;
	indexStore.setSelectedWatchableEntityUUID(null);
	await indexStore.loadDetailedSeasonInfo(seriesID);
}

async function prefetchSeriesFromInput(seriesID: string) {
	if (!seriesID) return;
	try {
		await indexStore.prefetchSeries(seriesID);
	} catch {
		// Prefetch is opportunistic.
	}
}

function languageFor(entity: DetailedMovie | DetailedEpisode): Langs {
	const preferred = room.value?.entityInfos?.lang ?? indexStore.selectedWatchableEntity?.lang;
	if (preferred && entity.watchableEntitys.some((watchable) => watchable.lang === preferred)) {
		return preferred;
	}
	return entity.watchableEntitys[0]?.lang ?? 'GerDub';
}

async function applyOwnerChange(payload: SyncVideoChangePayload, autoplay = false) {
	if (!syncStore.isOwner || !connected.value || joining.value) return false;

	const wasPlaying = autoplay || playerRef.value?.videoData?.isPlaying === true;
	cancelPendingWork();
	const ok = await syncStore.changeVideo(payload);
	if (!ok) return false;
	await applyRoomSelection(syncStore.currentRoom);

	if (wasPlaying && syncStore.currentRoom?.watchableEntityUUID) {
		await nextTick();
		const token = ++workToken;
		if (await waitForPlayerReady(token)) {
			playerRef.value?.trigger('sync-playback', true, 0);
		}
	}
	return true;
}

async function clearSelection() {
	const lang = room.value?.entityInfos?.lang ?? indexStore.selectedWatchableEntity?.lang ?? 'GerDub';
	selectedSeason.value = null;
	await applyOwnerChange({
		season: -1,
		episode: -1,
		movie: -1,
		langchange: false,
		lang,
	});
}

async function changeMovie(movieIDX: number, autoplay = false) {
	if (!syncStore.isOwner || !connected.value) return;
	if (currentMovie.value === movieIDX && currentSeason.value === null) {
		await clearSelection();
		return;
	}
	const movie = indexStore.detailedMovies.find((entry) => entry.movie_IDX === movieIDX);
	if (!movie) return;
	selectedSeason.value = null;
	await applyOwnerChange({
		season: -1,
		episode: -1,
		movie: movieIDX,
		langchange: false,
		lang: languageFor(movie),
	}, autoplay);
}

async function changeSeason(seasonIDX: number) {
	if (!syncStore.isOwner || !connected.value) return;
	if (currentSeason.value === seasonIDX && room.value?.entityInfos?.season === seasonIDX) {
		await clearSelection();
		return;
	}

	const season = indexStore.detailedSeasons.find((entry) => entry.season_IDX === seasonIDX);
	const firstEpisode = season?.episodes[0];
	if (!firstEpisode) return;

	// Legacy behavior: selecting a season selects its first episode.
	selectedSeason.value = seasonIDX;
	await changeEpisode(firstEpisode.episode_IDX, false, seasonIDX);
}

async function changeEpisode(episodeIDX: number, autoplay = false, seasonIDX = currentSeason.value) {
	if (!syncStore.isOwner || !connected.value || seasonIDX == null) return;
	const episode = indexStore.detailedSeasons
		.find((season) => season.season_IDX === seasonIDX)
		?.episodes.find((entry) => entry.episode_IDX === episodeIDX);
	if (!episode) return;
	await applyOwnerChange({
		season: seasonIDX,
		episode: episodeIDX,
		movie: -1,
		langchange: false,
		lang: languageFor(episode),
	}, autoplay);
}

async function changeLanguage(lang: string) {
	const infos = room.value?.entityInfos;
	if (!syncStore.isOwner || !connected.value || !infos) return;
	if (infos.lang === lang) return;
	await applyOwnerChange({
		...infos,
		langchange: true,
		lang: lang as Langs,
	});
}

async function switchTo(velocity: number, autoplay = false) {
	if (!syncStore.isOwner || !connected.value) return;
	const infos = room.value?.entityInfos;
	if (!infos) return;

	if (infos.movie !== -1) {
		const movies = indexStore.detailedMovies;
		const currentIndex = movies.findIndex((movie) => movie.movie_IDX === infos.movie);
		const nextIndex = currentIndex + velocity;
		if (currentIndex === -1 || nextIndex < 0 || nextIndex >= movies.length) return;
		await changeMovie(movies[nextIndex]!.movie_IDX, autoplay);
		return;
	}

	if (infos.season !== -1 && infos.episode !== -1) {
		const episodes = indexStore.detailedSeasons.flatMap((season) =>
			season.episodes.map((episode) => ({
				season: season.season_IDX,
				episode: episode.episode_IDX,
			})),
		);
		const currentIndex = episodes.findIndex(
			(entry) => entry.season === infos.season && entry.episode === infos.episode,
		);
		const nextIndex = currentIndex + velocity;
		if (currentIndex === -1 || nextIndex < 0 || nextIndex >= episodes.length) return;
		const next = episodes[nextIndex]!;
		selectedSeason.value = next.season;
		await changeEpisode(next.episode, autoplay, next.season);
	}
}

const deepPlayback = (state: boolean, time: number) => {
	if (!syncStore.isOwner || !connected.value) return;
	if (typeof state !== 'boolean' || !Number.isFinite(time)) return;
	socket?.emit('sync-video-action', {
		action: 'sync-playback',
		value: state,
		time: Math.max(0, time),
	});
};

const deepSkip = (time: number) => {
	if (!syncStore.isOwner || !connected.value) return;
	if (!Number.isFinite(time)) return;
	socket?.emit('sync-video-action', {
		action: 'sync-skip',
		value: Math.max(0, time),
	});
};

const deepSkipTimeline = (time: number) => {
	if (!syncStore.isOwner || !connected.value) return;
	if (!Number.isFinite(time)) return;
	socket?.emit('sync-video-action', {
		action: 'sync-skipTimeline',
		value: Math.max(0, time),
	});
};

const playerEvents = {
	playback: deepPlayback,
	skip: deepSkip,
	skipTimeline: deepSkipTimeline,
};

const sendVideoTimeUpdate = (time: number) => {
	if (!Number.isFinite(time) || time < 0) return;
	const watchableUUID = syncStore.currentRoom?.watchableEntityUUID
		|| indexStore.selectedWatchableEntity?.UUID;
	if (!watchableUUID) return;

	if (socket?.connected) {
		socket.emit('updateTime', { watchableUUID, time });
		return;
	}

	void $fetch(
		`${useAPIURL()}/watch/updateTime/${encodeURIComponent(watchableUUID)}/${Math.round(time)}`,
		{
			method: 'POST',
			headers: { 'auth-token': authStore.authToken },
		},
	).catch(() => {});
};

const onHeadsUpRequest = (ack: (snapshot: SyncVideoInfoSnapshot) => void) => {
	let responded = false;
	const respond = (snapshot: SyncVideoInfoSnapshot) => {
		if (responded) return;
		responded = true;
		ack(snapshot);
	};

	const data = playerRef.value?.videoData;
	const hasTime = data != null && Number.isFinite(data.currentTime);
	respond({
		currentTime: hasTime ? Math.max(0, data!.currentTime) : 0,
		isPlaying: data?.isPlaying === true,
	});
};

const onSelectSeries = (payload: { ID: string; }) => {
	if (!payload?.ID) return;
	cancelPendingWork();
	syncStore.applySeriesSelection(payload.ID);
	selectedSeason.value = null;
	indexStore.setSelectedWatchableEntityUUID(null);
	void indexStore.loadDetailedSeasonInfo(payload.ID);
};

const onVideoChange = (payload: SyncVideoChangePayload) => {
	if (payload == null) return;
	cancelPendingWork();
	syncStore.applyVideoChange(payload);
	if (selectedSeason.value == null && room.value?.entityInfos?.season && room.value.entityInfos.season > 0) {
		selectedSeason.value = room.value.entityInfos.season;
	}
	void applyRoomSelection(syncStore.currentRoom);
};

const onVideoAction = (payload: SyncVideoActionPayload) => {
	if (!payload || !playerRef.value || syncStore.isOwner) return;

	if (payload.action === 'sync-playback') {
		if (typeof payload.value !== 'boolean') return;
		const time = typeof payload.time === 'number' && Number.isFinite(payload.time) ? payload.time : 0;
		playerRef.value.trigger(payload.action, payload.value, time);
		return;
	}

	if (payload.action === 'sync-skip' || payload.action === 'sync-skipTimeline') {
		const target = typeof payload.value === 'number' ? payload.value : payload.time;
		if (typeof target !== 'number' || !Number.isFinite(target)) return;
		playerRef.value.trigger(payload.action, target, 0);
	}
};

const selectionSignature = computed(() => {
	const current = room.value;
	if (!current) return '';
	const infos = current.entityInfos;
	return [
		current.ID,
		current.seriesID,
		current.watchableEntityUUID ?? '',
		infos?.season ?? '',
		infos?.episode ?? '',
		infos?.movie ?? '',
		infos?.lang ?? '',
	].join('|');
});

watch(
	() => selectionSignature.value,
	async () => {
		if (!mounted.value) return;
		if (room.value?.entityInfos?.season && room.value.entityInfos.season > 0) {
			selectedSeason.value = room.value.entityInfos.season;
		}
		await applyRoomSelection(room.value);
	},
);

watch(
	() => route.params.code,
	async (value, previousValue) => {
		if (!mounted.value) return;
		const next = normalizeSyncRoomCode(value);
		const previous = normalizeSyncRoomCode(previousValue);
		if (!next) return; // leaving this page: onBeforeUnmount handles the leave
		if (next === previous) return;
		await enterRoom(next);
	},
);

onMounted(async () => {
	mounted.value = true;
	socket = useSocket();
	connected.value = socket.connected;

	socket.on('connect', onSocketConnect);
	socket.on('disconnect', onSocketDisconnect);
	socket.on('sync-selectSeries', onSelectSeries);
	socket.on('sync-video-change', onVideoChange);
	socket.on('sync-video-action', onVideoAction);
	socket.on('sync-video-info', onHeadsUpRequest);

	const nextCode = code.value;
	if (!nextCode) {
		loading.value = false;
		joinError.value = 'Invalid Room ID!';
		return;
	}

	if (!socket.connected) socketConnect();
	await enterRoom(nextCode);
});

onBeforeUnmount(() => {
	mounted.value = false;
	cancelPendingWork();

	socket?.off('connect', onSocketConnect);
	socket?.off('disconnect', onSocketDisconnect);
	socket?.off('sync-selectSeries', onSelectSeries);
	socket?.off('sync-video-change', onVideoChange);
	socket?.off('sync-video-action', onVideoAction);
	socket?.off('sync-video-info', onHeadsUpRequest);
	socket = null;

	if (!leaving.value && activeCode.value && syncStore.currentRoomID === activeCode.value) {
		void syncStore.leaveRoom({ navigate: false, reloadList: false });
	}
	activeCode.value = null;
});
</script>
