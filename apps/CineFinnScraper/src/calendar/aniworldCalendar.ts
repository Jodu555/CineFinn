import axios from 'axios';
import jsdom from 'jsdom';
import fs from 'fs';
import path from 'path';
import type { Langs } from '@cinefinn/types';
import type { AniworldCalendarAPIResponse } from './types.js';
/**
 * In format of YYYY-MM-DD so for example 2026-12-25
 */
type CalendarDate = string;

/**
 * If format of HH:MM 24hr format so for example 16:40
 */
type CalendarTime = String;

interface Calendar {
    [key: CalendarDate]: CalendarEpisode[];
}

interface CalendarEpisode {
    href: string;
    title: string;
    time: CalendarTime
    season: number;
    episode: number;
    movie: number;
    languages: Langs[];
}


function aniworldApiResponseToLanguage(episode: AniworldCalendarAPIResponse): Langs {
    switch (episode.track.key) {
        case 'de': return 'GerDub';
        case 'ja+en': return 'EngSub';
        case 'ja+de': return 'GerSub';
        case 'zh+de': return 'GerSubC';
        case 'zh+en': return 'EngSubC';
        default: throw new Error(`Unkown Episode track key ${episode.track.key} not parsable in Langs`);
    }
}

async function getAniworldCalendar() {
    const response = await axios.get<{ [key: CalendarDate]: AniworldCalendarAPIResponse[] }>('https://aniworld.to/api/calendar?v=1797978637853');

    const calendarResponse = response.data;

    const finalCalendar = {} as Calendar;

    for (const calendarDateKey in calendarResponse) {
        const calendar = calendarResponse[calendarDateKey];

        for (const episode of calendar) {

            const calendarEpisode = {
                title: episode.title,
                time: episode.time,
                href: decodeURIComponent(episode.url),
                season: episode.season,
                episode: episode.episode,
                movie: episode.season == 0 ? episode.episode : 0,
                languages: [aniworldApiResponseToLanguage(episode)]
            } satisfies CalendarEpisode;

            if (!finalCalendar[calendarDateKey]) {
                finalCalendar[calendarDateKey] = [calendarEpisode]
                continue;
            }

            const existingEpisode = finalCalendar[calendarDateKey].find(ep =>
                ep.title === calendarEpisode.title &&
                ep.href === calendarEpisode.href &&
                ep.season === calendarEpisode.season &&
                ep.episode === calendarEpisode.episode &&
                ep.movie === calendarEpisode.movie
            );
            if (!existingEpisode) {
                finalCalendar[calendarDateKey].push(calendarEpisode);
                continue;
            }

            existingEpisode.languages.push(...calendarEpisode.languages);
        }

    }

    return finalCalendar;

}

const filePath = path.join(process.cwd(), 'aniworldCalendar.json');

export async function storeAniworldCalendar() {
    const newCalendar = await getAniworldCalendar();
    const calendar = await getAniworldCalendarFromFile();

    const touchedDates = new Set<string>();

    const finalCalendar = {} as Calendar;

    for (const dateKey in calendar) {
        touchedDates.add(dateKey);
        if (newCalendar[dateKey]) {
            finalCalendar[dateKey] = newCalendar[dateKey];
        } else {
            finalCalendar[dateKey] = calendar[dateKey];
        }
    }

    for (const dateKey in newCalendar) {
        if (!touchedDates.has(dateKey)) {
            finalCalendar[dateKey] = newCalendar[dateKey];
        }
    }
    await fs.promises.writeFile(filePath, JSON.stringify(finalCalendar, null, 2));

    return finalCalendar;
}

export async function getAniworldCalendarFromFile() {
    if (fs.existsSync(filePath) == false) {
        await fs.promises.writeFile(filePath, JSON.stringify({}, null, 2));
    }
    const fileData = await fs.promises.readFile(filePath, 'utf-8');
    const releases = JSON.parse(fileData) as Calendar;
    return releases;
}