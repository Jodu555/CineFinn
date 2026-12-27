import { errors } from '@cinefinn/types/shared';
import { ApiError, readJson } from '../../apiErrors.js';
import { Role } from "@cinefinn/types";
import { Hono } from "hono";
import { ignoranceTable, seriesTable } from "../../database.js";
import { authFullMiddleware } from "../../middleware/auth.js";
import z from "zod";

const createIgnoranceItemSchema = z.object({
    serie_UUID: z.string(),
    lang: z.enum(['GerDub', 'GerSub', 'EngDub', 'EngSub', 'JapDub', 'EngSubK', 'GerSubK', 'GerSubC', 'EngSubC']).optional(),
});

export const ignoranceItemsRouter = new Hono()
    .get('/', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const ignoranceItems = await ignoranceTable.get();
        return c.json(ignoranceItems);
    })
    .post('/', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const data = createIgnoranceItemSchema.parse(await readJson(c));

        const series = await seriesTable.getOne({
            UUID: data.serie_UUID,
            unique: true,
        });
        if (series == undefined) {
            throw new ApiError(errors.E_SERIES_NOT_FOUND, { seriesUUID: data.serie_UUID });
        }

        const ignoranceItem = await ignoranceTable.create({
            serie_UUID: data.serie_UUID,
            lang: data.lang,
        });
        return c.json(ignoranceItem);
    })
    .delete('/:SerieUUID', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const serie_UUID = c.req.param('SerieUUID');
        const ignoranceItem = await ignoranceTable.getOne({
            serie_UUID,
            unique: true,
        });
        if (ignoranceItem == undefined) {
            throw new ApiError(errors.E_IGNORANCE_ITEM_NOT_FOUND, { seriesUUID: serie_UUID });
        }
        await ignoranceTable.delete({
            serie_UUID,
        });
        return c.json({
            status: 'success',
        });
    })
