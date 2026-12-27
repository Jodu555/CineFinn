import { errors } from '@cinefinn/types/shared';
import { ApiError, readJson } from '../apiErrors.js';
import { Hono } from "hono";
import { authMiddleware } from "../middleware/auth.js";
import { playlistsTable, seriesTable } from "../database.js";
import z from "zod";
import { generatePlaylistID } from '../utils/IdGenerators.js';
import { createStorage } from "unstorage";
import { cacheRegistry } from "./admin/cache.js";
import { cachingMiddleware } from "../utils.js";
import type { Account, Playlist, timestamped } from "@cinefinn/types";

const playlistCreateSchema = z.object({
    name: z.string().min(3).max(64).trim(),
    description: z.string().max(256).trim().optional(),
});

const playlistItemsSchema = z.object({
    items: z.array(z.string()).min(4).max(50),
});

const playlistStorage = createStorage<(Playlist & timestamped)[]>();

cacheRegistry.set('playlist', playlistStorage);

const getCacheKey = (user: Account) => `playlist-${user.UUID}`;


const router = new Hono()
    .get('/', authMiddleware, cachingMiddleware(playlistStorage, (c) => getCacheKey(c.get('credentials').user)), async (c) => {
        const user = c.get('credentials').user;
        const playlists = await playlistsTable.get({
            account_UUID: user.UUID,
        });
        return c.json(playlists);
    })
    .post('/', authMiddleware, async (c) => {
        const playlistData = playlistCreateSchema.parse(await readJson(c));

        const user = c.get('credentials').user;

        const playlistUUID = generatePlaylistID();
        await playlistsTable.create({
            UUID: playlistUUID,
            account_UUID: user.UUID,
            name: playlistData.name,
            description: playlistData.description || '',
            items: [],
            settings: {
                sendEmailOnUpdate: false,
            },
        });
        await playlistStorage.del('playlist-' + user.UUID);

        return c.json({
            message: 'Successfully created playlist',
            playlistUUID,
        });
    })
    .put('/:UUID', authMiddleware, async (c) => {
        const playlistData = playlistCreateSchema.parse(await readJson(c));

        const user = c.get('credentials').user;

        const playlist = await playlistsTable.getOne({
            UUID: c.req.param('UUID'),
            account_UUID: user.UUID,
            unique: true,
        });

        if (playlist == undefined) {
            throw new ApiError(errors.E_PLAYLIST_NOT_FOUND, { playlistUUID: c.req.param('UUID') });
        }

        await playlistsTable.update({
            UUID: playlist.UUID,
            account_UUID: user.UUID,
            unique: true,
        }, {
            name: playlistData.name,
            description: playlistData.description || '',
        });
        await playlistStorage.del(getCacheKey(user));

        return c.json({
            message: 'Successfully updated playlist',
        });
    })
    .delete('/:UUID', authMiddleware, async (c) => {
        const user = c.get('credentials').user;

        const playlist = await playlistsTable.getOne({
            UUID: c.req.param('UUID'),
            account_UUID: user.UUID,
            unique: true,
        });

        if (playlist == undefined) {
            throw new ApiError(errors.E_PLAYLIST_NOT_FOUND, { playlistUUID: c.req.param('UUID') });
        }

        await playlistsTable.delete({
            UUID: playlist.UUID,
            account_UUID: user.UUID,
        });
        await playlistStorage.del(getCacheKey(user));

        return c.json({
            message: 'Successfully deleted playlist',
        });
    })
    .put('/:UUID/:itemUUID', authMiddleware, async (c) => {
        const playlistUUID = c.req.param('UUID');
        const itemUUID = c.req.param('itemUUID');

        const user = c.get('credentials').user;

        const [
            playlist,
            series,
        ] = await Promise.all([
            playlistsTable.getOne({
                UUID: playlistUUID,
                account_UUID: user.UUID,
                unique: true,
            }),
            seriesTable.getOne({
                UUID: itemUUID,
                unique: true,
            })
        ]);

        if (playlist == undefined) {
            throw new ApiError(errors.E_PLAYLIST_NOT_FOUND, { playlistUUID });
        }

        if (series == undefined) {
            throw new ApiError(errors.E_SERIES_NOT_FOUND, { seriesUUID: itemUUID });
        }

        await playlistsTable.update({
            UUID: playlist.UUID,
            account_UUID: user.UUID,
            unique: true,
        }, {
            items: playlist.items.concat([itemUUID]),
        });
        await playlistStorage.del(getCacheKey(user));

        return c.json({
            message: 'Successfully added items to playlist',
        });
    })
    .delete('/:UUID/:itemUUID', authMiddleware, async (c) => {
        const playlistUUID = c.req.param('UUID');
        const itemUUID = c.req.param('itemUUID');

        const user = c.get('credentials').user;

        const playlist = await playlistsTable.getOne({
            UUID: playlistUUID,
            account_UUID: user.UUID,
            unique: true,
        });

        if (playlist == undefined) {
            throw new ApiError(errors.E_PLAYLIST_NOT_FOUND, { playlistUUID });
        }

        if (playlist.items.find(UUID => UUID === itemUUID) === undefined) {
            throw new ApiError(errors.E_PLAYLIST_ITEM_NOT_FOUND, { playlistUUID, itemUUID });
        }

        await playlistsTable.update({
            UUID: playlist.UUID,
            account_UUID: user.UUID,
            unique: true,
        }, {
            items: playlist.items.filter((i) => i !== itemUUID),
        });
        await playlistStorage.del(getCacheKey(user));

        return c.json({
            message: 'Successfully removed items from playlist',
        });
    });

export { router as playlistRouter };
