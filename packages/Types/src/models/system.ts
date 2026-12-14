export interface WatchHistory {
    UUID: string;
    account_UUID: string;
    series_UUID: string;
    watchable_UUID: string;
    watchTime: number;
}

import type { Langs } from './media.js';

export interface SyncRoomEntityInfos {
    season: number;
    episode: number;
    movie: number;
    lang: Langs;
}

export interface SyncRoomStoredMember {
    UUID: string;
    username: string;
    role: 0 | 1;
}

export interface SyncRoom {
    UUID: string;
    /** Short public room code used in URLs and every sync event. */
    code: string;
    series_UUID: string;
    watchableEntity_UUID: string | null;
    entityInfos: SyncRoomEntityInfos | null;
    members: SyncRoomStoredMember[];
}

/** @deprecated Use {@link SyncRoomStoredMember}. Kept for backwards compatibility. */
export type SyncRoomMember = SyncRoomStoredMember;

export type JobType = 'crawl' | 'generatePreviewImages' | 'checkForUpdates-smart' | 'checkForUpdates-old';

export type CallJobError = {
    error: true;
    message: string;
}

export type CallJobSuccess = {
    error: false;
    message: string;
    jobUUID: string;
}

export type CallJobResponse = CallJobError | CallJobSuccess;

export interface Job {
    UUID: string;
    type: JobType;
    failed_at: number;
    finished_at: number;
    logs: string[];
    data: any;
    result: any;
}

export interface MovingItem {
    ID: string;
    serie_UUID: string;
    fromSubID: string;
    toSubID: string;
    watchableEntityUUID: string;
    meta: {
        progress: number;
        movingStarted: number;
        result: string;
        isAdditional: boolean;
    };
}
