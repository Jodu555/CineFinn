import type { timestamped, WatchableEntity } from '@cinefinn/types';
import { defineStore } from 'pinia'
import type { FetchError } from 'ofetch';
import { tryCatch } from '@cinefinn/utilities/tryCatch';

export type AdditionalCarouselMeta = {
    showNewRibbon?: boolean;
    showWatchableCount?: boolean;
    wrapAround?: boolean;
    autoplay?: number;
};

export type CarouselMeta = {
    order: number;
    id: string;
    title: string;
    icon: string[];
    description: string;
    userspecific: boolean;
    returnItemsCount: number;
    additionalMeta?: AdditionalCarouselMeta;
};

export type CarouselAddEntity = {
    type: 'entity';
    items: {
        watchTime: number;
        entity: WatchableEntity & timestamped & { additional: AdditionalEntityData };
    }[];
};

export type AdditionalEntityData = {
    imageFile: string;
    season: number;
    episode: number;
};

export type CarouselAddSeries = {
    type: 'series';
    items: {
        UUID: string;
        episodeCount: number;
    }[];
};

export type CarouselResponseItem = CarouselMeta & (CarouselAddEntity | CarouselAddSeries);

type FetchState = 'pending' | 'success' | 'error';

export const useHomeStore = defineStore('home', {
    state: () => ({
        recommendationsFetchState: 'pending' as FetchState,
        recommendations: [] as CarouselResponseItem[],
    }),
    actions: {
        async loadRecommendations() {
            this.recommendationsFetchState = 'pending';
            const { data, error } = await tryCatch.withError<FetchError>()(() => $fetch<CarouselResponseItem[]>(`${useAPIURL()}/recommendations`, {
                method: 'GET',
                headers: {
                    'auth-token': useAuthStore().authToken,
                    'socketID': socketUniqueID.value,
                },
            }));
            if (error) {
                this.recommendationsFetchState = 'error';
                console.log('Failed to fetch recommendations:', error);
                this.recommendations = [];
                return;
            }
            this.recommendationsFetchState = 'success';
            this.recommendations = data;
        },
        async addRecommendations(items: CarouselResponseItem[]) {
            if (items == undefined || items == null) return;
            items = items.filter(x => Boolean(x));
            if (items.length == 0) return
            const newIds = new Set(...items.map(x => x.id));
            //If we get to the point where we send duplicate carousels. Filter the old ones out just in case of stale data.
            //Otherwise we have like 10 of the same carousel
            this.recommendations = [...this.recommendations.filter(x => !newIds.has(x.id)), ...items].sort((a, b) => a.order - b.order);
        }
    }
})
