import { Hono } from "hono";
import { getCalendars, getReleases } from "../sockets/scraper.socket.js";
import { getFrontEndSeries } from "./index.js";
import type { Calendar, CalendarEpisode } from "@cinefinn/types";
import { string } from "zod";

const router = new Hono()
    .get('/', async (c) => {
        const releasesMap = await getReleases();
        if (releasesMap == undefined) {
            return c.json({ message: 'Scraper Socket not connected Calendar not available' }, 400);
        }

        type AugmentedCalendarEpisode = CalendarEpisode & {
            seriesUUID: string;
        };

        const calendar: Calendar<AugmentedCalendarEpisode> = {};


        /**
         * Maps the slugs to a seriesID
         */
        const slugMap = new Map<string, string>();

        const series = await getFrontEndSeries();


        const calendars = await getCalendars();
        if (calendars === undefined) {
            return c.json({ message: 'Scraper Socket not connected Calendar not available', code: 'SCRAPER_NOT_CONNECTED' }, 400);
        }


        return c.json(calendar);
    })

export { router as releasesRouter };