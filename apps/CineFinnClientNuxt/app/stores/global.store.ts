import { tryCatch } from '@cinefinn/utilities/tryCatch';
import { defineStore } from 'pinia'
import type { FetchError } from 'ofetch';

interface ServerHealth {
    developerMode: boolean;
    status: 'ok' | 'error';
    version: string;
    motd: {
        show: boolean;
        type: 'info' | 'warning' | 'error';
        message: string;
    };
}

export const useGlobalStore = defineStore('global', {
    state: () => ({
        developerMode: false,
        serverVersion: '?.?.?',
        motd: {
            show: false,
            type: 'info',
            message: 'This is a message of the day.',
        },
    }),
    getters: {
        clientVersion: (state) => {
            return useClientVersion();
        },
        getBootstrapClassForMotdType: (state) => {
            switch (state.motd.type) {
                case 'info':
                    return 'info';
                case 'warning':
                    return 'warning';
                case 'error':
                    return 'danger';
                default:
                    return '';
            }
        }
    },
    actions: {
        async loadGlobals() {
            const { data, error } = await tryCatch.withError<FetchError>()(() => $fetch<ServerHealth>(`${useAPIURL()}/health`, {
                method: 'GET',
                headers: {
                    'auth-token': useAuthStore().authToken,
                },
            }));
            if (error) {
                console.error('Failed to fetch server health:', error);
                this.motd = {
                    show: true,
                    type: 'error',
                    message: 'Failed to reach server.',
                }
                return;
            }
            this.serverVersion = data.version;
            this.motd = data.motd;
        },
        setDeveloperMode(value: boolean) {
            console.log('previous developerMode', this.developerMode);
            console.log('setDeveloperMode', value);
            this.developerMode = value;
        }
    }
})
