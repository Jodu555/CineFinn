import { errors } from '@cinefinn/types/shared';
import { ApiError, readJson } from '../../apiErrors.js';
import { Hono } from "hono";
import { authFullMiddleware } from "../../middleware/auth.js";
import { getConfig, updateConfig } from "../../config.js";
import { Role } from "@cinefinn/types";
import z from "zod";

function redactConfig(config: ReturnType<typeof getConfig>): ReturnType<typeof getConfig> {
    const redactedConfig = JSON.parse(JSON.stringify(config));
    redactedConfig.smtp.auth.pass = 'REDACTED';
    redactedConfig.database.password = 'REDACTED';
    return redactedConfig;
}

export const configRouter = new Hono()
    .get('/', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const config = getConfig();
        const redactedConfig = redactConfig(config);
        return c.json(redactedConfig);
    })
    .post('/', authFullMiddleware((user) => user.role >= Role.Admin), async (c) => {
        const configChangeBody = z.object({
            key: z.string(),
            value: z.any(),
        });
        const configChange = configChangeBody.parse(await readJson(c));

        //key with dot notation to the actual walking

        const config = getConfig();


        const blockedKeys = ['version', 'system.PORT', 'system.PUBLIC_API_ENDPOINT', 'system.PUBLIC_API_AUTH_TOKEN', 'smtp.auth.host', 'smtp.auth.pass', 'database.password'];

        if (blockedKeys.includes(configChange.key)) {
            throw new ApiError(errors.E_CONFIG_KEY_BLOCKED, { key: configChange.key });
        }

        let tempObject = config as any;
        const parts = configChange.key.split('.');
        let i = 0;
        for (const part of parts) {
            if (tempObject[part] == undefined) {
                throw new ApiError(errors.E_CONFIG_KEY_INVALID, { key: configChange.key });
            }
            if (i == parts.length - 1) {
                tempObject[part] = configChange.value;
            }
            tempObject = tempObject[part];
            i++;
        }
        updateConfig(config);
        return c.json(redactConfig(config));
    })
