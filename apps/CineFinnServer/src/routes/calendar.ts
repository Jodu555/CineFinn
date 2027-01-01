import { errors } from '@cinefinn/types/shared';
import { ApiError } from '../apiErrors.js';
import { Hono } from "hono";
import { getCalendars } from "../sockets/scraper.socket.js";
import { authMiddleware, mayAuthMiddleware } from "../middleware/auth.js";
import { getFrontEndSeries, languageSortIndex } from "./index.js";
import type { Calendar, CalendarEpisode, CalendarEvent, Episode, FrontendSeries, Movie, timestamped } from "@cinefinn/types";
import crypto from 'node:crypto';
import { episodesTable, moviesTable, watchableEntitysTable, watchHistoryTable } from "../database.js";
import { getAverageRuntime } from "./watch.js";
import { Temporal } from '@js-temporal/polyfill';

type AugmentedCalendarEpisode = CalendarEpisode & {
    seriesUUID: string;
    UUID: string;
};

function getCalendarEventUUID(episode: CalendarEpisode, serieUUID: string) {
    const input = `${episode.slug}-${episode.season}/${episode.episode}_${JSON.stringify(episode.languages)}__${serieUUID}`;
    return crypto.createHash('md5').update(input).digest('base64');
}

async function getWatchableByAugmentedCalendarEpisode(episode: AugmentedCalendarEpisode): Promise<(Movie & timestamped) | (Episode & timestamped) | null> {
    if (episode.season === 0) {
        const movie = await moviesTable.getOne({
            serie_UUID: episode.seriesUUID,
            movie_IDX: episode.episode,
            unique: true,
        })
        return movie;
    } else {
        const dbEpisode = await episodesTable.getOne({
            serie_UUID: episode.seriesUUID,
            season_IDX: episode.season,
            episode_IDX: episode.episode,
            unique: true,
        });
        if (dbEpisode == null || dbEpisode == undefined) {
            return null;
        }

        const watchableEntitys = await watchableEntitysTable.get({
            watchable_UUID: dbEpisode.UUID,
            serie_UUID: dbEpisode.serie_UUID,
            unique: true,
        });

        const includesEveryLanguage = watchableEntitys.some((we) => {
            episode.languages.every(l => we.lang.includes(l));
        });

        if (includesEveryLanguage == false) {
            return null
        }

        return dbEpisode;
    }
}

const router = new Hono()
    .get('/', mayAuthMiddleware, async (c) => {
        const user = c.get('credentials')?.user;
        const calendars = await getCalendars().catch(() => {
            throw new ApiError(errors.E_SCRAPER_REQUEST_FAILED);
        });
        if (calendars === undefined) {
            throw new ApiError(errors.E_SCRAPER_NOT_CONNECTED);
        }
        const augmentedCalendar: Calendar<AugmentedCalendarEpisode> = {};

        /**
         * Maps the slugs to a seriesID
         */
        const slugMap = new Map<string, string>();

        const series = await getFrontEndSeries();

        //Build The augmentedCalendar
        [...Object.entries(calendars.aniworld), ...Object.entries(calendars.sto)].forEach(([calendarDate, calendarEpisodes]) => {
            for (const episode of calendarEpisodes) {
                if (!augmentedCalendar[calendarDate]) {
                    augmentedCalendar[calendarDate] = [];
                }
                const existingSeriesUUID = slugMap.get(episode.slug);
                if (existingSeriesUUID != undefined) {
                    augmentedCalendar[calendarDate].push({
                        ...episode,
                        seriesUUID: existingSeriesUUID,
                        UUID: getCalendarEventUUID(episode, existingSeriesUUID),
                    })
                } else {
                    const foundSeries = series.find(s => {
                        return s.refs.aniworld?.includes(episode.slug) || s.refs.sto?.includes(episode.slug)
                    });

                    if (foundSeries != undefined) {
                        slugMap.set(episode.slug, foundSeries.UUID)
                        augmentedCalendar[calendarDate].push({
                            ...episode,
                            seriesUUID: foundSeries.UUID,
                            UUID: getCalendarEventUUID(episode, foundSeries.UUID),
                        })
                    } else {
                        //Serie not found probably not yet
                    }
                }

            }
        });

        const events: CalendarEvent[] = []

        //Timestamp Range
        const MONTH_RANGE = 3;
        const today = Temporal.Now.plainDateISO();
        const minDate = today.subtract({ months: MONTH_RANGE });
        const maxDate = today.add({ months: MONTH_RANGE });

        const touchedSerie = new Set<string>();

        //Build the final calendar & filter out multiple languages
        await Promise.all(
            Object.entries(augmentedCalendar).map(async ([calendarDate, augmentedCalendarEpisodes]) => {
                for (const episode of augmentedCalendarEpisodes) {

                    const episodeDateTime = Temporal.PlainDateTime.from(`${calendarDate}T${episode.time}`);

                    const isAfterMin = Temporal.PlainDate.compare(episodeDateTime, minDate) >= 0;
                    const isBeforeMax = Temporal.PlainDate.compare(episodeDateTime, maxDate) <= 0;

                    if (!isAfterMin || !isBeforeMax) {
                        console.log(`Skipping Calendar Day: Out of "${MONTH_RANGE}" months Bounds`)
                        console.log(calendarDate, episode.time)
                        console.log(episodeDateTime.toLocaleString());
                        return;
                    }

                    const localTimeZone = Temporal.Now.timeZoneId();
                    const localTimestamp = episodeDateTime.toZonedDateTime(localTimeZone).epochMilliseconds;

                    let watched_percent = 0;
                    let watchable_UUID = undefined;
                    if (user != undefined) {
                        const watchable = await getWatchableByAugmentedCalendarEpisode(episode);
                        if (watchable !== null && watchable !== undefined) {
                            watchable_UUID = watchable.UUID;
                            const watchHistory = await watchHistoryTable.getOne({
                                account_UUID: user.UUID,
                                series_UUID: episode.seriesUUID,
                                watchable_UUID: watchable_UUID,
                                unique: true,
                            })

                            if (watchHistory) {
                                const watchableEntitys = await watchableEntitysTable.get({
                                    serie_UUID: episode.seriesUUID,
                                    watchable_UUID: watchable_UUID,
                                    unique: true,
                                })
                                const avgRuntime = getAverageRuntime(watchableEntitys);

                                if (avgRuntime > 0) {
                                    watched_percent = Math.min(100, Math.max(0, (watchHistory.watchTime / avgRuntime) * 100));
                                }
                            }
                        }
                    }

                    touchedSerie.add(episode.seriesUUID);
                    events.push({
                        UUID: episode.UUID,
                        serie_UUID: episode.seriesUUID,
                        release_date: localTimestamp,
                        episode_IDX: episode.episode,
                        season_IDX: episode.season,
                        watched_percent,
                        watchable_UUID,
                        languages: episode.languages.sort((a, b) => languageSortIndex[a] - languageSortIndex[b]).slice(0, 1)
                    })
                }
            })
        )

        let index: FrontendSeries[] = [];

        if (user == undefined || user == null) {
            index = touchedSerie.values().toArray().map((serieUUID) => {
                let serie = series.find(x => x.UUID === serieUUID);
                serie = JSON.parse(JSON.stringify(serie));
                if (serie && serie.refs) {
                    //Clean out the refs to not leak sensitive informations
                    serie!.refs = {};
                }
                return serie;
            }).filter(x => x != undefined || x != null);
        }

        return c.json({ events, index });
    })

export { router as calendarRouter };
