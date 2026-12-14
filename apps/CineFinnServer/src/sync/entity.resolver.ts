import type { WatchableEntity, Langs } from '@cinefinn/types/models/media';
import type { SyncRoomEntityInfos } from '@cinefinn/types/models/system';
import { episodesTable, moviesTable, watchableEntitysTable } from '../database.js';

export const LANGS: readonly Langs[] = [
    'GerDub',
    'GerSub',
    'EngDub',
    'EngSub',
    'JapDub',
    'EngSubK',
    'GerSubK',
    'GerSubC',
    'EngSubC',
] as const;

export function isLang(value: unknown): value is Langs {
    return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

/**
 * Maps legacy `entityInfos` coordinates + language to the target watchable
 * entity that the video route can stream. Movie indexes are 1-based.
 */
export async function resolveWatchableEntity(
    seriesUUID: string,
    infos: SyncRoomEntityInfos,
): Promise<WatchableEntity | null> {
    if (!seriesUUID) return null;

    if (infos.movie !== -1) {
        const movie = await moviesTable.getOne({
            serie_UUID: seriesUUID,
            movie_IDX: infos.movie,
            unique: true,
        });
        if (!movie) return null;
        return await watchableEntitysTable.getOne({
            watchable_UUID: movie.UUID,
            lang: infos.lang,
            unique: true,
        }) ?? null;
    }

    if (infos.season !== -1 && infos.episode !== -1) {
        const episode = await episodesTable.getOne({
            serie_UUID: seriesUUID,
            season_IDX: infos.season,
            episode_IDX: infos.episode,
            unique: true,
        });
        if (!episode) return null;
        return await watchableEntitysTable.getOne({
            watchable_UUID: episode.UUID,
            lang: infos.lang,
            unique: true,
        }) ?? null;
    }

    return null;
}
