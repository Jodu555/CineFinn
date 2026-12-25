import { Hono } from "hono";
import { getCalendars, getReleases } from "../sockets/scraper.socket.js";
import { getFrontEndSeries } from "./index.js";
import type { Calendar, CalendarEpisode, Langs } from "@cinefinn/types";
import crypto from 'node:crypto';

interface CalendarEvent {
    UUID: string;
    serie_UUID: string;
    release_date: number; // Unix timestamp in milliseconds
    season_IDX: number; // 0 If episode IDX is movie otherwise the season index
    episode_IDX: number;
    watched_percent: number; // Zero for upcoming or unwatched episodes
    watchable_UUID?: string; // Available once the episode is released
    languages: Langs[];
}

type AugmentedCalendarEpisode = CalendarEpisode & {
    seriesUUID: string;
    UUID: string;
};

function getCalendarEventUUID(episode: CalendarEpisode, serieUUID: string) {
    const input = `${episode.slug}-${episode.season}/${episode.episode}_${JSON.stringify(episode.languages)}__${serieUUID}`;
    return crypto.createHash('md5').update(input).digest('base64');
}

const router = new Hono()
    .get('/', async (c) => {
        const releasesMap = await getReleases();
        if (releasesMap == undefined) {
            return c.json({ message: 'Scraper Socket not connected Calendar not available' }, 400);
        }
        const augmentedCalendar: Calendar<AugmentedCalendarEpisode> = {};

        /**
         * Maps the slugs to a seriesID
         */
        const slugMap = new Map<string, string>();

        const series = await getFrontEndSeries();

        const calendars = await getCalendars();
        if (calendars === undefined) {
            return c.json({ message: 'Scraper Socket not connected Calendar not available', code: 'SCRAPER_NOT_CONNECTED' }, 400);
        }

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

        Object.entries(augmentedCalendar).forEach(([calendarDate, augmentedCalendarEpisodes]) => {
            for (const episode of augmentedCalendarEpisodes) {

                const episodeDateTime = Temporal.PlainDateTime.from(`${calendarDate}T${episode.time}`);

                console.log(calendarDate, episode.time)
                console.log(episodeDateTime.toLocaleString());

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

                events.push({
                    UUID: episode.UUID,
                    serie_UUID: episode.seriesUUID,
                    release_date: localTimestamp,
                    episode_IDX: episode.episode,
                    season_IDX: episode.season,
                    watched_percent: 0,
                    watchable_UUID: undefined,
                    languages: episode.languages
                })
            }
        });


        return c.json(events);
    })

export { router as calendarRouter };