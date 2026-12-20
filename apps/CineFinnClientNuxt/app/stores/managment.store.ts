import type { Job, JobType } from '@cinefinn/types/models/system';
import type { timestamped } from '@cinefinn/types/shared';
import { defineStore } from 'pinia';

import type { FetchError } from 'ofetch';
import { tryCatch } from '@cinefinn/utilities/tryCatch';

type JobRegistry = Record<JobType, {
    name: string;
    minimumRole: number;
}>;

export const useManagmentStore = defineStore('managment', {
    state: () => ({
        loading: false,
        error: '',
        jobRegistry: {
            crawl: { name: 'Crawl the Archive', minimumRole: 2 },
            generatePreviewImages: { name: 'Generate Preview Images', minimumRole: 3 },
            'checkForUpdates-old': { name: 'Check for Updates Old', minimumRole: 3 },
            'checkForUpdates-smart': { name: 'Check for Updates Smart', minimumRole: 2 },
        } as JobRegistry,
        jobs: [] as (Job & timestamped)[],
    }),
    actions: {
        async loadJobs() {
            this.loading = true;
            this.error = '';
            const { data: response, error } = await tryCatch.withError<FetchError>()(() => $fetch<(Job & timestamped)[]>(useAPIURL() + '/managment/jobs/info', {
                headers: {
                    'auth-token': useAuthStore().authToken || '',
                }
            }));
            this.loading = false;
            if (error) {
                this.error = error.message || 'An unknown error occurred.';
                return;
            }
            this.jobs = response;
        },
        updateJob(job: (Job & timestamped)) {
            // console.log('Updating Job', job);
            const index = this.jobs.findIndex((j) => j.UUID === job.UUID);
            if (index !== -1) {
                this.jobs[index] = { ...this.jobs[index], ...job };
            } else {
                this.jobs.push({ ...job });
            }
        },
        async deleteJob(jobUUID: string) {
            this.error = '';
            this.loading = true;
            const { data, error } = await tryCatch.withError<FetchError>()(() => $fetch<void>(useAPIURL() + '/managment/jobs/delete/' + jobUUID, {
                method: 'DELETE',
                headers: {
                    'auth-token': useAuthStore().authToken,
                }
            }));
            this.loading = false;
            if (error) {
                this.error = error.data || 'An unknown error occurred.';
                return;
            } else {
                this.jobs = this.jobs.filter((job) => job.UUID !== jobUUID);
            }
        },
    }
});
