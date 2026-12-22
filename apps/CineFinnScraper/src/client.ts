import { io, Socket } from 'socket.io-client';
import pLimit from 'p-limit';
import type { DetailedSeries } from '@cinefinn/types/models/media';
import { DEFAULT_SCRAPE_CONCURRENCY, scrapeSeries } from './utils/scrapeSeries.js';
import { setupConfigurationManagment } from '@cinefinn/configuration-manager';

let socket: Socket;

interface ClientConfig {
    version: string;
    scraper: {
        url: string;
        authToken: string;
    }
    concurrencyLimit: number;
}

const defaultClientConfig: ClientConfig = {
    version: '1.0.0',
    scraper: {
        url: 'http://localhost:4000',
        authToken: 'SUPER_SECURE-SCRAPER_CLIENT_TOKEN',
    },
    concurrencyLimit: DEFAULT_SCRAPE_CONCURRENCY,
}

const config = setupConfigurationManagment<ClientConfig>(defaultClientConfig, [], 'client.config.json');

socket = io(config.scraper.url, {
    reconnection: true,
    upgrade: true,
    autoConnect: false,
    auth: {
        type: 'scraperClient',
        authToken: config.scraper.authToken,
    },
});

socket.on('connect_error', (err) => {
    console.log('Error connecting to ScraperServer', err);
});

socket.on('connect', () => {
    console.log('Connected to ScraperServer');
});

socket.on('disconnect', () => {
    console.log('Disconnected from ScraperServer');
});

// Environment overrides are strings; 0 means unlimited concurrency.
const concurrency = Number(config.concurrencyLimit);
const limit = pLimit(concurrency === 0 ? Infinity : concurrency);

socket.on('scrapeChunk', async (seriesList: DetailedSeries[], refKey: string, cb) => {
    console.log('Received scrapeChunk with', seriesList.length, 'series');
    try {
        const output = await limit.map(seriesList, serie => scrapeSeries(serie, refKey));
        console.log('Completed scrapeChunk, sending back results');
        cb(true);
        socket.emit('scrapeChunkResult', output);
    } catch (error) {
        cb(false);
    }
});

socket.connect();
