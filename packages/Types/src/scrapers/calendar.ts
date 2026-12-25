import type { Langs } from "../models/media.js";

/**
 * In format of YYYY-MM-DD so for example 2026-12-25
 */
export type CalendarDate = string;

/**
 * If format of HH:MM 24hr format so for example 16:40
 */
export type CalendarTime = String;

export interface Calendar<T = CalendarEpisode> {
    [key: CalendarDate]: T[];
}

export interface CalendarEpisode {
    slug: string;
    title: string;
    time: CalendarTime;
    /**
    * 0 If episode is movie otherwise the normal season index
    */
    season: number;
    episode: number;
    movie: number;
    languages: Langs[];
}