import { Hono } from "hono";
import { getAniworldCalendarFromFile, storeAniworldCalendar } from "./aniworldCalendar.js";
import { getSTOCalendarFromFile, storeSTOCalendar } from "./stoCalendar.js";

const router = new Hono()
    .get('/store/sto', async (c) => {
        console.time('Store STO Releases');
        const calendars = await storeSTOCalendar();
        console.timeEnd('Store STO Releases');
        return c.json(calendars);
        return c.json({});
    })
    .get('/show/sto', async (c) => {
        const calendars = await getSTOCalendarFromFile();
        return c.json(calendars);
        return c.json({});
    })
    .get('/store/aniworld', async (c) => {
        console.time('Store Aniworld Releases');
        const calendars = await storeAniworldCalendar();
        console.timeEnd('Store Aniworld Releases');
        return c.json(calendars);
    })
    .get('/show/aniworld', async (c) => {
        const calendars = await getAniworldCalendarFromFile();
        return c.json(calendars);
    });

export { router as calendarsRouter };