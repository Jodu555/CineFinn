import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { Hono, type MiddlewareHandler } from 'hono';
import { errorDefinitions, errors, isApiErrorResponse, type ApiErrorCode } from '@cinefinn/types';
import { Role, type Account, type SettingsObject } from '@cinefinn/types/models/user';
import { handleApiError } from '../src/apiErrors.js';
import type { AuthedVars, PotentialAuthedVars } from '../src/middleware/auth.js';

const exportsKey = Number(process.versions.node.split('.')[0]) >= 26 ? 'exports' : 'namedExports';

interface MemoryStorage {
    store: Map<string, unknown>;
    getItem(key: string): Promise<unknown>;
    setItem(key: string, value: unknown): Promise<void>;
    removeItem(key: string): Promise<void>;
    getKeys(): Promise<string[]>;
    hasItem(key: string): Promise<boolean>;
    clear(): Promise<void>;
}

const storages: MemoryStorage[] = [];
function createMemoryStorage(): MemoryStorage {
    const store = new Map<string, unknown>();
    const storage: MemoryStorage = {
        store,
        async getItem(key) { return store.get(key) ?? null; },
        async setItem(key, value) { store.set(key, value); },
        async removeItem(key) { store.delete(key); },
        async getKeys() { return [...store.keys()]; },
        async hasItem(key) { return store.has(key); },
        async clear() { store.clear(); },
    };
    storages.push(storage);
    return storage;
}
mock.module('unstorage', { [exportsKey]: { createStorage: createMemoryStorage } });

const clone = <T>(value: T): T => structuredClone(value);

interface MockEmail {
    UUID: string;
    account_UUID: string;
    email_type: string;
    data: Record<string, any> | null;
    sent_at: number;
}

const state = {
    accounts: new Map<string, Account>(),
    tokens: new Map<string, string>(),
    emails: [] as MockEmail[],
    accountUpdates: [] as Array<{ filter: Record<string, any>; data: Record<string, any> }>,
    accountCreates: [] as Account[],
    tokenCreates: [] as Array<{ TOKEN: string; account_UUID: string }>,
    tokenDeletes: [] as Array<{ TOKEN: string; account_UUID: string }>,
    emailUpdates: [] as Array<{ filter: Record<string, any>; data: Record<string, any> }>,
    failAccountUpdate: false,
};

const accountsTable = {
    async getOne(filter: Record<string, any>) {
        const account = [...state.accounts.values()].find(candidate =>
            Object.entries(filter).every(([key, value]) => key === 'unique' || (candidate as any)[key] === value)
        );
        return account == undefined ? undefined : clone(account);
    },
    async create(account: Account) {
        state.accountCreates.push(clone(account));
        state.accounts.set(account.UUID, clone(account));
    },
    async update(filter: Record<string, any>, data: Record<string, any>) {
        state.accountUpdates.push({ filter: clone(filter), data: clone(data) });
        if (state.failAccountUpdate) throw new Error('account update failed');
        for (const account of state.accounts.values()) {
            if (Object.entries(filter).every(([key, value]) => key === 'unique' || (account as any)[key] === value)) {
                Object.assign(account, clone(data));
            }
        }
    },
};

const authTokensTable = {
    async getOne(filter: { TOKEN: string; unique?: boolean }) {
        const account_UUID = state.tokens.get(filter.TOKEN);
        return account_UUID == undefined ? undefined : { TOKEN: filter.TOKEN, account_UUID };
    },
    async create(token: { TOKEN: string; account_UUID: string }) {
        state.tokenCreates.push(clone(token));
        state.tokens.set(token.TOKEN, token.account_UUID);
    },
    async delete(filter: { TOKEN: string; account_UUID: string }) {
        state.tokenDeletes.push(clone(filter));
        if (state.tokens.get(filter.TOKEN) === filter.account_UUID) state.tokens.delete(filter.TOKEN);
    },
};

const emailsTable = {
    async get(filter: Record<string, any>) {
        return state.emails
            .filter(email => Object.entries(filter).every(([key, value]) => key === 'unique' || (email as any)[key] === value))
            .map(clone);
    },
    async update(filter: Record<string, any>, data: Record<string, any>) {
        state.emailUpdates.push({ filter: clone(filter), data: clone(data) });
        for (const email of state.emails) {
            if (Object.entries(filter).every(([key, value]) => key === 'unique' || (email as any)[key] === value)) {
                Object.assign(email, clone(data));
            }
        }
    },
    async create(email: MockEmail) {
        state.emails.push(clone(email));
    },
};

mock.module('../src/database.ts', {
    [exportsKey]: {
        database: {},
        accountsTable,
        authTokensTable,
        emailsTable,
        episodesTable: { getOne: async () => undefined },
        moviesTable: { getOne: async () => undefined },
    },
});

const sentEmails: Array<{ account_UUID: string; email_type: string; data: Record<string, any> }> = [];
const fakeSpan = {
    setAttribute() {},
    recordException() {},
    setStatus() {},
    end() {},
};
mock.module('../src/utils.ts', {
    [exportsKey]: {
        withSpan: async (_name: string, fn: (span: typeof fakeSpan) => unknown) => await fn(fakeSpan),
        getEmailManager: () => ({
            async sendEmail(account_UUID: string, email_type: string, data: Record<string, any>) {
                sentEmails.push({ account_UUID, email_type, data: clone(data) });
            },
        }),
        getServiceName: () => 'test-service',
    },
});

const config = {
    registration: { enabled: true, token: 'Register-TOKEN' },
};
mock.module('../src/config.ts', {
    [exportsKey]: {
        getConfig: () => config,
    },
});

const {
    _authFullMiddleware,
    authFullMiddleware,
    mayAuthFullMiddleware,
    authMiddleware,
    mayAuthMiddleware,
    getUser,
    touchActivityDetails,
    authRouter,
} = await import('../src/middleware/auth.js');

const authStorage = storages[0];
const activityDetailsStorage = storages[1];
assert.ok(authStorage && activityDetailsStorage, 'auth module should create both cache storages');

function makeAccount(overrides: Partial<Account> = {}): Account {
    return {
        UUID: 'user-uuid',
        username: 'alice',
        password: 'hashed-password',
        email: 'alice@example.com',
        role: Role.User,
        settings: {} as SettingsObject,
        emailVerifyCode: '',
        activityDetails: { lastHandshake: '', lastLogin: '' },
        status: 'active',
        ...overrides,
    };
}

function seedAccount(account: Account = makeAccount(), token = 'valid-token') {
    state.accounts.set(account.UUID, clone(account));
    state.tokens.set(token, account.UUID);
    return account;
}

function resetState() {
    state.accounts.clear();
    state.tokens.clear();
    state.emails.length = 0;
    state.accountUpdates.length = 0;
    state.accountCreates.length = 0;
    state.tokenCreates.length = 0;
    state.tokenDeletes.length = 0;
    state.emailUpdates.length = 0;
    state.failAccountUpdate = false;
    for (const storage of storages) storage.store.clear();
    sentEmails.length = 0;
    config.registration.enabled = true;
    config.registration.token = 'Register-TOKEN';
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

beforeEach(resetState);
afterEach(flush);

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

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Expect<T extends true> = T;

const requiredFromGenericDefault = _authFullMiddleware((user) => user.role >= Role.User);
const requiredFromGenericExplicit = _authFullMiddleware<true>((user) => user.role >= Role.User, true);
const optionalFromGenericExplicit = _authFullMiddleware<false>((user) => user.role >= Role.User, false);
const optionalFromGenericInferred = _authFullMiddleware((user) => user.role >= Role.User, false);

type AuthenticatedCredentials = AuthedVars['Variables']['credentials'];
type OptionalCredentials = PotentialAuthedVars['Variables']['credentials'];
type _authTypeFollowThrough = [
    Expect<Equal<typeof authMiddleware, MiddlewareHandler<AuthedVars>>>,
    Expect<Equal<typeof mayAuthMiddleware, MiddlewareHandler<PotentialAuthedVars>>>,
    Expect<Equal<ReturnType<typeof authFullMiddleware>, MiddlewareHandler<AuthedVars>>>,
    Expect<Equal<ReturnType<typeof mayAuthFullMiddleware>, MiddlewareHandler<PotentialAuthedVars>>>,
    Expect<Equal<typeof requiredFromGenericDefault, MiddlewareHandler<AuthedVars>>>,
    Expect<Equal<typeof requiredFromGenericExplicit, MiddlewareHandler<AuthedVars>>>,
    Expect<Equal<typeof optionalFromGenericExplicit, MiddlewareHandler<PotentialAuthedVars>>>,
    Expect<Equal<typeof optionalFromGenericInferred, MiddlewareHandler<PotentialAuthedVars>>>,
    Expect<Equal<AuthenticatedCredentials, { token: string; user: Account; socketID?: string }>>,
    Expect<Equal<OptionalCredentials, { token?: string; user?: Account; socketID?: string } | undefined>>,
];

const typedRequiredApp = new Hono<AuthedVars>()
    .onError(handleApiError)
    .get('/whoami', authMiddleware, (c) => {
        const credentials = c.get('credentials');
        const user: Account = credentials.user;
        const token: string = credentials.token;
        return c.json({ UUID: user.UUID, token, socketID: credentials.socketID ?? null });
    });

const typedOptionalApp = new Hono<PotentialAuthedVars>()
    .onError(handleApiError)
    .get('/whoami', mayAuthMiddleware, (c) => {
        const credentials = c.get('credentials');
        const user: Account | undefined = credentials?.user;
        const token: string | undefined = credentials?.token;
        if (false) {
            // @ts-expect-error credentials must stay optional with mayAuthMiddleware
            const required: AuthenticatedCredentials = credentials;
            void required;
        }
        return c.json({ UUID: user?.UUID ?? null, token: token ?? null });
    });

function middlewareTestApp(middleware: MiddlewareHandler<any>) {
    const seen = { nextCalls: 0, credentials: undefined as AuthenticatedCredentials | undefined };
    const app = new Hono<{ Variables: { credentials?: AuthenticatedCredentials } }>()
        .onError(handleApiError)
        .get('/test', middleware as MiddlewareHandler<{ Variables: { credentials?: AuthenticatedCredentials } }>, (c) => {
            seen.nextCalls++;
            seen.credentials = c.get('credentials');
            return c.json({ credentials: c.get('credentials') ?? null });
        });
    return { app, seen };
}

async function requestMiddleware(
    middleware: MiddlewareHandler<any>,
    options: { header?: string; query?: string; socketID?: string } = {},
) {
    const { app, seen } = middlewareTestApp(middleware);
    const headers: Record<string, string> = {};
    if (options.header !== undefined) headers['auth-token'] = options.header;
    if (options.socketID !== undefined) headers['socketID'] = options.socketID;
    const search = options.query === undefined ? '' : `?auth-token=${encodeURIComponent(options.query)}`;
    const response = await app.request(`/test${search}`, { headers });
    return { response, seen };
}

async function readCredentials(response: Response): Promise<AuthenticatedCredentials | null> {
    const body = await response.json() as { credentials: AuthenticatedCredentials | null };
    return body.credentials;
}

test('typed middleware apps expose required and optional credentials both at runtime and in types', async () => {
    seedAccount(makeAccount(), 'typed-token');

    const missing = await typedRequiredApp.request('/whoami');
    await checkError(missing, 401, errors.E_AUTH_TOKEN_MISSING);
    const required = await typedRequiredApp.request('/whoami', { headers: { 'auth-token': 'typed-token' } });
    assert.equal(required.status, 200);
    assert.deepEqual(await required.json(), { UUID: 'user-uuid', token: 'typed-token', socketID: null });

    const anonymous = await typedOptionalApp.request('/whoami');
    assert.equal(anonymous.status, 200);
    assert.deepEqual(await anonymous.json(), { UUID: null, token: null });
    const optional = await typedOptionalApp.request('/whoami', { headers: { 'auth-token': 'typed-token' } });
    assert.equal(optional.status, 200);
    assert.deepEqual(await optional.json(), { UUID: 'user-uuid', token: 'typed-token' });
});

test('authMiddleware rejects a missing token before calling next', async () => {
    const { response, seen } = await requestMiddleware(authMiddleware);
    await checkError(response, 401, errors.E_AUTH_TOKEN_MISSING);
    assert.equal(seen.nextCalls, 0);
    assert.equal(seen.credentials, undefined);
    assert.equal(state.accountUpdates.length, 0);
});

test('authMiddleware rejects an invalid token before calling next', async () => {
    const { response, seen } = await requestMiddleware(authMiddleware, { header: 'invalid-token' });
    await checkError(response, 401, errors.E_AUTH_TOKEN_INVALID);
    assert.equal(seen.nextCalls, 0);
    assert.equal(seen.credentials, undefined);
    assert.equal(state.accountUpdates.length, 0);
});

test('authMiddleware sets credentials and triggers activity tracking for a valid token', async () => {
    const account = seedAccount(makeAccount(), 'valid-token');
    const { response, seen } = await requestMiddleware(authMiddleware, {
        header: 'valid-token',
        socketID: 'socket-123',
    });
    assert.equal(response.status, 200);
    const credentials = await readCredentials(response);
    assert.ok(credentials);
    assert.equal(credentials.token, 'valid-token');
    assert.equal(credentials.user.UUID, account.UUID);
    assert.equal(credentials.user.username, account.username);
    assert.equal(credentials.socketID, 'socket-123');
    assert.equal('password' in credentials.user, false);
    assert.equal(credentials.user.settings.preferredLanguage.value, 'GerDub');
    assert.equal(seen.nextCalls, 1);
    assert.deepEqual(seen.credentials, credentials);

    await flush();
    assert.equal(state.accountUpdates.length, 1);
    assert.ok((state.accountUpdates[0].data.activityDetails as { lastHandshake: string }).lastHandshake);
});

test('authMiddleware accepts query tokens, falls back from an empty header and prefers the header', async () => {
    seedAccount(makeAccount({ UUID: 'header-uuid', username: 'header-user' }), 'header-token');
    seedAccount(makeAccount({ UUID: 'query-uuid', username: 'query-user', email: 'query@example.com' }), 'query-token');

    const queryOnly = await requestMiddleware(authMiddleware, { query: 'query-token' });
    assert.equal(queryOnly.response.status, 200);
    const queryCredentials = await readCredentials(queryOnly.response);
    assert.equal(queryCredentials?.token, 'query-token');
    assert.equal(queryCredentials?.user.UUID, 'query-uuid');

    const headerWins = await requestMiddleware(authMiddleware, {
        header: 'header-token',
        query: 'query-token',
    });
    assert.equal(headerWins.response.status, 200);
    const headerCredentials = await readCredentials(headerWins.response);
    assert.equal(headerCredentials?.token, 'header-token');
    assert.equal(headerCredentials?.user.UUID, 'header-uuid');

    const emptyHeader = await requestMiddleware(authMiddleware, { header: '', query: 'query-token' });
    assert.equal(emptyHeader.response.status, 200);
    const fallbackCredentials = await readCredentials(emptyHeader.response);
    assert.equal(fallbackCredentials?.token, 'query-token');
    assert.equal(fallbackCredentials?.user.UUID, 'query-uuid');
});

test('mayAuthMiddleware runs next without credentials for missing tokens', async () => {
    const { response, seen } = await requestMiddleware(mayAuthMiddleware);
    assert.equal(response.status, 200);
    assert.equal(await readCredentials(response), null);
    assert.equal(seen.nextCalls, 1);
    assert.equal(seen.credentials, undefined);
    await flush();
    assert.equal(state.accountUpdates.length, 0);
});

test('mayAuthMiddleware runs next without credentials for invalid tokens', async () => {
    const { response, seen } = await requestMiddleware(mayAuthMiddleware, { header: 'invalid-token' });
    assert.equal(response.status, 200);
    assert.equal(await readCredentials(response), null);
    assert.equal(seen.nextCalls, 1);
    assert.equal(seen.credentials, undefined);
    await flush();
    assert.equal(state.accountUpdates.length, 0);
});

test('mayAuthMiddleware sets credentials for valid tokens', async () => {
    const account = seedAccount(makeAccount(), 'optional-token');
    const { response, seen } = await requestMiddleware(mayAuthMiddleware, {
        header: 'optional-token',
        socketID: 'socket-optional',
    });
    assert.equal(response.status, 200);
    const credentials = await readCredentials(response);
    assert.equal(credentials?.token, 'optional-token');
    assert.equal(credentials?.user.UUID, account.UUID);
    assert.equal(credentials?.socketID, 'socket-optional');
    assert.equal(seen.nextCalls, 1);
    assert.deepEqual(seen.credentials, credentials);
});

test('authFullMiddleware passes the account to the callback and returns forbidden before next when denied', async () => {
    const account = seedAccount(makeAccount({ role: Role.User }), 'denied-token');
    const received: Account[] = [];
    const middleware = authFullMiddleware((user) => {
        received.push(user);
        return user.role >= Role.Mod;
    });
    const { response, seen } = await requestMiddleware(middleware, {
        header: 'denied-token',
        socketID: 'socket-denied',
    });
    await checkError(response, 403, errors.E_FORBIDDEN);
    assert.equal(received.length, 1);
    assert.equal(received[0].UUID, account.UUID);
    assert.equal(seen.nextCalls, 0);
    assert.equal(seen.credentials, undefined);
});

test('authFullMiddleware exposes credentials when the callback allows the user', async () => {
    const account = seedAccount(makeAccount({ role: Role.Mod }), 'mod-token');
    const middleware = authFullMiddleware((user) => user.role >= Role.Mod);
    const { response, seen } = await requestMiddleware(middleware, {
        header: 'mod-token',
        socketID: 'socket-mod',
    });
    assert.equal(response.status, 200);
    const credentials = await readCredentials(response);
    assert.equal(credentials?.token, 'mod-token');
    assert.equal(credentials?.user.UUID, account.UUID);
    assert.equal(credentials?.socketID, 'socket-mod');
    assert.equal(seen.nextCalls, 1);
});

test('mayAuthFullMiddleware skips the callback and passes through for missing and invalid tokens', async () => {
    let callbackCalls = 0;
    const middleware = mayAuthFullMiddleware(() => {
        callbackCalls++;
        return false;
    });

    for (const options of [{}, { header: 'invalid-token' }]) {
        const { response, seen } = await requestMiddleware(middleware, options);
        assert.equal(response.status, 200);
        assert.equal(await readCredentials(response), null);
        assert.equal(seen.nextCalls, 1);
        assert.equal(seen.credentials, undefined);
    }
    assert.equal(callbackCalls, 0);
    await flush();
    assert.equal(state.accountUpdates.length, 0);
});

test('mayAuthFullMiddleware still enforces the callback for valid tokens', async () => {
    seedAccount(makeAccount({ role: Role.User }), 'user-token');
    seedAccount(makeAccount({ UUID: 'mod-uuid', username: 'mod', role: Role.Mod }), 'mod-token');
    let callbackCalls = 0;
    const middleware = mayAuthFullMiddleware((user) => {
        callbackCalls++;
        return user.role >= Role.Mod;
    });

    const denied = await requestMiddleware(middleware, { header: 'user-token' });
    await checkError(denied.response, 403, errors.E_FORBIDDEN);
    assert.equal(denied.seen.nextCalls, 0);
    assert.equal(denied.seen.credentials, undefined);

    const allowed = await requestMiddleware(middleware, { header: 'mod-token' });
    assert.equal(allowed.response.status, 200);
    const credentials = await readCredentials(allowed.response);
    assert.equal(credentials?.token, 'mod-token');
    assert.equal(credentials?.user.UUID, 'mod-uuid');
    assert.equal(allowed.seen.nextCalls, 1);
    assert.equal(callbackCalls, 2);
});

test('_authFullMiddleware defaults to requiring authentication', async () => {
    let callbackCalls = 0;
    const middleware = _authFullMiddleware(() => {
        callbackCalls++;
        return true;
    });
    const { response, seen } = await requestMiddleware(middleware);
    await checkError(response, 401, errors.E_AUTH_TOKEN_MISSING);
    assert.equal(callbackCalls, 0);
    assert.equal(seen.nextCalls, 0);
});

test('_authFullMiddleware with failIfNotAuthenticated=false passes through missing and invalid tokens', async () => {
    let callbackCalls = 0;
    const middleware = _authFullMiddleware(() => {
        callbackCalls++;
        return true;
    }, false);

    for (const options of [{}, { header: 'invalid-token' }]) {
        const { response, seen } = await requestMiddleware(middleware, options);
        assert.equal(response.status, 200);
        assert.equal(await readCredentials(response), null);
        assert.equal(seen.nextCalls, 1);
        assert.equal(seen.credentials, undefined);
    }
    assert.equal(callbackCalls, 0);
    await flush();
    assert.equal(state.accountUpdates.length, 0);
});

test('_authFullMiddleware with failIfNotAuthenticated=true rejects missing and invalid tokens', async () => {
    let callbackCalls = 0;
    const middleware = _authFullMiddleware(() => {
        callbackCalls++;
        return true;
    }, true);

    const missing = await requestMiddleware(middleware);
    await checkError(missing.response, 401, errors.E_AUTH_TOKEN_MISSING);
    assert.equal(missing.seen.nextCalls, 0);

    const invalid = await requestMiddleware(middleware, { header: 'invalid-token' });
    await checkError(invalid.response, 401, errors.E_AUTH_TOKEN_INVALID);
    assert.equal(invalid.seen.nextCalls, 0);

    assert.equal(callbackCalls, 0);
});

test('_authFullMiddleware sets credentials only after the callback allows access', async () => {
    seedAccount(makeAccount({ role: Role.User }), 'user-token');
    seedAccount(makeAccount({ UUID: 'mod-uuid', username: 'mod', role: Role.Mod }), 'mod-token');
    const middleware = _authFullMiddleware((user) => user.role >= Role.Mod, true);

    const denied = await requestMiddleware(middleware, { header: 'user-token' });
    await checkError(denied.response, 403, errors.E_FORBIDDEN);
    assert.equal(denied.seen.credentials, undefined);
    assert.equal(denied.seen.nextCalls, 0);

    const allowed = await requestMiddleware(middleware, { header: 'mod-token' });
    assert.equal(allowed.response.status, 200);
    const credentials = await readCredentials(allowed.response);
    assert.equal(credentials?.token, 'mod-token');
    assert.equal(credentials?.user.UUID, 'mod-uuid');
    assert.equal(allowed.seen.credentials?.token, 'mod-token');
    assert.equal(allowed.seen.nextCalls, 1);
});

test('getUser returns null for unknown tokens and tokens without an account', async () => {
    assert.equal(await getUser('unknown-token'), null);
    state.tokens.set('orphan-token', 'missing-account');
    assert.equal(await getUser('orphan-token'), null);
    assert.equal(authStorage.store.size, 0);
});

test('getUser loads an account, strips its password, merges settings and caches a clone', async () => {
    const account = makeAccount({ password: 'stored-password' });
    seedAccount(account, 'db-token');

    const loaded = await getUser('db-token');
    assert.ok(loaded);
    assert.equal(loaded.UUID, account.UUID);
    assert.equal('password' in loaded, false);
    assert.equal(loaded.settings.preferredLanguage.value, 'GerDub');
    assert.equal(loaded.settings.autoSkip.value, true);

    const cached = authStorage.store.get('db-token') as Account;
    assert.ok(cached);
    assert.notEqual(cached, loaded);
    assert.equal(cached.UUID, account.UUID);
    assert.equal('password' in cached, false);
    assert.deepEqual(cached.settings, loaded.settings);

    state.accounts.clear();
    state.tokens.clear();
    const cachedAgain = await getUser('db-token');
    assert.equal(cachedAgain?.UUID, account.UUID);
    assert.equal('password' in cachedAgain!, false);
});

test('getUser uses cached credentials before consulting the database', async () => {
    const cachedAccount = makeAccount({
        UUID: 'cached-uuid',
        username: 'cached-user',
        password: 'cached-password',
    });
    authStorage.store.set('cache-token', cachedAccount);

    const loaded = await getUser('cache-token');
    assert.ok(loaded);
    assert.equal(loaded.UUID, 'cached-uuid');
    assert.equal('password' in loaded, false);
    assert.equal(loaded.settings.developerMode.value, false);
    const rewritten = authStorage.store.get('cache-token') as Account;
    assert.equal('password' in rewritten, false);
    assert.equal(rewritten.UUID, 'cached-uuid');
});

test('touchActivityDetails updates account and matching cached users and deduplicates for 30 seconds', async (t) => {
    let now = 1_700_000_000_000;
    t.mock.method(Date, 'now', () => now);
    t.mock.method(Date.prototype, 'toLocaleString', () => 'fixed-locale');

    const account = makeAccount({
        activityDetails: { lastHandshake: 'old-handshake', lastLogin: 'old-login' },
    });
    state.accounts.set(account.UUID, clone(account));
    const matchingCached = makeAccount({
        activityDetails: { lastHandshake: 'cached-old', lastLogin: 'old-login' },
    });
    const otherCached = makeAccount({
        UUID: 'other-uuid',
        username: 'other',
        activityDetails: { lastHandshake: 'other', lastLogin: 'other' },
    });
    authStorage.store.set('token-a', matchingCached);
    authStorage.store.set('token-b', otherCached);

    await touchActivityDetails(account);
    const expected = { lastHandshake: 'fixed-locale', lastLogin: 'old-login' };
    assert.equal(state.accountUpdates.length, 1);
    assert.deepEqual(state.accountUpdates[0].filter, { UUID: account.UUID });
    assert.deepEqual(state.accountUpdates[0].data, { activityDetails: expected });
    assert.deepEqual((authStorage.store.get('token-a') as Account).activityDetails, expected);
    assert.deepEqual((authStorage.store.get('token-b') as Account).activityDetails, {
        lastHandshake: 'other',
        lastLogin: 'other',
    });
    assert.equal(activityDetailsStorage.store.get(`handshake:${account.UUID}`), now);

    await touchActivityDetails(account);
    assert.equal(state.accountUpdates.length, 1);

    now += 30_000;
    await touchActivityDetails(account);
    assert.equal(state.accountUpdates.length, 2);
});

test('touchActivityDetails fills lastLogin when it is missing', async (t) => {
    t.mock.method(Date.prototype, 'toLocaleString', () => 'filled-locale');
    const account = makeAccount({
        activityDetails: { lastHandshake: '', lastLogin: '' },
    });
    state.accounts.set(account.UUID, clone(account));

    await touchActivityDetails(account);
    assert.deepEqual(state.accountUpdates[0].data, {
        activityDetails: { lastHandshake: 'filled-locale', lastLogin: 'filled-locale' },
    });
});

test('touchActivityDetails releases the deduplication claim and logs when the update fails', async (t) => {
    const errorLog = t.mock.method(console, 'error', () => {});
    t.mock.method(Date, 'now', () => 12345);
    const account = makeAccount();
    state.accounts.set(account.UUID, clone(account));
    state.failAccountUpdate = true;

    await touchActivityDetails(account);
    assert.equal(activityDetailsStorage.store.has(`handshake:${account.UUID}`), false);
    assert.equal(errorLog.mock.callCount(), 1);
    assert.match(String(errorLog.mock.calls[0].arguments[0]), /lastHandshake update failed/);

    state.failAccountUpdate = false;
    await touchActivityDetails(account);
    assert.equal(activityDetailsStorage.store.get(`handshake:${account.UUID}`), 12345);
    assert.equal(state.accountUpdates.length, 2);
});

const authApp = new Hono().onError(handleApiError).route('/auth', authRouter);

function authRequest(
    path: string,
    options: { method?: string; token?: string; body?: unknown } = {},
) {
    const headers: Record<string, string> = {};
    if (options.token !== undefined) headers['auth-token'] = options.token;
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    return authApp.request(`/auth${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
}

function seedResetEmail(
    account_UUID: string,
    options: { UUID?: string; token?: string; sentAt?: number; data?: Record<string, any> | null } = {},
) {
    const email = {
        UUID: options.UUID ?? 'email-uuid',
        account_UUID,
        email_type: 'PASSWORD_RESET',
        data: options.data === undefined ? { forgotPasswordToken: options.token ?? '123456' } : options.data,
        sent_at: options.sentAt ?? Date.now(),
    };
    state.emails.push(email);
    return email;
}

test('auth route reports the registration enabled setting', async () => {
    assert.deepEqual(await (await authRequest('/registerEnabled')).json(), { enabled: true });
    config.registration.enabled = false;
    assert.deepEqual(await (await authRequest('/registerEnabled')).json(), { enabled: false });
});

test('login rejects unknown users and wrong passwords with E_INVALID_CREDENTIALS', async () => {
    const unknown = await authRequest('/login', {
        method: 'POST',
        body: { username: 'missing', password: 'secret-password' },
    });
    await checkError(unknown, 401, errors.E_INVALID_CREDENTIALS);

    const account = seedAccount(makeAccount({ password: bcrypt.hashSync('correct-password', 4) }), 'seed-token');
    const wrong = await authRequest('/login', {
        method: 'POST',
        body: { username: account.username, password: 'wrong-password' },
    });
    await checkError(wrong, 401, errors.E_INVALID_CREDENTIALS);

    const invalidUsername = await authRequest('/login', {
        method: 'POST',
        body: { username: 'bad name!', password: 'secret-password' },
    });
    await checkError(invalidUsername, 400, errors.E_VALIDATION_FAILED);
    assert.equal(state.tokenCreates.length, 0);
});

test('login creates a token and updates activity timestamps', async () => {
    const account = seedAccount(makeAccount({ password: bcrypt.hashSync('correct-password', 4) }), 'seed-token');
    const response = await authRequest('/login', {
        method: 'POST',
        body: { username: account.username, password: 'correct-password' },
    });
    assert.equal(response.status, 200);
    const body = await response.json() as { token: string };
    assert.deepEqual(Object.keys(body), ['token']);
    assert.match(body.token, /^[0-9a-f-]{36}$/i);
    assert.equal(state.tokens.get(body.token), account.UUID);
    assert.deepEqual(state.tokenCreates, [{ TOKEN: body.token, account_UUID: account.UUID }]);
    assert.equal(state.accountUpdates.length, 1);
    const details = state.accountUpdates[0].data.activityDetails as { lastHandshake: string; lastLogin: string };
    assert.ok(details.lastHandshake);
    assert.ok(details.lastLogin);
});

test('register rejects disabled registration before reading the body', async () => {
    config.registration.enabled = false;
    const response = await authRequest('/register', { method: 'POST' });
    await checkError(response, 403, errors.E_REGISTRATION_DISABLED);
    assert.equal(state.accountCreates.length, 0);
    assert.equal(state.tokenCreates.length, 0);
});

test('register rejects a missing or wrong registration token', async () => {
    for (const token of [undefined, 'wrong-token']) {
        const body: Record<string, string> = { username: 'newuser', password: 'secret-password' };
        if (token !== undefined) body.token = token;
        const response = await authRequest('/register', { method: 'POST', body });
        await checkError(response, 401, errors.E_REGISTRATION_TOKEN_INVALID);
    }
    assert.equal(state.accountCreates.length, 0);
});

test('register rejects an already taken username', async () => {
    const existing = makeAccount({ username: 'takenname' });
    state.accounts.set(existing.UUID, clone(existing));
    const response = await authRequest('/register', {
        method: 'POST',
        body: { username: 'takenname', password: 'secret-password', token: 'Register-TOKEN' },
    });
    await checkError(response, 409, errors.E_USERNAME_TAKEN);
    assert.equal(state.accountCreates.length, 0);
});

test('register hashes the password, stores defaults and returns a token without credentials', async () => {
    const response = await authRequest('/register', {
        method: 'POST',
        body: { username: 'newuser', password: 'secret-password', token: 'Register-TOKEN' },
    });
    assert.equal(response.status, 200);
    const body = await response.json() as { token: string; user: Record<string, unknown> };
    assert.match(body.token, /^[0-9a-f-]{36}$/i);
    assert.deepEqual(body.user, { username: 'newuser' });
    assert.equal(state.tokenCreates.length, 1);
    assert.equal(state.tokenCreates[0].TOKEN, body.token);

    const created = state.accounts.get(state.tokenCreates[0].account_UUID);
    assert.ok(created);
    assert.equal(created.username, 'newuser');
    assert.equal(created.email, 'newuser@nil.com');
    assert.equal(created.role, Role.User);
    assert.equal(created.status, 'trial');
    assert.equal(created.emailVerifyCode, '');
    assert.equal(created.settings.preferredLanguage.value, 'GerDub');
    assert.ok(created.password);
    assert.notEqual(created.password, 'secret-password');
    assert.equal(await bcrypt.compare('secret-password', created.password), true);
    assert.equal(state.accountCreates.length, 1);
});

test('logout deletes the presented token and its cached credentials', async () => {
    const account = seedAccount(makeAccount(), 'logout-token');
    state.tokens.set('other-token', account.UUID);
    authStorage.store.set('logout-token', clone(account));

    const response = await authRequest('/logout', { token: 'logout-token' });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { message: 'Successfully logged out' });
    assert.equal(state.tokens.has('logout-token'), false);
    assert.equal(state.tokens.get('other-token'), account.UUID);
    assert.equal(authStorage.store.has('logout-token'), false);
    assert.deepEqual(state.tokenDeletes, [{ TOKEN: 'logout-token', account_UUID: account.UUID }]);
});

test('info returns the authenticated user without the password', async (t) => {
    t.mock.method(console, 'log', () => {});
    const account = seedAccount(makeAccount({ password: 'secret-hash' }), 'info-token');
    const response = await authRequest('/info', { token: 'info-token' });
    assert.equal(response.status, 200);
    const body = await response.json() as Record<string, any>;
    assert.equal(body.UUID, account.UUID);
    assert.equal(body.username, account.username);
    assert.equal('password' in body, false);
    assert.equal(body.settings.preferredLanguage.value, 'GerDub');
});

test('onboarding step one stores the email and sends a verification code', async () => {
    const account = seedAccount(makeAccount(), 'onboarding-token');
    const response = await authRequest('/onboarding/stepOne', {
        method: 'POST',
        token: 'onboarding-token',
        body: { email: 'verified@example.com' },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { message: 'Successfully updated email' });

    const update = state.accountUpdates.find(entry => entry.data.email === 'verified@example.com');
    assert.ok(update);
    assert.deepEqual(update.filter, { UUID: account.UUID });
    const verificationCode = update.data.emailVerifyCode as string;
    assert.match(verificationCode, /^\d{4,5}$/);
    assert.deepEqual(sentEmails, [{
        account_UUID: account.UUID,
        email_type: 'VERIFICATION',
        data: { verificationToken: verificationCode },
    }]);
});

test('onboarding step two rejects email and code mismatches before activating the account', async () => {
    const account = seedAccount(makeAccount({
        email: 'alice@example.com',
        emailVerifyCode: '12345',
    }), 'step-two-token');

    const mismatch = await authRequest('/onboarding/stepTwo', {
        method: 'POST',
        token: 'step-two-token',
        body: { email: 'other@example.com', verificationCode: '12345' },
    });
    await checkError(mismatch, 400, errors.E_EMAIL_MISMATCH);

    const invalidCode = await authRequest('/onboarding/stepTwo', {
        method: 'POST',
        token: 'step-two-token',
        body: { email: account.email, verificationCode: '54321' },
    });
    await checkError(invalidCode, 400, errors.E_VERIFICATION_CODE_INVALID);
    assert.equal(state.accountUpdates.some(update => 'status' in update.data), false);

    const success = await authRequest('/onboarding/stepTwo', {
        method: 'POST',
        token: 'step-two-token',
        body: { email: account.email, verificationCode: '12345' },
    });
    assert.equal(success.status, 200);
    assert.deepEqual(await success.json(), { message: 'Successfully updated verification code' });
    assert.ok(state.accountUpdates.some(update =>
        update.filter.UUID === account.UUID && update.data.status === 'active' && update.data.emailVerifyCode === ''
    ));
});

test('forgot password stage one rejects unknown emails and sends reset tokens for known emails', async () => {
    const unknown = await authRequest('/forgotPassword', {
        method: 'POST',
        body: { email: 'unknown@example.com' },
    });
    await checkError(unknown, 400, errors.E_EMAIL_INVALID);

    const account = makeAccount({ email: 'known@example.com' });
    state.accounts.set(account.UUID, clone(account));
    const response = await authRequest('/forgotPassword', {
        method: 'POST',
        body: { email: account.email },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { message: 'Successfully sent reset token' });
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].account_UUID, account.UUID);
    assert.equal(sentEmails[0].email_type, 'PASSWORD_RESET');
    assert.match(sentEmails[0].data.forgotPasswordToken as string, /^\d{4,6}$/);
});

test('password reset verification rejects unknown, missing, expired and invalid tokens', async () => {
    const unknown = await authRequest('/forgotPassword', {
        method: 'PUT',
        body: { email: 'unknown@example.com', token: '123456' },
    });
    await checkError(unknown, 400, errors.E_EMAIL_INVALID);

    const account = makeAccount({ email: 'reset@example.com' });
    state.accounts.set(account.UUID, clone(account));

    const missing = await authRequest('/forgotPassword', {
        method: 'PUT',
        body: { email: account.email, token: '123456' },
    });
    await checkError(missing, 400, errors.E_RESET_TOKEN_NOT_FOUND);

    seedResetEmail(account.UUID, { data: null });
    const nullData = await authRequest('/forgotPassword', {
        method: 'PUT',
        body: { email: account.email, token: '123456' },
    });
    await checkError(nullData, 400, errors.E_RESET_TOKEN_NOT_FOUND);
    state.emails.length = 0;

    seedResetEmail(account.UUID, { token: '123456', sentAt: Date.now() - 25 * 60 * 60 * 1000 });
    const expired = await authRequest('/forgotPassword', {
        method: 'PUT',
        body: { email: account.email, token: '123456' },
    });
    const expiredBody = await checkError(expired, 400, errors.E_RESET_TOKEN_EXPIRED);
    assert.deepEqual(expiredBody.details, { maxAgeSeconds: 24 * 60 * 60 });
    state.emails.length = 0;

    seedResetEmail(account.UUID, { token: '123456' });
    const invalid = await authRequest('/forgotPassword', {
        method: 'PUT',
        body: { email: account.email, token: '654321' },
    });
    await checkError(invalid, 400, errors.E_RESET_TOKEN_INVALID);
});

test('password reset verification uses the latest reset email', async () => {
    const account = makeAccount({ email: 'reset@example.com' });
    state.accounts.set(account.UUID, clone(account));
    seedResetEmail(account.UUID, { UUID: 'old-email', token: '111111', sentAt: Date.now() - 60_000 });
    seedResetEmail(account.UUID, { UUID: 'new-email', token: '222222', sentAt: Date.now() });

    const oldToken = await authRequest('/forgotPassword', {
        method: 'PUT',
        body: { email: account.email, token: '111111' },
    });
    await checkError(oldToken, 400, errors.E_RESET_TOKEN_INVALID);

    const latest = await authRequest('/forgotPassword', {
        method: 'PUT',
        body: { email: account.email, token: '222222' },
    });
    assert.equal(latest.status, 200);
    assert.deepEqual(await latest.json(), { message: 'Valid reset token' });
});

test('password reset update rejects unknown, missing, expired and invalid tokens', async () => {
    const body = (email: string, token = '123456') => ({ email, token, newPassword: 'new-password' });

    const unknown = await authRequest('/forgotPassword', {
        method: 'PATCH',
        body: body('unknown@example.com'),
    });
    await checkError(unknown, 400, errors.E_EMAIL_INVALID);

    const account = makeAccount({ email: 'patch@example.com' });
    state.accounts.set(account.UUID, clone(account));

    const missing = await authRequest('/forgotPassword', {
        method: 'PATCH',
        body: body(account.email),
    });
    await checkError(missing, 400, errors.E_RESET_TOKEN_NOT_FOUND);

    seedResetEmail(account.UUID, { token: '123456', sentAt: Date.now() - 25 * 60 * 60 * 1000 });
    const expired = await authRequest('/forgotPassword', {
        method: 'PATCH',
        body: body(account.email),
    });
    const expiredBody = await checkError(expired, 400, errors.E_RESET_TOKEN_EXPIRED);
    assert.deepEqual(expiredBody.details, { maxAgeSeconds: 24 * 60 * 60 });
    state.emails.length = 0;

    seedResetEmail(account.UUID, { token: '123456' });
    const invalid = await authRequest('/forgotPassword', {
        method: 'PATCH',
        body: body(account.email, '654321'),
    });
    await checkError(invalid, 400, errors.E_RESET_TOKEN_INVALID);
    assert.equal(state.accountUpdates.some(update => 'password' in update.data), false);
});

test('password reset update hashes the new password and clears the used token', async () => {
    const account = makeAccount({
        email: 'patch@example.com',
        password: bcrypt.hashSync('old-password', 4),
    });
    state.accounts.set(account.UUID, clone(account));
    const email = seedResetEmail(account.UUID, { UUID: 'reset-email', token: '123456' });

    const response = await authRequest('/forgotPassword', {
        method: 'PATCH',
        body: { email: account.email, token: '123456', newPassword: 'new-password' },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { message: 'Successfully reset password' });

    const passwordUpdate = state.accountUpdates.find(update => 'password' in update.data);
    assert.ok(passwordUpdate);
    const newHash = passwordUpdate.data.password as string;
    assert.notEqual(newHash, 'new-password');
    assert.notEqual(newHash, account.password);
    assert.equal(await bcrypt.compare('new-password', newHash), true);
    assert.equal(await bcrypt.compare('old-password', newHash), false);
    assert.equal(state.emailUpdates.length, 1);
    assert.deepEqual(state.emailUpdates[0].filter, { UUID: email.UUID });
    assert.deepEqual(state.emailUpdates[0].data, { data: { forgotPasswordToken: '' } });
    assert.equal(state.emails[0].data?.forgotPasswordToken, '');
});
