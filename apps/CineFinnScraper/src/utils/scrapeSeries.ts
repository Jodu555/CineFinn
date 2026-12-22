import type { DetailedSeries } from '@cinefinn/types/models/media';
import type { AniWorldSerieCompare } from '@cinefinn/types/shared';
import Aniworld from '../class/Aniworld.js';

export const DEFAULT_SCRAPE_CONCURRENCY = 10;
export type ScrapeResult = AniWorldSerieCompare | null;

export async function scrapeSeries(serie: DetailedSeries, refKey: string): Promise<ScrapeResult> {
    const ref = serie.refs[refKey];
    if (typeof ref !== 'string' || ref === '') return null;

    try {
        const out = await new Aniworld(ref).parseInformations();
        if (out == undefined) {
            console.log('Error parsing Aniworld', ref);
            return null;
        }

        return {
            UUID: serie.UUID,
            title: serie.title,
            references: serie.refs,
            ...out,
        };
    } catch (error) {
        console.error('Error processing serie:', serie.UUID, error);
        throw error;
    }
}
