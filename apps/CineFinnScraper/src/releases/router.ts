import { Hono } from "hono";
import { getStoReleaseFromFile, storeStoRelease } from "./stoReleases.js";
import { getAniworldReleaseFromFile, storeAniworldRelease } from "./aniworldReleases.js";

const router = new Hono()
    .get('/store/sto', async (c) => {
        console.time('Store STO Calendar');
        const calendar = await storeStoRelease();
        console.timeEnd('Store STO Calendar');
        return c.json(calendar);
    })
    .get('/show/sto', async (c) => {
        const calendar = await getStoReleaseFromFile();
        return c.json(calendar);
    })
    .get('/store/aniworld', async (c) => {
        console.time('Store Aniworld Calendar');
        const calendar = await storeAniworldRelease();
        console.timeEnd('Store Aniworld Calendar');
        return c.json(calendar);
    })
    .get('/show/aniworld', async (c) => {
        const calendar = await getAniworldReleaseFromFile();
        return c.json(calendar);
    });

export { router as calendarRouter };