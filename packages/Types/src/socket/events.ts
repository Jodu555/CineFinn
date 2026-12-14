import type * as database from "../models/index.js";
import type { Job, WatchHistory, SettingsObject, FrontendSeries, Account, MovingItem, DetailedSeries } from "../models/index.js";
import type { TodoItem, ExtendedEpisodeDownload } from "../shared/crawler.js";
import type { AniworldCalendarEntry, AniWorldSeriesInformations, Calendar, CalendarEntry, StoCalendarEntry } from "../scrapers/aniworld.js";
import type { SocketAuthData } from "./auth.js";
import type { SubSystem, DiskStats, Overview, ClientInfo, RequestFileData, FileChunkData, FileStartData, ErrorData, UploadCompleteData } from "./subsystem.js";
import type * as fs from "fs";
import type { FranchiseDataExtended } from "../models/franchise.js";
import type { Langs } from "../models/media.js";
import type { SyncRoomEntityInfos } from "../models/system.js";

export type rmvcActions = 'play' | 'pause' | 'forward' | 'backward' | 'nextEp' | 'prevEp' | 'volHigh' | 'volDown';

export type SyncRole = 0 | 1;

export interface SyncRoomMemberDTO {
    UUID: string;
    /** Mapped from the stored member's `username`. */
    name: string;
    role: SyncRole;
}

/** `GET /room` item. `entityInfos` is intentionally omitted. */
export interface SyncRoomListItemDTO {
    ID: string;
    /** Target series UUID, or `''` when no series has been selected. */
    seriesID: string;
    members: SyncRoomMemberDTO[];
    created_at: number;
}

/** `GET /room/:code` item. */
export interface SyncRoomDetailDTO extends SyncRoomListItemDTO {
    entityInfos?: SyncRoomEntityInfos;
    watchableEntityUUID?: string | null;
}

export interface SyncMessage {
    type: 'success' | 'error';
    message: string;
}

export interface SyncAck<T = undefined> {
    ok: boolean;
    message?: string;
    data?: T;
}

export type SyncVideoAction = 'sync-playback' | 'sync-skip' | 'sync-skipTimeline';

export interface SyncVideoActionPayload {
    action: SyncVideoAction;
    value: boolean | number | string;
    time?: number;
}

export interface SyncVideoChangePayload {
    season: number;
    episode: number;
    movie: number;
    langchange: boolean;
    lang: Langs;
    /** Additive target field; absent from legacy broadcasts. */
    watchableEntityUUID?: string | null;
}

export interface SyncVideoInfoSnapshot {
    currentTime: number;
    isPlaying: boolean;
}

interface videoStateChangeArg {
    isPlaying: boolean;
}

interface rmvcSendActionArg {
    rmvcID: string;
    action: rmvcActions;
}

export interface ServerToClientEvents {
    jobUpdate: (obj: (Job & database.timestamped)) => void;
    watchListUpdate: (obj: WatchHistory[]) => void;
    settingsUpdate: (obj: SettingsObject) => void;
    seriesReload: (obj: FrontendSeries[]) => void;
    adminOverview: (obj: Overview) => void;
    adminAccounts: (obj: (Account & database.timestamped)[]) => void;
    adminSubsystems: (obj: SubSystem[]) => void;
    adminMovingItems: (obj: MovingItem[]) => void;
    todoListUpdate: (obj: TodoItem[]) => void;
    franchisesUpdate: (obj: FranchiseDataExtended[]) => void;
    recommendationsAdd: (obj: any[]) => void;

    'rmvc-recieve-action': (action: rmvcActions) => void;
    'rmvc-get-videoState': () => void;
    'rmvc-recieve-videoStateChange': (arg0: { isPlaying: boolean; }) => void;

    'sync-update-rooms': () => void;
    'sync-message': (obj: SyncMessage) => void;
    'sync-video-action': (obj: SyncVideoActionPayload) => void;
    'sync-selectSeries': (obj: { ID: string; }) => void;
    'sync-video-change': (obj: SyncVideoChangePayload) => void;
    /**
     * Heads-up request from the server to the owner socket. The owner must
     * call the acknowledgement with its player snapshot.
     */
    'sync-video-info': (ack: (snapshot: SyncVideoInfoSnapshot) => void) => void;

    reload: () => void;
}

export interface ClientToServerEvents {
    state: (obj: { url: string; }) => void;
    updateTime: (obj: { watchableUUID: string; time: number; }) => void;
    updateSettings: (obj: SettingsObject) => void;
    resetSettings: () => void;

    'rmvc-createSession': (cb: (sessionID: string) => void) => void;
    'rmvc-destroySession': () => void;
    'rmvc-send-videoStateChange': (arg0: videoStateChangeArg) => void;
    'rmvc-send-action': (arg0: rmvcSendActionArg) => void;
    'rmvc-connect': (arg0: { rmvcID: string; }, cb: (arg0: { status: boolean; }) => void) => void;

    'sync-create': (
        obj: { ID: string; },
        ack?: (result: SyncAck<SyncRoomDetailDTO>) => void,
    ) => void;
    'sync-join': (
        obj: { ID: string; },
        ack?: (result: SyncAck<SyncRoomDetailDTO>) => void,
    ) => void;
    'sync-leave': (
        obj: { ID: string; },
        ack?: (result: SyncAck) => void,
    ) => void;
    'sync-selectSeries': (
        obj: { ID: string; },
        ack?: (result: SyncAck) => void,
    ) => void;
    'sync-promote': (
        obj: { userUUID: string; },
        ack?: (result: SyncAck) => void,
    ) => void;
    'sync-video-change': (
        obj: SyncVideoChangePayload,
        ack?: (result: SyncAck<{ watchableEntityUUID: string | null; }>) => void,
    ) => void;
    'sync-video-action': (
        obj: SyncVideoActionPayload,
        ack?: (result: SyncAck) => void,
    ) => void;
}

export interface ServerToScraperEvents {
    'job:checkForUpdates': (arg0: { jobUUID: string, smart: boolean, index: DetailedSeries[]; alreadyCheckedForUpdates: string[] }, callback: (arg0: { result: boolean, changedSeries: DetailedSeries[]; }) => void) => void;
    'scrape:aniworld': (url: string, callback: (informations: AniWorldSeriesInformations | void) => void) => void;
    'scrape:sto': (url: string, callback: (informations: AniWorldSeriesInformations | void) => void) => void;
    'checkSerieForUpdates': (serieUUID: string, callback: (output: CheckForUpdatesOutput | undefined) => void) => void;
    'getCalendar': (callback: (calendarMap: { aniworld: Calendar<AniworldCalendarEntry>, sto: Calendar<StoCalendarEntry> }) => void) => void;
    'getHumanInterventionList': (callback: (list: ExtendedEpisodeDownload[]) => void) => void;
}

export interface CheckForUpdatesOutput {
    aniworld: ExtendedEpisodeDownload[];
    sto: ExtendedEpisodeDownload[];
    zoro: ExtendedEpisodeDownload[];
}

export interface ScraperToServerEvents {
    'job:recrawlArchive': () => void;
    'job:generatePreviewImages': () => void;
    'job:log': (jobUUID: string, ...logArgs: any[]) => void;
    'job:setResult': (jobUUID: string, result: any) => void;
    'callJob': (type: database.JobType, blocking: boolean, callback: (response: database.CallJobResponse) => void) => void;
}

export interface SubSystemToServerEvents {
    'video-chunk': (obj: { chunk: string | Buffer; requestId: string; }, ack?: () => void) => void;
    'video-chunk-end': (obj: { requestId: string; }) => void;
    'video-chunk-error': (obj: { error: string; requestId: string; }) => void;
    'diskStats': (obj: DiskStats) => void;
    client_info: (info: ClientInfo) => void;
    request_file: (data: RequestFileData) => void;
    file_chunk: (data: FileChunkData) => void;
    file_error: (data: ErrorData) => void;
    ack: () => void;
    pull_file_start: (data: { size: number; transferId: string }) => void;
    pull_file_chunk: (chunk: Buffer, transferId?: string) => void;
    pull_file_end: (data: { md5: string; transferId: string }, callback: (result: string | false) => void) => void;
    pull_file_error: (data: { message: string; transferId?: string }) => void;
}

export interface ServerToSubSystemEvents {
    'listFiles': (callback: (files: string[]) => void) => void;
    'videoStats': (obj: { filePath: string; }, callback: (stats: { ok: true; size: number; } | { ok: false; error: string; }) => void) => void;
    'video-range': (obj: { start: number, end: number, filePath: string, requestId: string; }) => void;
    'video-cancel': (obj: { requestId: string; }) => void;
    getDiskStats: () => void;
    file_start: (data: FileStartData) => void;
    file_chunk: (chunk: Buffer, transferId?: string) => void;
    file_end: (data: { md5: string; transferId?: string }, callback: (finalPath: string | false) => void) => void;
    file_error: (data: ErrorData) => void;
    upload_ack: () => void;
    upload_complete: (data: UploadCompleteData) => void;
    upload_error: (data: ErrorData) => void;
    pull_request: (data: { filePath: string; bandwidth: number; transferId: string }) => void;
    pull_ack: (data?: { transferId?: string }) => void;
    pull_file_error: (data: { message: string; transferId?: string }) => void;
    pull_transfer_cancel: (data: { transferId: string }) => void;
}

export type ServerToAnythingEvents = ServerToClientEvents & ServerToScraperEvents & ServerToSubSystemEvents;

export type AnythingToServerEvents = ClientToServerEvents & ScraperToServerEvents & SubSystemToServerEvents;

export interface InterServerEvents {
    ping: () => void;
}

export interface SocketData<U = any> {
    auth: SocketAuthData<U>;
    sync?: {
        code: string;
    };
}

