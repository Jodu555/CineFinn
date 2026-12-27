import { errors } from '@cinefinn/types/shared';
import { ApiError, readJson } from '../apiErrors.js';
import { Hono, type MiddlewareHandler } from 'hono';
import { createMiddleware } from 'hono/factory';
import { accountsTable, authTokensTable, database, emailsTable, } from '../database.js';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import z from 'zod';
import type { Account, EmailDataType } from '@cinefinn/types/models/user';
import { getConfig } from '../config.js';
import { compareSettings, defaultSettings } from '../utils/settings.js';
import { getEmailManager, getServiceName, withSpan } from '../utils.js';
import { trace } from '@opentelemetry/api'
import { createStorage } from 'unstorage';
import type { timestamped } from '@cinefinn/types';

const USERNAME_LENGTH = [3, 20];
const PASSWORD_LENGTH = [3, 50];
const RESET_TOKEN_MAX_AGE_SECONDS = 24 * 60 * 60;

const registerLoginSchema = z.object({
    username: z.string().min(USERNAME_LENGTH[0]).max(USERNAME_LENGTH[1]).trim().regex(/^[a-zA-Z0-9]+$/, {
        message: "Muss nur alphanumerische Zeichen enthalten.",
    }),
    password: z.string().min(PASSWORD_LENGTH[0]).max(PASSWORD_LENGTH[1]).trim(),
    token: z.string().min(5).max(15).optional(),
});

const loginSchema = z.object({
    username: z.string().min(USERNAME_LENGTH[0]).max(USERNAME_LENGTH[1]).trim().regex(/^[a-zA-Z0-9]+$/, {
        message: "Muss nur alphanumerische Zeichen enthalten.",
    }),
    password: z.string().min(PASSWORD_LENGTH[0]).max(PASSWORD_LENGTH[1]).trim(),
});

const onboardingSchemaStepOne = z.object({
    email: z.email(),
});

const onboardingSchemaStepTwo = z.object({
    email: z.email(),
    verificationCode: z.string().min(4).max(6).trim(),
});

const fotgotPasswordSchemaStage1 = z.object({
    email: z.email(),
});

const fotgotPasswordSchemaStage2 = z.object({
    email: z.email(),
    token: z.string().min(5).max(15),
});

const fotgotPasswordSchemaStage3 = z.object({
    email: z.email(),
    token: z.string().min(5).max(15),
    newPassword: z.string().min(PASSWORD_LENGTH[0]).max(PASSWORD_LENGTH[1]).trim(),
});

/**
 * Holds the Storage from the auth-token to the account
 */
const authStorage = createStorage<Account & timestamped>();
/**
 * Holds the Storage from the account UUID to the last handshake timestamp
 */
const activityDetailsStorage = createStorage<number>();

(async () => {
    const cacheRouter = await import('../routes/admin/cache.js');
    cacheRouter.cacheRegistry.set('auth', authStorage);
    cacheRouter.cacheRegistry.set('authActivityDetails', activityDetailsStorage);
})();

//Update every 30 seconds on handshake of any kind.
const HANDSHAKE_INTERVAL_MS = 30_000;
export async function touchActivityDetails(user: Account) {
    await withSpan('touchActivityDetails', async (span) => {
        span.setAttribute('user.UUID', user.UUID);
        span.setAttribute('user.username', user.username);
        const key = `handshake:${user.UUID}`;
        const now = Date.now();
        const last = await activityDetailsStorage.getItem<number>(key);
        last != null && span.setAttribute('activity.deduplication.last', last);
        // Window already claimed, we bail
        if (last != null && now - last < HANDSHAKE_INTERVAL_MS) {
            span.setAttribute('activity.deduplication.bail', true);
            return;
        }

        // Claim the window FIRST so concurrent requests bail out above.
        await activityDetailsStorage.setItem(key, now);

        try {
            const newActivityDetails = {
                lastHandshake: new Date().toLocaleString('de'),
                lastLogin: user.activityDetails.lastLogin || new Date().toLocaleString('de'),
            };
            span.setAttribute('activity.new', JSON.stringify(newActivityDetails));
            await accountsTable.update({ UUID: user.UUID }, {
                activityDetails: newActivityDetails,
            });

            for await (const key of await authStorage.getKeys()) {
                const cachedUser = await authStorage.getItem<Account & timestamped>(key);
                if (cachedUser?.UUID === user.UUID) {
                    cachedUser.activityDetails = newActivityDetails;
                    await authStorage.setItem(key, cachedUser);
                }
            }
        } catch (err) {
            // On failure, release the claim so the next request retries.
            await activityDetailsStorage.removeItem(key);
            console.error('[auth] lastHandshake update failed', err);
        }
    });
}


export async function getUser(token: string) {
    return await withSpan('authGetUser', async (span) => {

        let user: Account & timestamped | null = await authStorage.getItem(token);

        span.setAttribute('user.cache_hit', user != null);
        span.setAttribute('user.token', token);

        if (user == null) {
            const authToken = await authTokensTable.getOne({
                TOKEN: token,
                unique: true,
            });

            if (authToken == undefined) {
                return null;
            }

            user = await accountsTable.getOne({
                UUID: authToken.account_UUID,
                unique: true,
            });
        }

        if (user == undefined) {
            return null;
        }

        user.settings = compareSettings(user.settings);
        delete user.password;
        span.setAttribute('user.UUID', user.UUID);
        span.setAttribute('user.username', user.username);
        const cloneUser = JSON.parse(JSON.stringify(user));
        await authStorage.setItem(token, cloneUser);
        return user;
    });
}

export interface AuthedVars {
    Variables: {
        credentials: {
            token: string;
            user: Account;
            socketID?: string;
        };
    };
}
export interface PotentialAuthedVars {
    Variables: {
        credentials?: {
            token?: string;
            user?: Account;
            socketID?: string;
        };
    };
}

type AuthVars<T extends boolean> =
    T extends true ? AuthedVars : PotentialAuthedVars;

export function _authFullMiddleware<T extends boolean = true>(
    cb: (user: Account) => boolean,
    failIfNotAuthenticated: T = true as T
): MiddlewareHandler<AuthVars<T>> {
    return createMiddleware<AuthVars<T>>(async (c, next) => {
        await withSpan('authFullMiddleware', async (span) => {
            span.setAttribute('failIfNotAuthenticated', failIfNotAuthenticated);

            const token = c.req.header('auth-token') || c.req.query('auth-token');
            span.setAttribute('token', token);

            if (token == undefined) {
                if (failIfNotAuthenticated) {
                    throw new ApiError(errors.E_AUTH_TOKEN_MISSING);
                }
                return;
            }

            const user = await getUser(token);

            if (user == undefined) {
                if (failIfNotAuthenticated) {
                    throw new ApiError(errors.E_AUTH_TOKEN_INVALID);
                }
                return;
            }

            span.setAttribute('user', JSON.stringify(user));

            touchActivityDetails(user);

            if (!cb(user)) {
                throw new ApiError(errors.E_FORBIDDEN);
            }

            c.set('credentials', {
                token,
                user,
                socketID: c.req.header('socketID'),
            });
        });

        await next();
    });
}

export const authFullMiddleware = (cb: (user: Account) => boolean): MiddlewareHandler<AuthVars<true>> => _authFullMiddleware(cb, true)

export const mayAuthFullMiddleware = (cb: (user: Account) => boolean): MiddlewareHandler<AuthVars<false>> => _authFullMiddleware(cb, false)

export const authMiddleware = authFullMiddleware((user) => true);

export const mayAuthMiddleware = mayAuthFullMiddleware((user) => true);


export const authRouter = new Hono()
    .get('/registerEnabled', async (c) => {
        return c.json({
            enabled: getConfig().registration.enabled,
        });
    }).post('/login', async (c) => {
        const user = loginSchema.parse(await readJson(c));
        const result = await accountsTable.getOne({ username: user.username, unique: true });
        if (result == undefined || !await bcrypt.compare(user.password, result.password!)) {
            throw new ApiError(errors.E_INVALID_CREDENTIALS);
        }

        const authToken = randomUUID();
        delete result.password;
        await authTokensTable.create({
            TOKEN: authToken,
            account_UUID: result.UUID,
        });

        await accountsTable.update({ UUID: result.UUID }, {
            activityDetails: {
                lastHandshake: new Date().toLocaleString('de'),
                lastLogin: new Date().toLocaleString('de'),
            }
        });

        return c.json({
            token: authToken,
        });

    }).post('/register', async (c) => {
        if (getConfig().registration.enabled == false) {
            throw new ApiError(errors.E_REGISTRATION_DISABLED);
        }

        const registerData = registerLoginSchema.parse(await readJson(c));

        const user = registerData;

        const registerToken = user.token;
        delete user.token;

        if (registerToken != getConfig().registration.token) {
            throw new ApiError(errors.E_REGISTRATION_TOKEN_INVALID);
        }
        const search = { ...user }; //Spreading to disable the reference

        const result = await accountsTable.getOne({ username: search.username, unique: true });

        if (result !== undefined) {
            throw new ApiError(errors.E_USERNAME_TAKEN);
        }

        user.password = await bcrypt.hash(user.password, 8);

        delete (user as any).token;

        const userUUID = randomUUID();
        await accountsTable.create({
            UUID: userUUID,
            ...user,
            email: user.username + '@nil.com',
            activityDetails: {
                lastHandshake: new Date().toLocaleString('de'),
                lastLogin: new Date().toLocaleString('de'),
            },
            settings: defaultSettings,
            role: 1,
            status: 'trial',
            emailVerifyCode: '',
        });
        delete (user as any).password;
        const authToken = randomUUID();
        await authTokensTable.create({
            TOKEN: authToken,
            account_UUID: userUUID,
        });

        return c.json({
            token: authToken,
            user,
        });
    }).get('/logout', authMiddleware, async (c) => {
        await authTokensTable.delete({
            TOKEN: c.get('credentials').token,
            account_UUID: c.get('credentials').user.UUID,
        });
        await authStorage.removeItem(c.get('credentials').token);
        return c.json({
            message: 'Successfully logged out',
        });
    }).get('/info', authMiddleware, async (c) => {
        console.log('Auth-Info:', c.get('credentials')?.user?.username)
        return c.json(c.get('credentials').user);
    }).post('/onboarding/stepOne', authMiddleware, async (c) => {
        const onboardingData = onboardingSchemaStepOne.parse(await readJson(c));
        const user = c.get('credentials').user;
        user.email = onboardingData.email;
        const emailVerifyCode = Math.floor(1000 + Math.random() * 99000).toString();
        await accountsTable.update({ UUID: user.UUID }, { email: onboardingData.email, emailVerifyCode });
        await getEmailManager().sendEmail(user.UUID, 'VERIFICATION', { verificationToken: emailVerifyCode });
        return c.json({
            message: 'Successfully updated email',
        });
    }).post('/onboarding/stepTwo', authMiddleware, async (c) => {
        const onboardingData = onboardingSchemaStepTwo.parse(await readJson(c));
        const user = c.get('credentials').user;
        if (user.email !== onboardingData.email) {
            throw new ApiError(errors.E_EMAIL_MISMATCH);
        }
        if (user.emailVerifyCode !== onboardingData.verificationCode) {
            throw new ApiError(errors.E_VERIFICATION_CODE_INVALID);
        }
        await accountsTable.update({ UUID: user.UUID }, { status: 'active', emailVerifyCode: '' });
        return c.json({
            message: 'Successfully updated verification code',
        });
    }).post('/forgotPassword', async (c) => {
        const forgotPasswordData = fotgotPasswordSchemaStage1.parse(await readJson(c));
        const user = await accountsTable.getOne({ email: forgotPasswordData.email, unique: true });
        if (user == undefined) {
            throw new ApiError(errors.E_EMAIL_INVALID);
        }
        const forgotPasswordToken = Math.floor(1000 + Math.random() * 999999).toString();
        await getEmailManager().sendEmail(user.UUID, 'PASSWORD_RESET', { forgotPasswordToken: forgotPasswordToken });
        return c.json({
            message: 'Successfully sent reset token',
        });
    }).put('/forgotPassword', async (c) => {
        const forgotPasswordData = fotgotPasswordSchemaStage2.parse(await readJson(c));
        const user = await accountsTable.getOne({ email: forgotPasswordData.email, unique: true });
        if (user == undefined) {
            throw new ApiError(errors.E_EMAIL_INVALID);
        }

        const emails = await emailsTable.get({
            account_UUID: user.UUID,
            email_type: 'PASSWORD_RESET',
            unique: true,
        });

        emails.sort((a, b) => b.sent_at - a.sent_at);


        if (emails.length == 0 || emails[0].data == undefined || emails[0].data == null) {
            throw new ApiError(errors.E_RESET_TOKEN_NOT_FOUND);
        }
        const latestEmail = emails[0];
        if (latestEmail.sent_at < Date.now() - RESET_TOKEN_MAX_AGE_SECONDS * 1000) {
            throw new ApiError(errors.E_RESET_TOKEN_EXPIRED, { maxAgeSeconds: RESET_TOKEN_MAX_AGE_SECONDS });
        }

        const emailData = latestEmail.data as any as EmailDataType<'PASSWORD_RESET'>;

        if (emailData.forgotPasswordToken !== forgotPasswordData.token) {
            throw new ApiError(errors.E_RESET_TOKEN_INVALID);
        }

        return c.json({
            message: 'Valid reset token',
        });
    }).patch('/forgotPassword', async (c) => {
        const forgotPasswordData = fotgotPasswordSchemaStage3.parse(await readJson(c));
        const user = await accountsTable.getOne({ email: forgotPasswordData.email, unique: true });
        if (user == undefined) {
            throw new ApiError(errors.E_EMAIL_INVALID);
        }

        const emails = await emailsTable.get({
            account_UUID: user.UUID,
            email_type: 'PASSWORD_RESET',
            unique: true,
        });

        emails.sort((a, b) => b.sent_at - a.sent_at);

        if (emails.length == 0 || emails[0].data == undefined || emails[0].data == null) {
            throw new ApiError(errors.E_RESET_TOKEN_NOT_FOUND);
        }
        const latestEmail = emails[0];
        if (latestEmail.sent_at < Date.now() - RESET_TOKEN_MAX_AGE_SECONDS * 1000) {
            throw new ApiError(errors.E_RESET_TOKEN_EXPIRED, { maxAgeSeconds: RESET_TOKEN_MAX_AGE_SECONDS });
        }

        const emailData = latestEmail.data as any as EmailDataType<'PASSWORD_RESET'>;

        if (emailData.forgotPasswordToken !== forgotPasswordData.token) {
            throw new ApiError(errors.E_RESET_TOKEN_INVALID);
        }
        const newPassword = await bcrypt.hash(forgotPasswordData.newPassword, 8);
        await accountsTable.update({ UUID: user.UUID }, {
            password: newPassword,
        });

        emailData.forgotPasswordToken = '';
        await emailsTable.update({ UUID: latestEmail.UUID }, { data: emailData });

        return c.json({
            message: 'Successfully reset password',
        });
    });
