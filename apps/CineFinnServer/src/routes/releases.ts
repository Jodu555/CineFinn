import { errors } from '@cinefinn/types/shared';
import { ApiError } from '../apiErrors.js';
import { Hono } from "hono";
import { getReleases } from "../sockets/scraper.socket.js";
import { getFrontEndSeries } from "./index.js";

const router = new Hono()
    .get('/', async (c) => {
        const releasesMap = await getReleases().catch(() => {
            throw new ApiError(errors.E_SCRAPER_REQUEST_FAILED);
        });
        if (releasesMap == undefined) {
            throw new ApiError(errors.E_SCRAPER_NOT_CONNECTED);
        }

        type newReleaseEntry = {
            type: 'aniworld' | 'sto';
            ts: number;
            title: string;
            slug: string;
            href: string;
            season: string | null;
            episode: string | null;
            filmID: string | null;
            serieID: string;
        }

        const aniworldEntrys = [] as newReleaseEntry[];


        /**
         * Maps the slugs to a seriesID
         */
        const slugMap = new Map<string, string>();

        const series = await getFrontEndSeries();

        [...Object.entries(releasesMap.aniworld), ...Object.entries(releasesMap.sto)].forEach(([releaseTimestamp, releaseEntry]) => {
            const newRelEntrys = releaseEntry.map(e => {
                const slug = e.parsed.serieSlug;
                let serieID = slugMap.get(slug);
                if (serieID == undefined) {
                    for (const serie of series) {
                        if (serie.refs.aniworld?.includes(slug)) {
                            serieID = serie.UUID;
                            slugMap.set(slug, serieID);
                            break;
                        }
                        if (serie.refs.sto?.includes(slug)) {
                            serieID = serie.UUID;
                            slugMap.set(slug, serieID);
                            break;
                        }
                    }
                }
                return {
                    type: e.type,
                    ts: releaseTimestamp,
                    date: new Date(+releaseTimestamp).toLocaleString(),
                    title: e.title,
                    slug: slug,
                    href: e.href,
                    season: e.parsed.season,
                    episode: e.parsed.episode,
                    filmID: e.parsed.filmID,
                    serieID: serieID,
                } as any as newReleaseEntry;
            });
            aniworldEntrys.push(...newRelEntrys);
        });

        return c.json(aniworldEntrys.filter(x => x.serieID != undefined));
    })

export { router as releasesRouter };
