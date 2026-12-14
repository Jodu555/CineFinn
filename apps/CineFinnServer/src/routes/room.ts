import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { authMiddleware } from '../middleware/auth.js';
import { syncRoomsTable } from '../database.js';
import {
    normalizeRoomCode,
    normalizeStoredMembers,
    roomToDetailDTO,
    roomToListItemDTO,
} from '../sync/room.mapper.js';
import { requestOwnerSnapshot } from '../sync/headsup.js';

export const roomRouter = new Hono()
    .get('/', authMiddleware, async (c) => {
        const rows = await syncRoomsTable.get({});
        return c.json(rows.map(roomToListItemDTO));
    })
    .get('/:code', authMiddleware, async (c) => {
        const code = normalizeRoomCode(c.req.param('code'));
        if (code == null) {
            throw new HTTPException(400, { message: 'Invalid Room ID!' });
        }

        const room = await syncRoomsTable.getOne({ code, unique: true });
        if (room == undefined) {
            throw new HTTPException(404, { message: 'Room not found!' });
        }

        return c.json(roomToDetailDTO(room));
    })
    .get('/:code/headsup', authMiddleware, async (c) => {
        const code = normalizeRoomCode(c.req.param('code'));
        if (code == null) {
            throw new HTTPException(400, { message: 'Invalid Room ID!' });
        }

        const room = await syncRoomsTable.getOne({ code, unique: true });
        if (room == undefined) {
            throw new HTTPException(404, { message: 'Room not found!' });
        }

        const user = c.get('credentials').user;
        const member = normalizeStoredMembers(room.members)
            .find((entry) => entry.UUID === user.UUID);
        if (!member || member.role !== 0) {
            throw new HTTPException(403, {
                message: 'You are either not in the room or the owner!',
            });
        }

        return c.json(await requestOwnerSnapshot(code));
    });
