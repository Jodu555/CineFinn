import { HTTPException } from 'hono/http-exception';
import type { SyncVideoInfoSnapshot } from '@cinefinn/types/socket';
import { syncRoomsTable } from '../database.js';
import { getIO } from '../utils.js';
import { normalizeStoredMembers } from './room.mapper.js';

const HEADSUP_TIMEOUT_MS = 15_000;

interface HeadsupEmitter {
    /**
     * BroadcastOperator acknowledgements resolve with one response per socket.
     * The operator targets exactly one socket, so the snapshot is the first
     * element (the runtime does not match the published single-socket typings).
     */
    emitWithAck(event: 'sync-video-info'): Promise<SyncVideoInfoSnapshot | SyncVideoInfoSnapshot[]>;
}

/**
 * Collapse concurrent requests for the same room into one owner round-trip.
 * Every waiting HTTP request receives the same valid snapshot.
 */
const inFlightHeadsups = new Map<string, Promise<SyncVideoInfoSnapshot>>();

async function requestOwnerSnapshotUncached(code: string): Promise<SyncVideoInfoSnapshot> {
    const io = getIO();
    const room = await syncRoomsTable.getOne({ code, unique: true });
    if (!room) {
        throw new HTTPException(404, { message: 'Room not found!' });
    }

    const ownerUUIDs = new Set(
        normalizeStoredMembers(room.members)
            .filter((member) => member.role === 1)
            .map((member) => member.UUID),
    );

    const sockets = await io.fetchSockets();
    const ownerSocket = sockets.find((socket) => {
        if (socket.data.auth.type !== 'client') return false;
        if (socket.data.sync?.code !== code) return false;
        return ownerUUIDs.has(socket.data.auth.user.UUID);
    });

    if (!ownerSocket) {
        throw new HTTPException(503, {
            message: 'Owner connection currently not available!',
        });
    }

    try {
        const emitter = io
            .to(ownerSocket.id)
            .timeout(HEADSUP_TIMEOUT_MS) as unknown as HeadsupEmitter;
        const response = await emitter.emitWithAck('sync-video-info');
        const snapshot = Array.isArray(response) ? response[0] : response;

        if (
            snapshot == null ||
            typeof snapshot.currentTime !== 'number' ||
            !Number.isFinite(snapshot.currentTime) ||
            typeof snapshot.isPlaying !== 'boolean'
        ) {
            throw new Error('Invalid owner snapshot');
        }

        return {
            currentTime: Math.max(0, snapshot.currentTime),
            isPlaying: snapshot.isPlaying,
        };
    } catch (err) {
        console.error('[room] heads-up failed', code, err instanceof Error ? err.message : err);
        throw new HTTPException(504, {
            message: 'No response from rooms owner!',
        });
    }
}

export function requestOwnerSnapshot(code: string): Promise<SyncVideoInfoSnapshot> {
    const existing = inFlightHeadsups.get(code);
    if (existing) return existing;

    const request = requestOwnerSnapshotUncached(code).finally(() => {
        if (inFlightHeadsups.get(code) === request) {
            inFlightHeadsups.delete(code);
        }
    });
    inFlightHeadsups.set(code, request);
    return request;
}
