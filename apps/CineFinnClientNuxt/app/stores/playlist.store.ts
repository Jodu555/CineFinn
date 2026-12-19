import type { FrontendPlaylist } from '@cinefinn/types/models/playlist';
import { tryCatch } from '@cinefinn/utilities/tryCatch';
import type { FetchError } from 'ofetch';
import { defineStore } from 'pinia';

type PlaylistDetails = Pick<FrontendPlaylist, 'name' | 'description'>;
type PlaylistError = FetchError<string | { message: string }>;
const tryFetch = tryCatch.withError<PlaylistError>();

function getErrorMessage(error: PlaylistError) {
    const message = typeof error.data === 'string' ? error.data : error.data?.message;
    return message || error.message || 'The playlist request failed.';
}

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
                this.error = getErrorMessage(error);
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
                this.error = getErrorMessage(error);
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
