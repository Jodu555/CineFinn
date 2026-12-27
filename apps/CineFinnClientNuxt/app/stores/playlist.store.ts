import type { FrontendPlaylist } from '@cinefinn/types/models/playlist';
import type { ApiErrorResponse } from '@cinefinn/types/shared';
import { tryCatch } from '@cinefinn/utilities/tryCatch';
import type { FetchError } from 'ofetch';
import { defineStore } from 'pinia';

type PlaylistDetails = Pick<FrontendPlaylist, 'name' | 'description'>;
const tryFetch = tryCatch.withError<FetchError<ApiErrorResponse>>();

export const usePlaylistStore = defineStore('playlist', {
    state: () => ({
        loading: false,
        error: '',
        playlists: [] as FrontendPlaylist[],
    }),
    actions: {
        async loadPlaylists(showLoading = false) {
            this.error = '';
            if (showLoading) this.loading = true;
            const { data, error } = await tryFetch(() => $fetch<FrontendPlaylist[]>(useAPIURL() + '/playlists', {
                headers: {
                    'auth-token': useAuthStore().authToken || '',
                },
            }));
            if (showLoading) this.loading = false;
            if (error) {
                this.error = apiErrorMessage(error);
                return;
            }
            this.playlists = data;
        },
        async mutatePlaylist<T = { message: string }>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: PlaylistDetails) {
            this.error = '';
            this.loading = true;
            const { data, error } = await tryFetch(() => $fetch<T>(useAPIURL() + '/playlists' + path, {
                method,
                headers: {
                    'auth-token': useAuthStore().authToken,
                },
                body: JSON.stringify(body),
            }));
            if (error) {
                this.error = apiErrorMessage(error);
            } else {
                await this.loadPlaylists();
                if (this.error) {
                    this.error = `Changes saved, but playlists could not be refreshed: ${this.error}`;
                }
            }
            this.loading = false;
            return data;
        },
        createPlaylist(name: string, description: string) {
            return this.mutatePlaylist<{ message: string; playlistUUID: string }>('POST', '', { name, description });
        },
        updatePlaylist(id: string, { name, description }: PlaylistDetails) {
            return this.mutatePlaylist('PUT', `/${id}`, { name, description });
        },
        deletePlaylist(id: string) {
            return this.mutatePlaylist('DELETE', `/${id}`);
        },
        addToPlaylist(playlistUUID: string, itemUUID: string) {
            return this.mutatePlaylist('PUT', `/${playlistUUID}/${itemUUID}`);
        },
        removeFromPlaylist(playlistUUID: string, itemUUID: string) {
            return this.mutatePlaylist('DELETE', `/${playlistUUID}/${itemUUID}`);
        },
    }
});
