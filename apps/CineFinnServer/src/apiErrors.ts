import { errorDefinitions, errors, type ApiErrorCode, type ApiErrorDetails } from '@cinefinn/types/shared';
import type { Context, ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { proxy } from 'hono/proxy';
import type { ClientErrorStatusCode, ServerErrorStatusCode } from 'hono/utils/http-status';
import { ZodError } from 'zod';

export class ApiError<Code extends ApiErrorCode = ApiErrorCode> extends Error {
    constructor(readonly code: Code, readonly details?: ApiErrorDetails<NoInfer<Code>>) {
        super(errorDefinitions[code].message);
    }
}

export function errorResponse<Code extends ApiErrorCode>(
    c: Context,
    code: Code,
    details?: ApiErrorDetails<NoInfer<Code>>,
    status: ClientErrorStatusCode | ServerErrorStatusCode = errorDefinitions[code].httpStatus,
) {
    return c.json({ status: 'error', message: errorDefinitions[code].message, code, details } as const, status);
}

function isErrorStatus(status: number): status is ClientErrorStatusCode | ServerErrorStatusCode {
    return status >= 400 && status < 600;
}

/** Pass through successful streams, but never forward an upstream error body. */
export async function proxyApi(c: Context, ...args: Parameters<typeof proxy>) {
    const response = await proxy(...args).catch(() => {
        throw new ApiError(errors.E_PROXY_REQUEST_FAILED);
    });
    if (!isErrorStatus(response.status)) return response;

    await response.body?.cancel();
    for (const header of ['Content-Range', 'Retry-After', 'WWW-Authenticate']) {
        const value = response.headers.get(header);
        if (value) c.header(header, value);
    }
    if (response.status === 416) return errorResponse(c, errors.E_RANGE_NOT_SATISFIABLE);
    return errorResponse(c, errors.E_PROXY_REQUEST_FAILED, undefined, response.status);
}

/** Only JSON decoding failures from the request are client errors. */
export async function readJson(c: Context): Promise<unknown> {
    try {
        return await c.req.json();
    } catch (error) {
        if (error instanceof SyntaxError) throw new ApiError(errors.E_INVALID_JSON);
        throw error;
    }
}

export const handleApiError: ErrorHandler = (error, c) => {
    if (error instanceof ApiError) return errorResponse(c, error.code, error.details);
    if (error instanceof ZodError) {
        // Keep field paths (including array indices) without forwarding input values.
        const issues = error.issues.map(({ path, code, message }) => ({
            path: path.map(part => typeof part === 'number' ? part : String(part)),
            code,
            message,
        }));
        return errorResponse(c, errors.E_VALIDATION_FAILED, { issues });
    }
    if (error instanceof HTTPException && isErrorStatus(error.status)) {
        const challenge = error.res?.headers.get('WWW-Authenticate');
        if (challenge) c.header('WWW-Authenticate', challenge);
        if (error.status === 401) return errorResponse(c, errors.E_UNAUTHORIZED);
        if (error.status === 403) return errorResponse(c, errors.E_FORBIDDEN);
        if (error.status === 404) return errorResponse(c, errors.E_ROUTE_NOT_FOUND);
        if (error.status < 500) return errorResponse(c, errors.E_REQUEST_FAILED, undefined, error.status);
        console.error(error);
        return errorResponse(c, errors.E_INTERNAL_SERVER_ERROR, undefined, error.status);
    }
    console.error(error);
    return errorResponse(c, errors.E_INTERNAL_SERVER_ERROR);
};
