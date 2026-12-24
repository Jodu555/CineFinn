import { Hono } from "hono";
import { getAniworldCalendarFromFile, storeAniworldCalendar } from "./aniworldCalendar.js";

const router = new Hono()
    .get('/store/sto', async (c) => {
        console.time('Store STO Releases');
        // const releases = await storeStoRelease();
        console.timeEnd('Store STO Releases');
        // return c.json(releases);
        return c.json({});
    })
    .get('/show/sto', async (c) => {
        // const releases = await getStoReleaseFromFile();
        // return c.json(releases);
        return c.json({});
    })
    .get('/store/aniworld', async (c) => {
        console.time('Store Aniworld Releases');
        const releases = await storeAniworldCalendar();
        console.timeEnd('Store Aniworld Releases');
        return c.json(releases);
    })
    .get('/show/aniworld', async (c) => {
        const releases = await getAniworldCalendarFromFile();
        return c.json(releases);
    });

export { router as calendarsRouter };