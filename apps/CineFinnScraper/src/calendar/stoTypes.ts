export interface STOCalendarAPIResponse {
    date: Date;
    time: Time;
    title: string;
    language: Language;
    language_id: number;
    season: number;
    episode: number;
    released: boolean;
    url: string;
    poster: string;
    cover_url: string;
}

export enum Language {
    Deutsch = "Deutsch",
    Englisch = "Englisch",
}

export enum Time {
    The0000 = "00:00",
}
