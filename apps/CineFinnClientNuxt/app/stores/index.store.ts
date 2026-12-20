import type { WatchHistory } from '@cinefinn/types';
import type { DetailedSeason, DetailedEpisode, WatchableEntity, DetailedSeries, DetailedSeriesOverview, DetailedMovie, FrontendSeries, Season, SeasonProgress } from '@cinefinn/types/models/media';
import { tryCatch } from '@cinefinn/utilities/tryCatch';
import type { FetchError } from 'ofetch';

/**
 * The Time delta until a new index can be loaded
 */
const LOADING_INDEX_TIMEOUT = 15 * 60 * 1000;

export const useIndexStore = defineStore('index', {
    state: () => ({
        loading: false,
        series: shallowRef<FrontendSeries[]>([]),
        lastTimeSeriesFetched: -1,
        detailedSerie: null as DetailedSeriesOverview | null,
        detailedSeasons: [] as DetailedSeason[],
        detailedMovies: [] as DetailedMovie[],
        selectedEntity: null as DetailedEpisode | DetailedMovie | null,
        selectedWatchableEntity: null as WatchableEntity | null,
        detailedPrefetchedSeriesObj: {} as { [key: string]: DetailedSeriesOverview | true | undefined; },
        watchHistoryPreteched: {} as { [key: string]: WatchHistory[] | true | undefined; },
        watchHistory: [] as WatchHistory[],
        /** Series whose overview is currently represented by `detailedSerie`. */
        activeSeriesUUID: null as string | null,
        /** In-flight season requests, keyed by season UUID. */
        seasonPromises: {} as Record<string, Promise<DetailedSeason | null> | undefined>,
        /** Failed season requests, keyed by season UUID. */
        seasonErrors: {} as Record<string, true | undefined>,
        /** Compact progress summary for seasons that are not loaded in full. */
        seasonProgress: {} as Record<string, SeasonProgress | undefined>,
        overviewRequestId: 0,
        overviewError: '',
    }),
    getters: {
        seriesById: (state) => {
            return new Map(state.series.map((s) => [s.UUID, s]));
        },
    },
    actions: {
        /**
         * @param force By default the function checks wether the last fetch is over 15 minutes ago. Using this you can bypass this check
         */
        async loadSeries(force: boolean = false) {
            if (this.lastTimeSeriesFetched == -1) {
                //If first fetch then manually set the first load so that it forces a first load
                this.lastTimeSeriesFetched = Date.now() - LOADING_INDEX_TIMEOUT;
            }
            if (force != false && Date.now() - this.lastTimeSeriesFetched >= LOADING_INDEX_TIMEOUT) return;

            this.loading = true;
            const { data, error } = await tryCatch.withError<FetchError>()(() => $fetch<FrontendSeries[]>(`${useAPIURL()}/index`, {
                method: 'GET',
                headers: {
                    'auth-token': useAuthStore().authToken,
                },
            }));
            if (error) {
                this.loading = false;
            } else {
                this.lastTimeSeriesFetched = Date.now();
                this.series = data!;
                this.loading = false;
            }
        },
        /**
         * Load the lightweight watch overview. Only the first seasons and the
         * movies contain detailed watchable entities; all other seasons are
         * represented by metadata and can be loaded through `ensureSeasonLoaded`.
         */
        async loadWatchOverview(seriesID: string, options: { episodeUUID?: string | null; seasonUUID?: string | null; } = {}) {
            const requestId = ++this.overviewRequestId;
            const hasTargetSeason = Boolean(options.episodeUUID || options.seasonUUID);
            this.loading = true;
            this.overviewError = '';

            if (this.activeSeriesUUID !== seriesID) {
                this.activeSeriesUUID = seriesID;
                this.detailedSerie = null;
                this.detailedSeasons = [];
                this.detailedMovies = [];
                this.selectedEntity = null;
                this.selectedWatchableEntity = null;
                this.seasonPromises = {};
                this.seasonErrors = {};
                this.seasonProgress = {};
            }

            const { data, error } = await tryCatch<Promise<DetailedSeriesOverview | null>, Error>(async () => {
                const prefetched = this.detailedPrefetchedSeriesObj[seriesID];
                let overview: DetailedSeriesOverview;

                if (!hasTargetSeason && prefetched !== undefined && prefetched !== true) {
                    overview = prefetched;
                    delete this.detailedPrefetchedSeriesObj[seriesID];
                } else {
                    const query: Record<string, string> = {};
                    if (options.episodeUUID) query.episode = options.episodeUUID;
                    if (options.seasonUUID) query.season = options.seasonUUID;

                    overview = await $fetch<DetailedSeriesOverview>(`${useAPIURL()}/index/${seriesID}/watch`, {
                        method: 'GET',
                        headers: {
                            'auth-token': useAuthStore().authToken,
                        },
                        query,
                    });
                }

                if (requestId !== this.overviewRequestId) return null;

                this.detailedSerie = overview;
                this.detailedMovies = overview.movies;
                this.detailedSeasons = [...overview.detailedSeasons].sort((a, b) => a.season_IDX - b.season_IDX);
                this.seasonPromises = {};
                this.seasonErrors = {};

                this.ensureSeriesInList(overview);
                return overview;
            });

            if (requestId !== this.overviewRequestId) return null;
            this.loading = false;
            if (error) {
                this.overviewError = error instanceof Error ? error.message : String(error);
                console.log(`Failed to load watch overview for ${seriesID}`, error);
                return null;
            }
            return data;
        },
        async ensureSeasonLoaded(seriesID: string, seasonUUID: string) {
            if (!seasonUUID) return null;
            if (this.activeSeriesUUID !== seriesID) return null;

            const loadedSeason = this.detailedSeasons.find((season) => season.UUID === seasonUUID);
            if (loadedSeason) {
                delete this.seasonErrors[seasonUUID];
                return loadedSeason;
            }

            const pendingRequest = this.seasonPromises[seasonUUID];
            if (pendingRequest) return pendingRequest;

            delete this.seasonErrors[seasonUUID];
            const promise = (async (): Promise<DetailedSeason | null> => {
                const { data: season, error } = await tryCatch.withError<FetchError>()(() => $fetch<DetailedSeason>(`${useAPIURL()}/index/${seriesID}/seasons/${seasonUUID}`, {
                    method: 'GET',
                    headers: {
                        'auth-token': useAuthStore().authToken,
                    },
                }));

                if (error) {
                    if (this.activeSeriesUUID === seriesID) {
                        this.seasonErrors[seasonUUID] = true;
                    }
                    console.log(`Failed to load season ${seasonUUID} for ${seriesID}`, error);
                    return null;
                }
                if (season == null || this.activeSeriesUUID !== seriesID) return null;

                const otherSeasons = this.detailedSeasons.filter((existing) => existing.UUID !== seasonUUID);
                this.detailedSeasons = [...otherSeasons, season].sort((a, b) => a.season_IDX - b.season_IDX);
                return season;
            })().finally(() => {
                delete this.seasonPromises[seasonUUID];
            });

            this.seasonPromises[seasonUUID] = promise;
            return promise;
        },
        prefetchSeason(seriesID: string, seasonUUID: string) {
            if (!seasonUUID) return;
            if (this.detailedSeasons.some((season) => season.UUID === seasonUUID)) return;
            if (this.seasonPromises[seasonUUID]) return;
            void this.ensureSeasonLoaded(seriesID, seasonUUID);
        },
        async loadSeasonProgress(seriesID: string) {
            if (useAuthStore().loggedIn === false) {
                this.seasonProgress = {};
                return;
            }

            const { data, error } = await tryCatch.withError<FetchError>()(() => $fetch<SeasonProgress[]>(`${useAPIURL()}/watch/seriesProgress/${seriesID}`, {
                method: 'GET',
                headers: {
                    'auth-token': useAuthStore().authToken,
                },
            }));
            if (error) {
                console.log(`Failed to load season progress for ${seriesID}`, error);
                return;
            }
            if (this.activeSeriesUUID !== seriesID) return;
            this.seasonProgress = Object.fromEntries(data!.map((season) => [season.season_UUID, season]));
        },
        ensureSeriesInList(detailedSeries: DetailedSeries | DetailedSeriesOverview) {
            if (this.series.some((s) => s.UUID === detailedSeries.UUID)) return;
            this.series.push(this.detailedSeriesToFrontendSeries(detailedSeries));
        },
        async prefetchSeries(seriesID: string) {
            if (this.detailedPrefetchedSeriesObj[seriesID]) {
                return;
            }
            this.detailedPrefetchedSeriesObj[seriesID] = true;
            //Prefetch the lightweight watch overview, not the full series payload.
            //TODO: Convert this to the inline trycatch
            try {
                const serieResponse = await $fetch<DetailedSeriesOverview>(useAPIURL() + '/index/' + seriesID + '/watch', {
                    headers: {
                        'auth-token': useAuthStore().authToken,
                    },
                });
                if (typeof Image !== 'undefined') {
                    const img = new Image();
                    const url = new URL(useAPIURL() + `/images/${seriesID}/cover.jpg`);
                    url.searchParams.append('auth-token', useAuthStore().authToken);
                    img.src = url.href;
                }
                this.detailedPrefetchedSeriesObj[seriesID] = serieResponse;
            } catch (error) {
                delete this.detailedPrefetchedSeriesObj[seriesID];
                console.log(`Failed to prefetch series ${seriesID}`, error);
            }

            //Prefetch WatchHistory
            this.watchHistoryPreteched[seriesID] = true;
            //TODO: Convert this to the inline trycatch
            try {
                const watchHistoryresponse = await $fetch<WatchHistory[]>(`${useAPIURL()}/watch/info/${seriesID}`, {
                    method: 'GET',
                    headers: {
                        'auth-token': useAuthStore().authToken,
                    },
                });
                this.watchHistoryPreteched[seriesID] = watchHistoryresponse;
            } catch (error) {
                delete this.watchHistoryPreteched[seriesID];
                console.log(`Failed to prefetch watch history for ${seriesID}`, error);
            }
        },
        async loadWatchHistory(seriesID: string) {
            if (useAuthStore().loggedIn === false) return;
            if (this.watchHistoryPreteched[seriesID] !== undefined && this.watchHistoryPreteched[seriesID] !== true) {
                this.watchHistory = this.watchHistoryPreteched[seriesID];
                this.watchHistoryPreteched = {};
                return;
            }
            //TODO: Convert this to the inline trycatch
            const response = await $fetch<WatchHistory[]>(`${useAPIURL()}/watch/info/${seriesID}`, {
                method: 'GET',
                headers: {
                    'auth-token': useAuthStore().authToken,
                },
            });
            this.watchHistory = response;
        },
        async updateWatchList(watchList: WatchHistory[]) {
            //Taking the old watchlist basically deduplcating it by the history uuid and splicing it with the new one.
            // So we take the difference, this prevents overwriting when multiple tabs are open at different serieses
            this.watchHistory = [
                ...this.watchHistory.filter((wh: WatchHistory) => !watchList.some(w => w.UUID === wh.UUID)),
                ...watchList,
            ]

            // watchList.forEach(w => {
            //     let index = this.watchHistory.findIndex(wh => w.UUID === wh.UUID);
            //     if (index === -1) {
            //         this.watchHistory.push(w);
            //     } else {
            //         this.watchHistory[index] = w;
            //     }
            // });
            // this.watchHistory.push(...deduplicated);
        },
        setSelectedWatchableEntityUUID(entityUUID: string | null, language?: string) {
            // console.log('setSelectedWatchableEntityUUID', entityUUID);

            const preferredLanguageList = ['GerDub', 'EngDub', 'GerSub', 'EngSub'];
            let entity: DetailedMovie | DetailedEpisode | null = null;
            if (entityUUID?.startsWith('MO-')) {
                // ?? null — the find may legitimately miss (stale id); '!' would
                // put undefined into state and break downstream null checks.
                entity = this.detailedMovies.find((m) => m.UUID === entityUUID) ?? null;
            }
            if (entityUUID?.startsWith('EP-')) {
                // console.log('Is Episode', this.detailedSeasons);

                entity = this.detailedSeasons.map(s => s.episodes).flat().find((e) => e.UUID === entityUUID) ?? null;
            }

            this.selectedEntity = entity;

            // console.log('selectedEntity', entity);

            if (!entity) {
                this.selectedWatchableEntity = null;
                return;
            }


            let preferredLanguage = preferredLanguageList.find(l => entity.watchableEntitys.find(we => we.lang === l));
            if (this.selectedWatchableEntity != null) {
                if (entity.watchableEntitys.find(we => we.lang === this.selectedWatchableEntity!.lang)) {
                    preferredLanguage = this.selectedWatchableEntity!.lang;
                }
            }

            if (language) {
                if (entity.watchableEntitys.find(we => we.lang === language)) {
                    preferredLanguage = language;
                }
            }

            // Fall back to null if we have some stale data that actually does not exist
            this.selectedWatchableEntity = entity.watchableEntitys.find(we => we.lang === preferredLanguage) ?? null;
        },
        async reloadSeries(series: FrontendSeries[]) {
            this.series = series;
            this.detailedPrefetchedSeriesObj = {};
            if (this.detailedSerie != null) {
                const seriesUUID = this.detailedSerie.UUID;
                const selectedEntityUUID = this.selectedEntity?.UUID ?? null;
                const selectedEpisodeUUID = selectedEntityUUID?.startsWith('EP-') ? selectedEntityUUID : null;

                await this.loadWatchOverview(seriesUUID, { episodeUUID: selectedEpisodeUUID });
                this.setSelectedWatchableEntityUUID(selectedEntityUUID);
                if (useAuthStore().loggedIn) {
                    this.loadSeasonProgress(seriesUUID);
                }
            }
        },
        async markSeasonWatched(seasonUUID: string, watched: boolean) {
            const { $swal } = useNuxtApp();
            const { data, error } = await tryCatch.withError<FetchError>()(() => $fetch<DetailedSeason[]>(`${useAPIURL()}/watch/markSeason/${seasonUUID}/${watched}`, {
                method: 'POST',
                headers: {
                    'auth-token': useAuthStore().authToken,
                },
            }));
            if (error) {
                console.log(error);

                $swal.fire({
                    title: 'Error',
                    text: 'An error occurred while marking the season as ' + (watched ? 'watched' : 'unwatched'),
                    icon: 'error',
                    confirmButtonText: 'Ok',
                });
                return;
            }
        },
        async markMovieWatched(movieUUID: string, watched: boolean, showError: boolean = true) {
            const { $swal } = useNuxtApp();
            const { data, error } = await tryCatch.withError<Error>()(() => $fetch<void>(`${useAPIURL()}/watch/markMovie/${movieUUID}/${watched}`, {
                method: 'POST',
                headers: {
                    'auth-token': useAuthStore().authToken,
                },
            }));
            if (error) {
                console.log(error);
                if (showError) {
                    $swal.fire({
                        title: 'Error',
                        text: 'An error occurred while marking the movie as ' + (watched ? 'watched' : 'unwatched'),
                        icon: 'error',
                        confirmButtonText: 'Ok',
                    });
                }
                return error;
            }
        },
        async markMoviesWatched(watched: boolean) {
            const { $swal } = useNuxtApp();
            let errored = new Set<string>();
            for (const movie of this.detailedMovies) {
                const result = await this.markMovieWatched(movie.UUID, watched, false);
                if (result instanceof Error) {
                    errored.add(movie.UUID);
                }
            }
            if (errored.size > 0) {
                $swal.fire({
                    title: 'Error',
                    text: 'An error occurred while marking the movies as ' + (watched ? 'watched' : 'unwatched') + ' for ' + [...errored].join(', '),
                    icon: 'error',
                    confirmButtonText: 'Ok',
                });
            }
        },
        async updateSeries(seriesID: string, series: any) {
            const { $swal } = useNuxtApp();
            const { data, error } = await tryCatch.withError<FetchError>()(() => $fetch<void>(`${useAPIURL()}/index/${seriesID}`, {
                method: 'PATCH',
                body: JSON.stringify(series),
                headers: {
                    'auth-token': useAuthStore().authToken,
                },
            }));
            if (error) {
                console.log(error);

                $swal.fire({
                    toast: true,
                    position: 'top-end',
                    title: 'Error',
                    text: 'An error occurred while updating the series',
                    icon: 'error',
                    timer: 3000,
                    timerProgressBar: true,
                    showConfirmButton: false,
                });
                return;
            }
            $swal.fire({
                toast: true,
                position: 'top-end',
                title: 'Success',
                text: 'Series updated',
                icon: 'success',
                timer: 2000,
                timerProgressBar: true,
                showConfirmButton: false,
            });
        },
        detailedSeriesToFrontendSeries(detailedSeries: DetailedSeries | DetailedSeriesOverview) {
            return {
                UUID: detailedSeries.UUID || '',
                tags: detailedSeries.tags || [],
                title: detailedSeries.title || '',
                infos: detailedSeries.infos || {},
                refs: detailedSeries.refs || {},
                seasons: detailedSeries.seasons.map((season) => {
                    return {
                        UUID: season.UUID,
                        serie_UUID: season.serie_UUID,
                        season_IDX: season.season_IDX,
                        episodes: Array.isArray(season.episodes) ? season.episodes.length : season.episodes,
                    } satisfies Season;
                }),
                movies: detailedSeries.movies.map((movie) => ({
                    UUID: movie.UUID,
                    primaryName: movie.primaryName,
                    serie_UUID: movie.serie_UUID,
                    movie_IDX: movie.movie_IDX,
                })),
                created_at: detailedSeries.created_at || 0,
                updated_at: detailedSeries.updated_at || 0,
            } satisfies FrontendSeries;
        },
    }
});