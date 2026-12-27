import { errors } from '@cinefinn/types/shared';
import { ApiError } from '../apiErrors.js';
import axios from "axios";
import { Hono } from "hono";
import { createStorage, prefixStorage } from "unstorage";
import fsDriver from 'unstorage/drivers/fs';
import { cacheRegistry } from "./admin/cache.js";
import { buildCacheKey, parseParams, processImage, TransformParameterError } from "../utils/imageTransform.js";

interface ImageCacheData {
    url: string;
    data: Uint8Array;
    contentType: string;
    lastFetched: number;
}

interface ImageTransformData {
    /** Base64-encoded image buffer */
    data: string;
    contentType: string;
    createdAt: number;
    ttlMs: number;
}

const imageStorage = createStorage<ImageCacheData>({
    driver: fsDriver({
        base: './temp/imageStorage',
    })
})

const imageRewriteStorage = prefixStorage<ImageCacheData>(imageStorage, 'imageRewrite');
const imageTransformStorage = prefixStorage<ImageTransformData>(imageStorage, 'imageTransform');

cacheRegistry.set('imageCache', imageStorage);
cacheRegistry.set('imageRewriteCache', imageRewriteStorage);
cacheRegistry.set('imageTransformCache', imageTransformStorage);

const CACHE_TIME_IN_MILLIS = 1000 * 60 * 60 * 24 * 7; // 7 days in milliseconds

const router = new Hono()
    .get('/rewrite', async (c) => {
        const url = c.req.query('url');
        if (!url) {
            throw new ApiError(errors.E_IMAGE_URL_MISSING);
        }
        const imageData = await imageStorage.get(url);
        if (imageData && Date.now() - imageData.lastFetched < CACHE_TIME_IN_MILLIS) {

            const data = imageData.data instanceof Uint8Array
                ? imageData.data
                : new Uint8Array(Object.values(imageData.data));

            return new Response(data as any, {
                headers: {
                    'Content-Type': imageData.contentType,
                    'Cache-Control': `public, immutable, max-age=${CACHE_TIME_IN_MILLIS / 1000}`,
                    'CACHE-AGE': `${Date.now() - imageData.lastFetched}`,
                }
            });
        }
        const response = await axios.get<Uint8Array>(url, {
            responseType: 'arraybuffer',
        }).catch(() => null);
        if (response?.status !== 200) {
            throw new ApiError(errors.E_IMAGE_FETCH_FAILED);
        }

        const header = response.headers['content-type'];
        const contentType = typeof header === 'string' && header ? header : 'application/octet-stream';
        const imageBuffer = new Uint8Array(response.data);

        await imageStorage.set(url, {
            url,
            data: imageBuffer,
            contentType,
            lastFetched: Date.now(),
        });

        c.header('Content-Type', contentType);
        c.header('Cache-Control', `public, immutable, max-age=${CACHE_TIME_IN_MILLIS / 1000}`);

        return c.body(imageBuffer);
    })
    .get('/transform', async (c) => {
        const query = c.req.query() as Record<string, string>;

        let params;
        try {
            params = parseParams(query);
        } catch {
            throw new ApiError(query.url ? errors.E_VALIDATION_FAILED : errors.E_IMAGE_URL_MISSING);
        }

        const cacheKey = buildCacheKey(params);
        const skipCache = query["no-cache"] === "true" || query["no-cache"] === "1";


        if (!skipCache) {
            const cachedItem = await imageTransformStorage.getItem(cacheKey);

            if (cachedItem && Date.now() - cachedItem.createdAt < cachedItem.ttlMs) {
                return new Response(Buffer.from(cachedItem.data, "base64") as any, {
                    headers: {
                        "Content-Type": cachedItem.contentType,
                        "X-Cache": "HIT",
                        "Cache-Control": `public, max-age=${CACHE_TIME_IN_MILLIS / 1000}`,
                    },
                });
            }
        }

        let result: { buffer: Buffer; contentType: string };
        try {
            result = await processImage(params);
        } catch (error) {
            if (error instanceof TransformParameterError) {
                const { parameter, expected } = error;
                throw new ApiError(errors.E_IMAGE_TRANSFORM_FAILED, { parameter, expected });
            }
            throw new ApiError(errors.E_IMAGE_TRANSFORM_FAILED);
        }

        await imageTransformStorage.setItem(cacheKey, {
            data: result.buffer.toString('base64'),
            contentType: result.contentType,
            createdAt: Date.now(),
            ttlMs: CACHE_TIME_IN_MILLIS,
        });

        return new Response(result.buffer as any, {
            headers: {
                "Content-Type": result.contentType,
                "X-Cache": "MISS",
                "Cache-Control": `public, max-age=${CACHE_TIME_IN_MILLIS / 1000}`,
            },
        });
    });

export { router as imageRouter };
