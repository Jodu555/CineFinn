
import type { AniworldReleaseEntry, Calendar, Releases, StoReleaseEntry } from "@cinefinn/types";
import type { Account } from "@cinefinn/types/models/user";
import type { ExtendedEpisodeDownload, timestamped } from "@cinefinn/types/shared";
import type { AuthHandshakeScraper, InterServerEvents, ScraperToServerEvents, ServerToScraperEvents, SocketAuthDataScraper } from "@cinefinn/types/socket";
import type { Socket } from "socket.io";
import { getConfig } from "../config.js";
import type { definedSocket } from "../index.js";
import { Job } from "../job/Job.js";
import { cacheRegistry } from "../routes/admin/cache.js";
import { callJob } from "../routes/managment.js";
import { getIO } from "../utils.js";
import type { SocketConsumerMeta } from "./index.js";

export let isScraperSocketConnected = false;

async function authFunction(authHandshake: AuthHandshakeScraper): Promise<SocketAuthDataScraper> {
    const { authToken, ptoken } = authHandshake;

    if (authToken === undefined) {
        throw new Error('Unauthorized');
    }
    if (authToken !== getConfig().scraper.authToken) {
        throw new Error('Unauthorized');
    }
    return {
        type: 'scraper',
        token: authToken,
        ptoken,
    };
}

async function connectionFunction(socket: definedSocket) {
    console.log('scraper connected');
    isScraperSocketConnected = true;

    socket.on('job:log', async (jobUUID, ...logArgs) => {
        let job = jobStore.get(jobUUID);
        if (job == undefined) {
            job = await Job.fromDBUUID(jobUUID);
            return;
        }
        job.log(...logArgs);
    });

    socket.on('job:setResult', async (jobUUID, result) => {
        let job = jobStore.get(jobUUID);
        if (job == undefined) {
            job = await Job.fromDBUUID(jobUUID);
            return;
        }
        job.setResult(result);
    });

    socket.on('callJob', async (type, blocking = false, callback) => {
        const response = await callJob(type, blocking);
        callback(response);
    });

    socket.on('disconnect', () => {
        console.log('scraper disconnected');
        isScraperSocketConnected = false;
    });
}

export type definedScraperSocket = Socket<ScraperToServerEvents, ServerToScraperEvents, InterServerEvents, { auth: SocketAuthDataScraper<Account | (Account & timestamped)>; }>;
export async function getScraperSocket() {
    if (isScraperSocketConnected == false) {
        return null;
    }
    const sockets = await getIO().fetchSockets();
    const scraperSocket = sockets.find(s => s.data.auth.type === 'scraper');
    if (scraperSocket == undefined) {
        return null;
    }
    return scraperSocket as any as definedScraperSocket;
}

const jobStore = new Map<string, Job>();

export async function checkForUpdates(job: Job, smart: boolean) {
    jobStore.set(job.UUID, job);
    job.on('failed', () => {
        jobStore.delete(job.UUID);
    });
    job.on('finished', () => {
        jobStore.delete(job.UUID);
    });
    const scraperSocket = await getScraperSocket();
    if (scraperSocket == null) {
        await job.log('Scraper Socket not found');
        await job.fail();
        return;
    }

    const usableSeriesIds = new Set<string>();
    const updateCache = cacheRegistry.get('seriesUpdate');
    if (updateCache !== undefined) {
        await job.log('Checking for Series Update Cache');
        const keys = await updateCache.keys() || [];
        for (const key of keys) {
            const value = await updateCache.get(key) as [];
            if (value.length > 0) {
                const seriesID = key.replaceAll('checkForUpdates-', '');
                await job.log(`Found Series ${seriesID} in Cache with ${value.length} items`);
                usableSeriesIds.add(seriesID);
            }
        }
    }

    await job.log('Handing over to Scraper Socket');
    await new Promise<void>((resolve) => {
        scraperSocket.emit('job:checkForUpdates', {
            jobUUID: job.UUID,
            smart,
            index: job.data.index,
            alreadyCheckedForUpdates: [...usableSeriesIds],
        }, (e) => {
            resolve();
        });
    });
    await job.success();
}

/**
 * Gets the Releases from the Scraper Socket
 * @returns undefined if the sracper socket is not connected
 */
export async function getReleases(): Promise<{
    aniworld: Releases<AniworldReleaseEntry>;
    sto: Releases<StoReleaseEntry>;
} | undefined> {
    const scraperSocket = await getScraperSocket();
    if (scraperSocket == null) {
        return undefined;
    }
    const releaseMap = await scraperSocket.timeout(5000).emitWithAck('getReleases');
    return releaseMap;
}

/**
 * Gets the Calendars from the Scraper Socket
 * @returns undefined if the sracper socket is not connected
 */
export async function getCalendars(): Promise<{
    aniworld: Calendar;
    sto: Calendar;
} | undefined> {
    const scraperSocket = await getScraperSocket();
    if (scraperSocket == null) {
        return undefined;
    }
    const calendarsMap = await scraperSocket.timeout(5000).emitWithAck('getCalendars');
    return calendarsMap;
}

/**
 * Gets the Human Intervention List from the Scraper Socket
 * @returns undefined if the sracper socket is not connected
 */
export async function getHumanInterventionList() {
    const scraperSocket = await getScraperSocket();
    if (scraperSocket == null) {
        return undefined;
    }
    const humanInterventionList = await scraperSocket.timeout(10000).emitWithAck('getHumanInterventionList');
    return humanInterventionList;
}

export default {
    meta: {
        type: 'scraper',
        authFunction,
        connectionFunction,
    } satisfies SocketConsumerMeta,
};