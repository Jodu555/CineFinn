import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, mock, test } from 'node:test';
import { EventEmitter } from 'node:events';
import { errorDefinitions, errors, isApiErrorResponse, type ApiErrorCode } from '@cinefinn/types';

// Exercise the mounted Hono routes without starting a listener or using real credentials.
const cwd = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'cinefinn-api-'));
process.chdir(dir);
after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
});
writeFileSync('config.json', JSON.stringify({ version: '1.0.0', imagePath: dir }));
writeFileSync('test.jpg', 'image');
const exportsKey = Number(process.versions.node.split('.')[0]) >= 26 ? 'exports' : 'namedExports';
mock.module('@hono/node-server', { [exportsKey]: { serve: () => undefined } });

const emptyTable = { getOne: async () => undefined, get: async () => [] };
mock.module('../src/database.ts', {
    [exportsKey]: {
        database: {}, connectDatabase: async () => {},
        authTokensTable: {
            getOne: async ({ TOKEN }: { TOKEN: string }) => TOKEN === 'invalid' ? undefined : { account_UUID: TOKEN },
        },
        accountsTable: {
            getOne: async ({ UUID }: { UUID: string }) => UUID ? {
                UUID, username: UUID, role: UUID === 'admin' ? 3 : 1, settings: {}, activityDetails: {},
            } : undefined,
            update: async () => {},
        },
        seriesTable: emptyTable, seasonsTable: emptyTable, episodesTable: emptyTable,
        moviesTable: emptyTable, watchHistoryTable: emptyTable,
        ignoranceTable: {
            getOne: async ({ serie_UUID }: { serie_UUID: string }) => serie_UUID === 'ignored'
                ? { serie_UUID, lang: 'GerDub', internal: 'private' } : undefined,
        },
        franchiseTable: emptyTable, emailsTable: emptyTable,
        jobsTable: { ...emptyTable, get: async () => [{ type: 'crawl', finished_at: 0, failed_at: 0 }] },
        todosTable: emptyTable, playlistsTable: emptyTable,
        watchableEntitysTable: {
            getOne: async ({ UUID }: { UUID: string }) => UUID === 'local' ? { filePath: join(dir, 'test.jpg'), subID: 'main' } : undefined,
        },
    },
});

const { app } = await import('../src/index.js');
const { fullIndexStorage } = await import('../src/routes/index.js');
await fullIndexStorage.setItem('fullIndex', []);

test('shared codes are their own translation keys and unknown codes are rejected', () => {
    for (const [key, code] of Object.entries(errors)) {
        assert.equal(code, key);
        assert.match(code, /^E_[A-Z0-9_]+$/);
    }
    for (const code of ['E_MISSPELLED', 'toString', undefined]) {
        assert.equal(isApiErrorResponse({ status: 'error', message: 'Test', code }), false);
    }
});

async function checkError(response: Response, status: number, code: ApiErrorCode) {
    assert.equal(response.status, status);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
    const body: unknown = await response.json();
    assert.ok(isApiErrorResponse(body));
    const keys = body.details === undefined ? ['code', 'message', 'status'] : ['code', 'details', 'message', 'status'];
    assert.deepEqual(Object.keys(body).sort(), keys);
    assert.equal(body.code, code);
    assert.equal(body.message, errorDefinitions[code].message);
    return body;
}

test('details are optional and validated according to the error code', () => {
    const error = { status: 'error', code: errors.E_MOVIE_NOT_FOUND, message: 'Movie not found.' };
    assert.ok(isApiErrorResponse(error));
    assert.ok(isApiErrorResponse({ ...error, details: { movieUUID: 'MO-123' } }));
    for (const details of [null, [], 'MO-123', { movieUUID: 123 }, { watchableUUID: 'MO-123' }]) {
        assert.equal(isApiErrorResponse({ ...error, details }), false);
    }
});

test('watchable, movie, franchise, playlist, cache and video errors preserve their identifiers', async () => {
    const headers = { 'auth-token': 'admin' };
    const requests = [
        ['/watch/updateTime/missing/10', errors.E_WATCHABLE_NOT_FOUND, { watchableUUID: 'missing' }],
        ['/watch/updateTime/WE-123/10', errors.E_WATCHABLE_ENTITY_NOT_FOUND, { watchableEntityUUID: 'WE-123' }],
        ['/franchise/query/MO-123', errors.E_MOVIE_NOT_FOUND, { movieUUID: 'MO-123' }],
        ['/franchise/Example', errors.E_FRANCHISE_NOT_FOUND, { franchiseId: 'Example' }],
        ['/admin/cache/caches/unknown/keys', errors.E_CACHE_NOT_FOUND, { cacheName: 'unknown' }],
        ['/video/WE-123', errors.E_WATCHABLE_ENTITY_NOT_FOUND, { watchableEntityUUID: 'WE-123' }],
        ['/playlists/PL-1', errors.E_PLAYLIST_NOT_FOUND, { playlistUUID: 'PL-1' }, 'DELETE'],
    ] as const;
    for (const [url, code, details, method = 'GET'] of requests) {
        const body = await checkError(await app.request(url, { method, headers }), 404, code);
        assert.deepEqual(body.details, details);
    }
});

test('missing movies inside a franchise identify the broken reference', async t => {
    t.mock.method(emptyTable, 'get', async () => [{
        id: 'franchise', mainContent: [{ type: 'movie', id: 'MO-456' }], subFranchises: [],
    }]);
    const response = await app.request('/franchise', { headers: { 'auth-token': 'user' } });
    const body = await checkError(response, 404, errors.E_MOVIE_NOT_FOUND);
    assert.deepEqual(body.details, { movieUUID: 'MO-456' });
});

test('ignored series expose only the series and language', async () => {
    const response = await app.request('/index/ignored/checkForUpdates', { headers: { 'auth-token': 'user' } });
    const body = await checkError(response, 400, errors.E_SERIES_IGNORED);
    assert.deepEqual(body.details, { seriesUUID: 'ignored', lang: 'GerDub' });
});

test('validation includes nested field paths without echoing input or credentials', async () => {
    const response = await app.request('/franchise', {
        method: 'POST', headers: { 'auth-token': 'user' },
        body: JSON.stringify({ mainContent: [{ type: 'series', id: '' }] }),
    });
    const body = await checkError(response, 400, errors.E_VALIDATION_FAILED);
    assert.ok(body.code === errors.E_VALIDATION_FAILED);
    assert.ok(body.details?.issues.some(issue => issue.code === 'too_small' && issue.path.join('.') === 'mainContent.0.id'));
    for (const username of ['a', 'valid']) {
        const login = await app.request('/auth/login', {
            method: 'POST', body: JSON.stringify({ username, password: 'secret-password' }),
        });
        const result = await login.json();
        assert.ok(isApiErrorResponse(result));
        assert.doesNotMatch(JSON.stringify(result), /secret-password/);
        if (username === 'valid') assert.ok(!('details' in result));
    }
});

const cases: [string, string, number, ApiErrorCode, string?, string?][] = [
    ['GET', '/missing', 404, errors.E_ROUTE_NOT_FOUND],
    ['GET', '/metrics', 401, errors.E_UNAUTHORIZED],
    ['GET', '/auth/info', 401, errors.E_AUTH_TOKEN_MISSING],
    ['GET', '/auth/info', 401, errors.E_AUTH_TOKEN_INVALID, 'invalid'],
    ['POST', '/auth/login', 400, errors.E_INVALID_JSON, '', '{'],
    ['POST', '/auth/login', 400, errors.E_VALIDATION_FAILED, '', '{}'],
    ['POST', '/auth/login', 401, errors.E_INVALID_CREDENTIALS, '', '{"username":"abc","password":"def"}'],
    ['POST', '/auth/register', 400, errors.E_VALIDATION_FAILED, '', '{}'],
    ['POST', '/auth/forgotPassword', 400, errors.E_EMAIL_INVALID, '', '{"email":"unknown@example.com"}'],
    ['PUT', '/auth/forgotPassword', 400, errors.E_VALIDATION_FAILED, '', '{}'],
    ['PATCH', '/auth/forgotPassword', 400, errors.E_VALIDATION_FAILED, '', '{}'],
    ['GET', '/admin/accounts', 403, errors.E_FORBIDDEN, 'user'],
    ['GET', '/admin/cache/caches/unknown/keys', 404, errors.E_CACHE_NOT_FOUND, 'admin'],
    ['POST', '/admin/config', 400, errors.E_CONFIG_KEY_BLOCKED, 'admin', '{"key":"version","value":"1"}'],
    ['DELETE', '/admin/ignoranceItems/unknown', 404, errors.E_IGNORANCE_ITEM_NOT_FOUND, 'admin'],
    ['POST', '/admin/subsystems/movingItems', 400, errors.E_VALIDATION_FAILED, 'admin', '{}'],
    ['POST', '/admin/tooling/filenameParser', 400, errors.E_VALIDATION_FAILED, 'admin', '{}'],
    ['GET', '/index/unknown/watch', 404, errors.E_SERIES_NOT_FOUND],
    ['GET', '/index/unknown', 404, errors.E_SERIES_NOT_FOUND],
    ['GET', '/index/unknown/seasons/missing', 404, errors.E_SEASON_NOT_FOUND],
    ['GET', '/index/unknown/checkForUpdates', 503, errors.E_SCRAPER_NOT_CONNECTED, 'user'],
    ['DELETE', '/playlists/unknown', 404, errors.E_PLAYLIST_NOT_FOUND, 'user'],
    ['POST', '/playlists', 400, errors.E_VALIDATION_FAILED, 'user', '{"name":""}'],
    ['DELETE', '/managment/jobs/delete/unknown', 404, errors.E_JOB_NOT_FOUND, 'admin'],
    ['GET', '/managment/job/crawl', 409, errors.E_JOB_ALREADY_RUNNING, 'admin'],
    ['POST', '/watch/markSeason/unknown/true', 404, errors.E_NO_EPISODES_FOUND, 'user'],
    ['POST', '/watch/markMovie/unknown/true', 404, errors.E_MOVIE_NOT_FOUND, 'user'],
    ['GET', '/watch/updateTime/unknown/-1', 400, errors.E_WATCH_TIME_INVALID, 'user'],
    ['POST', '/watch/updateTime/unknown/1', 404, errors.E_WATCHABLE_NOT_FOUND, 'user'],
    ['POST', '/todo', 400, errors.E_VALIDATION_FAILED, 'admin', '{}'],
    ['POST', '/previewImages/upload', 400, errors.E_UPLOAD_KEY_MISSING, 'admin'],
    ['GET', '/image/rewrite', 400, errors.E_IMAGE_URL_MISSING],
    ['GET', '/image/transform', 400, errors.E_IMAGE_URL_MISSING],
    ['GET', '/recommendations', 401, errors.E_AUTH_TOKEN_MISSING],
    ['POST', '/franchise', 400, errors.E_VALIDATION_FAILED, 'user', '{}'],
    ['PUT', '/franchise/unknown', 404, errors.E_FRANCHISE_NOT_FOUND, 'user', '{}'],
    ['DELETE', '/franchise/unknown', 404, errors.E_FRANCHISE_NOT_FOUND, 'user'],
    ['GET', '/calendar', 503, errors.E_SCRAPER_NOT_CONNECTED],
    ['GET', '/releases', 503, errors.E_SCRAPER_NOT_CONNECTED],
    ['GET', '/video/unknown', 404, errors.E_WATCHABLE_ENTITY_NOT_FOUND, 'user'],
];

// Exercise the auth middleware on every protected method, including the two wildcard proxies.
const publicRoutes = new Set([
    '/health', '/status', '/metrics', '/auth/registerEnabled', '/auth/login', '/auth/register', '/auth/forgotPassword',
    '/image/rewrite', '/image/transform', '/calendar', '/releases',
    '/index/:S-UUID/watch', '/index/:S-UUID/seasons/:seasonUUID',
]);
const protectedRoutes = new Set<string>();
for (const { method, path } of app.routes) {
    if (path === '/*' || path === '/images/*' || publicRoutes.has(path)) continue;
    if (method === 'GET' && path === '/index/:S-UUID') continue;
    const key = `${method} ${path}`;
    if (protectedRoutes.has(key)) continue;
    protectedRoutes.add(key);
    test(`${key} requires authentication`, async () => {
        const url = path.replace(/:[^/]+|\*/g, 'sample');
        const response = await app.request(url, { method: method === 'ALL' ? 'GET' : method });
        await checkError(response, 401, errors.E_AUTH_TOKEN_MISSING);
    });
}

for (const [method, path, status, code, token, body] of cases) {
    test(`${method} ${path} → ${code}`, async () => {
        const headers = token ? { 'auth-token': token } : undefined;
        const response = await app.request(path, { method, headers, body });
        await checkError(response, status, code);
        if (path === '/metrics') assert.match(response.headers.get('www-authenticate') ?? '', /^Basic /);
    });
}

test('image transform errors identify invalid parameters without exposing the source URL or input', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('image'));
    const request = () => app.request('/image/transform?url=https://example.com/private&crop=invalid');
    const body = await checkError(await request(), 422, errors.E_IMAGE_TRANSFORM_FAILED);
    assert.deepEqual(body.details, { parameter: 'crop', expected: 'a comma-separated list of numbers' });
    fetch.mock.mockImplementation(async () => new Response(null, { status: 403 }));
    const upstream = await checkError(await request(), 422, errors.E_IMAGE_TRANSFORM_FAILED);
    assert.ok(!('details' in upstream));
});

test('invalid ranges keep Content-Range and successful ranges keep their binary body', async () => {
    for (const path of ['/images/test.jpg', '/video/local']) {
        const headers = { 'auth-token': 'user', Range: 'bytes=100-200' };
        const invalid = await app.request(path, { headers });
        await checkError(invalid, 416, errors.E_RANGE_NOT_SATISFIABLE);
        assert.equal(invalid.headers.get('content-range'), 'bytes */5');
        const valid = await app.request(path, { headers: { ...headers, Range: 'bytes=0-1' } });
        assert.equal(valid.status, 206);
        assert.equal(await valid.text(), 'im');
    }
});

test('unexpected errors do not expose exception messages', async t => {
    t.mock.method(emptyTable, 'getOne', async () => { throw new Error('private database details'); });
    t.mock.method(console, 'error', () => {});
    const response = await app.request('/franchise/unknown', { headers: { 'auth-token': 'user' } });
    await checkError(response.clone(), 500, errors.E_INTERNAL_SERVER_ERROR);
    assert.doesNotMatch(await response.text(), /private database details/);
});

test('a failed scraper request can be retried and only the success is cached', async () => {
    const { default: scraper } = await import('../src/sockets/scraper.socket.js');
    const { setIO } = await import('../src/utils.js');
    const socket = Object.assign(new EventEmitter(), {
        data: { auth: { type: 'scraper' } },
        timeout() { return this; },
    });
    await scraper.meta.connectionFunction(socket as unknown as Parameters<typeof scraper.meta.connectionFunction>[0]);
    setIO({ fetchSockets: async () => [socket] } as unknown as Parameters<typeof setIO>[0]);
    const request = () => app.request('/index/series/checkForUpdates', { headers: { 'auth-token': 'user' } });
    try {
        socket.once('checkSerieForUpdates', (_, reply) => reply(new Error('timeout')));
        await checkError(await request(), 502, errors.E_SCRAPER_REQUEST_FAILED);
        socket.on('checkSerieForUpdates', (_, reply) => reply(null, {}));
        assert.deepEqual(await (await request()).json(), []);
        assert.equal((await request()).headers.get('X-Cache-Hit'), 'true');
    } finally {
        socket.emit('disconnect');
    }
});

test('proxy failures discard upstream bodies and preserve retry instructions', async t => {
    const headers = { 'auth-token': 'admin' };
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('private details', {
        status: 429, headers: { 'Retry-After': '60' },
    }));
    const response = await app.request('/anidb/test', { headers });
    await checkError(response, 429, errors.E_PROXY_REQUEST_FAILED);
    assert.equal(response.headers.get('Retry-After'), '60');
    fetch.mock.mockImplementation(async () => { throw new Error('connection refused'); });
    await checkError(await app.request('/bullboard/test', { headers }), 502, errors.E_PROXY_REQUEST_FAILED);
});

test('health, status and registration settings keep their successful response formats', async () => {
    assert.equal((await (await app.request('/health')).json()).status, 'ok');
    assert.equal(await (await app.request('/status')).text(), '');
    assert.equal((await (await app.request('/auth/registerEnabled')).json()).enabled, true);
});
