import { Hono, type MiddlewareHandler } from 'hono';
import { createMiddleware } from 'hono/factory';
import { accountsTable, authTokensTable, database, emailsTable, } from '../database.js';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { HTTPException } from 'hono/http-exception';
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

export function _authFullMiddleware<T extends boolean>(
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
                    throw new HTTPException(401, {
                        message: 'Missing auth-token in headers'
                    });
                }
                return;
            }

            const user = await getUser(token);

            if (user == undefined) {
                if (failIfNotAuthenticated) {
                    throw new HTTPException(401, {
                        message: 'Invalid auth-token'
                    });
                }
                return;
            }

            span.setAttribute('user', JSON.stringify(user));

            touchActivityDetails(user);

            if (!cb(user)) {
                throw new HTTPException(403, {
                    message: 'Insufficent Permission'
                });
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

// export const authFullMiddleware = (cb: (user: Account) => boolean) => createMiddleware<AuthedVars>(async (c, next) => {
//     await withSpan('authFullMiddleware', async (span) => {
//         const token = c.req.header('auth-token') || c.req.query('auth-token');
//         if (token == undefined) {
//             throw new HTTPException(401, {
//                 message: 'Missing auth-token in headers'
//             });
//         }

//         const user = await getUser(token);

//         if (user == undefined) {
//             throw new HTTPException(401, {
//                 message: 'Invalid auth-token'
//             });
//         }
//         span.setAttribute('user', JSON.stringify(user))

//         touchActivityDetails(user);
//         // await accountsTable.update({ UUID: user.UUID }, {
//         //     activityDetails: {
//         //         lastHandshake: new Date().toLocaleString('de'),
//         //         lastLogin: user.activityDetails.lastLogin || new Date().toLocaleString('de'),
//         //     }
//         // });

//         if (!cb(user)) {
//             throw new HTTPException(403, {
//                 message: 'Insufficent Permission'
//             });
//         }

//         c.set('credentials', {
//             token,
//             user,
//             socketID: c.req.header('socketID'),
//         });
//     })
//     await next();
// });

// export const potentialAuthFullMiddleware = (cb: (user: Account) => boolean) => createMiddleware<PotentialAuthedVars>(async (c, next) => {
//     await withSpan('potentialAuthFullMiddleware', async (span) => {
//         const token = c.req.header('auth-token') || c.req.query('auth-token');
//         if (token == undefined) {
//             return;
//         }

//         const user = await getUser(token);

//         if (user == undefined) {
//             return;
//         }
//         span.setAttribute('user', JSON.stringify(user))

//         touchActivityDetails(user);
//         // await accountsTable.update({ UUID: user.UUID }, {
//         //     activityDetails: {
//         //         lastHandshake: new Date().toLocaleString('de'),
//         //         lastLogin: user.activityDetails.lastLogin || new Date().toLocaleString('de'),
//         //     }
//         // });

//         if (!cb(user)) {
//             return;
//         }

//         c.set('credentials', {
//             token,
//             user,
//             socketID: c.req.header('socketID'),
//         });
//     })
//     await next();
// });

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
        const jsonBody = await c.req.json();
        const registerData = loginSchema.parse(jsonBody);
        const user = registerData;
        const result = await accountsTable.getOne({ username: user.username, unique: true });
        if (result == undefined) {
            const value = user.username ? 'username' : 'email';
            throw new HTTPException(401, {
                message: `Invalid ${value}!`
            });
        }
        if (await bcrypt.compare(user.password, result.password!) == false) {
            throw new HTTPException(401, {
                message: 'Invalid password!'
            });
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
            throw new HTTPException(401, {
                message: 'Registration is currently disabled, please contact the administrator to get access.',
            });
        }

        const jsonBody = await c.req.json();
        const registerData = registerLoginSchema.parse(jsonBody);

        const user = registerData;

        const registerToken = user.token;
        delete user.token;

        if (registerToken != getConfig().registration.token) {
            throw new HTTPException(401, {
                message: 'Invalid Registration Token!'
            });
        }
        const search = { ...user }; //Spreading to disable the reference

        const result = await accountsTable.getOne({ username: search.username, unique: true });
        console.log(search, result);

        if (result !== undefined) {
            throw new HTTPException(400, {
                message: 'The email or the username is already taken!'
            });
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
        const jsonBody = await c.req.json();
        const onboardingData = onboardingSchemaStepOne.parse(jsonBody);
        const user = c.get('credentials').user;
        user.email = onboardingData.email;
        const emailVerifyCode = Math.floor(1000 + Math.random() * 99000).toString();
        await accountsTable.update({ UUID: user.UUID }, { email: onboardingData.email, emailVerifyCode });
        await getEmailManager().sendEmail(user.UUID, 'VERIFICATION', { verificationToken: emailVerifyCode });
        return c.json({
            message: 'Successfully updated email',
        });
    }).post('/onboarding/stepTwo', authMiddleware, async (c) => {
        const jsonBody = await c.req.json();
        const onboardingData = onboardingSchemaStepTwo.parse(jsonBody);
        const user = c.get('credentials').user;
        if (user.email !== onboardingData.email) {
            throw new HTTPException(400, {
                message: 'Email does not match!',
            });
        }
        if (user.emailVerifyCode !== onboardingData.verificationCode) {
            throw new HTTPException(400, {
                message: 'Invalid verification code!',
            });
        }
        await accountsTable.update({ UUID: user.UUID }, { status: 'active', emailVerifyCode: '' });
        return c.json({
            message: 'Successfully updated verification code',
        });
    }).post('/forgotPassword', async (c) => {
        const jsonBody = await c.req.json();
        const forgotPasswordData = fotgotPasswordSchemaStage1.parse(jsonBody);
        const user = await accountsTable.getOne({ email: forgotPasswordData.email, unique: true });
        if (user == undefined) {
            throw new HTTPException(400, {
                message: 'Invalid email!',
            });
        }
        const forgotPasswordToken = Math.floor(1000 + Math.random() * 999999).toString();
        await getEmailManager().sendEmail(user.UUID, 'PASSWORD_RESET', { forgotPasswordToken: forgotPasswordToken });
        return c.json({
            message: 'Successfully sent reset token',
        });
    }).put('/forgotPassword', async (c) => {
        const jsonBody = await c.req.json();
        const forgotPasswordData = fotgotPasswordSchemaStage2.parse(jsonBody);
        const user = await accountsTable.getOne({ email: forgotPasswordData.email, unique: true });
        if (user == undefined) {
            throw new HTTPException(400, {
                message: 'Invalid email!',
            });
        }

        const emails = await emailsTable.get({
            account_UUID: user.UUID,
            email_type: 'PASSWORD_RESET',
            unique: true,
        });

        emails.sort((a, b) => b.sent_at - a.sent_at);


        if (emails.length == 0 || emails[0].data == undefined || emails[0].data == null) {
            throw new HTTPException(400, {
                message: 'No reset token found, please request a new one!',
            });
        }
        const latestEmail = emails[0];
        //Check if the email is older than 1 day
        if (latestEmail.sent_at < Date.now() - 1000 * 60 * 60 * 24 * 1) {
            throw new HTTPException(400, {
                message: 'Reset Token is older than 1 day, please request a new one!',
            });
        }

        const emailData = latestEmail.data as any as EmailDataType<'PASSWORD_RESET'>;

        if (emailData.forgotPasswordToken !== forgotPasswordData.token) {
            throw new HTTPException(400, {
                message: 'Invalid reset token!',
            });
        }

        return c.json({
            message: 'Valid reset token',
        });
    }).patch('/forgotPassword', async (c) => {
        const jsonBody = await c.req.json();
        const forgotPasswordData = fotgotPasswordSchemaStage3.parse(jsonBody);
        const user = await accountsTable.getOne({ email: forgotPasswordData.email, unique: true });
        if (user == undefined) {
            throw new HTTPException(400, {
                message: 'Invalid email!',
            });
        }

        const emails = await emailsTable.get({
            account_UUID: user.UUID,
            email_type: 'PASSWORD_RESET',
            unique: true,
        });

        emails.sort((a, b) => b.sent_at - a.sent_at);

        if (emails.length == 0 || emails[0].data == undefined || emails[0].data == null) {
            throw new HTTPException(400, {
                message: 'No reset token found, please request a new one!',
            });
        }
        const latestEmail = emails[0];
        //Check if the email is older than 1 day
        if (latestEmail.sent_at < Date.now() - 1000 * 60 * 60 * 24 * 1) {
            throw new HTTPException(400, {
                message: 'Reset Token is older than 1 day, please request a new one!',
            });
        }

        const emailData = latestEmail.data as any as EmailDataType<'PASSWORD_RESET'>;

        if (emailData.forgotPasswordToken !== forgotPasswordData.token) {
            throw new HTTPException(400, {
                message: 'Invalid reset token!',
            });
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