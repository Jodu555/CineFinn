import { errors } from '@cinefinn/types/shared';
import { ApiError, readJson } from '../apiErrors.js';
import { type DetailedEpisode, type DetailedMovie, type DetailedSeason, type DetailedSeries, type DetailedSeriesOverview, type Episode, type FrontendSeries, type Movie, type Season, type Series, type WatchableEntity } from "@cinefinn/types/models/media";
import { Role } from "@cinefinn/types/models/user";
import type { timestamped } from "@cinefinn/types/shared";
import type { CheckForUpdatesOutput } from "@cinefinn/types/socket";
import fs from "fs";
import { Hono } from "hono";
import path from "path";
import { createStorage, prefixStorage } from "unstorage";
import z from "zod";
import { getConfig } from "../config.js";
import { ignoranceTable, seriesTable, watchableEntitysTable } from "../database.js";
import { authFullMiddleware, authMiddleware } from "../middleware/auth.js";
import { filenameParser, type Langs, type ParsedInformation } from "../parser.js";
import { sendSeriesReloadToAll } from "../sockets/client.socket.js";
import { getScraperSocket } from "../sockets/scraper.socket.js";
import { cachingMiddleware, queryDatabase } from "../utils.js";
import { generateSeriesID } from "../utils/IdGenerators.js";
import { cacheRegistry } from "./admin/cache.js";

export const languageSortIndex = {
    'GerDub': 0,
    'GerSub': 1,
    'GerSubK': 2,
    'GerSubC': 3,
    'EngDub': 4,
    'EngSub': 5,
    'EngSubK': 6,
    'EngSubC': 7,
    'JapDub': 8,
} as Record<Langs, number>;
/**
 * The Overarching index storage for all Data that relates to series informations.
 */
const indexStorage = createStorage();
/**
 * Cache for the list of all detailed series. The `/all` route warms it and the
 * per-series, watch, and season routes read from it.
 */
const fullIndexStorage = prefixStorage<DetailedSeries[]>(indexStorage, 'fullIndex');
/**
 * The Storage for the undetailed Series where on key `undetailedIndex` the list of all undetailed series is stored. This is used for the `/` route.
 */
const undetailedIndexStorage = prefixStorage<FrontendSeries[]>(indexStorage, 'undetailedIndex');

export const seriesUpdateStorage = prefixStorage<any>(indexStorage, 'seriesUpdate');

cacheRegistry.set('index', indexStorage);
cacheRegistry.set('fullIndex', fullIndexStorage);
cacheRegistry.set('undetailedIndex', undetailedIndexStorage);
cacheRegistry.set('seriesUpdate', seriesUpdateStorage);

/**
 * The watch page only needs the first few seasons eagerly. Other seasons are
 * sliced out of the existing full-series cache when they are requested.
 */
const INITIAL_DETAILED_SEASON_COUNT = 2;

async function getAllDetailedSeries(): Promise<DetailedSeries[]> {
    const cached = await fullIndexStorage.getItem('fullIndex');
    if (cached != null) return cached;

    const rows = await queryDatabase<any>(`
        SELECT
            series.*,
            (SELECT COALESCE(CONCAT('[', GROUP_CONCAT(
            JSON_OBJECT(
                'UUID', s.UUID,
                'serie_UUID', s.serie_UUID,
                'season_IDX', s.season_IDX,
                'episodes', s.episodes,
                'created_at', s.created_at,
                'updated_at', s.updated_at
            )
            ), ']'), '[]') FROM seasons s WHERE s.serie_UUID = series.UUID) AS seasons_array,
            (SELECT COALESCE(CONCAT('[', GROUP_CONCAT(
            JSON_OBJECT(
                'UUID', m.UUID,
                'primaryName', m.primaryName,
                'serie_UUID', m.serie_UUID,
                'movie_IDX', m.movie_IDX,
                'created_at', m.created_at,
                'updated_at', m.updated_at
            )
            ), ']'), '[]') FROM movies m WHERE m.serie_UUID = series.UUID) AS movies_array,
            (SELECT COALESCE(CONCAT('[', GROUP_CONCAT(
            JSON_OBJECT(
                'UUID', e.UUID,
                'serie_UUID', e.serie_UUID,
                'season_UUID', e.season_UUID,
                'season_IDX', e.season_IDX,
                'episode_IDX', e.episode_IDX,
                'created_at', e.created_at,
                'updated_at', e.updated_at
            )
            ), ']'), '[]') FROM episodes e WHERE e.serie_UUID = series.UUID) AS episodes_array
        FROM series
    `);

    const watchableEntitysByWatchableUUID = new Map<string, (WatchableEntity & timestamped)[]>();
    for (const watchableEntity of await watchableEntitysTable.get({})) {
        const list = watchableEntitysByWatchableUUID.get(watchableEntity.watchable_UUID);
        if (list != undefined) {
            list.push(watchableEntity);
        } else {
            watchableEntitysByWatchableUUID.set(watchableEntity.watchable_UUID, [watchableEntity]);
        }
    }

    const output = rows.map((row: any, index: number) => {
        index % 50 == 0 && console.log(`=> Working.... ${index}/${rows.length} series`);

        const seasons = JSON.parse(row.seasons_array) as Season[];
        const movies = row.movies_array != undefined ? JSON.parse(row.movies_array) as Movie[] : [] as Movie[];
        const episodes = row.episodes_array != undefined ? JSON.parse(row.episodes_array) as Episode[] : [] as Episode[];

        const episodeBySeasonUUID = new Map<string, Episode[]>();
        for (const episode of episodes) {
            const list = episodeBySeasonUUID.get(episode.season_UUID);
            if (list != undefined) {
                list.push(episode);
            } else {
                episodeBySeasonUUID.set(episode.season_UUID, [episode]);
            }
        }

        const detailedSeasons = seasons.map((season) => ({
            ...season,
            episodes: (episodeBySeasonUUID.get(season.UUID) ?? [])
                .sort((a, b) => a.episode_IDX - b.episode_IDX)
                .map((episode) => ({
                    ...episode,
                    watchableEntitys: (watchableEntitysByWatchableUUID.get(episode.UUID) ?? [])
                        .map((watchableEntity) => {
                            delete (watchableEntity as any).filePath;
                            return watchableEntity;
                        })
                        .sort((a, b) => languageSortIndex[a.lang] - languageSortIndex[b.lang]),
                } as DetailedEpisode)),
        } as DetailedSeason)).sort((a, b) => a.season_IDX - b.season_IDX);

        const detailedMovies = movies.map((movie) => ({
            ...movie,
            watchableEntitys: (watchableEntitysByWatchableUUID.get(movie.UUID) ?? [])
                .map((watchableEntity) => {
                    delete (watchableEntity as any).filePath;
                    return watchableEntity;
                })
                .sort((a, b) => languageSortIndex[a.lang] - languageSortIndex[b.lang]),
        } as DetailedMovie)).sort((a, b) => a.movie_IDX - b.movie_IDX);

        const { seasons_array, movies_array, episodes_array, tags, infos, refs, ...series } = row;
        return {
            ...series,
            tags: JSON.parse(tags),
            infos: JSON.parse(infos),
            refs: JSON.parse(refs),
            seasons: detailedSeasons,
            movies: detailedMovies,
        } as DetailedSeries;
    });

    await fullIndexStorage.setItem('fullIndex', output);
    return output;
}

/**
 * This Endpoint is just syntactic Sugar around the fullIndexStorage that is also returned from `/index/all`
 * @param seriesUUID the Series to get the Full Details for
 * @returns The Detailed series in the format of /index/all
 */
async function getCachedDetailedSeries(seriesUUID: string): Promise<DetailedSeries | undefined> {
    return (await getAllDetailedSeries())
        .find((series) => series.UUID === seriesUUID);
}

/**
 * 
 * @param series the series to build the overview for
 * @param requestedSeasonUUIDs the additionalSeasonUUIDS Array to Add ontop of the first 2
 * @returns The Detailed Series overview based on the INITIAL SEASON COUNT and the requestedSeason UUIDS
 */
function buildWatchOverview(series: DetailedSeries, requestedSeasonUUIDs: string[]): DetailedSeriesOverview {
    const eagerSeasonUUIDs = new Set([
        ...series.seasons.slice(0, INITIAL_DETAILED_SEASON_COUNT).map((season) => season.UUID),
        ...requestedSeasonUUIDs,
    ]);

    return {
        ...series,
        seasons: series.seasons.map((season) => ({
            ...season,
            episodes: season.episodes.length,
        })),
        detailedSeasons: series.seasons.filter((season) => eagerSeasonUUIDs.has(season.UUID)),
    };
}

/**
 * Boils down the seasonUUID and episodeUUID params into an actionable list with seasonUUIDs
 * @param series the series to map against
 * @param seasonUUID the possible seasonUUID
 * @param episodeUUID the possible episodeUUID
 * @returns List of Applicable Season UUIDS
 */
function getRequestedSeasonUUIDs(series: DetailedSeries, seasonUUID?: string, episodeUUID?: string) {
    const requestedSeasonUUIDs = new Set<string>();

    if (seasonUUID != undefined && series.seasons.some((season) => season.UUID === seasonUUID)) {
        requestedSeasonUUIDs.add(seasonUUID);
    }

    if (episodeUUID != undefined) {
        const season = series.seasons.find((season) =>
            season.episodes.some((episode) => episode.UUID === episodeUUID)
        );
        if (season != undefined) {
            requestedSeasonUUIDs.add(season.UUID);
        }
    }

    return [...requestedSeasonUUIDs];
}

export async function getFrontEndSeries() {
    const result = (await queryDatabase(`
        SELECT 
            series.*,
            (SELECT COALESCE(CONCAT('[', GROUP_CONCAT(
            JSON_OBJECT(
                'UUID', s.UUID,
                'serie_UUID', s.serie_UUID,
                'season_IDX', s.season_IDX,
                'episodes', s.episodes,
                'created_at', s.created_at,
                'updated_at', s.updated_at
            )
            ), ']'), '[]') FROM seasons s WHERE s.serie_UUID = series.UUID) AS seasons_array,
            (SELECT COALESCE(CONCAT('[', GROUP_CONCAT(
            JSON_OBJECT(
                'UUID', m.UUID,
                'primaryName', m.primaryName,
                'serie_UUID', m.serie_UUID,
                'movie_IDX', m.movie_IDX,
                'created_at', m.created_at,
                'updated_at', m.updated_at
            )
            ), ']'), '[]') FROM movies m WHERE m.serie_UUID = series.UUID) AS movies_array
        FROM series
        `)).map((row: any) => {
        try {
            const seasons = JSON.parse(row.seasons_array) as Season[];
            const movies = row.movies_array != undefined ? JSON.parse(row.movies_array) as Movie[] : [] as Movie[];
            const obj = {
                ...row,
                tags: JSON.parse(row.tags),
                infos: JSON.parse(row.infos),
                refs: JSON.parse(row.refs),
                seasons: seasons.sort((a, b) => a.season_IDX - b.season_IDX),
                movies: movies.sort((a, b) => a.movie_IDX - b.movie_IDX),
            } as FrontendSeries & { seasons_array?: string; movies_array?: string; };
            delete obj.seasons_array;
            delete obj.movies_array;
            return obj as FrontendSeries;
        } catch (error) {
            console.log(error);
            console.log(row);
        }
        return null;
    }).filter((x) => x != null).sort((a, b) => (a as any).created_at - (b as any).created_at);
    return result;
}

const editSeriesSchema = z.object({
    infos: z.object({
        infos: z.string().optional(),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        image: z.boolean().optional(),
        imageURL: z.string().optional(),
        description: z.string().optional(),
    }).optional(),
    refs: z.object({
        aniworld: z.string().optional(),
        zoro: z.string().optional(),
        sto: z.string().optional(),
    }).optional(),
    tags: z.array(z.string()).optional(),
    title: z.string().optional(),
});

const newSeriesSchema = z.object({
    title: z.string(),
    infos: z.object({
        infos: z.string().optional(),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        image: z.boolean().optional(),
        imageURL: z.string().optional(),
        description: z.string().optional(),
    }).optional(),
    refs: z.object({
        aniworld: z.string().optional(),
        zoro: z.string().optional(),
        sto: z.string().optional(),
    }).optional(),
    tags: z.array(z.string()).optional(),
});

const newCoverSchema = z.object({
    imageUrl: z.url(),
});

const checkForUpdatesDeduplication = new Map<string, Promise<CheckForUpdatesOutput>>();

const router = new Hono()
    .get('/', authMiddleware, cachingMiddleware(undetailedIndexStorage, (c) => 'undetailedIndex'), async (c) => {
        const result = await getFrontEndSeries();
        return c.json(result);
    })
    .get('/all', authMiddleware, async (c) => {
        return c.json(await getAllDetailedSeries());
    })
    .get('/:S-UUID/watch', async (c) => {
        const detailedSeries = await getCachedDetailedSeries(c.req.param('S-UUID'));
        if (detailedSeries == undefined) {
            throw new ApiError(errors.E_SERIES_NOT_FOUND, { seriesUUID: c.req.param('S-UUID') });
        }

        const requestedSeasonUUIDs = getRequestedSeasonUUIDs(
            detailedSeries,
            c.req.query('season'),
            c.req.query('episode')
        );
        return c.json(buildWatchOverview(detailedSeries, requestedSeasonUUIDs));
    })
    .get('/:S-UUID/seasons/:seasonUUID', async (c) => {
        const detailedSeries = await getCachedDetailedSeries(c.req.param('S-UUID'));
        const season = detailedSeries?.seasons.find((season) => season.UUID === c.req.param('seasonUUID'));
        if (season == undefined) {
            throw new ApiError(errors.E_SEASON_NOT_FOUND, {
                seriesUUID: c.req.param('S-UUID'),
                seasonUUID: c.req.param('seasonUUID'),
            });
        }
        return c.json(season);
    })
    .get('/:S-UUID', async (c) => {
        const detailedSeries = await getCachedDetailedSeries(c.req.param('S-UUID'));
        if (detailedSeries == undefined) {
            throw new ApiError(errors.E_SERIES_NOT_FOUND, { seriesUUID: c.req.param('S-UUID') });
        }

        return c.json(detailedSeries);
    })
    .get('/:S-UUID/checkForUpdates', authMiddleware, cachingMiddleware(seriesUpdateStorage, (c) => `checkForUpdates-${c.req.param('S-UUID')}`), async (c) => {
        const serieUUID = c.req.param('S-UUID');
        if (serieUUID == undefined) {
            throw new ApiError(errors.E_VALIDATION_FAILED);
        }

        const ignoranceItem = await ignoranceTable.getOne({ serie_UUID: serieUUID });
        if (ignoranceItem != undefined) {
            throw new ApiError(errors.E_SERIES_IGNORED, { seriesUUID: serieUUID, lang: ignoranceItem.lang ?? null });
        }

        const scraperSocket = await getScraperSocket();
        if (scraperSocket == null) {
            throw new ApiError(errors.E_SCRAPER_NOT_CONNECTED, { seriesUUID: serieUUID });
        }

        let pending = checkForUpdatesDeduplication.get(serieUUID);
        if (!pending) {
            pending = new Promise<CheckForUpdatesOutput>((resolve, reject) => {
                scraperSocket.timeout(1000 * 60 * 10).emit('checkSerieForUpdates', serieUUID, (err, output) => {
                    if (err) {
                        reject(err);
                        return;
                    }
                    if (output == undefined) {
                        reject(new Error('Output is undefined Check Scraper for logs'));
                        return;
                    }
                    resolve(output);
                });
            }).finally(() => checkForUpdatesDeduplication.delete(serieUUID));
            checkForUpdatesDeduplication.set(serieUUID, pending);
        }

        const output = await pending.catch(error => {
            console.log('Error checking for updates', error);
            throw new ApiError(errors.E_SCRAPER_REQUEST_FAILED, { seriesUUID: serieUUID });
        });

        const finalOutput = Object.keys(output).reduce((prev: { outPath: string; file: string; parsed: ParsedInformation; }[], curr) => {
            const newArr = output[curr as keyof typeof output].map(x => {
                x.file = x.file.replaceAll('.', '#');
                x.file += '.mp4';
                const outPath = path.join(getConfig().videoPath, x._animeFolder, x.folder, x.file);
                const parsed = filenameParser(outPath, x.file);

                if (parsed.movie) return null;
                return {
                    outPath,
                    file: x.file,
                    parsed
                };
            });
            return prev.concat(newArr.filter(x => x != null));
        }, []);
        return c.json(finalOutput);
    })
    .get('/:S-UUID/related', authMiddleware, async (c) => {
        const DEFAULT_RELATED_SERIES_COUNT = 2;
        const user = c.get('credentials').user;
        const seriesUUID = c.req.param('S-UUID');
        let count = c.req.query('count') ?? DEFAULT_RELATED_SERIES_COUNT;
        if (typeof count !== 'number') {
            count = Number(count);
            if (isNaN(count)) {
                count = DEFAULT_RELATED_SERIES_COUNT;
            }
        }

        const series = await seriesTable.getOne({ UUID: seriesUUID });
        if (series == undefined) {
            throw new ApiError(errors.E_SERIES_NOT_FOUND, { seriesUUID });
        }
        const seriesList = await seriesTable.get();
        const relatedCategorieSeries = seriesList.filter(s => s.UUID !== seriesUUID && s.tags.includes(series.tags[0])).map(x => x.UUID);

        const randomShuffled = relatedCategorieSeries.sort(() => Math.random() - 0.5);

        return c.json(randomShuffled.slice(0, count));
    })
    .patch('/:S-UUID', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const user = c.get('credentials').user;
        const seriesUUID = c.req.param('S-UUID');
        const series = await seriesTable.getOne({ UUID: seriesUUID });
        if (series == undefined) {
            throw new ApiError(errors.E_SERIES_NOT_FOUND, { seriesUUID });
        }
        const editSeriesData = editSeriesSchema.parse(await readJson(c));

        const updatable = {} as any;

        Object.entries(editSeriesData).forEach(([key, value]) => {
            if (value !== undefined) {
                (updatable as any)[key] = value;
            }
        });

        delete updatable['UUID'];
        delete updatable['created_at'];
        delete updatable['updated_at'];

        if (updatable.infos !== undefined) {
            updatable.infos = {
                ...series.infos,
                ...updatable.infos,
            };
        }

        await seriesTable.update({ UUID: seriesUUID }, updatable);

        await invalidate();

        await sendSeriesReloadToAll();

        return c.json({
            message: 'Successfully updated series',
        });
    })
    .post('/', authFullMiddleware((user) => user.role >= Role.Admin), async (c) => {
        const user = c.get('credentials').user;
        const newSeriesData = newSeriesSchema.parse(await readJson(c));

        if (newSeriesData.infos !== undefined) {
            (newSeriesData.infos as any).disabled = true;
        }

        const series = {
            UUID: generateSeriesID(),
            title: newSeriesData.title,
            infos: newSeriesData.infos || { disabled: true },
            refs: newSeriesData.refs || {},
            tags: newSeriesData.tags || [],
        } satisfies Series;

        console.log('Created new series', series);
        await seriesTable.create(series);

        await invalidate();

        await sendSeriesReloadToAll();

        return c.json(series);
    })
    .post('/:S-UUID/cover', authFullMiddleware((user) => user.role >= Role.Admin), async (c) => {
        const user = c.get('credentials').user;
        const seriesUUID = c.req.param('S-UUID');
        const series = await seriesTable.getOne({ UUID: seriesUUID });
        if (series == undefined) {
            throw new ApiError(errors.E_SERIES_NOT_FOUND, { seriesUUID });
        }
        const newCoverData = newCoverSchema.parse(await readJson(c));

        const file = await downloadImage(newCoverData.imageUrl).catch(() => {
            throw new ApiError(errors.E_IMAGE_FETCH_FAILED, { seriesUUID });
        });

        const imagePath = path.join(getConfig().imagePath, seriesUUID, 'cover.jpg');
        fs.mkdirSync(path.dirname(imagePath), { recursive: true });

        const blob = await file.bytes();
        fs.writeFileSync(imagePath, blob);

        console.log(`Dowloaded for ${series.UUID} cover image from ${newCoverData.imageUrl} to ${imagePath}`);


        await seriesTable.update({ UUID: seriesUUID }, {
            infos: {
                ...series.infos,
                image: true,
            },
        });

        await invalidate();

        await sendSeriesReloadToAll();

        return c.json({
            message: 'Successfully updated series cover',
        });
    });

async function invalidate() {
    await fullIndexStorage.removeItem(`fullIndex`);
    await undetailedIndexStorage.removeItem('undetailedIndex');
}

async function downloadImage(url: string) {
    const response = await fetch(url);
    if (!response.ok) throw new ApiError(errors.E_IMAGE_FETCH_FAILED);
    const blob = await response.blob();
    const file = new File([blob], 'cover.jpg', { type: 'image/jpeg' });
    return file;
}

export { fullIndexStorage, router as indexRouter, indexStorage, undetailedIndexStorage };

