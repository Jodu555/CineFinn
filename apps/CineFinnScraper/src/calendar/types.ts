export interface AniworldCalendarAPIResponse {
    date: Date;
    time: string;
    title: string;
    series_id: number;
    language: Language;
    language_id: number;
    audio_lang: AudioLang;
    subtitle_lang: AudioLang | null;
    track: Track;
    season: number;
    episode: number;
    released: boolean;
    url: string;
    poster: string;
    cover_url: string;
}

enum AudioLang {
    De = "de",
    En = "en",
    Ja = "ja",
    Zh = "zh",
}

enum Language {
    DeutschSynchron = "Deutsch · Synchron",
    DeutschUntertitel = "Deutsch · Untertitel",
    EnglischUntertitel = "Englisch · Untertitel",
}

interface Track {
    key: Key;
    label: Language;
    audio: Audio;
    subtitle: Audio | null;
    flags: Flag[];
    legacyLanguageId: number;
}

interface Audio {
    code: AudioLang;
    label: Label;
    icon: Icon;
}

enum Icon {
    FlagChinese = "flag-chinese",
    FlagEnglish = "flag-english",
    FlagGerman = "flag-german",
    FlagJapanese = "flag-japanese",
}

enum Label {
    Chinesisch = "Chinesisch",
    Deutsch = "Deutsch",
    Englisch = "Englisch",
    Japanisch = "Japanisch",
}

interface Flag {
    role: Role;
    code: AudioLang;
    label: Label;
    icon: Icon;
    roleLabel: RoleLabel;
}

enum Role {
    Audio = "audio",
    Subtitle = "subtitle",
}

enum RoleLabel {
    Audio = "Audio",
    Synchronisation = "Synchronisation",
    Untertitel = "Untertitel",
}

enum Key {
    De = "de",
    JaDe = "ja+de",
    JaEn = "ja+en",
    ZhDe = "zh+de",
    ZhEn = "zh+en",
}