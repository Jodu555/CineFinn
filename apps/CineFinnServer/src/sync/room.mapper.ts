import type { Langs } from '@cinefinn/types/models/media';
import type { SyncRoom, SyncRoomEntityInfos, SyncRoomStoredMember } from '@cinefinn/types/models/system';
import type { timestamped } from '@cinefinn/types/shared';
import type { SyncRoomDetailDTO, SyncRoomListItemDTO, SyncRole } from '@cinefinn/types/socket';

type SyncRoomRow = SyncRoom & timestamped;

const ROOM_CODE_RE = /^\d{1,5}$/;

/**
 * Normalizes a public room code. Accepts integers and decimal strings in the
 * inclusive range 0..10000. `"0001"` becomes `"1"`; `"12abc"` is rejected.
 */
export function normalizeRoomCode(input: unknown): string | null {
    if (typeof input === 'number' && Number.isInteger(input)) input = String(input);
    if (typeof input !== 'string') return null;
    const raw = input.trim();
    if (!ROOM_CODE_RE.test(raw)) return null;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0 || value > 10_000) return null;
    return String(value);
}

/**
 * The mysql wrapper stores `timestamps: true` columns as varchar values
 * containing `Date.now()`. Normalize every possible representation to ms.
 */
export function timestampMs(value: number | string | Date | null | undefined): number {
    if (value == null) return Date.now();
    if (value instanceof Date) return value.getTime();
    if (typeof value === 'number') return Number.isFinite(value) ? value : Date.now();
    const raw = value.trim();
    if (/^\d+$/.test(raw)) {
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : Date.now();
    }
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? Date.now() : parsed;
}

/**
 * Defensive member normalization. Drops duplicates, coerces roles to 0|1,
 * keeps at most one owner, and promotes the first member if none is owner.
 */
export function normalizeStoredMembers(raw: unknown): SyncRoomStoredMember[] {
    let value = raw;
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(value)) return [];

    const seen = new Set<string>();
    const members: SyncRoomStoredMember[] = [];
    let ownerIndex = -1;

    for (const entry of value) {
        if (entry == null || typeof entry !== 'object') continue;
        const member = entry as Record<string, unknown>;
        const UUID = typeof member.UUID === 'string' ? member.UUID : '';
        if (!UUID || seen.has(UUID)) continue;
        seen.add(UUID);

        const username = typeof member.username === 'string'
            ? member.username
            : typeof member.name === 'string'
                ? member.name
                : '';
        const role: SyncRole = member.role === 1 && ownerIndex === -1 ? 1 : 0;
        if (role === 1) ownerIndex = members.length;
        members.push({ UUID, username, role });
    }

    if (ownerIndex === -1 && members.length > 0) {
        members[0]!.role = 1;
    }

    return members;
}

/**
 * `thingDatabase.create` returns the inserted object *before* MySQL reads it
 * back, so JSON columns can still be strings on create responses. Normalize the
 * coordinates defensively for both legacy and freshly inserted rows.
 */
export function normalizeEntityInfos(raw: unknown): SyncRoomEntityInfos | null {
    let value = raw;
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value);
        } catch {
            return null;
        }
    }
    if (value == null || typeof value !== 'object') return null;

    const candidate = value as Record<string, unknown>;
    const season = candidate.season;
    const episode = candidate.episode;
    const movie = candidate.movie;
    const lang = candidate.lang;

    if (!Number.isInteger(season) || !Number.isInteger(episode) || !Number.isInteger(movie)) {
        return null;
    }
    if (typeof lang !== 'string') return null;

    return {
        season: season as number,
        episode: episode as number,
        movie: movie as number,
        lang: lang as Langs,
    };
}

function toMemberDTO(member: SyncRoomStoredMember) {
    return {
        UUID: member.UUID,
        name: member.username,
        role: member.role === 1 ? 1 as const : 0 as const,
    };
}

/** `GET /room` projection: never includes entityInfos or watchableEntityUUID. */
export function roomToListItemDTO(room: SyncRoomRow): SyncRoomListItemDTO {
    return {
        ID: room.code,
        seriesID: room.series_UUID || '',
        members: normalizeStoredMembers(room.members).map(toMemberDTO),
        created_at: timestampMs(room.created_at),
    };
}

/** `GET /room/:code` projection: includes selection coordinates and resolved entity. */
export function roomToDetailDTO(room: SyncRoomRow): SyncRoomDetailDTO {
    const entityInfos = normalizeEntityInfos(room.entityInfos);
    return {
        ...roomToListItemDTO(room),
        entityInfos: entityInfos ?? undefined,
        watchableEntityUUID: room.watchableEntity_UUID || null,
    };
}
