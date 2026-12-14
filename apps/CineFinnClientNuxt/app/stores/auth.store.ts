import type { Account, SettingsObject } from '@cinefinn/types/models/user';
import { defineStore } from 'pinia';
import type { FetchError } from 'ofetch';

import { useAuthCookie } from '~/composables/useAuthCookie';

const DEBUG = false;

export const useAuthStore = defineStore('auth', {
    state: () => ({
        loggedIn: false,
        authToken: '',
        error: '',
        user: null as any as Account,
    }),
    actions: {
        async login(credentials: { username: string; password: string; }) {
            this.error = '';
            const { data, error } = await tryCatch<Promise<{ token: string; error?: { message: string; }; }>, FetchError>(() => $fetch<{ token: string; error?: { message: string; }; }>(useAPIURL() + '/auth/login', {
                method: 'POST',
                body: JSON.stringify(credentials),
            }));
            if (error) {
                DEBUG && console.log(error);
                this.error = error.data || 'An unknown error occurred.';
                return;
            }

            this.authToken = data.token;
            useAuthCookie().value = this.authToken;
            await this.authenticate(true);
        },
        async register(credentials: { username: string; password: string; token: string; }) {
            this.error = '';
            const { data, error } = await tryCatch<Promise<{ token: string, user: Account; }>, FetchError>(() => $fetch<{ token: string, user: Account; }>(useAPIURL() + '/auth/register', {
                method: 'POST',
                body: JSON.stringify(credentials),
            }));
            if (error) {
                this.error = error.data || 'An unknown error occurred.';
                return;
            }

            DEBUG && console.log(data);


            this.authToken = data.token;
            useAuthCookie().value = this.authToken;
            await this.authenticate(true);
        },
        /**
         * @param redirectToSlash true if the successfull authentication should return to slash If true then needs to be run in nuxt context
         * @throws If ran inside a server middleware, it would hit Error #E1001
         */
        async authenticate(redirectToSlash = false) {
            try {
                DEBUG && console.log('Authenticating user TRYING');
                if (this.authToken == '') {
                    this.authToken = useAuthCookie().value as string;
                }
                if (!this.authToken)
                    return;
                const token = this.authToken;
                useAuthCookie().value = token;

                const response = await $fetch<Account>(`${useAPIURL()}/auth/info`, {
                    headers: {
                        'auth-token': token,
                    },
                });

                DEBUG && console.log('Authenticating user', response.UUID, response.username, response.role, response.status);
                // useAuthCookie().value = this.authToken;
                this.user = response;
                this.loggedIn = true;

                if (redirectToSlash) {
                    await useIndexStore().loadSeries(true);
                    const router = useRouter();
                    await router.push('/');
                }

                return response;
            } catch (error) {
                DEBUG && console.log('Authenticating user FAILED', error);
                // const authCookie = useAuthCookie();
                // authCookie.value = '';
                this.authToken = '';
                this.loggedIn = false;
                this.user = null as any as Account;
            }
        },
        async logout() {
            const { data, error } = await tryCatch<Promise<void>, FetchError>(() => $fetch<void>(`${useAPIURL()}/auth/logout`, {
                headers: {
                    'auth-token': this.authToken as string,
                },
            }));
            if (error) {
                console.log(error);
                const { $swal } = useNuxtApp();
                $swal.fire({
                    title: 'Error',
                    text: 'An error occurred while logging out: ' + error.message,
                    icon: 'error',
                    confirmButtonText: 'Ok',
                });
            }
            // Leave the sync room while the socket still has a valid token.
            // The action also resets the sync store, including timers/state
            // owned by the room page.
            try {
                const syncStore = useSyncStore();
                if (syncStore.currentRoomID !== '-1') {
                    await syncStore.leaveRoom({ navigate: false, reloadList: false });
                } else {
                    syncStore.$reset();
                }
            } catch (error) {
                console.log('[auth] sync cleanup during logout failed', error);
                useSyncStore().$reset();
            }

            const authCookie = useAuthCookie();
            authCookie.value = '';
            this.authToken = '';
            this.user = null as any as Account;
            this.loggedIn = false;

            useAuthStore().$reset();
            useIndexStore().$reset();

            useRouter().push('/login');
        },
        updateSettings(settings: SettingsObject) {
            this.user.settings = settings;
        }
    }
});