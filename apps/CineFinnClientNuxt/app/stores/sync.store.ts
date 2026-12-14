import { defineStore } from 'pinia';
import type {
    SyncAck,
    SyncRoomDetailDTO,
    SyncRoomListItemDTO,
    SyncVideoActionPayload,
    SyncVideoChangePayload,
} from '@cinefinn/types/socket';

type SyncSocket = ReturnType<typeof useSocket>;

interface JoinOptions {
    navigate?: boolean;
    /** Automatic reconnect only: an existing membership is treated as success. */
    allowAlreadyJoined?: boolean;
    /**
     * Always send `sync-join`, even when the local store still points at the
     * same room. Reconnect must re-establish membership on the new socket.
     */
    force?: boolean;
}

interface LeaveOptions {
    navigate?: boolean;
    reloadList?: boolean;
}

const DEFAULT_TIMEOUT_MS = 3_000;
const ALREADY_JOINED_MESSAGE = 'You are already in this room!';

function toListItem(room: SyncRoomDetailDTO): SyncRoomListItemDTO {
    return {
        ID: room.ID,
        seriesID: room.seriesID,
        members: room.members,
        created_at: room.created_at,
    };
}

/** Same validation as the server; `0` is a valid room code. */
export function normalizeSyncRoomCode(input: unknown): string | null {
    if (typeof input === 'number' && Number.isInteger(input)) input = String(input);
    if (typeof input !== 'string') return null;
    const raw = input.trim();
    if (!/^\d{1,5}$/.test(raw)) return null;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0 || value > 10_000) return null;
    return String(value);
}

function roomErrorMessage(err: unknown, fallback: string): string {
    const candidate = err as {
        data?: { message?: string; error?: { message?: string; } };
        message?: string;
    } | null | undefined;
    return candidate?.data?.message
        || candidate?.data?.error?.message
        || candidate?.message
        || fallback;
}

/**
 * The socket acknowledgement is the source of truth for create/join/leave;
 * never navigate before it resolves. A missing ack is treated as a failure
 * instead of leaving the UI hanging forever.
 */
async function emitAck<T>(
    socket: SyncSocket,
    event: 'sync-create' | 'sync-join' | 'sync-leave' | 'sync-promote' | 'sync-selectSeries' | 'sync-video-change',
    payload: unknown,
): Promise<SyncAck<T>> {
    try {
        const result = await (socket.timeout(DEFAULT_TIMEOUT_MS) as any)
            .emitWithAck(event, payload) as SyncAck<T>;
        if (result == null || typeof result.ok !== 'boolean') {
            return { ok: false, message: 'The server returned an invalid response!' };
        }
        return result;
    } catch (err) {
        console.error('[sync] acknowledgement failed', event, err);
        return {
            ok: false,
            message: 'The server did not acknowledge the request!',
        };
    }
}

export const useSyncStore = defineStore('sync', {
    state: () => ({
        listLoading: false,
        detailLoading: false,
        roomList: [] as SyncRoomListItemDTO[],
        currentRoomDetail: null as SyncRoomDetailDTO | null,
        currentRoomID: '-1',
        /** Socket that confirmed the current membership (reconnect detection). */
        joinedSocketID: '',
        pendingCode: '',
        lastError: '',
    }),

    getters: {
        currentRoom(state): SyncRoomDetailDTO | null {
            if (!state.currentRoomDetail || state.currentRoomDetail.ID !== state.currentRoomID) {
                return null;
            }
            return state.currentRoomDetail;
        },
        isOwner(): boolean {
            const auth = useAuthStore();
            const room = this.currentRoom;
            if (!room || !auth.user?.UUID) return false;
            return room.members.some(
                (member) => member.UUID === auth.user.UUID && member.role === 1,
            );
        },
    },

    actions: {
        /**
         * Keep the list projection separate from the room detail. A global
         * `sync-update-rooms` refresh must never strip `entityInfos` or
         * `watchableEntityUUID` from the room the player is using.
         */
        upsertRoom(room: SyncRoomDetailDTO) {
            const listItem = toListItem(room);
            const index = this.roomList.findIndex((entry) => entry.ID === room.ID);
            if (index === -1) this.roomList.push(listItem);
            else this.roomList[index] = listItem;

            if (this.currentRoomID === room.ID) {
                this.currentRoomDetail = room;
            }
        },

        async loadRooms(refreshCurrent = true) {
            this.listLoading = true;
            try {
                const rooms = await $fetch<SyncRoomListItemDTO[]>(`${useAPIURL()}/room`, {
                    headers: { 'auth-token': useAuthStore().authToken },
                });
                this.roomList = rooms;
                this.lastError = '';
            } catch (err) {
                this.lastError = roomErrorMessage(err, 'Could not load rooms');
            } finally {
                this.listLoading = false;
            }

            if (refreshCurrent && this.currentRoomID !== '-1') {
                await this.loadRoomInfo(this.currentRoomID, { silent: true });
            }
        },

        /**
         * Insert a missing room and replace an existing one. Background
         * refreshes never redirect; only the join/route entry may do that.
         */
        async loadRoomInfo(
            code: string,
            options: { silent?: boolean; } = {},
        ): Promise<SyncRoomDetailDTO | null> {
            if (code == undefined) code = this.currentRoomID;
            if (!code || code === '-1') return null;
            const normalized = normalizeSyncRoomCode(code);
            if (normalized == null) {
                if (!options.silent) this.lastError = 'Invalid Room ID!';
                return null;
            }

            this.detailLoading = true;
            try {
                const room = await $fetch<SyncRoomDetailDTO>(
                    `${useAPIURL()}/room/${encodeURIComponent(normalized)}`,
                    { headers: { 'auth-token': useAuthStore().authToken } },
                );
                this.upsertRoom(room);
                if (!options.silent) this.lastError = '';
                return room;
            } catch (err) {
                if (!options.silent) {
                    this.lastError = roomErrorMessage(err, 'Could not load room');
                }
                return null;
            } finally {
                this.detailLoading = false;
            }
        },

        async createRoom(): Promise<SyncRoomDetailDTO | null> {
            if (!import.meta.client) return null;

            const code = String(Math.floor(Math.random() * 10_001));
            this.pendingCode = code;
            this.lastError = '';

            const result = await emitAck<SyncRoomDetailDTO>(
                useSocket(),
                'sync-create',
                { ID: code },
            );

            if (!result.ok || !result.data) {
                this.pendingCode = '';
                this.lastError = result.message || 'Could not create room';
                return null;
            }

            this.currentRoomID = code;
            this.pendingCode = '';
            this.joinedSocketID = useSocket().id ?? '';
            this.upsertRoom(result.data);
            await useRouter().push(`/sync/${code}`);
            return result.data;
        },

        async joinRoom(code: string, options: JoinOptions = {}): Promise<boolean> {

            if (this.currentRoomID === code && !options.force) {
                if (!import.meta.client) return true;
                const socket = useSocket();
                // A reconnect creates a new socket ID. The local room pointer
                // alone must never be treated as server membership.
                if (socket.connected && this.joinedSocketID === socket.id) return true;
            }

            if (!import.meta.client) return false;

            const normalized = normalizeSyncRoomCode(code);
            if (normalized == null) {
                this.lastError = 'Invalid Room ID!';
                return false;
            }

            this.lastError = '';
            // Validate/detail-load first so a missing room fails before join,
            // but never block the join on a transient background error.
            await this.loadRoomInfo(normalized, { silent: true });

            const result = await emitAck<SyncRoomDetailDTO>(
                useSocket(),
                'sync-join',
                { ID: normalized },
            );

            if (!result.ok || !result.data) {
                if (options.allowAlreadyJoined && result.message === ALREADY_JOINED_MESSAGE) {
                    this.currentRoomID = normalized;
                    this.joinedSocketID = useSocket().id ?? '';
                    await this.loadRoomInfo(normalized, { silent: true });
                    return this.currentRoom !== null;
                }
                this.lastError = result.message || 'Could not join room';
                return false;
            }

            this.currentRoomID = normalized;
            this.joinedSocketID = useSocket().id ?? '';
            this.upsertRoom(result.data);

            if (options.navigate !== false && String(useRoute().params.code ?? '') !== normalized) {
                await useRouter().push(`/sync/${normalized}`);
            }
            return true;
        },

        async leaveRoom(options: LeaveOptions = {}): Promise<boolean> {
            const code = this.currentRoomID;
            if (code === '-1') {
                if (options.navigate) await useRouter().push('/sync');
                return true;
            }

            let ok = true;
            let message = '';
            if (import.meta.client) {
                const socket = useSocket();
                if (socket.connected) {
                    const result = await emitAck(socket, 'sync-leave', { ID: code });
                    ok = result.ok;
                    if (!ok) message = result.message || 'Could not leave room';
                }
            }

            this.$reset();
            if (!ok) this.lastError = message;
            if (options.reloadList !== false) {
                await this.loadRooms(false);
            }
            if (options.navigate) {
                await useRouter().push('/sync');
            }
            return ok;
        },

        async promote(userUUID: string): Promise<boolean> {
            if (!import.meta.client) return false;
            const result = await emitAck(useSocket(), 'sync-promote', { userUUID });
            if (!result.ok) {
                this.lastError = result.message || 'Could not promote user';
                return false;
            }
            this.lastError = '';
            await this.loadRoomInfo(this.currentRoomID, { silent: true });
            return true;
        },

        async selectSeries(seriesUUID: string): Promise<boolean> {
            if (!import.meta.client) return false;
            const result = await emitAck(useSocket(), 'sync-selectSeries', { ID: seriesUUID });
            if (!result.ok) {
                this.lastError = result.message || 'Could not select series';
                return false;
            }
            this.lastError = '';
            this.applySeriesSelection(seriesUUID);
            await this.loadRoomInfo(this.currentRoomID, { silent: true });
            return true;
        },

        async changeVideo(payload: SyncVideoChangePayload): Promise<boolean> {
            if (!import.meta.client) return false;
            const result = await emitAck<{ watchableEntityUUID: string | null; }>(
                useSocket(),
                'sync-video-change',
                payload,
            );
            if (!result.ok) {
                this.lastError = result.message || 'Could not change video';
                return false;
            }

            this.lastError = '';
            const isClear = payload.season === -1 && payload.episode === -1 && payload.movie === -1;
            this.applyVideoChange({
                ...payload,
                watchableEntityUUID: result.data?.watchableEntityUUID ?? null,
                ...(isClear ? { season: -1, episode: -1, movie: -1 } : {}),
            });
            await this.loadRoomInfo(this.currentRoomID, { silent: true });
            return true;
        },

        sendVideoAction(payload: SyncVideoActionPayload) {
            if (!import.meta.client) return;
            const socket = useSocket();
            if (!socket.connected) return;
            socket.emit('sync-video-action', payload);
        },

        applySeriesSelection(seriesID: string) {
            const room = this.currentRoom;
            if (!room) return;
            room.seriesID = seriesID;
            room.entityInfos = undefined;
            room.watchableEntityUUID = null;
            this.upsertRoom(room);
        },

        applyVideoChange(payload: SyncVideoChangePayload) {
            const room = this.currentRoom;
            if (!room) return;

            const isClear = payload.season === -1 && payload.episode === -1 && payload.movie === -1;
            if (isClear) {
                room.entityInfos = undefined;
                room.watchableEntityUUID = null;
            } else {
                room.entityInfos = {
                    season: payload.season,
                    episode: payload.episode,
                    movie: payload.movie,
                    lang: payload.lang,
                };
                if (payload.watchableEntityUUID !== undefined) {
                    room.watchableEntityUUID = payload.watchableEntityUUID;
                }
            }
            this.upsertRoom(room);
        },
    },
});
