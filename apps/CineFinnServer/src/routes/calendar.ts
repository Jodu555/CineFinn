import { Hono } from "hono";
import { getCalendars, getReleases } from "../sockets/scraper.socket.js";
import { getFrontEndSeries } from "./index.js";
import type { Calendar, CalendarEpisode, Langs } from "@cinefinn/types";
import { string } from "zod";
import crypto from 'node:crypto';

interface CalendarEvent {
    UUID: string;
    serie_UUID: string;
    release_date: number; // Unix timestamp in milliseconds
    episode_IDX: number;
    watched_percent: number; // Zero for upcoming or unwatched episodes
    watchable_UUID?: string; // Available once the episode is released
    languages: [Langs];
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


        return c.json(augmentedCalendar);
    })

export { router as calendarRouter };