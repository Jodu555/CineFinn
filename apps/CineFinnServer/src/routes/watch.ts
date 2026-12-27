import { errors } from '@cinefinn/types/shared';
import { ApiError } from '../apiErrors.js';
import { Hono, type Context } from 'hono';
import { authFullMiddleware, authMiddleware, type AuthedVars } from '../middleware/auth.js';
import { episodesTable, moviesTable, seasonsTable, watchableEntitysTable, watchHistoryTable } from '../database.js';
import { getIO, isMovie, queryDatabase, watchableUUIDToWatchable, withSpan } from '../utils.js';
import type { Episode, Movie, SeasonProgress, WatchableEntity } from '@cinefinn/types/models/media';
import type { WatchHistory } from '@cinefinn/types/models/system';
import type { timestamped } from '@cinefinn/types/shared';
import { generateWatchHistoryID } from '../utils/IdGenerators.js';
import translationV1WatchString from '../utils/translationV1WatchString.js';

const watchTimeLimits = { minSeconds: 0, maxSeconds: 1_000_000 };

type WatchHistoryWithDetails = WatchHistory & {
    runtime: number;
    season_IDX: number;
    episode_IDX: number;
    movie_IDX: number;
};

/**
 * Calculates the average runtime of the watchableEntities array if the array is empty it returns 300
 * If the runtime for a watchableEntity is -1 it will be counted as 500 as a sensible default value for the average calculation
 * @param watchableEntities Watchable Entitys on which the average needs to be calculated
 * @returns The Average number over the watchableEntities if the array is empty it returns 300
 */
export function getAverageRuntime(watchableEntities: WatchableEntity[]) {
    if (watchableEntities.length > 0) {
        const averageRuntime = watchableEntities.map(we => {
            return we.runtime === -1 ? 500 : we.runtime;
        }).reduce((prev, curr) => prev + curr, 0) / watchableEntities.length;
        return averageRuntime;
    }
    return 300;
}

const router = new Hono()
    .get('/info/:seriesUUID', authMiddleware, async (c) => {
        const user = c.get('credentials').user;
        const seriesUUID = c.req.param('seriesUUID');
        const watchList = await watchHistoryTable.get({ series_UUID: seriesUUID, account_UUID: user.UUID, unique: true });
        return c.json(watchList);
    })
    .get('/seriesProgress/:seriesUUID', authMiddleware, async (c) => {
        const user = c.get('credentials').user;
        const seriesUUID = c.req.param('seriesUUID');

        const rows = await queryDatabase<{
            season_UUID: string;
            season_IDX: number;
            totalEpisodes: number;
            watchedEpisodes: number;
        }>(`
            SELECT
                s.UUID AS season_UUID,
                s.season_IDX AS season_IDX,
                COUNT(e.UUID) AS totalEpisodes,
                COALESCE(SUM(CASE
                    WHEN wh.watchable_UUID IS NOT NULL AND (
                        CASE
                            WHEN runtime.avg_runtime IS NULL OR runtime.avg_runtime <= 0 THEN wh.watchTime >= 500
                            ELSE wh.watchTime / runtime.avg_runtime > 0.9
                        END
                    ) THEN 1 ELSE 0
                END), 0) AS watchedEpisodes
            FROM seasons s
            LEFT JOIN episodes e ON e.season_UUID = s.UUID
            LEFT JOIN watchHistory wh ON wh.watchable_UUID = e.UUID AND wh.account_UUID = ?
            LEFT JOIN (
                SELECT e2.UUID AS episode_UUID, AVG(NULLIF(we.runtime, -1)) AS avg_runtime
                FROM episodes e2
                LEFT JOIN watchableEntitys we ON we.watchable_UUID = e2.UUID
                WHERE e2.serie_UUID = ?
                GROUP BY e2.UUID
            ) runtime ON runtime.episode_UUID = e.UUID
            WHERE s.serie_UUID = ?
            GROUP BY s.UUID, s.season_IDX
            ORDER BY s.season_IDX ASC
        `, [user.UUID, seriesUUID, seriesUUID]);

        const progress: SeasonProgress[] = rows.map(row => {
            const totalEpisodes = Number(row.totalEpisodes);
            const watchedEpisodes = Number(row.watchedEpisodes);


            let percent = 0;

            if (totalEpisodes !== 0) {
                if (watchedEpisodes === totalEpisodes) {
                    percent = 100;
                } else {
                    percent = Math.min(99, Math.round((watchedEpisodes / totalEpisodes) * 100));
                }
            }

            return {
                season_UUID: row.season_UUID,
                season_IDX: Number(row.season_IDX),
                watchedEpisodes,
                totalEpisodes,
                percent,
            };
        });

        return c.json(progress);
    })
    .post('/markSeason/:seasonUUID/:bool', authMiddleware, async (c) => {

        const user = c.get('credentials').user;
        const seasonUUID = c.req.param('seasonUUID');
        const bool = c.req.param('bool') === 'true';

        console.log('Marking', seasonUUID, bool);


        const episodes = await episodesTable.get({ season_UUID: seasonUUID });
        if (episodes.length == 0) {
            throw new ApiError(errors.E_NO_EPISODES_FOUND, { seasonUUID });
        }

        if (process.env.OLD_DB_WATCH_STRING_TRANSLATION! == 'true' || process.env.OLD_DB_WATCH_STRING_TRANSLATION! == '1') {
            //To force hono to complete the request before doing the translation stuff cause that's more a failsafe than anything else
            setImmediate(() => {
                setTimeout(async () => {
                    console.time('Translating');
                    await translationV1WatchString.markSeason(user.UUID, episodes[0].serie_UUID, episodes[0].season_IDX, bool ? 'true' : 'false');
                    console.timeEnd('Translating');
                }, 1000);
            });
        }

        const promises = episodes.map(async (episode) => {
            const watchHistory = await watchHistoryTable.getOne({ account_UUID: user.UUID, series_UUID: episode.serie_UUID, watchable_UUID: episode.UUID, unique: true });

            const watchableEntities = await watchableEntitysTable.get({ watchable_UUID: episode.UUID });

            const averageRuntime = getAverageRuntime(watchableEntities);

            if (watchHistory == undefined) {
                await watchHistoryTable.create({
                    UUID: generateWatchHistoryID(),
                    account_UUID: user.UUID,
                    series_UUID: episode.serie_UUID,
                    watchable_UUID: episode.UUID,
                    watchTime: bool ? averageRuntime : 0,
                });
            } else {
                const finalTime = bool ? Math.max(watchHistory.watchTime, bool ? averageRuntime : 0) : 0;
                await watchHistoryTable.update({ UUID: watchHistory.UUID }, {
                    watchTime: finalTime,
                });
            }
        });
        await Promise.all(promises);

        (await getIO().fetchSockets()).filter(s => s.data.auth.type === 'client' && s.data.auth.user.UUID === user.UUID).forEach(async s => {
            const watchList = await watchHistoryTable.get({ series_UUID: episodes[0].serie_UUID, account_UUID: user.UUID, unique: true });
            s.emit('watchListUpdate', watchList);
        });

        return c.json(episodes);
    })
    .post('/markMovie/:movieUUID/:bool', authMiddleware, async (c) => {
        const user = c.get('credentials').user;
        const movieUUID = c.req.param('movieUUID');
        const bool = c.req.param('bool') === 'true';

        console.log('Marking', movieUUID, bool);

        const movie = await moviesTable.getOne({ UUID: movieUUID });
        if (movie == undefined) {
            throw new ApiError(errors.E_MOVIE_NOT_FOUND, { movieUUID });
        }

        if (process.env.OLD_DB_WATCH_STRING_TRANSLATION! == 'true' || process.env.OLD_DB_WATCH_STRING_TRANSLATION! == '1') {
            //To force hono to complete the request before doing the translation stuff cause that's more a failsafe than anything else
            setImmediate(() => {
                setTimeout(async () => {
                    console.time('Translating');
                    await translationV1WatchString.markMovie(user.UUID, movie.serie_UUID, movie.movie_IDX, bool ? 'true' : 'false');
                    console.timeEnd('Translating');
                }, 1000);
            });
        }

        const watchHistory = await watchHistoryTable.getOne({ account_UUID: user.UUID, watchable_UUID: movie.UUID, unique: true });

        const watchableEntities = await watchableEntitysTable.get({ watchable_UUID: movie.UUID });
        const averageRuntime = getAverageRuntime(watchableEntities);

        if (watchHistory == undefined) {
            await watchHistoryTable.create({
                UUID: generateWatchHistoryID(),
                account_UUID: user.UUID,
                series_UUID: movie.serie_UUID,
                watchable_UUID: movie.UUID,
                watchTime: bool ? averageRuntime : 0,
            });
        } else {
            const finalTime = bool ? Math.max(watchHistory.watchTime, bool ? averageRuntime : 0) : 0;
            await watchHistoryTable.update({ UUID: watchHistory.UUID }, {
                watchTime: finalTime,
            });
        }

        (await getIO().fetchSockets()).filter(s => s.data.auth.type === 'client' && s.data.auth.user.UUID === user.UUID).forEach(async s => {
            const watchList = await watchHistoryTable.get({ series_UUID: movie.serie_UUID, account_UUID: user.UUID, unique: true });
            s.emit('watchListUpdate', watchList);
        });

        return c.json({
            message: 'Movie marked as ' + (bool ? 'watched' : 'unwatched'),
        });
    })
    .on(['GET', 'POST'], '/updateTime/:watchableUUID/:time', authMiddleware, async (c) => {
        return await withSpan('updateTime', async (span) => {
            const user = c.get('credentials').user;

            /**
             * The Time in seconds the watchable was watched
             */
            const time = parseInt(c.req.param('time'));

            if (isNaN(time) || time < watchTimeLimits.minSeconds || time > watchTimeLimits.maxSeconds) {
                throw new ApiError(errors.E_WATCH_TIME_INVALID, watchTimeLimits);
            }
            span.setAttribute('time', time);

            const updated = async (seriesUUID: string) => {
                span.addEvent('watchHistory.updated');
                (await getIO().fetchSockets()).filter(s => s.data.auth.type === 'client' && s.data.auth.user.UUID === user.UUID).forEach(async s => {
                    const watchList = await watchHistoryTable.get({ series_UUID: seriesUUID, account_UUID: user.UUID, unique: true });
                    s.emit('watchListUpdate', watchList);
                });
            };

            let watchableUUID = c.req.param('watchableUUID');
            if (watchableUUID.startsWith('WE-')) {
                span.addEvent('watchableUUID.startsWith.WE-');
                const watchableEntity = await watchableEntitysTable.getOne({ UUID: watchableUUID });
                if (!watchableEntity) {
                    throw new ApiError(errors.E_WATCHABLE_ENTITY_NOT_FOUND, { watchableEntityUUID: watchableUUID });
                }
                watchableUUID = watchableEntity.watchable_UUID;
            }
            span.setAttribute('watchableUUID', watchableUUID);

            const watchable = await watchableUUIDToWatchable(watchableUUID);
            if (watchable == undefined) {
                throw new ApiError(errors.E_WATCHABLE_NOT_FOUND, { watchableUUID });
            }

            const watchHistory = await watchHistoryTable.getOne({ account_UUID: user.UUID, series_UUID: watchable.serie_UUID, watchable_UUID: watchable.UUID, unique: true });

            span.setAttribute('watchHistory', JSON.stringify(watchHistory));

            if (process.env.OLD_DB_WATCH_STRING_TRANSLATION! == 'true' || process.env.OLD_DB_WATCH_STRING_TRANSLATION! == '1') {
                //To force hono to complete the request before doing the translation stuff cause that's more a failsafe than anything else
                setImmediate(() => {
                    setTimeout(async () => {
                        await withSpan('watchStringTranslation', async (translationSpan) => {
                            if (isMovie(watchable)) {
                                translationSpan.addEvent('isMovie');
                                console.time('Translating');
                                await translationV1WatchString.updateSegment(user.UUID, {
                                    series: watchable.serie_UUID,
                                    season: -1,
                                    episode: -1,
                                    movie: watchable.movie_IDX,
                                }, (seg) => {
                                    if (seg.time < time) {
                                        seg.time = time;
                                    }
                                });
                                console.timeEnd('Translating');
                            } else {
                                translationSpan.addEvent('!isMovie');
                                console.time('Translating');
                                await translationV1WatchString.updateSegment(user.UUID, {
                                    series: watchable.serie_UUID,
                                    season: watchable.season_IDX,
                                    episode: watchable.episode_IDX,
                                    movie: -1,
                                }, (seg) => {
                                    if (seg.time < time) {
                                        seg.time = time;
                                    }
                                });
                                console.timeEnd('Translating');
                            }
                        });
                    }, 1000);
                });
            }


            if (watchHistory == undefined) {
                await watchHistoryTable.create({
                    UUID: generateWatchHistoryID(),
                    account_UUID: user.UUID,
                    series_UUID: watchable.serie_UUID,
                    watchable_UUID: watchable.UUID,
                    watchTime: time,
                });
                span.addEvent('watchHistory.create');
                await updated(watchable.serie_UUID);
                return c.json({
                    message: 'Watchable watchTime updated',
                });
            } else {
                span.addEvent('watchHistory.update');
                if (watchHistory.watchTime < time) {
                    span.addEvent('watchHistory.update.watchTime.lower');
                    await watchHistoryTable.update({ UUID: watchHistory.UUID }, {
                        watchTime: time,
                    });
                    await updated(watchable.serie_UUID);
                    return c.json({
                        message: 'Watchable watchTime updated',
                    });
                }
                await updated(watchable.serie_UUID);
                return c.json({
                    message: 'Watchable watchTime not updated because lower',
                });
            }
        });
    })
    .get('/history', authMiddleware, async (c) => {
        const user = c.get('credentials').user;
        const watchHistory = await watchHistoryTable.get({ account_UUID: user.UUID });

        // watchableUUID -> watchableEntity
        const wacthableEntitysMap = new Map<string, WatchableEntity & timestamped>();

        const watchableEntitys = await watchableEntitysTable.get();
        watchableEntitys.forEach(we => {
            wacthableEntitysMap.set(we.watchable_UUID, we);
        });

        const episodeMap = new Map<string, Episode & timestamped>();
        const moviesMap = new Map<string, Movie & timestamped>();

        const episodes = await episodesTable.get();
        episodes.forEach(e => {
            episodeMap.set(e.UUID, e);
        });
        const movies = await moviesTable.get();
        movies.forEach(m => {
            moviesMap.set(m.UUID, m);
        });


        const result: WatchHistoryWithDetails[] = await Promise.all(
            watchHistory.map(async (wh): Promise<WatchHistoryWithDetails> => {
                const watchableEntity = wacthableEntitysMap.get(wh.watchable_UUID)!;

                let season_IDX = 0;
                let episode_IDX = 0;
                let movie_IDX = 0;

                if (wh.watchable_UUID.startsWith('EP-')) {
                    const episode = episodeMap.get(wh.watchable_UUID)!;
                    season_IDX = episode?.season_IDX || 0;
                    episode_IDX = episode?.episode_IDX || 0;
                } else if (wh.watchable_UUID.startsWith('MO-')) {
                    const movie = moviesMap.get(wh.watchable_UUID)!;
                    movie_IDX = movie?.movie_IDX || 0;
                }

                return {
                    ...wh,
                    runtime: watchableEntity?.runtime || 0,
                    season_IDX,
                    episode_IDX,
                    movie_IDX,
                };
            })
        );

        return c.json(result);
    });

export { router as watchRouter };
