import { randomUUID } from 'node:crypto';
import type { SyncRoom, SyncRoomEntityInfos, SyncRoomStoredMember } from '@cinefinn/types/models/system';
import type { timestamped } from '@cinefinn/types/shared';
import type {
    SyncAck,
    SyncRoomDetailDTO,
    SyncMessage,
    SyncVideoAction,
    SyncVideoActionPayload,
    SyncVideoChangePayload,
} from '@cinefinn/types/socket';
import type { definedSocket } from '../index.js';
import { seriesTable, syncRoomsTable } from '../database.js';
import { getIO } from '../utils.js';
import { isLang, resolveWatchableEntity } from './entity.resolver.js';
import {
    normalizeEntityInfos,
    normalizeRoomCode,
    normalizeStoredMembers,
    roomToDetailDTO,
} from './room.mapper.js';
import { withRoomLock } from './room.lock.js';

const OWNER_ERROR = 'You are either not in the room or the owner!';
const SELECTION_ERROR = 'This selection is not available!';
const DUPLICATE_ROOM_ERROR = 'The Room ID is already occupied, please try again!';
const MISSING_ROOM_ERROR = 'The Room ID does not exist!';

type SyncRoomRow = SyncRoom & timestamped;
type SyncAckAny = ((result: SyncAck<any>) => void) | undefined;

function userId(socket: definedSocket): string {
    const auth = socket.data.auth;
    if (auth.type !== 'client') throw new Error('Not a client socket');
    return auth.user.UUID;
}

function userName(socket: definedSocket): string {
    const auth = socket.data.auth;
    if (auth.type !== 'client') throw new Error('Not a client socket');
    return auth.user.username;
}

function emitError(socket: definedSocket, message: string) {
    const payload: SyncMessage = { type: 'error', message };
    socket.emit('sync-message', payload);
}

function emitSuccess(socket: definedSocket, message: string) {
    const payload: SyncMessage = { type: 'success', message };
    socket.emit('sync-message', payload);
}

function fail<T>(socket: definedSocket, ack: ((result: SyncAck<T>) => void) | undefined, message: string) {
    emitError(socket, message);
    ack?.({ ok: false, message });
}

function isDuplicateKeyError(error: unknown): boolean {
    if (error == null || typeof error !== 'object') return false;
    const candidate = error as { code?: unknown; errno?: unknown; };
    return candidate.code === 'ER_DUP_ENTRY' || candidate.errno === 1062;
}

async function getRoom(code: string): Promise<SyncRoomRow | null> {
    return await syncRoomsTable.getOne({ code, unique: true });
}

async function broadcastRoomUpdate(excludeSocketId?: string) {
    const sockets = await getIO().fetchSockets();
    for (const socket of sockets) {
        if (socket.data.auth.type !== 'client') continue;
        if (excludeSocketId && socket.id === excludeSocketId) continue;
        socket.emit('sync-update-rooms');
    }
}

async function emitToRoom(
    code: string,
    event: 'sync-selectSeries' | 'sync-video-change' | 'sync-video-action',
    payload: { ID: string; } | SyncVideoChangePayload | SyncVideoActionPayload,
    excludeSocketId?: string,
) {
    const sockets = await getIO().fetchSockets();
    for (const socket of sockets) {
        if (socket.data.auth.type !== 'client') continue;
        if (socket.data.sync?.code !== code) continue;
        if (excludeSocketId && socket.id === excludeSocketId) continue;

        if (event === 'sync-selectSeries') {
            socket.emit(event, payload as { ID: string; });
        } else if (event === 'sync-video-change') {
            socket.emit(event, payload as SyncVideoChangePayload);
        } else {
            socket.emit(event, payload as SyncVideoActionPayload);
        }
    }
}

interface OwnedRoom {
    code: string;
    room: SyncRoomRow;
    members: SyncRoomStoredMember[];
    owner: SyncRoomStoredMember;
}

async function requireOwnerRoom(
    socket: definedSocket,
    ack: SyncAckAny,
): Promise<OwnedRoom | null> {
    const code = socket.data.sync?.code;
    if (!code) {
        fail(socket, ack, OWNER_ERROR);
        return null;
    }

    const room = await getRoom(code);
    if (!room) {
        socket.data.sync = undefined;
        fail(socket, ack, MISSING_ROOM_ERROR);
        return null;
    }

    const members = normalizeStoredMembers(room.members);
    const owner = members.find((member) => member.UUID === userId(socket));
    if (!owner || owner.role !== 1) {
        fail(socket, ack, OWNER_ERROR);
        return null;
    }

    return { code, room, members, owner };
}

async function leaveCurrentRoom(
    socket: definedSocket,
    explicit: boolean,
    ack?: (result: SyncAck) => void,
): Promise<void> {
    const code = socket.data.sync?.code;
    if (!code) {
        if (explicit) ack?.({ ok: true });
        return;
    }

    let changed = false;
    let missing = false;

    await withRoomLock(code, async () => {
        const room = await getRoom(code);
        if (!room) {
            missing = true;
            socket.data.sync = undefined;
            return;
        }

        const uid = userId(socket);
        const members = normalizeStoredMembers(room.members)
            .filter((member) => member.UUID !== uid);

        if (members.length === 0) {
            await syncRoomsTable.delete({ UUID: room.UUID });
        } else {
            if (!members.some((member) => member.role === 1)) {
                members[0]!.role = 1;
            }
            await syncRoomsTable.update({ UUID: room.UUID }, { members });
        }

        socket.data.sync = undefined;
        changed = true;
    });

    if (missing) {
        if (explicit) fail(socket, ack, MISSING_ROOM_ERROR);
        return;
    }

    if (changed) {
        await broadcastRoomUpdate();
    }
    if (explicit) ack?.({ ok: true });
}

function validateVideoChange(payload: SyncVideoChangePayload): SyncRoomEntityInfos | null | string {
    if (payload == null || typeof payload !== 'object') return SELECTION_ERROR;

    const { season, episode, movie, langchange, lang } = payload;
    if (!Number.isInteger(season) || !Number.isInteger(episode) || !Number.isInteger(movie)) {
        return SELECTION_ERROR;
    }
    if (season < -1 || episode < -1 || movie < -1) return SELECTION_ERROR;
    if (typeof langchange !== 'boolean') return SELECTION_ERROR;
    if (!isLang(lang)) return SELECTION_ERROR;

    const isClear = season === -1 && episode === -1 && movie === -1;
    const isMovie = movie > 0 && season === -1 && episode === -1;
    const isEpisode = season > 0 && episode > 0 && movie === -1;

    if (!isClear && !isMovie && !isEpisode) return SELECTION_ERROR;

    if (isClear) return null;
    return { season, episode, movie, lang };
}

function validateVideoAction(payload: SyncVideoActionPayload):
    | { action: SyncVideoAction; value: boolean | number; time?: number; }
    | string {
    if (payload == null || typeof payload !== 'object') return 'Invalid video action!';

    const action = payload.action;
    if (action !== 'sync-playback' && action !== 'sync-skip' && action !== 'sync-skipTimeline') {
        return 'Invalid video action!';
    }

    if (action === 'sync-playback') {
        if (typeof payload.value !== 'boolean') return 'Invalid video action!';
        const time = payload.time;
        if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
            return 'Invalid video action!';
        }
        return { action, value: payload.value, time };
    }

    const numeric = typeof payload.value === 'number'
        ? payload.value
        : typeof payload.time === 'number'
            ? payload.time
            : NaN;
    if (!Number.isFinite(numeric) || numeric < 0) return 'Invalid video action!';
    return { action, value: numeric };
}

export function initializeSyncSocket(socket: definedSocket) {
    socket.data.sync = undefined;

    const guard = (ack: SyncAckAny, fn: () => Promise<void>) => {
        fn().catch((error) => {
            console.error('[sync] handler failed', {
                socket: socket.id,
                user: socket.data.auth.type === 'client' ? socket.data.auth.user.UUID : undefined,
                code: socket.data.sync?.code,
                error: error instanceof Error ? error.message : error,
            });
            const message = 'Internal sync error';
            emitError(socket, message);
            ack?.({ ok: false, message });
        });
    };

    socket.on('sync-create', (payload, ack) => guard(ack, async () => {
        const code = normalizeRoomCode(payload?.ID);
        if (code == null) {
            fail(socket, ack, 'Invalid Room ID!');
            return;
        }

        if (socket.data.sync?.code && socket.data.sync.code !== code) {
            await leaveCurrentRoom(socket, false);
        }

        let created: SyncRoomRow | null = null;

        await withRoomLock(code, async () => {
            const existing = await getRoom(code);
            if (existing) {
                fail(socket, ack, DUPLICATE_ROOM_ERROR);
                return;
            }

            const member: SyncRoomStoredMember = {
                UUID: userId(socket),
                username: userName(socket),
                role: 1,
            };

            try {
                created = await syncRoomsTable.create({
                    UUID: randomUUID(),
                    code,
                    series_UUID: '',
                    watchableEntity_UUID: null,
                    entityInfos: null,
                    members: [member],
                });
                socket.data.sync = { code };
            } catch (error) {
                if (isDuplicateKeyError(error)) {
                    fail(socket, ack, DUPLICATE_ROOM_ERROR);
                    return;
                }
                throw error;
            }
        });

        if (!created) return;

        emitSuccess(socket, `Room with ID ${code} successfully created!`);
        ack?.({ ok: true, data: roomToDetailDTO(created) });
        await broadcastRoomUpdate(socket.id);
    }));

    socket.on('sync-join', (payload, ack) => guard(ack, async () => {
        const code = normalizeRoomCode(payload?.ID);
        if (code == null) {
            fail(socket, ack, 'Invalid Room ID!');
            return;
        }

        if (socket.data.sync?.code && socket.data.sync.code !== code) {
            await leaveCurrentRoom(socket, false);
        }

        let joined: SyncRoomRow | null = null;

        await withRoomLock(code, async () => {
            const room = await getRoom(code);
            if (!room) {
                fail(socket, ack, MISSING_ROOM_ERROR);
                return;
            }

            const members = normalizeStoredMembers(room.members);
            const uid = userId(socket);
            if (members.some((member) => member.UUID === uid)) {
                fail(socket, ack, 'You are already in this room!');
                return;
            }

            members.push({ UUID: uid, username: userName(socket), role: 0 });
            await syncRoomsTable.update({ UUID: room.UUID }, { members });

            joined = await getRoom(code);
            if (!joined) {
                fail(socket, ack, MISSING_ROOM_ERROR);
                return;
            }
            socket.data.sync = { code };
        });

        if (!joined) return;

        await broadcastRoomUpdate();
        ack?.({ ok: true, data: roomToDetailDTO(joined) });
    }));

    socket.on('sync-leave', (payload, ack) => guard(ack, async () => {
        const code = normalizeRoomCode(payload?.ID);
        if (code == null) {
            fail(socket, ack, 'Invalid Room ID!');
            return;
        }
        if (socket.data.sync?.code !== code) {
            fail(socket, ack, 'You tried to leave a room that your ID is not enlisted in');
            return;
        }
        await leaveCurrentRoom(socket, true, ack);
    }));

    socket.on('sync-selectSeries', (payload, ack) => guard(ack, async () => {
        const code = socket.data.sync?.code;
        if (!code) {
            fail(socket, ack, OWNER_ERROR);
            return;
        }

        let selected = false;

        await withRoomLock(code, async () => {
            const owned = await requireOwnerRoom(socket, ack);
            if (!owned) return;

            const seriesUUID = payload?.ID;
            if (typeof seriesUUID !== 'string' || seriesUUID === '') {
                fail(socket, ack, 'Series not found!');
                return;
            }

            const series = await seriesTable.getOne({ UUID: seriesUUID, unique: true });
            if (!series) {
                fail(socket, ack, 'Series not found!');
                return;
            }

            await syncRoomsTable.update(
                { UUID: owned.room.UUID },
                {
                    series_UUID: seriesUUID,
                    entityInfos: null,
                    watchableEntity_UUID: null,
                },
            );

            const clearPayload: SyncVideoChangePayload = {
                season: -1,
                episode: -1,
                movie: -1,
                langchange: false,
                lang: normalizeEntityInfos(owned.room.entityInfos)?.lang ?? 'GerDub',
                watchableEntityUUID: null,
            };

            await emitToRoom(code, 'sync-selectSeries', { ID: seriesUUID }, socket.id);
            await emitToRoom(code, 'sync-video-change', clearPayload, socket.id);

            ack?.({ ok: true });
            selected = true;
        });

        if (selected) {
            await broadcastRoomUpdate();
        }
    }));

    socket.on('sync-promote', (payload, ack) => guard(ack, async () => {
        const code = socket.data.sync?.code;
        if (!code) {
            fail(socket, ack, OWNER_ERROR);
            return;
        }

        const targetUUID = typeof payload?.userUUID === 'string' ? payload.userUUID : '';
        let promoted = false;

        await withRoomLock(code, async () => {
            const owned = await requireOwnerRoom(socket, ack);
            if (!owned) return;

            if (!owned.members.some((member) => member.UUID === targetUUID)) {
                fail(socket, ack, 'The User you want to promote is not in this room!');
                return;
            }

            const members = owned.members.map<SyncRoomStoredMember>((member) => ({
                UUID: member.UUID,
                username: member.username,
                role: member.UUID === targetUUID ? 1 : 0,
            }));

            await syncRoomsTable.update({ UUID: owned.room.UUID }, { members });
            promoted = true;
            ack?.({ ok: true });
        });

        if (promoted) {
            await broadcastRoomUpdate();
        }
    }));

    socket.on('sync-video-change', (payload, ack) => guard(ack, async () => {
        const code = socket.data.sync?.code;
        if (!code) {
            fail(socket, ack, OWNER_ERROR);
            return;
        }

        const infos = validateVideoChange(payload);
        if (typeof infos === 'string') {
            fail(socket, ack, infos);
            return;
        }

        await withRoomLock(code, async () => {
            const owned = await requireOwnerRoom(socket, ack);
            if (!owned) return;

            if (infos == null) {
                await syncRoomsTable.update(
                    { UUID: owned.room.UUID },
                    { entityInfos: null, watchableEntity_UUID: null },
                );
                const clearPayload: SyncVideoChangePayload = {
                    ...payload,
                    watchableEntityUUID: null,
                };
                await emitToRoom(code, 'sync-video-change', clearPayload, socket.id);
                ack?.({ ok: true, data: { watchableEntityUUID: null } });
                return;
            }

            if (!owned.room.series_UUID) {
                fail(socket, ack, SELECTION_ERROR);
                return;
            }

            const watchableEntity = await resolveWatchableEntity(owned.room.series_UUID, infos);
            if (!watchableEntity) {
                fail(socket, ack, SELECTION_ERROR);
                return;
            }

            await syncRoomsTable.update(
                { UUID: owned.room.UUID },
                {
                    entityInfos: infos,
                    watchableEntity_UUID: watchableEntity.UUID,
                },
            );

            const outbound: SyncVideoChangePayload = {
                ...payload,
                lang: infos.lang,
                watchableEntityUUID: watchableEntity.UUID,
            };
            await emitToRoom(code, 'sync-video-change', outbound, socket.id);
            ack?.({ ok: true, data: { watchableEntityUUID: watchableEntity.UUID } });
        });
    }));

    socket.on('sync-video-action', (payload, ack) => guard(ack, async () => {
        const owned = await requireOwnerRoom(socket, ack);
        if (!owned) return;

        const action = validateVideoAction(payload);
        if (typeof action === 'string') {
            fail(socket, ack, action);
            return;
        }

        await emitToRoom(owned.code, 'sync-video-action', action, socket.id);
        ack?.({ ok: true });
    }));

    socket.on('disconnect', () => {
        guard(undefined, async () => {
            await leaveCurrentRoom(socket, false);
        });
    });
}
