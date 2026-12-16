<template>
	<div class="season-picker mb-4">
		<!-- dropdown Select-->
		<select v-if="layout === 'dropdown'" v-model="selectedSeason" class="form-select" style="width: auto" aria-label="Change Seasons">
			<option v-for="season in seasons" :key="season.UUID" :value="season.UUID">
				Season {{ season.season_IDX }} ({{ Array.isArray(season.episodes) ? season.episodes.length : season.episodes }}
				episodes){{ isSeasonLoading(season) ? ' · loading…' : '' }}
			</option>
			<option
				v-if="missingSeasons != undefined && missingSeasons.length > 0"
				v-for="missingSeason in missingSeasons"
				class="border-danger text-danger-emphasis"
				disabled
				:value="missingSeason.season"
			>
				Missing Season {{ missingSeason.season }} ({{ missingSeason.episodeCount }} episodes)
			</option>
		</select>

		<!-- Pills rail -->
		<div v-else-if="layout === 'pills'" class="season-rail-shell">
			<button
				type="button"
				class="season-rail-arrow"
				:class="{ 'is-visible': canScrollLeft }"
				:disabled="!canScrollLeft"
				@click="scrollRail(-1)"
				aria-label="Scroll seasons left"
			>
				<font-awesome-icon :icon="['fas', 'chevron-left']" />
			</button>

			<div class="season-rail-viewport">
				<div ref="railElement" class="season-rail" role="group" aria-label="Choose a season" @scroll.passive="updateScrollState">
					<button
						v-for="season in seasons"
						:key="season.UUID"
						type="button"
						class="season-pill"
						:class="{ active: selectedSeason === season.UUID }"
						:aria-pressed="selectedSeason === season.UUID"
						:aria-label="`Season ${season.season_IDX}, ${episodeCount(season)} episodes`"
						@click="selectedSeason = season.UUID"
						@mouseenter="requestSeasonPrefetch(season.UUID)"
						@focus="requestSeasonPrefetch(season.UUID)"
						@touchstart.passive="requestSeasonPrefetch(season.UUID)"
					>
						<span class="season-pill-index">S{{ season.season_IDX }}</span>
						<span class="season-pill-count">{{ episodeCount(season) }} Ep.</span>
						<font-awesome-icon
							v-if="isSeasonLoading(season)"
							:icon="['fas', 'spinner']"
							spin
							class="season-loading-icon"
							aria-hidden="true"
						/>

						<span v-if="authStore.loggedIn && seasonProgress(season) > 0" class="season-pill-bar" aria-hidden="true">
							<span :style="{ width: seasonProgress(season) + '%' }"></span>
						</span>
					</button>

					<button
						v-for="missing in missingSeasons"
						:key="`missing-${missing.season}`"
						type="button"
						class="season-pill season-pill--missing"
						disabled
						:title="`Season ${missing.season}: ${missing.episodeCount} episodes on disk, not in the library yet`"
						:aria-label="`Missing season ${missing.season}, ${missing.episodeCount} episodes`"
					>
						<span class="season-pill-index">S{{ missing.season }}</span>
						<span class="season-pill-count">{{ missing.episodeCount }} Ep.</span>
						<span class="season-pill-warning" aria-hidden="true">!</span>
					</button>
				</div>

				<span class="season-rail-fade season-rail-fade--left" :class="{ 'is-visible': canScrollLeft }"></span>
				<span class="season-rail-fade season-rail-fade--right" :class="{ 'is-visible': canScrollRight }"></span>
			</div>

			<button
				type="button"
				class="season-rail-arrow"
				:class="{ 'is-visible': canScrollRight }"
				:disabled="!canScrollRight"
				@click="scrollRail(1)"
				aria-label="Scroll seasons right"
			>
				<font-awesome-icon :icon="['fas', 'chevron-right']" />
			</button>
		</div>

		<!-- Cards grid -->
		<div
			v-else-if="layout === 'cards'"
			class="row row-cols-2 row-cols-sm-3 row-cols-md-4 row-cols-xl-5 g-2"
			role="group"
			aria-label="Choose a season"
		>
			<div v-for="season in seasons" :key="season.UUID" class="col">
				<button
					type="button"
					class="season-card w-100"
					:class="{ active: selectedSeason === season.UUID, complete: seasonProgress(season) === 100 }"
					:aria-pressed="selectedSeason === season.UUID"
					@click="selectedSeason = season.UUID"
					@mouseenter="requestSeasonPrefetch(season.UUID)"
					@focus="requestSeasonPrefetch(season.UUID)"
					@touchstart.passive="requestSeasonPrefetch(season.UUID)"
				>
					<span class="season-card-head">
						<span class="season-card-kicker">Season</span>
						<font-awesome-icon
							v-if="isSeasonLoading(season)"
							:icon="['fas', 'spinner']"
							spin
							class="season-loading-icon"
							aria-hidden="true"
						/>
						<span v-else-if="seasonProgress(season) === 100" class="season-card-check" aria-label="Season watched">
							<font-awesome-icon :icon="['fas', 'check']" />
						</span>
					</span>

					<span class="season-card-number">{{ String(season.season_IDX).padStart(2, '0') }}</span>

					<span class="season-card-foot">
						<span>{{ episodeCount(season) }} Episodes</span>
						<span v-if="authStore.loggedIn && seasonProgress(season) > 0" class="season-card-percent"> {{ seasonProgress(season) }}% </span>
					</span>

					<span v-if="authStore.loggedIn && seasonProgress(season) > 0" class="season-card-bar" aria-hidden="true">
						<span :style="{ width: seasonProgress(season) + '%' }"></span>
					</span>
				</button>
			</div>

			<div v-for="missing in missingSeasons" :key="`missing-${missing.season}`" class="col">
				<button
					type="button"
					class="season-card season-card--missing w-100"
					disabled
					:title="`Season ${missing.season}: ${missing.episodeCount} episodes on disk, not in the library yet`"
					:aria-label="`Missing season ${missing.season}, ${missing.episodeCount} episodes`"
				>
					<span class="season-card-head">
						<span class="season-card-kicker">Season</span>
						<span class="season-card-warning" aria-hidden="true">!</span>
					</span>

					<span class="season-card-number">{{ String(missing.season).padStart(2, '0') }}</span>

					<span class="season-card-foot">
						<span>{{ missing.episodeCount }} Episodes</span>
						<span class="season-card-missing-label">Missing</span>
					</span>
				</button>
			</div>
		</div>

		<!-- Timeline / stepper -->
		<div v-else class="season-timeline-shell">
			<button
				type="button"
				class="season-rail-arrow"
				:class="{ 'is-visible': canScrollLeft }"
				:disabled="!canScrollLeft"
				@click="scrollRail(-1)"
				aria-label="Scroll seasons left"
			>
				<font-awesome-icon :icon="['fas', 'chevron-left']" />
			</button>

			<div class="season-timeline-viewport">
				<div ref="railElement" class="season-timeline" role="group" aria-label="Choose a season" @scroll.passive="updateScrollState">
					<button
						v-for="season in seasons"
						:key="season.UUID"
						type="button"
						class="season-step"
						:class="{ active: selectedSeason === season.UUID, complete: seasonProgress(season) === 100 }"
						:aria-pressed="selectedSeason === season.UUID"
						@click="selectedSeason = season.UUID"
						@mouseenter="requestSeasonPrefetch(season.UUID)"
						@focus="requestSeasonPrefetch(season.UUID)"
						@touchstart.passive="requestSeasonPrefetch(season.UUID)"
					>
						<span class="season-step-top">
							<span class="season-step-dot">
								<font-awesome-icon v-if="isSeasonLoading(season)" :icon="['fas', 'spinner']" spin />
								<font-awesome-icon v-else-if="seasonProgress(season) === 100" :icon="['fas', 'check']" />
								<span v-else>{{ season.season_IDX }}</span>
							</span>
						</span>

						<span class="season-step-label">Season {{ season.season_IDX }}</span>
						<span class="season-step-meta">
							{{ episodeCount(season) }} Episodes
							<span v-if="authStore.loggedIn && seasonProgress(season) > 0 && seasonProgress(season) < 100" class="season-step-progress">
								· {{ seasonProgress(season) }}%
							</span>
						</span>
					</button>

					<button
						v-for="missing in missingSeasons"
						:key="`missing-${missing.season}`"
						type="button"
						class="season-step season-step--missing"
						disabled
						:title="`Season ${missing.season}: ${missing.episodeCount} episodes on disk, not in the library yet`"
						:aria-label="`Missing season ${missing.season}, ${missing.episodeCount} episodes`"
					>
						<span class="season-step-top">
							<span class="season-step-dot">!</span>
						</span>

						<span class="season-step-label">Season {{ missing.season }}</span>
						<span class="season-step-meta">{{ missing.episodeCount }} Episodes · Missing</span>
					</button>
				</div>

				<span class="season-rail-fade season-rail-fade--left" :class="{ 'is-visible': canScrollLeft }"></span>
				<span class="season-rail-fade season-rail-fade--right" :class="{ 'is-visible': canScrollRight }"></span>
			</div>

			<button
				type="button"
				class="season-rail-arrow"
				:class="{ 'is-visible': canScrollRight }"
				:disabled="!canScrollRight"
				@click="scrollRail(1)"
				aria-label="Scroll seasons right"
			>
				<font-awesome-icon :icon="['fas', 'chevron-right']" />
			</button>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { Season } from '@cinefinn/types';
import { averageWatchableEntitysRuntime } from '#imports';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

type SeasonLayout = 'dropdown' | 'pills' | 'cards' | 'timeline';

const props = defineProps<{
	seasons: Season[];
	missingSeasons?: { season: number; episodeCount: number }[];
	layout: SeasonLayout;
	/** Optional progress map (season UUID -> percent) used by design previews. */
	progressOverride?: Record<string, number>;
}>();

const emit = defineEmits<{
	(event: 'prefetch-season', seasonUUID: string): void;
}>();

const selectedSeason = defineModel<string>({ required: true });

const authStore = useAuthStore();
const indexStore = useIndexStore();

const railElement = ref<HTMLElement | null>(null);
const canScrollLeft = ref(false);
const canScrollRight = ref(false);

const episodeCount = (season: Season) => (Array.isArray(season.episodes) ? season.episodes.length : season.episodes);

const isSeasonLoading = (season: Season) => {
	return Boolean(indexStore.seasonPromises[season.UUID]);
};

const requestSeasonPrefetch = (seasonUUID: string) => {
	if (!seasonUUID || seasonUUID === selectedSeason.value) return;
	emit('prefetch-season', seasonUUID);
};

const progressBySeason = computed(() => {
	const progress = new Map<string, number>();
	if (!authStore.loggedIn) return progress;

	const watchHistoryByWatchable = new Map(indexStore.watchHistory.map((entry) => [entry.watchable_UUID, entry] as const));

	for (const season of props.seasons) {
		const detailed = indexStore.detailedSeasons.find((item) => item.UUID === season.UUID);
		if (!detailed || detailed.episodes.length === 0) {
			// Seasons outside the eagerly loaded window only have a compact
			// progress summary. Without this they would incorrectly look unwatched.
			progress.set(season.UUID, indexStore.seasonProgress[season.UUID]?.percent ?? 0);
			continue;
		}

		const watched = detailed.episodes.filter((episode) => {
			const history = watchHistoryByWatchable.get(episode.UUID);
			if (!history) return false;

			const runtime = averageWatchableEntitysRuntime(episode.watchableEntitys, true);
			return !Number.isFinite(runtime) || runtime <= 0 ? history.watchTime >= 500 : history.watchTime / runtime > 0.9;
		}).length;

		const percent = (watched / detailed.episodes.length) * 100;
		progress.set(season.UUID, watched === detailed.episodes.length ? 100 : Math.min(99, Math.round(percent)));
	}

	return progress;
});

const seasonProgress = (season: Season) => props.progressOverride?.[season.UUID] ?? progressBySeason.value.get(season.UUID) ?? 0;

const updateScrollState = () => {
	const el = railElement.value;
	if (!el) return;
	canScrollLeft.value = el.scrollLeft > 2;
	canScrollRight.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
};

const scrollRail = (direction: -1 | 1) => {
	railElement.value?.scrollBy({ left: direction * 240, behavior: 'smooth' });
};

const revealActiveSeason = () => {
	const rail = railElement.value;
	if (!rail || props.layout === 'cards') return;

	const active = rail.querySelector<HTMLElement>('.season-pill.active, .season-step.active');
	if (!active) return;

	// Scroll only the rail horizontally. `scrollIntoView` would also be able to
	// move the page vertically, which is undesirable on initial load.
	const railRect = rail.getBoundingClientRect();
	const activeRect = active.getBoundingClientRect();
	const padding = 24;

	// Do not fight the user when the activated pill is already fully visible.
	if (activeRect.left >= railRect.left + padding && activeRect.right <= railRect.right - padding) return;

	const centeredLeft = rail.scrollLeft + (activeRect.left - railRect.left) - rail.clientWidth / 2 + activeRect.width / 2;

	rail.scrollTo({ left: Math.max(0, centeredLeft), behavior: 'smooth' });
};

watch(selectedSeason, () => nextTick(revealActiveSeason));

watch(
	() => props.layout,
	() => {
		nextTick(() => {
			updateScrollState();
			revealActiveSeason();
		});
	},
);

onMounted(() => {
	nextTick(() => {
		updateScrollState();
		revealActiveSeason();
	});
	window.addEventListener('resize', updateScrollState, { passive: true });
});

onUnmounted(() => {
	window.removeEventListener('resize', updateScrollState);
});
</script>

<style scoped>
.season-picker {
	min-width: 0;
}

/* ── Pills rail ─────────────────────────────────────────────────────────── */
.season-rail-shell {
	display: flex;
	align-items: center;
	gap: 0.5rem;
	min-width: 0;
}

.season-rail-viewport {
	position: relative;
	flex: 1;
	min-width: 0;
}

.season-rail {
	display: flex;
	align-items: center;
	gap: 0.5rem;
	overflow-x: auto;
	overflow-y: hidden;
	padding: 0.2rem 0.15rem 0.35rem;
	scroll-snap-type: x proximity;
	scroll-padding-inline: 0.15rem;
	scrollbar-width: none;
	overscroll-behavior-x: contain;
	-webkit-overflow-scrolling: touch;
}

.season-rail::-webkit-scrollbar {
	display: none;
}

.season-pill {
	position: relative;
	display: inline-flex;
	align-items: center;
	gap: 0.45rem;
	flex: 0 0 auto;
	min-height: 2.5rem;
	padding: 0.5rem 0.85rem 0.7rem;
	border: 1px solid rgba(255, 255, 255, 0.1);
	border-radius: 100px;
	background: rgba(255, 255, 255, 0.05);
	color: rgba(255, 255, 255, 0.72);
	font-family: inherit;
	font-size: 0.875rem;
	font-weight: 600;
	line-height: 1;
	white-space: nowrap;
	cursor: pointer;
	scroll-snap-align: start;
	transition:
		background 0.2s ease,
		border-color 0.2s ease,
		color 0.2s ease,
		transform 0.2s ease,
		box-shadow 0.2s ease;
}

.season-pill:hover {
	background: rgba(255, 255, 255, 0.1);
	border-color: rgba(255, 255, 255, 0.18);
	color: #fff;
	transform: translateY(-1px);
}

.season-pill.active {
	background: var(--bs-primary);
	border-color: var(--bs-primary);
	color: #fff;
	transform: translateY(-1px);
	box-shadow: 0 0.35rem 1.1rem rgba(var(--bs-primary-rgb), 0.35);
}

.season-pill-index {
	font-variant-numeric: tabular-nums;
	letter-spacing: 0.01em;
}

.season-pill-count {
	font-size: 0.72rem;
	font-weight: 500;
	opacity: 0.68;
}

.season-loading-icon {
	font-size: 0.72rem;
	opacity: 0.9;
}

.season-pill.active .season-pill-count {
	opacity: 0.9;
}

.season-pill-bar {
	position: absolute;
	left: 0.85rem;
	right: 0.85rem;
	bottom: 0.32rem;
	height: 2px;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.18);
	overflow: hidden;
}

.season-pill-bar > span {
	display: block;
	height: 100%;
	border-radius: inherit;
	background: var(--bs-success);
}

.season-pill.active .season-pill-bar {
	background: rgba(255, 255, 255, 0.3);
}

.season-pill.active .season-pill-bar > span {
	background: #fff;
}

.season-pill--missing,
.season-pill--missing:hover {
	border-style: dashed;
	border-color: rgba(var(--bs-danger-rgb), 0.5);
	background: rgba(var(--bs-danger-rgb), 0.07);
	color: rgba(var(--bs-danger-rgb), 0.9);
	transform: none;
	cursor: not-allowed;
	opacity: 0.85;
}

.season-pill-warning {
	display: grid;
	place-items: center;
	width: 1rem;
	height: 1rem;
	border-radius: 50%;
	background: rgba(var(--bs-danger-rgb), 0.25);
	font-size: 0.65rem;
	font-weight: 800;
	line-height: 1;
}

/* ── Rail chrome: arrows + fades ────────────────────────────────────────── */
.season-rail-arrow {
	display: grid;
	place-items: center;
	width: 2rem;
	height: 2rem;
	flex: 0 0 2rem;
	border: 1px solid rgba(255, 255, 255, 0.15);
	border-radius: 50%;
	background: rgba(255, 255, 255, 0.06);
	color: rgba(255, 255, 255, 0.7);
	font-size: 0.75rem;
	cursor: pointer;
	opacity: 0;
	pointer-events: none;
	transition:
		opacity 0.2s ease,
		background 0.2s ease,
		color 0.2s ease,
		transform 0.2s ease;
}

.season-rail-arrow.is-visible {
	opacity: 1;
	pointer-events: auto;
}

.season-rail-arrow:hover {
	background: rgba(255, 255, 255, 0.16);
	color: #fff;
	transform: scale(1.08);
}

.season-rail-arrow:active {
	transform: scale(0.94);
}

.season-rail-fade {
	position: absolute;
	top: 0;
	bottom: 0;
	width: 2.5rem;
	pointer-events: none;
	opacity: 0;
	transition: opacity 0.2s ease;
	z-index: 1;
}

.season-rail-fade.is-visible {
	opacity: 1;
}

.season-rail-fade--left {
	left: 0;
	background: linear-gradient(90deg, var(--bs-body-bg) 10%, transparent 100%);
}

.season-rail-fade--right {
	right: 0;
	background: linear-gradient(270deg, var(--bs-body-bg) 10%, transparent 100%);
}

.season-pill:focus-visible,
.season-rail-arrow:focus-visible {
	outline: 2px solid rgba(var(--bs-primary-rgb), 0.9);
	outline-offset: 2px;
}

/* ── Cards grid ─────────────────────────────────────────────────────────── */
.season-card {
	position: relative;
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	height: 100%;
	min-height: 7rem;
	padding: 0.8rem 0.9rem 1.05rem;
	border: 1px solid rgba(255, 255, 255, 0.09);
	border-radius: 1rem;
	background: linear-gradient(145deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.02));
	color: rgba(255, 255, 255, 0.75);
	font-family: inherit;
	text-align: left;
	overflow: hidden;
	cursor: pointer;
	transition:
		background 0.2s ease,
		border-color 0.2s ease,
		color 0.2s ease,
		box-shadow 0.2s ease,
		transform 0.2s ease;
}

.season-card::before {
	content: '';
	position: absolute;
	right: -3rem;
	bottom: -4rem;
	width: 8rem;
	height: 8rem;
	background: radial-gradient(circle, rgba(var(--bs-primary-rgb), 0.25), transparent 65%);
	opacity: 0;
	pointer-events: none;
	transition: opacity 0.2s ease;
}

.season-card:hover {
	border-color: rgba(255, 255, 255, 0.2);
	background: linear-gradient(145deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.03));
	color: #fff;
	transform: translateY(-2px);
}

.season-card:hover::before {
	opacity: 1;
}

.season-card.active {
	border-color: rgba(var(--bs-primary-rgb), 0.85);
	background: radial-gradient(140% 100% at 0% 0%, rgba(var(--bs-primary-rgb), 0.28), transparent 58%), rgba(255, 255, 255, 0.06);
	color: #fff;
	box-shadow:
		0 0.75rem 1.6rem rgba(0, 0, 0, 0.3),
		inset 0 0 0 1px rgba(var(--bs-primary-rgb), 0.22);
}

.season-card.active::before {
	opacity: 1;
}

.season-card-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	width: 100%;
}

.season-card-kicker {
	color: rgba(255, 255, 255, 0.45);
	font-size: 0.65rem;
	font-weight: 700;
	letter-spacing: 0.12em;
	text-transform: uppercase;
}

.season-card.active .season-card-kicker {
	color: rgba(255, 255, 255, 0.75);
}

.season-card-number {
	margin: 0.35rem 0 0.55rem;
	color: #fff;
	font-size: 2rem;
	font-weight: 800;
	letter-spacing: -0.04em;
	line-height: 1;
	font-variant-numeric: tabular-nums;
}

.season-card-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
	width: 100%;
	color: rgba(255, 255, 255, 0.5);
	font-size: 0.75rem;
}

.season-card-percent {
	color: var(--bs-success);
	font-weight: 700;
}

.season-card-check {
	color: var(--bs-success);
	font-size: 0.8rem;
}

.season-card-bar {
	position: absolute;
	left: 1rem;
	right: 1rem;
	bottom: 0.55rem;
	height: 3px;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.08);
	overflow: hidden;
}

.season-card-bar > span {
	display: block;
	height: 100%;
	border-radius: inherit;
	background: var(--bs-success);
}

.season-card.active .season-card-bar {
	background: rgba(255, 255, 255, 0.16);
}

.season-card.active .season-card-bar > span {
	background: #fff;
}

.season-card--missing,
.season-card--missing:hover {
	border-style: dashed;
	border-color: rgba(var(--bs-danger-rgb), 0.45);
	background: rgba(var(--bs-danger-rgb), 0.05);
	color: rgba(var(--bs-danger-rgb), 0.9);
	transform: none;
	cursor: not-allowed;
	opacity: 0.85;
}

.season-card--missing::before {
	display: none;
}

.season-card-warning {
	display: grid;
	place-items: center;
	width: 1rem;
	height: 1rem;
	border-radius: 50%;
	background: rgba(var(--bs-danger-rgb), 0.22);
	color: var(--bs-danger-text-emphasis);
	font-size: 0.65rem;
	font-weight: 800;
	line-height: 1;
}

.season-card-missing-label {
	color: var(--bs-danger-text-emphasis);
	font-weight: 600;
}

.season-card:focus-visible {
	outline: 2px solid rgba(var(--bs-primary-rgb), 0.9);
	outline-offset: 3px;
}

/* ── Timeline / stepper ─────────────────────────────────────────────────── */
.season-timeline-shell {
	display: flex;
	align-items: center;
	gap: 0.5rem;
	min-width: 0;
}

.season-timeline-viewport {
	position: relative;
	flex: 1;
	min-width: 0;
}

.season-timeline {
	display: flex;
	align-items: flex-start;
	overflow-x: auto;
	overflow-y: hidden;
	padding: 0.35rem 0.15rem 0.5rem;
	scroll-snap-type: x proximity;
	scroll-padding-inline: 0.15rem;
	scrollbar-width: none;
	overscroll-behavior-x: contain;
	-webkit-overflow-scrolling: touch;
}

.season-timeline::-webkit-scrollbar {
	display: none;
}

.season-step {
	position: relative;
	display: flex;
	flex: 1 0 6.5rem;
	flex-direction: column;
	align-items: center;
	min-width: 0;
	padding: 0.25rem 0 0.35rem;
	border: 0;
	background: transparent;
	color: rgba(255, 255, 255, 0.7);
	font-family: inherit;
	scroll-snap-align: center;
	cursor: pointer;
}

.season-step-top {
	position: relative;
	display: flex;
	justify-content: center;
	width: 100%;
}

.season-step-top::before {
	content: '';
	position: absolute;
	top: 50%;
	left: -50%;
	width: 100%;
	height: 2px;
	transform: translateY(-50%);
	background: rgba(255, 255, 255, 0.1);
}

.season-step:first-child .season-step-top::before {
	display: none;
}

.season-step-dot {
	position: relative;
	z-index: 1;
	display: grid;
	place-items: center;
	width: 2.5rem;
	height: 2.5rem;
	border: 1px solid rgba(255, 255, 255, 0.16);
	border-radius: 50%;
	background: var(--bs-body-bg);
	color: rgba(255, 255, 255, 0.68);
	font-size: 0.82rem;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
	transition:
		background 0.2s ease,
		border-color 0.2s ease,
		color 0.2s ease,
		box-shadow 0.2s ease,
		transform 0.2s ease;
}

.season-step:hover .season-step-dot {
	border-color: rgba(255, 255, 255, 0.35);
	color: #fff;
	transform: scale(1.05);
}

.season-step:hover .season-step-label {
	color: #fff;
}

.season-step.active .season-step-dot {
	background: var(--bs-primary);
	border-color: var(--bs-primary);
	color: #fff;
	box-shadow:
		0 0 0 0.35rem rgba(var(--bs-primary-rgb), 0.13),
		0 0 1.35rem rgba(var(--bs-primary-rgb), 0.5);
}

.season-step.complete:not(.active) .season-step-dot {
	border-color: rgba(var(--bs-success-rgb), 0.5);
	background: rgba(var(--bs-success-rgb), 0.14);
	color: var(--bs-success);
}

.season-step.complete .season-step-top::before {
	background: rgba(var(--bs-success-rgb), 0.32);
}

.season-step.active .season-step-top::before {
	background: linear-gradient(90deg, rgba(var(--bs-success-rgb), 0.32), rgba(var(--bs-primary-rgb), 0.6));
}

.season-step-label {
	max-width: 100%;
	margin-top: 0.45rem;
	overflow: hidden;
	color: rgba(255, 255, 255, 0.7);
	font-size: 0.8rem;
	font-weight: 600;
	text-overflow: ellipsis;
	white-space: nowrap;
	transition: color 0.2s ease;
}

.season-step.active .season-step-label {
	color: #fff;
}

.season-step-meta {
	max-width: 100%;
	margin-top: 0.1rem;
	overflow: hidden;
	color: rgba(255, 255, 255, 0.4);
	font-size: 0.68rem;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.season-step-progress {
	color: var(--bs-success);
	font-weight: 600;
}

.season-step--missing,
.season-step--missing:hover {
	cursor: not-allowed;
	opacity: 0.85;
}

.season-step--missing .season-step-dot,
.season-step--missing:hover .season-step-dot {
	border-style: dashed;
	border-color: rgba(var(--bs-danger-rgb), 0.55);
	background: rgba(var(--bs-danger-rgb), 0.08);
	color: var(--bs-danger-text-emphasis);
	transform: none;
}

.season-step--missing .season-step-label,
.season-step--missing:hover .season-step-label {
	color: var(--bs-danger-text-emphasis);
}

.season-step--missing .season-step-top::before {
	background: repeating-linear-gradient(90deg, rgba(var(--bs-danger-rgb), 0.35) 0 0.35rem, transparent 0.35rem 0.7rem);
}

.season-step:focus-visible {
	outline: 2px solid rgba(var(--bs-primary-rgb), 0.9);
	outline-offset: 3px;
}

/* ── Responsive ─────────────────────────────────────────────────────────── */
@media (max-width: 991.98px) {
	.season-pill {
		padding: 0.48rem 0.78rem 0.68rem;
	}
}

@media (max-width: 767.98px) {
	.season-rail-shell,
	.season-timeline-shell {
		gap: 0;
		margin-inline: -0.75rem;
	}

	.season-rail,
	.season-timeline {
		padding-inline: 0.75rem;
		scroll-padding-inline: 0.75rem;
	}

	.season-rail-arrow {
		display: none;
	}

	.season-rail-fade {
		width: 1.75rem;
	}

	.season-pill {
		min-height: 2.4rem;
		padding: 0.48rem 0.72rem 0.65rem;
		font-size: 0.8125rem;
	}

	.season-pill-count {
		font-size: 0.68rem;
	}

	.season-step {
		flex-basis: 5.5rem;
	}

	.season-step-dot {
		width: 2.15rem;
		height: 2.15rem;
		font-size: 0.75rem;
	}

	.season-step-label {
		font-size: 0.72rem;
	}

	.season-step-meta {
		font-size: 0.62rem;
	}
}

@media (max-width: 575.98px) {
	.season-card {
		min-height: 6.3rem;
		padding: 0.65rem 0.75rem 0.95rem;
		border-radius: 0.85rem;
	}

	.season-card-number {
		margin: 0.25rem 0 0.45rem;
		font-size: 1.6rem;
	}

	.season-card-kicker {
		font-size: 0.6rem;
		letter-spacing: 0.1em;
	}

	.season-card-foot {
		font-size: 0.68rem;
	}

	.season-card-bar {
		left: 0.75rem;
		right: 0.75rem;
		bottom: 0.45rem;
	}
}
</style>
