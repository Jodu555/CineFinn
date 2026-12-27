import { errors } from '@cinefinn/types/shared';
import { ApiError, readJson } from '../../apiErrors.js';
import { Hono } from "hono";
import { filenameParser } from "../../parser.js";
import { Role } from "@cinefinn/types";
import { authFullMiddleware } from "../../middleware/auth.js";
import z from "zod";

const filenameParserSchema = z.object({
    filepath: z.string(),
    filename: z.string(),
});

export const toolingRouter = new Hono()
    .post('/filenameParser', authFullMiddleware((user) => user.role >= Role.Admin), async (c) => {
        const body = filenameParserSchema.parse(await readJson(c));
        try {
            return c.json(filenameParser(body.filepath, body.filename));
        } catch {
            throw new ApiError(errors.E_FILENAME_INVALID);
        }
    });
