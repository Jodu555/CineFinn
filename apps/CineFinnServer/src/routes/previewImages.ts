import { errors } from '@cinefinn/types/shared';
import { ApiError, readJson } from '../apiErrors.js';
import { Hono } from "hono";
import { authFullMiddleware } from "../middleware/auth.js";
import { Role } from "@cinefinn/types/models/user";
import z from "zod";
import { getConfig } from "../config.js";
import path from "path";
import fs from "fs";
import { seriesTable, watchableEntitysTable } from "../database.js";
import { isEpisode, isMovie, watchableUUIDToWatchable } from "../utils.js";
import { sanitizeFileName } from "../fileutils.js";

const presignMeta = z.object({
    type: z.enum(['movie', 'episode']),
    seriesUUID: z.string(),
    watchableUUID: z.string(),
    watchableEntityUUID: z.string(),
});

const presignedRequests = new Map<string, z.infer<typeof presignMeta>>();

const router = new Hono()
    .post('/createPresignedURL', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const presignMetaData = presignMeta.parse(await readJson(c));
        const { seriesUUID, watchableUUID, watchableEntityUUID, type } = presignMetaData;

        if (await seriesTable.getOne({ UUID: seriesUUID }) == undefined) {
            throw new ApiError(errors.E_SERIES_NOT_FOUND, { seriesUUID });
        }

        const watchable = await watchableUUIDToWatchable(watchableUUID);
        if (watchable == undefined) {
            throw new ApiError(errors.E_WATCHABLE_NOT_FOUND, { watchableUUID });
        }

        if (watchable.serie_UUID !== seriesUUID) {
            throw new ApiError(errors.E_WATCHABLE_SERIES_MISMATCH, { watchableUUID, seriesUUID });
        }

        const watchableEntity = await watchableEntitysTable.getOne({ UUID: watchableEntityUUID, serie_UUID: seriesUUID });
        if (watchableEntity == undefined) {
            throw new ApiError(errors.E_WATCHABLE_ENTITY_NOT_FOUND, { watchableEntityUUID });
        }

        if (watchableEntity.watchable_UUID !== watchable.UUID) {
            throw new ApiError(errors.E_WATCHABLE_ENTITY_MISMATCH, { watchableEntityUUID, watchableUUID });
        }

        if (isMovie(watchable) && type !== 'movie') {
            throw new ApiError(errors.E_WATCHABLE_TYPE_MISMATCH, { watchableUUID, expected: type, actual: 'movie' });
        }

        if (isEpisode(watchable) && type !== 'episode') {
            throw new ApiError(errors.E_WATCHABLE_TYPE_MISMATCH, { watchableUUID, expected: type, actual: 'episode' });
        }

        const key = crypto.randomUUID();
        presignedRequests.set(key, presignMetaData);

        return c.json({
            key
        });
    })
    .post('/upload', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const key = c.req.query('key');
        if (key == undefined) {
            throw new ApiError(errors.E_UPLOAD_KEY_MISSING);
        }

        if (presignedRequests.has(key) === false) {
            throw new ApiError(errors.E_UPLOAD_KEY_INVALID);
        }

        const presignMetaData = presignedRequests.get(key)!;

        const formData = await c.req.parseBody({ all: true }).catch(() => {
            throw new ApiError(errors.E_VALIDATION_FAILED);
        });

        const rawFiles = formData['file'];
        const fileEntries: File[] = rawFiles
            ? Array.isArray(rawFiles)
                ? (rawFiles.filter((f) => f instanceof File) as File[])
                : rawFiles instanceof File
                    ? [rawFiles]
                    : []
            : [];

        if (fileEntries.length === 0) {
            throw new ApiError(errors.E_UPLOAD_FILES_MISSING);
        }

        const destDir = path.join(getConfig().imagePath, presignMetaData.seriesUUID, 'previewImages', presignMetaData.watchableUUID, presignMetaData.watchableEntityUUID);
        await fs.promises.mkdir(destDir, { recursive: true });

        const saved: string[] = [];

        const validExtensions = ['.jpg', '.jpeg', '.png', '.webp'];

        await Promise.all(
            fileEntries.map(async (file) => {
                const filename = sanitizeFileName(file.name);
                const dest = path.join(destDir, filename);
                const info = path.parse(dest);
                if (validExtensions.includes(info.ext)) {
                    const buffer = Buffer.from(await file.arrayBuffer());
                    await fs.promises.writeFile(dest, buffer);
                    saved.push(filename);
                }
            }),
        );

        if (saved.length === 0) throw new ApiError(errors.E_VALIDATION_FAILED);
        return c.json({ ok: true, saved });
    })
    .post('/deletePresignedURL', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const { key } = z.object({ key: z.string().optional() }).parse(await readJson(c));
        if (key == undefined) {
            throw new ApiError(errors.E_UPLOAD_KEY_MISSING);
        }
        if (presignedRequests.has(key) === false) {
            throw new ApiError(errors.E_UPLOAD_KEY_INVALID);
        }
        presignedRequests.delete(key);
        return c.json({
            status: true,
        });
    });


export { router as previewImagesRouter };
