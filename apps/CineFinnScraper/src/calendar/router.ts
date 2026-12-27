import { Hono } from "hono";
import { getAniworldCalendarFromFile, storeAniworldCalendar } from "./aniworldCalendar.js";
import { getStoCalendarFromFile, storeStoCalendar } from "./stoCalendar.js";

const router = new Hono()
    .get('/store/sto', async (c) => {
        console.time('Store STO Calendar');
        const calendars = await storeStoCalendar();
        console.timeEnd('Store STO Calendar');
        return c.json(calendars);
    })
    .get('/show/sto', async (c) => {
        const calendars = await getStoCalendarFromFile();
        return c.json(calendars);
    })
    .get('/store/aniworld', async (c) => {
        console.time('Store Aniworld Calendar');
        const calendars = await storeAniworldCalendar();
        console.timeEnd('Store Aniworld Calendar');
        return c.json(calendars);
    })
    .get('/show/aniworld', async (c) => {
        const calendars = await getAniworldCalendarFromFile();
        return c.json(calendars);
    });

export { router as calendarsRouter };