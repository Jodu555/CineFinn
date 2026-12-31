<template>
	<main class="calendar-page container-fluid">
		<header class="d-flex align-items-center justify-content-between gap-2 mb-4">
			<div class="d-flex align-items-center gap-3">
				<h1 class="d-flex align-items-center gap-2 gap-sm-3 mb-0">
					<font-awesome-icon :icon="['fas', 'calendar-days']" />
					Release Calendar
				</h1>
				<span v-if="status === 'success'" class="release-count d-none d-sm-inline" aria-live="polite">
					{{ releaseCount }} {{ releaseCount === 1 ? 'release' : 'releases' }}
				</span>
			</div>

			<div class="d-flex align-items-center gap-4">
				<label class="form-check form-switch d-flex align-items-center gap-2 m-0">
					<input v-model="isCompact" class="form-check-input mt-0" type="checkbox" role="switch" />
					Compact
				</label>
				<div class="view-picker d-none d-lg-flex" role="group" aria-label="Calendar view">
					<button type="button" :aria-pressed="!listView" @click="listView = false">
						<font-awesome-icon :icon="['fas', 'table-cells-large']" /> Month
					</button>
					<button type="button" :aria-pressed="listView" @click="listView = true"><font-awesome-icon :icon="['fas', 'list']" /> List</button>
				</div>
			</div>
		</header>

		<div class="d-flex flex-wrap justify-content-between gap-3 mb-3">
			<div class="month-nav d-flex align-items-center gap-2">
				<h2 class="mb-0 me-auto me-lg-2" aria-live="polite">
					<span class="month-long">{{ currentMonthLabel }}</span>
					<span class="month-short">{{ currentDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) }}</span>
				</h2>
				<button type="button" class="control arrow" aria-label="Previous month" @click="changeMonth(-1)">
					<font-awesome-icon :icon="['fas', 'chevron-left']" />
				</button>
				<button type="button" class="control arrow" aria-label="Next month" @click="changeMonth(1)">
					<font-awesome-icon :icon="['fas', 'chevron-right']" />
				</button>
				<button type="button" class="control today-button" @click="goToToday">Today</button>
				<button
					type="button"
					class="control ms-lg-auto d-xl-none"
					:class="{ active: hasFilters }"
					:aria-expanded="filtersOpen"
					aria-controls="calendar-filters"
					aria-label="Filters"
					@click="filtersOpen = !filtersOpen"
				>
					<font-awesome-icon :icon="['fas', 'sliders']" />
					<span class="d-none d-sm-inline">Filters</span>
				</button>
			</div>

			<div id="calendar-filters" class="d-xl-flex flex-wrap align-items-center gap-2" :class="filtersOpen ? 'd-flex' : 'd-none'">
				<div v-if="availableLanguages.length" class="language-filters d-flex flex-wrap gap-2" role="group" aria-label="Languages">
					<label v-for="lang in availableLanguages" :key="lang" class="language" :data-lang="lang">
						<input v-model="selectedLanguages" class="visually-hidden" type="checkbox" :value="lang" />
						{{ lang }}
					</label>
				</div>
				<div v-if="availableLanguages.length" class="vr mx-2 align-self-center d-none d-xl-block"></div>
				<details v-if="availablePlaylists.length" ref="playlists" class="position-relative" @keydown.esc="closePlaylists" @focusout="onPlaylistFocusOut">
					<summary class="control" :class="{ active: !allPlaylistsSelected }">
						<font-awesome-icon :icon="['fas', 'bookmark']" />
						<span class="text-truncate">{{ playlistButtonText }}</span>
						<font-awesome-icon :icon="['fas', 'chevron-down']" size="xs" />
					</summary>
					<div class="playlist-menu shadow-lg p-2" role="group" aria-label="Playlists">
						<label class="fw-semibold">
							<input v-model="allPlaylistsSelected" class="form-check-input" type="checkbox" />
							All playlists
						</label>
						<hr class="my-1" />
						<label v-for="playlist in availablePlaylists" :key="playlist.UUID">
							<input v-model="selectedPlaylists" class="form-check-input" type="checkbox" :value="playlist.UUID" />
							{{ playlist.name }}
						</label>
						<label>
							<input v-model="includeUnlisted" class="form-check-input" type="checkbox" />
							Not in a playlist
						</label>
					</div>
				</details>
				<button v-if="authStore.loggedIn" type="button" class="control" :aria-pressed="filterWatched" @click="filterWatched = !filterWatched">
					<font-awesome-icon :icon="['fas', 'eye']" /> Watched only
				</button>
				<div class="btn-group" role="group" aria-label="Release status">
					<button type="button" class="btn control" :aria-pressed="releaseFilter === 'both'" @click="releaseFilter = 'both'">Both</button>
					<button type="button" class="btn control" :aria-pressed="releaseFilter === 'released'" @click="releaseFilter = 'released'">
						<font-awesome-icon :icon="['fas', 'play']" class="release-status released" size="sm" /> Released
					</button>
					<button type="button" class="btn control" :aria-pressed="releaseFilter === 'unreleased'" @click="releaseFilter = 'unreleased'">
						<font-awesome-icon :icon="['fas', 'clock']" class="release-status" size="sm" /> Unreleased
					</button>
				</div>
			</div>
		</div>

		<div v-if="authStore.loggedIn && playlistStore.error" class="alert alert-warning" role="alert">
			Couldn’t load your playlists.
			<button class="btn btn-link alert-link p-0" type="button" @click="playlistStore.loadPlaylists(true)">Retry playlists</button>
		</div>

		<div v-if="status === 'pending'" class="empty-state text-center py-5" role="status">Loading releases…</div>
		<div v-else-if="status === 'error'" class="empty-state text-center py-5" role="alert">
			<p v-if="getApiError(calendarError)?.code === errors.E_SCRAPER_NOT_CONNECTED">The release calendar is unavailable while the scraper is offline.</p>
			<p v-else>Couldn’t load the release calendar.</p>
			<button type="button" class="control mx-auto" @click="refresh()">
				<font-awesome-icon :icon="['fas', 'arrow-rotate-left']" /> Retry
			</button>
		</div>
		<div v-else-if="!showSchedule" class="empty-state text-center py-5" role="status">
			<font-awesome-icon :icon="['far', 'calendar']" size="2x" />
			<p class="my-3">{{ hasReleases ? 'No releases match your filters.' : `No releases scheduled for ${currentMonthLabel}.` }}</p>
			<button v-if="hasReleases" type="button" class="control mx-auto" @click="resetFilters">
				<font-awesome-icon :icon="['fas', 'arrow-rotate-left']" /> Reset filters
			</button>
			<button v-else type="button" class="control mx-auto" @click="goToToday">Back to today</button>
		</div>

		<div v-else class="schedule" :class="{ 'month-view': !listView, compact: isCompact }">
			<div v-for="name in weekDays" :key="name" class="weekday" aria-hidden="true">{{ name }}</div>
			<section
				v-for="day in visibleDays"
				:key="day.label"
				class="day"
				:class="{ outside: !day.inMonth, today: day.isToday, empty: !day.events.length }"
				:aria-label="day.label"
				:aria-current="day.isToday ? 'date' : undefined"
			>
				<div class="day-header d-flex align-items-center gap-2">
					<h3 class="mb-0">
						<span class="day-number">{{ day.date.getDate() }}</span>
						<span class="day-name">{{ day.label }}</span>
					</h3>
					<span v-if="day.isToday" class="today-label">Today</span>
					<button v-if="showMonthGrid && day.events.length > dayPreviewLimit" type="button" class="more" aria-haspopup="dialog" @click="openDay(day)">
						+{{ day.events.length - dayPreviewLimit }} more
					</button>
				</div>

				<component
					v-for="(event, index) in day.events"
					:is="showMonthGrid ? 'button' : 'div'"
					:key="event.UUID"
					class="release"
					:class="{ 'd-lg-none': showMonthGrid && index >= dayPreviewLimit }"
					v-bind="showMonthGrid ? { type: 'button', 'aria-haspopup': 'dialog', onClick: () => openDay(day) } : {}"
				>
					<img v-if="!isCompact && event.image" class="cover" :src="event.image" loading="lazy" alt="" @error="hideBrokenCover" />
					<span class="episode" :title="event.releaseLabel">
						<span class="release-status" :class="{ released: event.released }" role="img" :aria-label="event.releaseLabel">
							<font-awesome-icon :icon="['fas', event.released ? 'play' : 'clock']" />
						</span>
						<NuxtLink
							v-if="!showMonthGrid && event.watchLink"
							:to="event.watchLink"
							class="stretched-link text-reset text-decoration-none"
							:aria-label="`Watch ${event.title}, ${event.label}`"
						>
							{{ event.shortLabel }}
						</NuxtLink>
						<template v-else>{{ event.shortLabel }}</template>
					</span>
					<span v-if="event.watched" class="watched" title="Watched">
						<font-awesome-icon :icon="['fas', 'check']" />
						<span class="visually-hidden">Watched</span>
					</span>
					<span v-if="showMonthGrid" class="release-title">{{ event.title }}</span>
					<NuxtLink v-else class="release-title series-link" :to="event.seriesLink">{{ event.title }}</NuxtLink>
					<span class="languages">
						<span v-for="lang in event.languages" :key="lang" class="language" :data-lang="lang">{{ lang }}</span>
					</span>
					<span v-if="event.playlistNames" class="release-playlist text-truncate" :title="event.playlistNames">
						<font-awesome-icon :icon="['fas', 'bookmark']" class="me-2" />{{ event.playlistNames }}
					</span>
				</component>
			</section>
		</div>

		<dialog ref="dayDialog" aria-labelledby="day-title" @click.self="dayDialog?.close()" @close="activeDate = null">
			<div v-if="activeDay" class="p-3 p-sm-4">
				<header class="d-flex justify-content-between align-items-center gap-3 mb-3">
					<h2 id="day-title" class="mb-0">{{ activeDay.label }}</h2>
					<button type="button" class="control arrow" aria-label="Close" @click="dayDialog?.close()">
						<font-awesome-icon :icon="['fas', 'xmark']" />
					</button>
				</header>
				<article v-for="event in activeDay.events" :key="event.UUID" class="d-flex align-items-center gap-3">
					<img v-if="event.image" :src="event.image" class="rounded-3" alt="" @error="hideBrokenCover" />
					<div>
						<h3 class="h6 fw-bold">
							<NuxtLink class="series-link" :to="event.seriesLink">{{ event.title }}</NuxtLink>
						</h3>
						<div class="small mb-2">
							<NuxtLink v-if="event.watchLink" :to="event.watchLink">{{ event.label }}</NuxtLink>
							<span v-else>{{ event.label }}</span>
							<span v-if="event.watched" class="text-success-emphasis ms-2"><font-awesome-icon :icon="['fas', 'check']" /> Watched</span>
							<span v-else-if="event.watched_percent > 0" class="text-secondary-emphasis ms-2">{{ Math.round(event.watched_percent) }}% watched</span>
						</div>
						<div class="languages">
							<span class="release-status" :class="{ released: event.released }">
								<font-awesome-icon :icon="['fas', event.released ? 'play' : 'clock']" />
								{{ event.releaseLabel }}
							</span>
							<span v-for="lang in event.languages" :key="lang" class="language" :data-lang="lang">{{ lang }}</span>
						</div>
						<div v-if="event.playlistNames" class="small text-secondary-emphasis mt-2">
							<font-awesome-icon :icon="['fas', 'bookmark']" class="me-1" /> {{ event.playlistNames }}
						</div>
					</div>
				</article>
			</div>
		</dialog>
	</main>
</template>

<script lang="ts" setup>
import type { CalendarEvent, FrontendPlaylist, FrontendSeries } from '@cinefinn/types';
import { errors } from '@cinefinn/types/shared';
import { onClickOutside, useIntervalFn, useMediaQuery, useMounted } from '@vueuse/core';

definePageMeta({ middleware: 'may-auth' });
useSeoMeta({ title: 'Cinema | Release Calendar' });

const authStore = useAuthStore();
const indexStore = useIndexStore();
const playlistStore = usePlaylistStore();
const apiURL = useAPIURL();
const { decideSeriesImage } = useSeriesImage();
const weekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

type CalendarResponse = { events: CalendarEvent[]; index?: FrontendSeries[] };

const [{ data: calendar, status, error: calendarError, refresh }] = await Promise.all([
	useFetch<CalendarResponse>(`${apiURL}/calendar`, {
		key: `calendar-${authStore.user?.UUID ?? 'guest'}`,
		headers: authStore.loggedIn ? { 'auth-token': authStore.authToken } : undefined,
		server: true,
		default: () => ({ events: [], index: [] }),
	}),
	authStore.loggedIn ? callOnce('calendar-playlists', () => playlistStore.loadPlaylists(), { mode: 'navigation' }) : undefined,
]);

// Guests receive the calendar's series; signed-in users already have the full index.
const seriesById = computed(() => {
	const index = calendar.value.index;
	return index?.length ? new Map(index.map((series) => [series.UUID, series])) : indexStore.seriesById;
});
const availableLanguages = computed(() => [...new Set(calendar.value.events.flatMap((event) => event.languages))].sort());
const availablePlaylists = computed(() => (authStore.loggedIn && !playlistStore.error ? playlistStore.playlists : []));
const playlistsBySeries = computed(() => {
	const memberships = new Map<string, FrontendPlaylist[]>();
	for (const playlist of availablePlaylists.value) {
		for (const seriesId of playlist.items) {
			const lists = memberships.get(seriesId);
			if (lists) lists.push(playlist);
			else memberships.set(seriesId, [playlist]);
		}
	}
	return memberships;
});

// Group releases by UTC day during hydration, then use the viewer's local time.
const mounted = useMounted();
const now = useState('calendar-now', () => Date.now());
function calendarDate(timestamp: number) {
	const date = new Date(timestamp);
	return mounted.value ? date : new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
const today = computed(() => calendarDate(now.value));
const currentDate = ref(today.value);
const currentMonthLabel = computed(() => currentDate.value.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
const isCompact = ref(false);
const dayPreviewLimit = computed(() => (isCompact.value ? 3 : 2));
const listView = ref(false);
const desktop = useMediaQuery('(min-width: 992px)');
const showMonthGrid = computed(() => !listView.value && (!mounted.value || desktop.value));
const filtersOpen = ref(false);
const selectedLanguages = ref([...availableLanguages.value]);
const releaseFilter = ref<'both' | 'released' | 'unreleased'>('both');
const filterWatched = ref(false);
const selectedPlaylists = ref(availablePlaylists.value.map((playlist) => playlist.UUID));
const includeUnlisted = ref(true);
const playlists = useTemplateRef('playlists');

const allPlaylistsSelected = computed({
	get: () => includeUnlisted.value && selectedPlaylists.value.length === availablePlaylists.value.length,
	set: (all: boolean) => {
		selectedPlaylists.value = all ? availablePlaylists.value.map((playlist) => playlist.UUID) : [];
		includeUnlisted.value = all;
	},
});

watch(availableLanguages, (languages, previous) => {
	selectedLanguages.value = languages.filter((lang) => !previous.includes(lang) || selectedLanguages.value.includes(lang));
});

watch(availablePlaylists, () => {
	allPlaylistsSelected.value = true;
});

const playlistButtonText = computed(() => {
	if (allPlaylistsSelected.value) return 'All playlists';
	if (!selectedPlaylists.value.length) return includeUnlisted.value ? 'Not in a playlist' : 'No playlists';
	if (includeUnlisted.value) return `${selectedPlaylists.value.length + 1} selected`;
	if (selectedPlaylists.value.length === 1) return availablePlaylists.value.find((playlist) => playlist.UUID === selectedPlaylists.value[0])?.name;
	return `${selectedPlaylists.value.length} playlists`;
});

const allLanguagesSelected = computed(() => selectedLanguages.value.length === availableLanguages.value.length);
const hasFilters = computed(() => releaseFilter.value !== 'both' || filterWatched.value || !allPlaylistsSelected.value || !allLanguagesSelected.value);

function resetFilters() {
	selectedLanguages.value = [...availableLanguages.value];
	allPlaylistsSelected.value = true;
	releaseFilter.value = 'both';
	filterWatched.value = false;
}

function closePlaylists(event: Event) {
	if (!playlists.value?.open) return;
	if (event.type === 'keydown') playlists.value.querySelector('summary')?.focus();
	playlists.value.open = false;
}

function onPlaylistFocusOut(event: FocusEvent) {
	if (event.relatedTarget instanceof Node && !playlists.value?.contains(event.relatedTarget)) closePlaylists(event);
}
onClickOutside(playlists, closePlaylists);

function changeMonth(offset: number) {
	currentDate.value = new Date(currentDate.value.getFullYear(), currentDate.value.getMonth() + offset, 1);
}

function goToToday() {
	now.value = Date.now();
	currentDate.value = today.value;
}
onMounted(goToToday);
useIntervalFn(() => {
	now.value = Date.now();
}, 60_000);

const releasesByDate = computed(() => {
	const byDate = new Map<string, CalendarEvent[]>();
	for (const event of calendar.value.events) {
		const key = calendarDate(event.release_date).toDateString();
		const releases = byDate.get(key);
		if (releases) releases.push(event);
		else byDate.set(key, [event]);
	}
	for (const releases of byDate.values()) releases.sort((a, b) => a.release_date - b.release_date);
	return byDate;
});

function seriesCover(series?: FrontendSeries) {
	if (!series?.infos.image) return series?.infos.imageURL;
	return authStore.loggedIn ? decideSeriesImage(series) : `${apiURL}/images/${series.UUID}/cover.jpg`;
}

function dayEvents(releases: CalendarEvent[]) {
	const events = releases.map((event) => {
		const series = seriesById.value.get(event.serie_UUID);
		const seriesLink = `/watch/${event.serie_UUID}`;
		const memberships = playlistsBySeries.value.get(event.serie_UUID) ?? [];
		const movie = event.season_IDX === 0;
		const shortLabel = movie ? `Movie ${event.episode_IDX}` : `S${event.season_IDX} E${event.episode_IDX}`;
		// The API omits watchable IDs for guests, so use the scheduled time for them.
		const scheduledTimePassed = event.release_date <= now.value;
		const released = Boolean(event.watchable_UUID) || (!authStore.loggedIn && scheduledTimePassed);
		return {
			...event,
			title: series?.title ?? 'Unknown series',
			seriesLink,
			image: seriesCover(series),
			shortLabel,
			label: movie ? shortLabel : `Season ${event.season_IDX}, Episode ${event.episode_IDX}`,
			languages: [...new Set(event.languages)],
			memberships,
			playlistNames: memberships.map((playlist) => playlist.name).join(', '),
			released,
			releaseLabel: released ? 'Released' : scheduledTimePassed ? 'Awaiting release' : 'Upcoming',
			watched: event.watched_percent > 90,
			watchLink: event.watchable_UUID && {
				path: seriesLink,
				query: movie ? { movie: event.watchable_UUID } : { episode: event.watchable_UUID },
			},
		};
	});

	return events.filter((event) => {
		if (releaseFilter.value === 'released' && !event.released) return false;
		if (releaseFilter.value === 'unreleased' && event.released) return false;
		if (filterWatched.value && !event.watched) return false;
		if (!allLanguagesSelected.value && !event.languages.some((lang) => selectedLanguages.value.includes(lang))) return false;
		if (allPlaylistsSelected.value) return true;
		if (!event.memberships.length) return includeUnlisted.value;
		return event.memberships.some((playlist) => selectedPlaylists.value.includes(playlist.UUID));
	});
}

const dayFormatter = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const days = computed(() => {
	const year = currentDate.value.getFullYear();
	const month = currentDate.value.getMonth();
	const offset = (new Date(year, month, 1).getDay() + 6) % 7;
	const length = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7) * 7;

	return Array.from({ length }, (_, index) => {
		const date = new Date(year, month, index - offset + 1);
		const inMonth = date.getMonth() === month;
		const releases = releasesByDate.value.get(date.toDateString()) ?? [];
		return {
			date,
			inMonth,
			isToday: inMonth && date.toDateString() === today.value.toDateString(),
			label: dayFormatter.format(date),
			hasReleases: releases.length > 0,
			events: dayEvents(releases),
		};
	});
});

// Only the grid includes the neighboring dates that complete its first and last weeks.
const monthDays = computed(() => days.value.filter((day) => day.inMonth));
const visibleDays = computed(() => (showMonthGrid.value ? days.value : monthDays.value));
const releaseCount = computed(() => monthDays.value.reduce((count, day) => count + day.events.length, 0));
const hasReleases = computed(() => visibleDays.value.some((day) => day.hasReleases));
const showSchedule = computed(() => (showMonthGrid.value && !hasReleases.value) || visibleDays.value.some((day) => day.events.length));

type CalendarDay = (typeof days.value)[number];
const dayDialog = useTemplateRef('dayDialog');
const activeDate = ref<number | null>(null);
const activeDay = computed(() => days.value.find((day) => day.date.getTime() === activeDate.value));

async function openDay(day: CalendarDay) {
	activeDate.value = day.date.getTime();
	await nextTick();
	dayDialog.value?.showModal();
}

function hideBrokenCover(event: Event) {
	(event.target as HTMLImageElement).hidden = true;
}
</script>

<style lang="scss" scoped>
.calendar-page {
	--surface: #11111a;
	--line: rgba(255, 255, 255, 0.1);
	--muted: #a4a6ba;
	--blue: #3b82f6;
	max-width: 1680px;
	padding: 2rem clamp(1rem, 3.5vw, 4rem) 3rem;
	color: #eeeef5;
	font-family: 'DM Sans', var(--bs-body-font-family);

	h1,
	h2 {
		font-weight: 700;
		letter-spacing: -0.035em;
	}

	h1 {
		font-size: clamp(1.3rem, 2.4vw, 2.15rem);
		svg {
			color: var(--blue);
			font-size: 0.87em;
		}
	}

	h2 {
		font-size: 1.35rem;
	}

	button,
	.release:has(.stretched-link),
	summary,
	label {
		cursor: pointer;
		transition:
			background-color 0.18s,
			border-color 0.18s,
			color 0.18s;
	}

	button,
	summary {
		color: inherit;
		background: transparent;
		border: 0;
	}

	:focus-visible,
	.language:has(:focus-visible) {
		outline: 2px solid #8ab4ff;
		outline-offset: 3px;
	}
}

.month-short {
	display: none;
}

.release-count,
.form-switch {
	font-size: 0.85rem;
	font-weight: 500;
	color: var(--muted);
}

.release-count {
	padding: 0.25rem 0.65rem;
	border-radius: 2rem;
	background: rgba(255, 255, 255, 0.065);
}

.form-switch .form-check-input {
	width: 2.25em;
	height: 1.25em;
	cursor: pointer;
	&:not(:checked) {
		background-color: #373847;
	}
}

.view-picker,
.calendar-page .control,
.language-filters .language {
	border: 1px solid var(--line);
	background: var(--surface);
}

.view-picker,
.control {
	border-radius: 0.55rem;
}

.control,
.view-picker button,
.language {
	display: inline-flex;
	align-items: center;
	gap: 0.5rem;
	font-size: 0.84rem;
	font-weight: 500;
	white-space: nowrap;
}

.view-picker {
	padding: 3px;
	button {
		color: var(--muted);
		padding: 0.45rem 0.95rem;
		border-radius: 0.4rem;
		&:hover {
			color: white;
		}
		&[aria-pressed='true'] {
			background: var(--bs-primary);
			color: white;
		}
	}
}

.calendar-page .control {
	height: 2.25rem;
	padding: 0 0.8rem;
	color: #d7d8e4;

	&:hover,
	&[aria-expanded='true'] {
		background: #21212f;
		border-color: rgba(255, 255, 255, 0.22);
	}

	&.active,
	&[aria-pressed='true'],
	&.today-button {
		background: rgba(var(--bs-primary-rgb), 0.12);
		border-color: rgba(var(--bs-primary-rgb), 0.4);
		color: #8ab4ff;
		&:hover {
			background: rgba(var(--bs-primary-rgb), 0.24);
		}
	}

	&.arrow {
		width: 2.25rem;
		padding: 0;
		justify-content: center;
		flex-shrink: 0;
	}
}

.vr {
	height: 1.5rem;
	opacity: 0.15;
}

.language {
	&[data-lang='EngDub'] {
		--color: #60a5ff;
	}
	&[data-lang^='EngSub'] {
		--color: #38d6b1;
	}
	&[data-lang='GerDub'] {
		--color: #b393ff;
	}
	&[data-lang^='GerSub'] {
		--color: #ffbf5d;
	}
	&[data-lang='JapDub'] {
		--color: #ff778e;
	}

	&::before {
		content: '';
		width: 0.5em;
		height: 0.5em;
		border-radius: 50%;
		background: var(--color);
	}
}

.language-filters .language {
	border-radius: 2rem;
	padding: 0.42rem 0.72rem;
	font-size: 0.8rem;
	color: var(--muted);
	user-select: none;

	&:has(:checked) {
		color: var(--color);
		border-color: color-mix(in srgb, var(--color) 27%, transparent);
		background: color-mix(in srgb, var(--color) 10%, transparent);
	}
	&:not(:has(:checked))::before {
		background: transparent;
		border: 1px solid currentColor;
	}
	&:hover,
	&:has(:checked):hover {
		border-color: var(--color);
	}
}

summary {
	max-width: 11rem;
	&::-webkit-details-marker {
		display: none;
	}
}

.playlist-menu {
	position: absolute;
	right: 0;
	top: calc(100% + 0.5rem);
	z-index: 2;
	width: 15rem;
	max-height: 18rem;
	overflow: auto;
	background: #191923;
	border: 1px solid var(--line);
	border-radius: 0.75rem;
	font-size: 0.875rem;

	label {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		padding: 0.5rem;
		border-radius: 0.4rem;
		overflow-wrap: anywhere;
		&:hover {
			background: rgba(255, 255, 255, 0.07);
		}
	}
	input {
		margin: 0;
	}
}

/* Agenda on small screens and in List view. */
.weekday,
.more,
.empty,
.outside,
.day-number,
.release-playlist {
	display: none;
}
.empty-state {
	color: var(--muted);
}
.day-header {
	margin: 1.5rem 0 0.6rem;
	h3 {
		font-size: 0.95rem;
		font-weight: 600;
	}
	&::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--line);
	}
}

.today-label {
	color: #8ab4ff;
	font-weight: 600;
	font-size: 0.76rem;
}

.calendar-page .release {
	display: grid;
	grid-template-columns: auto 1fr auto auto;
	grid-template-areas:
		'cover title title title'
		'cover languages episode watched';
	align-items: center;
	gap: 0.35rem 0.85rem;
	position: relative;
	isolation: isolate;
	width: 100%;
	padding: 0.7rem;
	border-radius: 0.65rem;
	background: #191926;
	color: white;
	text-align: left;
	&:is(button, :has(.stretched-link)):hover {
		background: #222235;
	}
}

.release + .release {
	margin-top: 0.45rem;
}
.cover {
	grid-area: cover;
	width: 3.5rem;
	height: 4.75rem;
	object-fit: cover;
	border-radius: 0.35rem;
}

.release-title {
	grid-area: title;
	align-self: end;
	overflow-wrap: anywhere;
	font-weight: 650;
	line-height: 1.3;
}

.series-link {
	color: inherit;
	text-decoration: none;
	&:hover,
	&:focus-visible {
		color: #8ab4ff;
		text-decoration: underline;
		text-underline-offset: 0.18em;
	}
}

/* Keep just the series name above the episode link that covers the row. */
.release-title.series-link {
	justify-self: start;
	z-index: 2;
}

.languages {
	display: flex;
	flex-wrap: wrap;
	gap: 0.25rem 0.65rem;
	.language {
		font-size: 0.78rem;
		gap: 0.3rem;
	}
}

.release .languages {
	grid-area: languages;
	align-self: start;
	color: #e4e4ee;
}
.episode {
	grid-area: episode;
	align-self: start;
	display: inline-flex;
	align-items: center;
	gap: 0.3rem;
	font-size: 0.8rem;
	font-weight: 600;
	white-space: nowrap;
}
.release-status {
	display: inline-flex;
	align-items: center;
	gap: 0.3rem;
	color: #ffbf5d;
	&.released {
		color: #34d399;
	}
}
dialog .release-status {
	font-size: 0.78rem;
	font-weight: 600;
}
.watched {
	grid-area: watched;
	align-self: start;
	display: grid;
	place-items: center;
	width: 1.2rem;
	height: 1.2rem;
	border-radius: 50%;
	background: #34d399;
	color: #062b22;
	font-size: 0.7rem;
}

.compact .release {
	padding-left: 0;
}

@media (min-width: 768px) {
	.schedule:not(.month-view) {
		.release {
			grid-template-columns: auto minmax(0, 1fr) 6rem 10rem minmax(7rem, 19%) 1.5rem;
			grid-template-areas: 'cover title episode languages playlist watched';
			padding-right: 1rem;
		}
		.release > * {
			align-self: center;
		}
		.release-playlist {
			display: block;
			grid-area: playlist;
			font-size: 0.84rem;
			color: var(--muted);
		}
		.cover {
			width: 2.5rem;
			height: 3.5rem;
		}
	}
}

/* Size each week independently so busy days don't stretch the whole month. */
@media (min-width: 992px) {
	.month-view {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 0.9rem;
		overflow: hidden;

		.weekday {
			display: block;
			padding: 0.85rem 0;
			background: rgba(255, 255, 255, 0.03);
			text-align: center;
			font-size: 0.73rem;
			font-weight: 650;
			letter-spacing: 0.09em;
			text-transform: uppercase;
			color: var(--muted);
		}

		.day {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: auto;
			grid-auto-rows: 1fr;
			row-gap: 0.4rem;
			min-height: 10rem;
			padding: 0.5rem;
			border-top: 1px solid var(--line);
			&:not(:nth-child(7n)) {
				border-right: 1px solid var(--line);
			}
			&.empty {
				color: var(--muted);
			}
			&.outside {
				background: rgba(0, 0, 0, 0.24);
				color: #626374;

				.cover {
					filter: brightness(0.5);
				}
			}
			&.today {
				background: rgba(var(--bs-primary-rgb), 0.11);
				outline: 1px solid var(--blue);
				outline-offset: -1px;
			}
		}

		.day-header {
			height: 1.6rem;
			margin: 0;
		}
		.day-name,
		.day-header::after {
			display: none;
		}
		.day-number {
			display: grid;
			place-items: center;
			width: 1.6rem;
			height: 1.6rem;
			font-size: 0.875rem;
		}
		.today .day-number {
			border-radius: 50%;
			background: var(--bs-primary);
			color: #fff;
		}
		.more {
			display: inline;
			margin-left: auto;
			padding: 0.25rem;
			white-space: nowrap;
			font-size: 0.73rem;
			font-weight: 600;
			color: #8ab4ff;
			&:hover {
				text-decoration: underline;
			}
		}

		.release {
			display: flex;
			flex-direction: column;
			align-items: start;
			justify-content: end;
			gap: 0.28rem;
			margin: 0;
			min-height: clamp(7.5rem, 8.6vw, 9rem);
			padding: 2rem 0.6rem 0.6rem;
			border-radius: 0.5rem;
			&:not(:only-of-type) {
				min-height: clamp(6.25rem, 6vw, 7rem);
			}
			@media (hover: hover) and (prefers-reduced-motion: no-preference) {
				transition:
					transform 0.2s ease,
					box-shadow 0.2s ease;
				&:hover {
					transform: scale(1.025);
					box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
				}
			}
			&:focus-visible {
				outline-offset: 1px;
			}
		}

		.cover,
		.release::before {
			position: absolute;
			inset: 0;
			width: 100%;
			height: 100%;
			border-radius: inherit;
			z-index: -1;
		}

		.cover {
			object-position: center 25%;
		}

		.release::before {
			content: '';
			z-index: 0;
			background: linear-gradient(0deg, #06060ff7, #06060fc9 35%, #06060f66 68%, transparent);
		}
		.release-title,
		.languages {
			position: relative;
			align-self: start;
		}
		.release-title {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			line-clamp: 2;
			-webkit-line-clamp: 2;
			overflow: hidden;
			font-size: clamp(0.78rem, 1vw, 0.9rem);
			font-weight: 700;
			text-shadow: 0 1px 3px #000;
		}
		.languages {
			column-gap: 0.5rem;
		}
		.language {
			font-size: 0.71rem;
		}
		.episode,
		.watched {
			position: absolute;
			top: 0.5rem;
		}
		.episode {
			left: 0.5rem;
			background: rgba(4, 4, 12, 0.83);
			border-radius: 0.3rem;
			padding: 0.12rem 0.4rem;
			font-size: 0.69rem;
		}
		.watched {
			right: 0.5rem;
		}

		&.compact {
			.day {
				grid-auto-rows: auto;
				align-content: start;
				min-height: 6rem;
			}
			.release {
				flex-flow: row wrap;
				justify-content: start;
				align-items: center;
				min-height: 0;
				gap: 0.15rem 0.35rem;
				padding: 0.42rem;
				&::before {
					display: none;
				}
			}
			.release-title {
				order: -1;
				width: 100%;
				line-clamp: 1;
				-webkit-line-clamp: 1;
			}
			.watched + .release-title {
				padding-right: 1.3rem;
			}
			.languages {
				display: contents;
			}
			.language {
				gap: 0.2rem;
			}
			.episode {
				position: static;
				padding: 0;
				background: none;
				color: var(--muted);
			}
			.watched {
				top: 0.3rem;
				right: 0.4rem;
				background: none;
				color: #34d399;
			}
		}
	}
}

dialog {
	width: min(30rem, 95vw);
	padding: 0;
	color: inherit;
	background: var(--surface);
	border: 1px solid var(--line);
	border-radius: 1rem;
	&::backdrop {
		background: rgba(0, 0, 8, 0.7);
		backdrop-filter: blur(5px);
	}
	article + article {
		border-top: 1px solid var(--line);
		padding-top: 1rem;
		margin-top: 1rem;
	}
	img {
		width: 5.5rem;
		aspect-ratio: 2 / 3;
		object-fit: cover;
	}
	article {
		overflow-wrap: anywhere;
	}
}

@media (min-width: 1200px) and (max-width: 1319.98px) {
	.language-filters .language {
		padding-inline: 0.45rem;
	}
	.calendar-page .control:not(.arrow) {
		padding-inline: 0.55rem;
	}
}

@media (max-width: 1199.98px) {
	.month-nav {
		width: 100%;
	}
	.language-filters {
		width: 100%;
	}
	.playlist-menu {
		left: 0;
		right: auto;
	}
}

@media (min-width: 992px) and (max-width: 1199.98px) {
	.month-view {
		.day {
			padding: 0.35rem;
		}
		.release {
			padding: 2rem 0.4rem 0.4rem;
		}
		.episode {
			left: 0.35rem;
			padding-inline: 0.25rem;
			gap: 0.15rem;
			font-size: 0.65rem;
		}
		.watched {
			right: 0.35rem;
		}
		.languages {
			column-gap: 0.32rem;
		}
		.language {
			font-size: 0.65rem;
			gap: 0.2rem;
		}
		.today-label:has(+ .more) {
			display: none;
		}
	}
}

@media (max-width: 575.98px) {
	.calendar-page {
		padding-top: 1.25rem;
		h2 {
			font-size: 1.05rem;
		}
		.control:not(.arrow) {
			padding-inline: 0.6rem;
			font-size: 0.78rem;
		}
		.month-nav {
			gap: 0.35rem !important;
		}
		.control.arrow {
			width: 2rem;
		}
		.release {
			column-gap: 0.6rem;
		}
	}
	.form-switch {
		font-size: 0.78rem;
	}
	.release-title {
		font-size: 0.9rem;
	}
	.release .language {
		font-size: 0.7rem;
	}
}

@media (max-width: 359.98px) {
	.calendar-page h1 {
		font-size: 1.1rem;
	}
	.month-long {
		display: none;
	}
	.month-short {
		display: inline;
	}
}

@media (prefers-reduced-motion: reduce) {
	.calendar-page * {
		transition: none;
	}
}
</style>
