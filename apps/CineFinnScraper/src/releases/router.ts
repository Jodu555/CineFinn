import { Hono } from "hono";
import { getStoReleaseFromFile, storeStoRelease } from "./stoReleases.js";
import { getAniworldReleaseFromFile, storeAniworldRelease } from "./aniworldReleases.js";

const router = new Hono()
    .get('/store/sto', async (c) => {
        console.time('Store STO Releases');
        const releases = await storeStoRelease();
        console.timeEnd('Store STO Releases');
        return c.json(releases);
    })
    .get('/show/sto', async (c) => {
        const releases = await getStoReleaseFromFile();
        return c.json(releases);
    })
    .get('/store/aniworld', async (c) => {
        console.time('Store Aniworld Releases');
        const releases = await storeAniworldRelease();
        console.timeEnd('Store Aniworld Releases');
        return c.json(releases);
    })
    .get('/show/aniworld', async (c) => {
        const releases = await getAniworldReleaseFromFile();
        return c.json(releases);
    });

export { router as releasesRouter };