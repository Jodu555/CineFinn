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

export interface CalendarEvent {
    UUID: string;
    serie_UUID: string;
    /** Unix timestamp in milliseconds */
    release_date: number;
    /**
     * 0 If episode IDX is movie otherwise the normal season index
     */
    season_IDX: number;
    episode_IDX: number;
    /** Zero for upcoming or unwatched episodes */
    watched_percent: number;
    /** Available only for released episodes */
    watchable_UUID?: string;
    languages: Langs[];
}