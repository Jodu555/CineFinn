import { Hono } from "hono";
import { proxyApi } from '../apiErrors.js';
import { getConfig } from "../config.js";
import { authFullMiddleware, authMiddleware } from "../middleware/auth.js";
import { Role } from "@cinefinn/types";

const router = new Hono()
    .all('/anidb/*', authMiddleware, async (c) => {
        const proxyURL = `${getConfig().proxyAPIs.anidbapi.url}${c.req.path || ''}`
        // console.log('Proxying to:', proxyURL);
        const res = await proxyApi(c,
            proxyURL,
            {
                method: c.req.method,
                headers: {
                    ...c.req.header(),
                    'X-Forwarded-Host': c.req.header('host'),
                    Authorization: undefined,
                    'auth-token': '',
                },
            }
        );
        res.headers.delete('Set-Cookie')
        return res
    })
    .all('/bullboard/*', authFullMiddleware(user => user.role >= Role.Mod), async (c) => {
        const param = c.req.url.split('?')[1];
        const proxyURL = `${getConfig().proxyAPIs.bullboardapi.url}/admin/queues/api${c.req.path.replace('bullboard/', '') || ''}?${param || ''}`
        // console.log('Proxying to:', proxyURL);
        const res = await proxyApi(c,
            proxyURL,
            {
                method: c.req.method,
                headers: {
                    ...c.req.header(),
                    'X-Forwarded-Host': c.req.header('host'),
                    'token': getConfig().proxyAPIs.bullboardapi.apiToken,
                },
            }
        );
        res.headers.delete('Set-Cookie')
        res.headers.delete('x-powered-by')
        return res
    })

export { router as proxyRouter };
