import { errors } from '@cinefinn/types/shared';
import { ApiError, readJson } from '../../apiErrors.js';
import { Hono } from 'hono';
import type { Storage } from 'unstorage';
import { authFullMiddleware } from '../../middleware/auth.js';
import { Role } from '@cinefinn/types/models/user';

export const cacheRegistry = new Map<string, Storage<any>>();

export const cacheRouter = new Hono()
    .get('/caches', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const names = Array.from(cacheRegistry.keys());
        return c.json(names);
    })
    .get('/caches/:name/keys', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const name = c.req.param('name');
        const storage = cacheRegistry.get(name);

        if (!storage) {
            throw new ApiError(errors.E_CACHE_NOT_FOUND, { cacheName: name });
        }

        const keys = await storage.getKeys();
        return c.json({
            status: 'success',
            data: keys,
        });
    })
    .get('/caches/:name/items/:key{.*}', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const name = c.req.param('name');
        const key = c.req.param('key');

        const storage = cacheRegistry.get(name);
        if (!storage) {
            throw new ApiError(errors.E_CACHE_NOT_FOUND, { cacheName: name });
        }

        const item = await storage.getItem(key);

        // Unstorage returns null if not found usually, but we return 404 for a REST API feel
        if (item === null || item === undefined) {
            throw new ApiError(errors.E_CACHE_ITEM_NOT_FOUND, { cacheName: name });
        }

        return c.json({
            status: 'success',
            data: item,
        });
    })
    .post('/caches/:name/items/:key{.*}', authFullMiddleware((user) => user.role >= Role.Admin), async (c) => {
        const name = c.req.param('name');
        const key = c.req.param('key');
        const storage = cacheRegistry.get(name);

        if (!storage) {
            throw new ApiError(errors.E_CACHE_NOT_FOUND, { cacheName: name });
        }

        const value = await readJson(c);
        await storage.setItem(key, value);
        return c.json({
            status: 'success',
            message: 'Item saved',
        });
    })
    .delete('/caches/:name/items/:key{.*}', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const name = c.req.param('name');
        const key = c.req.param('key');
        const storage = cacheRegistry.get(name);

        if (!storage) {
            throw new ApiError(errors.E_CACHE_NOT_FOUND, { cacheName: name });
        }

        await storage.removeItem(key);

        return c.json({
            status: 'success',
            message: 'Item deleted',
        });
    })
    .delete('/caches/:name', authFullMiddleware((user) => user.role >= Role.Admin), async (c) => {
        const name = c.req.param('name');
        const storage = cacheRegistry.get(name);

        if (!storage) {
            throw new ApiError(errors.E_CACHE_NOT_FOUND, { cacheName: name });
        }

        // Clears all keys in this storage instance
        await storage.clear();

        return c.json({
            status: 'success',
            message: `Cache "${name}" cleared`,
        });
    });
