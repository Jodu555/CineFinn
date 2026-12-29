<template>
	<div>
		<pre v-if="useDeveloperMode()">
		{{ indexStore.selectedWatchableEntity }}
		</pre
		>
		<div v-if="authStore.loggedIn">
			<EntityActionsInformation v-if="showVideo" class="container" :switch-to="switchTo" :change-language="changeLanguage" />
			<div v-auto-animate v-if="showLatestWatchButton" class="text-center mb-2">
				<button @click="skipToLatestTime" class="btn btn-outline-info">Jump to Latest watch position!</button>
			</div>
		</div>
		<ClientOnly>
			<div v-if="showVideo">
				<div v-if="useDeveloperMode()" class="d-flex justify-content-center mt-2 mb-4">
					<div class="form-check form-switch">
						<input class="form-check-input" type="checkbox" role="switch" id="videoDebug" v-model="videoDebug" />
						<label class="form-check-label" for="videoDebug">Video Debug</label>
					</div>
				</div>
				<ExtendedVideo
					v-if="authStore.loggedIn"
					:videoSrc="videoSrc"
					:switch-to="switchTo"
					:can-play="true"
					:events="{}"
					:send-video-time-update="sendVideoTimeUpdate"
				/>
				<div v-else class="text-center">
					<h2 class="text-danger">You need to be logged in to watch this video</h2>
					<NuxtLink type="button" to="/login" class="mt-3 mb-4 btn btn-outline-primary btn-lg">Login</NuxtLink>
				</div>
			</div>
		</ClientOnly>
		<div v-if="series" class="container-fluid text-white min-vh-100 py-4">
			<!-- Content Information -->
			<div class="container">
				<div class="row g-4">
					<!-- Main Content Info -->
					<div class="col-xl-9">
						<!-- Series Info -->
						<SeriesInfo :series="series" :coverURL="coverURL" />
						<!-- Episodes/Movies Section -->
						<p class="small mb-0 text-muted" v-if="authStore.loggedIn && authStore.user?.settings?.developerMode?.value">
							{{ { activeTab, hasSeasons, hasMovies, viewMode, seasonLayout } }}
						</p>
						<div v-if="(hasSeasons || hasMovies) && !isDisabled" class="mb-4">
							<div class="d-flex justify-content-center">
								<ul class="nav nav-tabs mb-4" role="tablist" :style="{ 'border-bottom': width < 346 ? 'none' : '' }">
									<li v-if="hasSeasons" class="nav-item" role="presentation">
										<button :class="['nav-link', { active: activeTab === 'seasons' }]" @click="activeTab = 'seasons'" type="button" role="tab">
											<font-awesome-icon :icon="['fas', 'tv']" class="me-2 px-1" />
											Seasons ({{ series.seasons?.length }})
										</button>
									</li>
									<li v-if="hasMovies" class="nav-item" role="presentation" :class="{ 'mt-3': width < 346 }">
										<button :class="['nav-link', { active: activeTab === 'movies' }]" @click="activeTab = 'movies'" type="button" role="tab">
											<font-awesome-icon :icon="['fas', 'film']" class="me-2 px-1" />
											Movies ({{ series.movies?.length }})
										</button>
									</li>
								</ul>
							</div>

							<div class="tab-content">
								<!-- Seasons Tab -->
								<div v-if="activeTab === 'seasons' && hasSeasons" class="tab-pane fade show active">
									<!-- Season Tab Options (Change View, Season Pick, Mark watched / unwatched) -->
									<div class="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-4">
										<!-- Change View Mode / Mark Season Dropdown -->
										<div class="d-flex align-items-center gap-2 w-100 justify-content-center justify-content-sm-end">
											<!-- Mark Season Dropdown -->
											<div class="dropdown flex-shrink-0 me-2" v-if="authStore.loggedIn">
												<button
													class="btn btn-outline-secondary dropdown-toggle bg-transparent"
													type="button"
													data-bs-toggle="dropdown"
													aria-expanded="false"
												>
													<font-awesome-icon :icon="['fas', 'check']" class="me-2" />
													Mark Season
												</button>
												<ul class="dropdown-menu dropdown-menu-end">
													<li>
														<button class="dropdown-item d-flex align-items-center" type="button" @click="handleMarkSeasonWatched(true)">
															<font-awesome-icon :icon="['fas', 'check']" class="me-2 text-success" />
															Mark as Watched
														</button>
													</li>
													<li>
														<button class="dropdown-item d-flex align-items-center" type="button" @click="handleMarkSeasonWatched(false)">
															<font-awesome-icon :icon="['fas', 'xmark']" class="me-2 text-secondary" />
															Mark as Unwatched
														</button>
													</li>
												</ul>
											</div>

											<!-- Change View Mode-->
											<div class="btn-group" role="group">
												<button
													type="button"
													:class="['btn', viewMode === 'list' ? 'btn-primary' : 'btn-outline-secondary']"
													@click="viewMode = 'list'"
													title="List View"
												>
													<font-awesome-icon :icon="['fas', 'list']" />
												</button>
												<button
													type="button"
													:class="['btn', viewMode === 'compact' ? 'btn-primary' : 'btn-outline-secondary']"
													@click="viewMode = 'compact'"
													title="Compact View"
												>
													<font-awesome-icon :icon="['fas', 'grip']" />
												</button>
											</div>
										</div>
									</div>

									<SeasonPicker
										v-model="selectedSeason"
										:seasons="series.seasons ?? []"
										:missing-seasons="missingSeasons"
										:layout="seasonLayout"
										@prefetch-season="prefetchSeason"
									/>

									<div v-if="indexStore.overviewError && !indexStore.detailedSerie" class="alert alert-danger" role="alert">
										<div class="fw-semibold">Could not load the watch page.</div>
										<div class="small">{{ indexStore.overviewError }}</div>
									</div>

									<div v-if="useDeveloperMode()" class="text-muted small mb-0">
										<p>
											{{
												{
													seasonUUID: currentDetailedSeasonData?.UUID,
													seasonIdx: currentDetailedSeasonData?.season_IDX,
													episodeCount: currentDetailedSeasonData?.episodes.length,
													created_at: new Date(+(currentDetailedSeasonData?.created_at || 0)).toLocaleString('de'),
													updated_at: new Date(+(currentDetailedSeasonData?.updated_at || 0)).toLocaleString('de'),
												}
											}}
										</p>
									</div>

									<!-- Season loading skeleton -->
									<div v-if="isCurrentSeasonLoading" class="placeholder-glow" aria-live="polite" aria-busy="true">
										<div v-if="viewMode === 'list'" class="d-flex flex-column gap-2">
											<div v-for="n in 6" :key="`season-skeleton-${n}`" class="card border-secondary border-opacity-25">
												<div class="card-body d-flex align-items-center gap-3 py-3">
													<span class="placeholder rounded-circle flex-shrink-0" style="width: 2.75rem; height: 2.75rem"></span>
													<div class="flex-grow-1">
														<span class="placeholder col-4 mb-2"></span>
														<span class="placeholder col-7"></span>
													</div>
													<span class="placeholder col-1"></span>
												</div>
											</div>
										</div>
										<div v-else class="row row-cols-4 row-cols-sm-6 row-cols-md-8 row-cols-lg-10 row-cols-xl-12 g-2">
											<div v-for="n in 24" :key="`season-skeleton-compact-${n}`" class="col">
												<div class="card border-secondary border-opacity-25" style="height: 4.5rem">
													<div class="card-body p-2 d-flex align-items-center justify-content-center">
														<span class="placeholder col-5"></span>
													</div>
												</div>
											</div>
										</div>
										<p class="small text-muted text-center mt-3 mb-0">
											<font-awesome-icon :icon="['fas', 'spinner']" spin class="me-2" />
											Loading season {{ selectedSeasonIndex }}…
										</p>
									</div>

									<!-- Season loading error -->
									<div
										v-else-if="currentSeasonError"
										class="alert alert-danger d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-3"
										role="alert"
									>
										<div>
											<div class="fw-semibold">Could not load this season.</div>
											<div class="small text-danger-emphasis">Check your connection and try again.</div>
										</div>
										<button type="button" class="btn btn-outline-danger btn-sm" @click="retryCurrentSeason">
											<font-awesome-icon :icon="['fas', 'arrow-rotate-left']" class="me-2" />
											Retry
										</button>
									</div>

									<!-- List View -->
									<div v-else-if="viewMode === 'list'" class="d-flex flex-column gap-2">
										<EpisodeListViewCard
											v-for="episode in currentDetailedSeasonData?.episodes"
											:key="episode.UUID"
											:episode="episode"
											:isEpisodeWatched="isEpisodeWatched"
											:getEpisodeProgress="getEpisodeProgress"
											:isCurrentEpisode="isCurrentEpisode"
											:handleEpisodeClick="handleEpisodeClick"
											:additionalList="additionalList"
										/>
										<EpisodeListViewCard
											v-if="Array.isArray(additionalList) && additionalList.length > 0"
											v-for="additionalItem in additionalList.filter(
												(x) =>
													x.parsed.season === currentDetailedSeasonData?.season_IDX &&
													!currentDetailedSeasonData?.episodes.some((e) => e.episode_IDX == x.parsed.episode),
											)"
											:key="additionalItem.file"
											:additional-item="additionalItem"
											:isEpisodeWatched="isEpisodeWatched"
											:getEpisodeProgress="getEpisodeProgress"
											:isCurrentEpisode="isCurrentEpisode"
											:handleEpisodeClick="handleEpisodeClick"
											:additionalList="additionalList"
										/>
									</div>

									<!-- Compact View -->
									<div v-else class="row row-cols-4 row-cols-sm-6 row-cols-md-8 row-cols-lg-10 row-cols-xl-12 g-2">
										<div v-for="episode in currentDetailedSeasonData?.episodes" :key="episode.UUID" class="col">
											<div
												:class="[
													'card cursor-pointer',
													isEpisodeWatched(episode.UUID) && !isCurrentEpisode(episode.UUID) ? 'border-success' : '',
													isEpisodeWatched(episode.UUID) ? 'bg-success bg-opacity-10' : '',
													isCurrentEpisode(episode.UUID) ? 'border-primary border-2' : '',
												]"
												@click="handleEpisodeClick(episode.UUID)"
												style="cursor: pointer; height: 100%; max-height: 100%"
											>
												<div class="card-body p-1 d-flex flex-column align-items-center justify-content-center h-100 mb-2 pb-2">
													<span :class="['h5', isEpisodeWatched(episode.UUID) ? 'text-success' : '']">
														{{ episode.episode_IDX }}
													</span>
													<font-awesome-icon v-if="isEpisodeWatched(episode.UUID)" :icon="['fas', 'check']" class="text-success mt-1" size="xs" />
													<div class="progress w-100 mt-2" style="height: 2px">
														<div
															:class="['progress-bar', isEpisodeWatched(episode.UUID) ? 'bg-success' : 'bg-secondary']"
															:style="{ width: getEpisodeProgress(episode.UUID) + '%' }"
														></div>
													</div>
												</div>
											</div>
										</div>
									</div>
								</div>

								<!-- Movies Tab -->
								<div v-if="activeTab === 'movies' && hasMovies" class="tab-pane fade show active">
									<!-- Mark Movies Dropdown -->
									<div class="d-flex flex-column flex-md-row justify-content-end align-items-start align-items-md-center gap-3 mb-4">
										<div class="dropdown flex-shrink-0" v-if="authStore.loggedIn">
											<button
												class="btn btn-outline-secondary dropdown-toggle bg-transparent"
												type="button"
												data-bs-toggle="dropdown"
												aria-expanded="false"
											>
												<font-awesome-icon :icon="['fas', 'check']" class="me-2" />
												Mark Movies
											</button>
											<ul class="dropdown-menu dropdown-menu-end">
												<li>
													<button class="dropdown-item d-flex align-items-center" type="button" @click="handleMarkMoviesWatched(true)">
														<font-awesome-icon :icon="['fas', 'check']" class="me-2 text-success" />
														Mark (all) as Watched
													</button>
													<button
														class="dropdown-item d-flex align-items-center"
														type="button"
														:disabled="currentMovieUUID == null"
														@click="handleMarkMovieWatched(true, currentMovieUUID!)"
													>
														<font-awesome-icon :icon="['fas', 'check']" class="me-2 text-success" />
														Mark (current) as Watched
													</button>
												</li>
												<li>
													<button class="dropdown-item d-flex align-items-center" type="button" @click="handleMarkMoviesWatched(false)">
														<font-awesome-icon :icon="['fas', 'xmark']" class="me-2 text-secondary" />
														Mark (all) as Unwatched
													</button>
													<button
														class="dropdown-item d-flex align-items-center"
														:disabled="currentMovieUUID == null"
														type="button"
														@click="handleMarkMovieWatched(false, currentMovieUUID!)"
													>
														<font-awesome-icon :icon="['fas', 'xmark']" class="me-2 text-secondary" />
														Mark (current) as Unwatched
													</button>
												</li>
											</ul>
										</div>
									</div>
									<div class="d-flex flex-column gap-3">
										<div
											v-for="movie in indexStore.detailedMovies"
											:key="movie.UUID"
											:class="[
												'card cursor-pointer',
												isMovieWatched(movie.UUID) ? 'border-success bg-success bg-opacity-10' : '',
												isCurrentMovie(movie.UUID) ? 'border-primary border-2' : '',
											]"
											@click="handleMovieClick(movie.UUID)"
											style="cursor: pointer"
										>
											<div class="card-body p-4">
												<div class="d-flex gap-3">
													<div
														:class="[
															'rounded d-flex align-items-center justify-content-center flex-shrink-0',
															isMovieWatched(movie.UUID) ? 'bg-success bg-opacity-25' : 'bg-secondary',
														]"
														style="width: 80px; height: 80px"
													>
														<font-awesome-icon v-if="isMovieWatched(movie.UUID)" :icon="['fas', 'check']" class="text-success" size="2x" />
														<font-awesome-icon v-else :icon="['fas', 'film']" size="2x" />
													</div>
													<div class="flex-grow-1">
														<h3 :class="['h5 mb-2', isMovieWatched(movie.UUID) ? 'text-success' : '']">
															{{ movie.primaryName }}
															<!-- <small v-if="isMovieWatched(movie.UUID)" class="text-success ms-2">
																<font-awesome-icon :icon="['fas', 'check']" />
																Watched
															</small> -->
														</h3>
														<div class="d-flex align-items-center gap-3 mb-2 small text-muted">
															<span>
																<font-awesome-icon :icon="['far', 'clock']" class="me-1" />
																{{ msToReadable(averageWatchableEntitysRuntime(movie.watchableEntitys), { millis: false, seconds: true }) }}
															</span>
															<span>•</span>
															<span>
																<font-awesome-icon :icon="['fa', 'language']" class="me-1" />
																{{ movie.watchableEntitys.map((e) => e.lang).join(', ') }}
															</span>
															<!-- <span>•</span> -->
														</div>
														<!-- <p
															class="text-muted small mb-0"
															style="display: -webkit-box; line-clamp: 2; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden"
														>
															{{ movie.description }}
														</p> -->
														<div v-if="useDeveloperMode()" class="text-muted small mb-0">
															<div class="d-flex gap-2">
																<p class="mb-0">
																	{{ movie.watchableEntitys.map((e) => e.subID).join(', ') }}
																</p>
																<p class="mb-0">
																	{{ movie.watchableEntitys.map((e) => e.UUID).join(', ') }}
																</p>
																<p class="mb-0">
																	{{ movie.UUID }}
																</p>
																<p class="mb-0">x{{ movie.movie_IDX }}</p>
															</div>
														</div>
														<div class="progress mt-3" style="height: 4px">
															<div
																:class="['progress-bar', isMovieWatched(movie.UUID) ? 'bg-success' : 'bg-secondary']"
																:style="{ width: getMovieProgress(movie.UUID) + '%' }"
															></div>
														</div>
													</div>
												</div>
											</div>
										</div>
									</div>
								</div>
							</div>
						</div>
						<!-- TODO: Technically a series is not completely disabled if it has a WE that is on the wrong SubID so in the future we will add a check here -->
						<div class="text-center" v-if="isDisabled">
							<!-- <h2 class="text-danger">It Seems there is currently no video data for this Series</h2> -->
							<h2 class="text-danger">Es sieht so aus als gäbe es aktuell keine Daten für diese Serie</h2>
							<!-- <p class="text-danger mb-0">It either got removed, or is on a node which is currently un reachable, or is currently being transcoded</p> -->
							<p class="text-danger mb-0">
								Die Daten wurden entweder entfernt, sind auf einer gerade nicht erreichbaren node oder werden noch verarbeitet
							</p>
							<!-- <p class="text-danger">Please check back later and if this issue persists please contact the Administrator</p> -->
							<p class="text-danger">Bitte schaue später nochmal vorbei, und falls das Problem besteht wende dich an den Adminnistrator</p>
							<NuxtLink type="button" to="/" class="mt-3 mb-4 btn btn-outline-primary btn-lg">Go Watch something else</NuxtLink>
						</div>
					</div>

					<!-- Related Content Sidebar -->
					<div v-if="authStore.loggedIn" class="col-xl-3">
						<h2 class="h5 mb-3">
							<font-awesome-icon :icon="['fas', 'heart']" class="me-2 text-danger" />
							{{ dynamicRelatedContentPlaylist.length > 0 ? 'From the Playlist' : 'More Like This' }}
						</h2>
						<div class="d-flex flex-column gap-3">
							<NuxtLink
								v-for="(dynPopuContItem, idx) in dynamicPopulatedContent"
								:key="dynPopuContItem.UUID"
								class="card cursor-pointer"
								:class="{
									'border-success': dynPopuContItem.UUID === route.params.SID,
								}"
								:to="`/watch/${dynPopuContItem.UUID}${route.query.playlist ? `?playlist=${route.query.playlist}` : ''}`"
								style="cursor: pointer; text-decoration: none"
								prefetch-on="interaction"
								@mouseover="indexStore.prefetchSeries(dynPopuContItem.UUID)"
							>
								<div class="card-body p-3">
									<div class="d-flex gap-3">
										<img
											:src="decideSeriesImage(dynPopuContItem, randomNumbersSeriesCover.at(idx + 1))"
											:alt="dynPopuContItem.title"
											class="rounded flex-shrink-0"
											style="width: 48px; height: 72px; object-fit: cover"
										/>
										<div class="flex-grow-1 overflow-hidden">
											<h3 class="h6 mb-1 text-truncate">{{ dynPopuContItem.title }}</h3>
											<p class="text-muted small mb-1">
												<font-awesome-icon :icon="['far', 'calendar']" class="me-1" />
												{{ dynPopuContItem.infos.startDate }} • {{ dynPopuContItem.tags[0] }}
											</p>
											<div class="d-flex align-items-center small mt-2">
												<!-- <font-awesome-icon :icon="['fas', 'star']" class="text-warning me-1" />
												<span>{{ 5 }}</span> -->
												<span class="badge bg-secondary me-2" v-for="(tag, idx) in (dynPopuContItem.tags || []).slice(1, 5)" :key="idx">
													{{ idx == 0 ? tag.toLowerCase() : tag }}
												</span>
											</div>
										</div>
										<div class="d-flex align-items-center">
											<font-awesome-icon :icon="['fas', 'chevron-right']" class="text-muted" />
										</div>
									</div>
								</div>
							</NuxtLink>
						</div>
					</div>
				</div>
			</div>
			<!-- Developer Debug Infos -->
			<div v-if="useDeveloperMode()">
				<pre v-if="useDeveloperMode()">
				selectedWatchableEntity: {{ indexStore.selectedWatchableEntity }}
				selectedEntity: {{ indexStore.selectedEntity }}
				</pre
				>
				<pre v-if="useDeveloperMode()">
				activeTab: {{ activeTab }}
				viewMode: {{ viewMode }}
				seasonLayout: {{ seasonLayout }}
				showVideo: {{ showVideo }}
				videoSrc: {{ videoSrc }}
				selectedSeason: {{ selectedSeason }}
				hasSeasons: {{ hasSeasons }}
				hasMovies: {{ hasMovies }}
				currentDetailedSeasonData: {{ currentDetailedSeasonData }}
				series: {{ series }}
				additionalList: {{ additionalList }}
			</pre
				>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import { averageWatchableEntitysRuntime } from '#imports';
import { type DetailedEpisode, type DetailedMovie, type Langs } from '@cinefinn/types';
import { debounce } from '@cinefinn/utilities/index';
import { msToReadable } from '@cinefinn/utilities/time';
import { useWindowSize } from '@vueuse/core';
import { computed, ref, watch, watchEffect } from 'vue';
import ExtendedVideo from '~/components/ExtendedVideo.vue';
import EntityActionsInformation from '~/components/SID/EntityActionsInformation.vue';
import EpisodeListViewCard from '~/components/SID/EpisodeListViewCard.vue';
import SeasonPicker from '~/components/SID/SeasonPicker.vue';
import SeriesInfo from '~/components/SID/SeriesInfo.vue';

import { tryCatch } from '@cinefinn/utilities/tryCatch';
const { decideSeriesImage } = useSeriesImage();

definePageMeta({
	middleware: 'may-auth',
	scrollToTop: true,
});

const route = useRoute();
const authStore = useAuthStore();
const indexStore = useIndexStore();
const playlistStore = usePlaylistStore();

const initialEpisodeUUID = (Array.isArray(route.query.episode) ? route.query.episode[0] : route.query.episode) || null;
const initialMovieUUID = (Array.isArray(route.query.movie) ? route.query.movie[0] : route.query.movie) || null;
const initialSeasonUUID = (Array.isArray(route.query.season) ? route.query.season[0] : route.query.season) || null;

//This reliably works evene when spaming the page transitions
if (authStore.loggedIn) {
	await Promise.all([
		indexStore.loadWatchOverview(route.params.SID as string, {
			episodeUUID: initialEpisodeUUID,
			seasonUUID: initialSeasonUUID,
		}),
		indexStore.loadWatchHistory(route.params.SID as string),
		indexStore.loadSeasonProgress(route.params.SID as string),
	]);
} else {
	await indexStore.loadWatchOverview(route.params.SID as string, {
		episodeUUID: initialEpisodeUUID,
		seasonUUID: initialSeasonUUID,
	});
}

//This has some race conditions i dont know how to fix
// if (authStore.loggedIn) {
// 	await Promise.all([
// 		callOnce('loadSeriesInfo', async () => await indexStore.loadDetailedSeasonInfo(route.params.SID as string), { mode: 'navigation' }),
// 		callOnce('loadWatchHistory', async () => await indexStore.loadWatchHistory(route.params.SID as string), { mode: 'navigation' }),
// 	]);
// } else {
// 	await Promise.all([
// 		callOnce('loadSeriesInfo', async () => await indexStore.loadDetailedSeasonInfo(route.params.SID as string), { mode: 'navigation' }),
// 	]);
// }

const series = computed(() => indexStore.seriesById.get(route.params.SID as string));

if (!series.value) {
	throw createError({ statusCode: 404, statusMessage: 'Series not found', fatal: true });
}

const coverURL = computed(() => {
	return decideSeriesImage(series.value!, randomNumber.value);
});

const { width, height } = useWindowSize();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const debouncedUpdateTime = debounce(
	async (data: { watchableUUID: string; time: number }) => {
		await $fetch(`${useAPIURL()}/watch/updateTime/${data.watchableUUID}/${data.time}`, {
			method: 'POST',
			headers: {
				'auth-token': authStore.authToken,
			},
		});
		await sleep(1000);
		await indexStore.loadWatchHistory(route.params.SID as string);
	},
	2000,
	(data) => data.watchableUUID, // This is the key for debouncing, if this changes then the debounce will be flushed!
);

const MAX_SOCKET_TRY_RECONNECT = 10;
let triedReconnect = 0;

const handleSocketConnect = () => {
	if (triedReconnect > 0) {
		triedReconnect = 0;
		console.log('Socket connected — reset video time update reconnect counter');
	}
};

import { useDocumentVisibility } from '@vueuse/core';

const visibility = useDocumentVisibility();

watch(visibility, (newVisibility) => {
	if (newVisibility !== 'hidden') return;
	const video = document.querySelector('video');
	const entity = indexStore.selectedWatchableEntity;
	if (!video || !entity || video.currentTime === 0) return;

	//If the recorded watchHistory already has the same time we do not send the time again
	if (currentWatchHistorySegment.value && currentWatchHistorySegment.value.watchTime === video.currentTime) return;

	fetch(`${useAPIURL()}/watch/updateTime/${entity.UUID}/${video.currentTime}`, {
		method: 'POST',
		headers: { 'auth-token': authStore.authToken },
		keepalive: true,
	}).catch(() => {});
});

onMounted(() => {
	useSocket().on('connect', handleSocketConnect);
});
onUnmounted(() => {
	useSocket().off('connect', handleSocketConnect);
});

const sendVideoTimeUpdate = async (time: number) => {
	if (time == undefined) return;
	console.log('Sending time update to server', time);

	const data = {
		watchableUUID: indexStore.selectedWatchableEntity?.UUID!,
		time,
	};
	if (useSocket().connected) {
		console.log('Socket Connected, emit updateTime', data);
		useSocket().emit('updateTime', data);
	} else {
		if (triedReconnect < MAX_SOCKET_TRY_RECONNECT) {
			triedReconnect++;
			umTrackEvent('socket_connect_error', {
				error: `Send video time update over REST no socket connection, retrying ${triedReconnect} / ${MAX_SOCKET_TRY_RECONNECT} times`,
			});
			socketConnect();
		}
		console.log('No Socket, debouncedUpdateTime', data, triedReconnect, MAX_SOCKET_TRY_RECONNECT);
		debouncedUpdateTime(data);
	}
};

const randomNumber = useState('randomNumber' + series.value!.UUID, () => Math.floor(Math.random() * 1000));

const hasSeasons = computed(() => series.value?.seasons && series.value.seasons.length > 0);

const hasMovies = computed(() => series.value?.movies && series.value.movies.length > 0);

//Check the frontendSeries and the Detailed Series for is disabled cause sometimes the caching is a little weird
const isDisabled = computed(() => series.value?.infos.disabled || indexStore.detailedSerie?.infos.disabled);

const currentMovieUUID = ref<string | null>(initialMovieUUID);
const currentEpisodeUUID = ref<string | null>(initialEpisodeUUID);

indexStore.setSelectedWatchableEntityUUID(currentEpisodeUUID.value || currentMovieUUID.value);

const selectedEpisodeSeasonUUID = indexStore.selectedEntity?.UUID.startsWith('EP-')
	? (indexStore.selectedEntity as DetailedEpisode).season_UUID
	: null;

const selectedSeason = ref(selectedEpisodeSeasonUUID || initialSeasonUUID || series.value?.seasons?.[0]?.UUID || '');

const currentDetailedSeasonData = computed(() => {
	return indexStore.detailedSeasons.find((s) => s.UUID === selectedSeason.value);
});

const isCurrentSeasonLoading = computed(() => {
	return currentDetailedSeasonData.value == undefined && Boolean(indexStore.seasonPromises[selectedSeason.value]);
});

const currentSeasonError = computed(() => {
	return currentDetailedSeasonData.value == undefined && Boolean(indexStore.seasonErrors[selectedSeason.value]);
});

const selectedSeasonIndex = computed(() => {
	const seasons = indexStore.detailedSerie?.seasons ?? series.value?.seasons ?? [];
	return seasons.find((season) => season.UUID === selectedSeason.value)?.season_IDX ?? '…';
});

const prefetchSeason = (seasonUUID: string) => {
	if (!import.meta.client) return;
	if (!series.value || !seasonUUID || seasonUUID === selectedSeason.value) return;
	indexStore.prefetchSeason(series.value.UUID, seasonUUID);
};

const prefetchAdjacentSeasons = () => {
	if (!import.meta.client) return;
	if (!series.value) return;
	const seasons = indexStore.detailedSerie?.seasons ?? series.value.seasons ?? [];
	const currentIndex = seasons.findIndex((season) => season.UUID === selectedSeason.value);
	if (currentIndex === -1 || seasons.length < 2) return;

	for (const adjacentIndex of [currentIndex - 1, currentIndex + 1]) {
		if (adjacentIndex < 0 || adjacentIndex >= seasons.length) continue;
		indexStore.prefetchSeason(series.value.UUID, seasons[adjacentIndex]!.UUID);
	}
};

const retryCurrentSeason = async () => {
	if (!series.value || !selectedSeason.value) return;
	await indexStore.ensureSeasonLoaded(series.value.UUID, selectedSeason.value);
	prefetchAdjacentSeasons();
};

watch(
	selectedSeason,
	async (seasonUUID) => {
		if (!seasonUUID || !series.value) return;
		await indexStore.ensureSeasonLoaded(series.value.UUID, seasonUUID);
		prefetchAdjacentSeasons();
	},
	{ immediate: true },
);

// After a socket-driven overview reload the selected season may no longer be
// part of the eagerly loaded set. Make sure it gets hydrated again.
watch(
	() => indexStore.detailedSerie,
	async () => {
		if (!series.value || !selectedSeason.value) return;
		await indexStore.ensureSeasonLoaded(series.value.UUID, selectedSeason.value);
		prefetchAdjacentSeasons();
	},
);

watch(
	() => route.query.season,
	(newSeasonUUID) => {
		const raw = Array.isArray(newSeasonUUID) ? newSeasonUUID[0] : newSeasonUUID;
		if (raw && raw !== selectedSeason.value) selectedSeason.value = raw;
	},
);

useSeoMeta({
	title: computed(() => series.value?.title || ''),
	ogTitle: computed(() => series.value?.title || ''),
	description: computed(() => series.value?.infos.description || ''),
	ogDescription: computed(() => series.value?.infos.description || ''),
	ogImage: computed(() => coverURL.value),
	ogType: 'video.tv_show',
	twitterCard: 'player',
	twitterTitle: computed(() => series.value?.title || ''),
	twitterDescription: computed(() => series.value?.infos.description || ''),
	twitterImage: computed(() => coverURL.value),
});

let initialViewMode = route.query.viewMode;

if (initialViewMode == undefined || typeof initialViewMode !== 'string') {
	initialViewMode = 'list';
}
if (initialViewMode !== 'list' && initialViewMode !== 'compact') {
	initialViewMode = 'list';
}

const viewMode = ref<'list' | 'compact'>(initialViewMode as 'list' | 'compact');

watch(viewMode, (newValue) => {
	useRouter().push({ query: { ...route.query, viewMode: newValue } });
});

// The ? chaining is for unauthenticated users to display the default
const seasonLayout = computed(() => authStore.user?.settings?.seasonPicker?.value || 'timeline');

type Tab = 'seasons' | 'movies' | 'nothing';

let initialTab: Tab = 'nothing';
if (hasMovies.value) initialTab = 'movies';
if (hasSeasons.value) initialTab = 'seasons';

if (currentMovieUUID.value) initialTab = 'movies';
if (currentEpisodeUUID.value) initialTab = 'seasons';

const activeTab = ref<Tab>(initialTab);

const showVideo = computed(() => {
	return indexStore.selectedWatchableEntity !== null && !isDisabled.value;
	// return currentMovieUUID.value !== null || currentEpisodeUUID.value !== null;
});

const videoDebug = ref(false);

const videoTitle = computed(() => {
	if (indexStore.selectedEntity == null) return '';
	if (indexStore.selectedEntity.UUID.startsWith('MO-')) {
		return (indexStore.selectedEntity as DetailedMovie).primaryName;
	} else {
		const episode = indexStore.selectedEntity as DetailedEpisode;
		const prettySeasonIndex = String(episode.season_IDX).padStart(2, '0');
		const prettyEpisodeIndex = String(episode.episode_IDX).padStart(2, '0');
		return `${indexStore.detailedSerie?.title} - ${prettySeasonIndex}x${prettyEpisodeIndex}`;
	}
});

const videoSrc = computed(() => {
	if (series.value === undefined) return '';

	let url = `${useAPIURL()}/video/`;
	url += `${indexStore.selectedWatchableEntity?.UUID}`;
	url += `?auth-token=${authStore.authToken}&subsystem=${indexStore.selectedWatchableEntity?.subID}&debug=${videoDebug.value}`;
	return url;
});

watchEffect(() => {
	if (series.value === undefined) return;
	if (indexStore.selectedEntity == null) return;
	//This Prevents the initial render on serverside to throw
	// When to this page is navigated directly and not already through the othert pages then navigator is undefined and this will throw an error
	if (navigator == undefined || navigator == null) return;
	if (!('mediaSession' in navigator)) return;
	//Handles if the series already has a - in title to take the last one
	const videoTitleSplit = videoTitle.value.split(' - ');
	navigator.mediaSession.metadata = new MediaMetadata({
		title: videoTitleSplit[videoTitleSplit.length - 1] || videoTitle.value,
		artist: series.value.infos.title || series.value.title,
		artwork: [{ src: coverURL.value }],
	});
});

onUnmounted(() => {
	//This Prevents the initial render on serverside to throw
	// When to this page is navigated directly and not already through the othert pages then navigator is undefined and this will throw an error
	if (navigator == undefined || navigator == null) return;
	if (!('mediaSession' in navigator)) return;
	navigator.mediaSession.metadata = null;
	navigator.mediaSession.setActionHandler('play', null);
	navigator.mediaSession.setActionHandler('pause', null);
	navigator.mediaSession.setActionHandler('stop', null);
	navigator.mediaSession.setActionHandler('seekbackward', null);
	navigator.mediaSession.setActionHandler('seekforward', null);
	navigator.mediaSession.setActionHandler('seekto', null);
	navigator.mediaSession.setActionHandler('previoustrack', null);
	navigator.mediaSession.setActionHandler('nexttrack', null);
});

const forceHideLatestWatchButton = ref('');

const currentWatchHistorySegment = computed(() => {
	if (authStore.loggedIn == false) return undefined;
	if (indexStore.selectedWatchableEntity == null) return undefined;
	return indexStore.watchHistory.find((w) => w.watchable_UUID === indexStore.selectedWatchableEntity?.watchable_UUID);
});

const showLatestWatchButton = computed(() => {
	if (authStore.loggedIn == false) return false;
	if (authStore.user.settings.showLatestWatchButton.value == false) return false;
	if (forceHideLatestWatchButton.value == indexStore.selectedWatchableEntity?.watchable_UUID) return false;

	const watchHistorySegment = currentWatchHistorySegment.value;
	return watchHistorySegment !== undefined;
});

const skipToLatestTime = () => {
	const watchHistorySegment = currentWatchHistorySegment.value;

	const video = document.querySelector('video');
	if (video && watchHistorySegment) {
		video.currentTime = watchHistorySegment.watchTime;
		forceHideLatestWatchButton.value = indexStore.selectedWatchableEntity!.watchable_UUID;
	}
};

/**
 *
 * @param interEpisodeUpdate This specified if the currTime should be saved. For when it is only a lang change then this needs to be true
 * @param forcePlay Play the next entity even when the previous video was ended/paused — this is how auto-advance keeps the next episode playing.
 */
const videoKeepState = (interEpisodeUpdate: boolean = false, forcePlay: boolean = false) => {
	const videoElement = document.querySelector('video');
	let previouslyPaused = false;
	let previouslyMuted = false;
	let previouslyTime = 0;
	if (videoElement) {
		previouslyPaused = videoElement.paused;
		previouslyMuted = videoElement.muted;
		if (interEpisodeUpdate == true) {
			previouslyTime = videoElement.currentTime;
		}
	}

	return {
		apply: () => {
			return new Promise<HTMLVideoElement>((resolve, reject) => {
				let timeout: NodeJS.Timeout | undefined;
				const inter = setInterval(() => {
					const interVideoElement = document.querySelector('video');
					if (interVideoElement) {
						// console.log('interVideoElement', interVideoElement.readyState);
						if (interVideoElement.readyState >= 3) {
							if (!previouslyPaused || forcePlay) {
								interVideoElement.play();
							}
							interVideoElement.muted = previouslyMuted;
							if (interEpisodeUpdate == true) {
								interVideoElement.currentTime = previouslyTime;
							}
							clearInterval(inter);
							if (timeout) clearTimeout(timeout);
							resolve(interVideoElement);
						}
					}
				}, 100);
				timeout = setTimeout(() => {
					console.log('videoKeepState timeout reached');

					clearInterval(inter);
					const interVideoElement = document.querySelector('video');
					if (interVideoElement && (!previouslyPaused || forcePlay)) {
						interVideoElement.play();
					}
					umTrackEvent('videoKeepState_timeout', {
						previouslyPaused,
						readyState: interVideoElement?.readyState,
						paused: interVideoElement?.paused,
						route: useRoute().fullPath,
					});
					reject(null);
				}, 1000 * 30);
			});
		},
	};
};

function isElementInViewport(element: HTMLElement) {
	const rect = element.getBoundingClientRect();

	return (
		rect.top >= 0 &&
		rect.left >= 0 &&
		rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) /* or $(window).height() */ &&
		rect.right <= (window.innerWidth || document.documentElement.clientWidth) /* or $(window).width() */
	);
}

function actualScrollIntoView(element: HTMLElement) {
	if (!element) return;

	addEventListener(
		'scrollend',
		(evt) => {
			if (isElementInViewport(element)) return;
			element.scrollIntoView({
				behavior: 'smooth',
				block: 'center',
			});
			actualScrollIntoView(element);
		},
		{ once: true },
	);
	element.scrollIntoView({
		behavior: 'smooth',
		block: 'center',
	});
}

const handleEpisodeClick = async (episodeUUID: string, autoplay?: boolean) => {
	const router = useRouter();
	const prevQuery = JSON.parse(JSON.stringify(route.query));
	delete prevQuery.movie;
	delete prevQuery.episode;

	if (currentEpisodeUUID.value === episodeUUID) {
		currentEpisodeUUID.value = null;
		indexStore.setSelectedWatchableEntityUUID(null);
		await router.push({ path: `/watch/${series.value!.UUID}`, query: { ...prevQuery } });
		return;
	}

	const { apply } = videoKeepState(false, autoplay === true);

	currentEpisodeUUID.value = episodeUUID;
	currentMovieUUID.value = null;
	indexStore.setSelectedWatchableEntityUUID(episodeUUID);

	await router.push({ path: `/watch/${series.value!.UUID}`, query: { episode: episodeUUID, ...prevQuery } });
	const { error, data: videoElem } = await tryCatch(() => apply());
	if (error) {
		console.log(error);
		return;
	}
	actualScrollIntoView(videoElem);
};
const isCurrentEpisode = (episodeUUID: string) => {
	return currentEpisodeUUID.value === episodeUUID;
};

const handleMovieClick = async (movieUUID: string, autoplay?: boolean) => {
	const router = useRouter();
	const prevQuery = JSON.parse(JSON.stringify(route.query));
	delete prevQuery.movie;
	delete prevQuery.episode;
	if (currentMovieUUID.value === movieUUID) {
		currentMovieUUID.value = null;
		indexStore.setSelectedWatchableEntityUUID(null);
		await router.push({ path: `/watch/${series.value!.UUID}`, query: { ...prevQuery } });
		return;
	}
	const { apply } = videoKeepState(false, autoplay === true);

	currentMovieUUID.value = movieUUID;
	currentEpisodeUUID.value = null;
	indexStore.setSelectedWatchableEntityUUID(movieUUID);

	await router.push({ path: `/watch/${series.value!.UUID}`, query: { movie: movieUUID, ...prevQuery } });
	const { error, data: videoElem } = await tryCatch(() => apply());
	if (error) {
		console.log(error);
		return;
	}
	actualScrollIntoView(videoElem);
};
const isCurrentMovie = (movieUUID: string) => {
	return currentMovieUUID.value === movieUUID;
};

watch(
	() => route.query.episode,
	async (newUUID) => {
		const raw = Array.isArray(newUUID) ? newUUID[0] : newUUID;
		const episodeUUID = raw || null;
		if (episodeUUID === currentEpisodeUUID.value) return;
		currentEpisodeUUID.value = episodeUUID;
		if (episodeUUID) {
			currentMovieUUID.value = null;
			let season = indexStore.detailedSeasons.find((s) => s.episodes.some((e) => e.UUID === episodeUUID));
			if (!season && series.value) {
				await indexStore.loadWatchOverview(series.value.UUID, { episodeUUID });
				season = indexStore.detailedSeasons.find((s) => s.episodes.some((e) => e.UUID === episodeUUID));
			}
			if (season) selectedSeason.value = season.UUID;
			activeTab.value = 'seasons';
		}
		indexStore.setSelectedWatchableEntityUUID(episodeUUID);
	},
);
watch(
	() => route.query.movie,
	(newUUID) => {
		const raw = Array.isArray(newUUID) ? newUUID[0] : newUUID;
		const movieUUID = raw || null;
		if (movieUUID === currentMovieUUID.value) return;
		currentMovieUUID.value = movieUUID;
		if (movieUUID) {
			currentEpisodeUUID.value = null;
			activeTab.value = 'movies';
		}
		indexStore.setSelectedWatchableEntityUUID(movieUUID);
	},
);

const isEpisodeWatched = (episodeUUID: string) => {
	return getEpisodeProgress(episodeUUID) > 90;
};
const getEpisodeProgress = (episodeUUID: string) => {
	const watchHistory = indexStore.watchHistory.find((w) => w.watchable_UUID === episodeUUID);
	if (watchHistory == undefined) {
		return 0;
	}
	const episode = currentDetailedSeasonData.value?.episodes.find((e) => e.UUID === episodeUUID);
	if (episode == undefined) {
		return 0;
	}
	const totalRuntime = averageWatchableEntitysRuntime(episode.watchableEntitys, true);
	// const totalRuntime = episode.watchableEntitys.reduce((prev, curr) => prev + curr.runtime, 0) / episode.watchableEntitys.length;
	if (totalRuntime === -1 && watchHistory.watchTime >= 500) {
		return 95;
	}

	const watchTime = Math.max(0, Math.min(watchHistory.watchTime, totalRuntime));
	const percent = (watchTime / totalRuntime) * 100;
	return percent;
};

const isMovieWatched = (movieUUID: string) => {
	return getMovieProgress(movieUUID) > 90;
};

const getMovieProgress = (movieUUID: string) => {
	const watchHistory = indexStore.watchHistory.find((w) => w.watchable_UUID === movieUUID);
	if (watchHistory == undefined) {
		return 0;
	}
	const movie = indexStore.detailedMovies.find((m) => m.UUID === movieUUID);
	if (movie == undefined) {
		return 0;
	}
	const totalRuntime = averageWatchableEntitysRuntime(movie.watchableEntitys, true);
	// const totalRuntime = movie.watchableEntitys.reduce((prev, curr) => prev + curr.runtime, 0) / movie.watchableEntitys.length;
	if (totalRuntime === -1 && watchHistory.watchTime >= 500) {
		return 95;
	}

	const watchTime = Math.max(0, Math.min(watchHistory.watchTime, totalRuntime));
	const percent = (watchTime / totalRuntime) * 100;

	return percent;
};

const switchTo = async (vel: number, autoplay?: boolean) => {
	console.log('switchTo', vel);

	if (currentMovieUUID.value !== null) {
		const arr = indexStore.detailedMovies;
		const index = arr.findIndex((x) => x.UUID === currentMovieUUID.value);
		if (index === -1) return; // current movie is not in the list — nothing to switch to
		const { value } = singleDimSwitcher(arr, index, vel);
		if (value == undefined) return;
		await handleMovieClick(value.UUID, autoplay);
		return;
	}

	if (!series.value || !currentEpisodeUUID.value) return;

	const seasons = indexStore.detailedSerie?.seasons ?? series.value.seasons ?? [];
	if (seasons.length === 0) return;

	// The selected season can differ from the season of the video that is
	// currently playing (for example while browsing another season). Follow the
	// playing episode so next/previous keeps the old multi-season semantics.
	let currentSeason = indexStore.detailedSeasons.find((season) => season.episodes.some((episode) => episode.UUID === currentEpisodeUUID.value));
	if (!currentSeason) {
		currentSeason = currentDetailedSeasonData.value;
	}
	if (!currentSeason) {
		currentSeason = (await indexStore.ensureSeasonLoaded(series.value.UUID, selectedSeason.value)) ?? undefined;
	}
	if (!currentSeason) {
		console.warn('switchTo — current season is not loaded:', selectedSeason.value);
		return;
	}

	const currentSeasonIndex = seasons.findIndex((season) => season.UUID === currentSeason.UUID);
	const currentEpisodeIndex = currentSeason.episodes.findIndex((episode) => episode.UUID === currentEpisodeUUID.value);
	if (currentSeasonIndex === -1 || currentEpisodeIndex === -1) {
		console.warn('switchTo — current episode not found in loaded season:', currentEpisodeUUID.value);
		return;
	}

	const nextEpisodeIndex = currentEpisodeIndex + vel;
	if (nextEpisodeIndex >= 0 && nextEpisodeIndex < currentSeason.episodes.length) {
		await handleEpisodeClick(currentSeason.episodes[nextEpisodeIndex]!.UUID, autoplay);
		return;
	}

	// Cross the season boundary. Seasons are lazy-loaded, so ask for the next
	// non-empty season before switching and let the selectedSeason watcher take
	// over if the request is still in flight.
	const direction = vel > 0 ? 1 : -1;
	for (let attempt = 1; attempt <= seasons.length; attempt++) {
		const nextSeasonIndex = (currentSeasonIndex + direction * attempt + seasons.length) % seasons.length;
		const nextSeasonMetadata = seasons[nextSeasonIndex];
		if (!nextSeasonMetadata) continue;

		const metadataEpisodeCount = Array.isArray(nextSeasonMetadata.episodes) ? nextSeasonMetadata.episodes.length : nextSeasonMetadata.episodes;
		if (metadataEpisodeCount <= 0) continue;

		const nextSeason = await indexStore.ensureSeasonLoaded(series.value.UUID, nextSeasonMetadata.UUID);
		if (!nextSeason || nextSeason.episodes.length === 0) continue;

		const nextEpisode = direction > 0 ? nextSeason.episodes[0] : nextSeason.episodes[nextSeason.episodes.length - 1];
		if (!nextEpisode) continue;

		selectedSeason.value = nextSeason.UUID;
		await handleEpisodeClick(nextEpisode.UUID, autoplay);
		return;
	}
};

const changeLanguage = async (lang: string) => {
	if (indexStore.selectedEntity == null) return;

	const { apply } = videoKeepState(true);
	indexStore.setSelectedWatchableEntityUUID(indexStore.selectedEntity.UUID, lang);

	const { error, data: videoElem } = await tryCatch(() => apply());
	if (error) {
		console.log(error);
		return;
	}
	actualScrollIntoView(videoElem);
};

const handleMarkSeasonWatched = async (watched: boolean) => {
	const seasonUUID = selectedSeason.value;
	if (seasonUUID == undefined) return;

	await indexStore.markSeasonWatched(seasonUUID, watched);
	if (series.value) await indexStore.loadSeasonProgress(series.value.UUID);
};

const handleMarkMoviesWatched = async (watched: boolean) => {
	await indexStore.markMoviesWatched(watched);
};

const handleMarkMovieWatched = async (watched: boolean, movieUUID?: string) => {
	if (movieUUID == undefined) return;
	await indexStore.markMovieWatched(movieUUID, watched);
};

const { data: additionalList, execute: loadCheckForUpdates } = useFetch<
	{
		outPath: string;
		file: string;
		parsed: {
			movie: false;
			title: string;
			language: Langs;
			season: number;
			episode: number;
		};
	}[]
>(`${useAPIURL()}/index/${route.params.SID}/checkForUpdates`, {
	headers: {
		'auth-token': authStore.authToken,
	},
	key: 'checkSerieForUpdates-' + route.params.SID,
	lazy: true,
	immediate: false,
	onResponseError: (error) => {
		return [];
	},
});

const missingSeasons = computed(() => {
	if (!additionalList.value || !series.value) return [];

	const known = new Set((series.value.seasons ?? []).map((season) => season.season_IDX));
	const grouped = new Map<number, number>();

	for (const item of additionalList.value) {
		const rawSeason = item.parsed.season;
		if (rawSeason == null) continue;

		const season = Number(rawSeason);
		if (!Number.isFinite(season) || known.has(season)) continue;
		grouped.set(season, (grouped.get(season) ?? 0) + 1);
	}

	return [...grouped.entries()].sort(([a], [b]) => a - b).map(([season, episodeCount]) => ({ season, episodeCount }));
});

const dynamicRelatedContent = computed(() => {
	if (dynamicRelatedContentPlaylist.value.length > 0) {
		return dynamicRelatedContentPlaylist.value;
	}
	return dynamicRelatedContentAPI.value;
});

const dynamicRelatedContentPlaylist = ref<string[]>([]);

const { data: dynamicRelatedContentAPI, execute: loadDynamicRelatedContent } = useFetch<string[]>(
	`${useAPIURL()}/index/${route.params.SID}/related`,
	{
		headers: {
			'auth-token': authStore.authToken,
		},
		key: 'relatedContent-' + route.params.SID,
		onResponseError: (error) => {
			return [];
		},
		lazy: true,
		immediate: false,
		query: {
			count: 5,
		},
	},
);

if (authStore.loggedIn) {
	let loadAPIRecommendations = true;
	if ('playlist' in route.query) {
		await playlistStore.loadPlaylists();
		const playlist = playlistStore.playlists.find((p) => p.UUID === route.query.playlist);
		if (playlist) {
			dynamicRelatedContentPlaylist.value = playlist.items;
			loadAPIRecommendations = false;
		}
	}

	if (loadAPIRecommendations) {
		loadDynamicRelatedContent();
	}

	loadCheckForUpdates();
}

const randomNumbersSeriesCover = computed(() => {
	const arr = Array.from({ length: dynamicPopulatedContent.value.length }, () => Math.floor(Math.random() * 1000));
	return arr;
});

const dynamicPopulatedContent = computed(() => {
	if (dynamicRelatedContent.value == undefined) return [];
	return dynamicRelatedContent.value
		.map((id) => {
			return indexStore.seriesById.get(id);
		})
		.filter((x) => x != null);
});
</script>

<style scoped>
.min-vh-100 {
	min-height: 100vh;
}

.center-play {
	position: absolute;
	top: 0;
	right: 0;
	transform: translate(-50%, 100%);
}

.video-container {
	position: relative;
	width: 90%;
	max-width: 70vw;
	/* max-width: 1000px; */
	display: flex;
	justify-content: center;
	margin-inline: auto;
	background-color: #000;
}

.cursor-pointer {
	cursor: pointer;
	transition: all 0.2s ease;
}

.cursor-disabled {
	cursor: not-allowed;
}

.cursor-pointer:hover {
	transform: translateY(-2px);
	box-shadow: 0 4px 8px rgba(0, 0, 0, 0.3);
}

.card:hover {
	background-color: rgba(255, 255, 255, 0.08);
}

.nav-tabs .nav-link {
	color: rgba(255, 255, 255, 0.6);
	border: none;
	border-bottom: 2px solid transparent;
}

.nav-tabs .nav-link:hover {
	color: white;
	border-color: transparent;
}

.nav-tabs .nav-link.active {
	color: white;
	background-color: transparent;
	border-color: transparent transparent #0d6efd;
}
</style>
