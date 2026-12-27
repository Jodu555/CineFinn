function defineError<const T extends number>(httpStatus: T, message: string) {
    return { httpStatus, message };
}

/** Stable translation keys and safe, user-facing defaults for the HTTP API. */
export const errorDefinitions = {
    E_INTERNAL_SERVER_ERROR: defineError(500, 'Internal server error.'),
    E_ROUTE_NOT_FOUND: defineError(404, 'Endpoint not found.'),
    E_REQUEST_FAILED: defineError(400, 'The request failed.'),
    E_INVALID_JSON: defineError(400, 'Invalid JSON body.'),
    E_VALIDATION_FAILED: defineError(400, 'Invalid request data.'),
    E_UNAUTHORIZED: defineError(401, 'Authentication required.'),
    E_AUTH_TOKEN_MISSING: defineError(401, 'Missing auth token.'),
    E_AUTH_TOKEN_INVALID: defineError(401, 'Invalid auth token.'),
    E_FORBIDDEN: defineError(403, 'Insufficient permissions.'),
    E_INVALID_CREDENTIALS: defineError(401, 'Invalid username or password.'),
    E_REGISTRATION_DISABLED: defineError(403, 'Registration is disabled. Please contact the administrator.'),
    E_REGISTRATION_TOKEN_INVALID: defineError(401, 'Invalid registration token.'),
    E_USERNAME_TAKEN: defineError(409, 'This username is already taken.'),
    E_EMAIL_MISMATCH: defineError(400, 'Email does not match.'),
    E_VERIFICATION_CODE_INVALID: defineError(400, 'Invalid verification code.'),
    E_EMAIL_INVALID: defineError(400, 'Invalid email address.'),
    E_RESET_TOKEN_NOT_FOUND: defineError(400, 'No reset token found. Please request a new one.'),
    E_RESET_TOKEN_EXPIRED: defineError(400, 'Reset token expired. Please request a new one.'),
    E_RESET_TOKEN_INVALID: defineError(400, 'Invalid reset token.'),

    E_PLAYLIST_NOT_FOUND: defineError(404, 'Playlist not found.'),
    E_PLAYLIST_ITEM_NOT_FOUND: defineError(404, 'Item not found in playlist.'),
    E_FRANCHISE_NOT_FOUND: defineError(404, 'Franchise not found.'),
    E_FRANCHISE_ALREADY_EXISTS: defineError(409, 'A franchise with this ID already exists.'),
    E_SERIES_NOT_FOUND: defineError(404, 'Series not found.'),
    E_SERIES_IGNORED: defineError(400, 'This series is on the ignore list.'),
    E_SEASON_NOT_FOUND: defineError(404, 'Season not found.'),
    E_NO_EPISODES_FOUND: defineError(404, 'No episodes found for this season.'),
    E_MOVIE_NOT_FOUND: defineError(404, 'Movie not found.'),
    E_WATCH_TIME_INVALID: defineError(400, 'Watch time must be between 0 and 1000000 seconds.'),
    E_WATCHABLE_NOT_FOUND: defineError(404, 'Watchable not found.'),
    E_WATCHABLE_ENTITY_NOT_FOUND: defineError(404, 'Watchable entity not found.'),
    E_WATCHABLE_SERIES_MISMATCH: defineError(400, 'Watchable does not belong to the specified series.'),
    E_WATCHABLE_ENTITY_MISMATCH: defineError(400, 'Watchable entity does not belong to the specified watchable.'),
    E_WATCHABLE_TYPE_MISMATCH: defineError(400, 'Watchable type does not match the requested type.'),

    E_UPLOAD_KEY_MISSING: defineError(400, 'Missing upload key.'),
    E_UPLOAD_KEY_INVALID: defineError(400, 'Invalid upload key.'),
    E_UPLOAD_FILES_MISSING: defineError(400, 'No files received.'),
    E_IMAGE_URL_MISSING: defineError(400, 'Missing image URL.'),
    E_IMAGE_FETCH_FAILED: defineError(502, 'Could not fetch the image.'),
    E_IMAGE_TRANSFORM_FAILED: defineError(422, 'Could not transform the image.'),
    E_VIDEO_FILE_NOT_FOUND: defineError(404, 'Video file not found.'),
    E_RANGE_NOT_SATISFIABLE: defineError(416, 'The requested byte range is not available.'),
    E_SUBSYSTEM_NOT_CONNECTED: defineError(503, 'The subsystem is not connected.'),
    E_SUBSYSTEM_REQUEST_FAILED: defineError(502, 'The subsystem request failed.'),
    E_SCRAPER_NOT_CONNECTED: defineError(503, 'The scraper is not connected.'),
    E_SCRAPER_REQUEST_FAILED: defineError(502, 'The scraper request failed.'),
    E_PROXY_REQUEST_FAILED: defineError(502, 'The upstream request failed.'),

    E_JOB_NOT_FOUND: defineError(404, 'Job not found.'),
    E_JOB_ALREADY_RUNNING: defineError(409, 'This job is already running.'),
    E_JOB_FAILED: defineError(500, 'The job failed.'),
    E_CACHE_NOT_FOUND: defineError(404, 'Cache not found.'),
    E_CACHE_ITEM_NOT_FOUND: defineError(404, 'Cache item not found.'),
    E_CONFIG_KEY_BLOCKED: defineError(400, 'This configuration key cannot be changed.'),
    E_CONFIG_KEY_INVALID: defineError(400, 'Invalid configuration key.'),
    E_IGNORANCE_ITEM_NOT_FOUND: defineError(404, 'Ignore list item not found.'),
    E_FILENAME_INVALID: defineError(400, 'Could not parse the filename.'),
} satisfies Record<`E_${string}`, { httpStatus: number; message: string }>;

export type ApiErrorCode = keyof typeof errorDefinitions;

/** Each property is its own string literal, e.g. errors.E_PLAYLIST_NOT_FOUND. */
export const errors = Object.freeze(
    Object.fromEntries(Object.keys(errorDefinitions).map(code => [code, code]))
) as { readonly [Code in ApiErrorCode]: Code };

export interface ApiValidationIssue {
    path: (string | number)[];
    code: string;
    message: string;
}

const isString = (value: unknown) => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isWatchableType = (value: unknown) => value === 'episode' || value === 'movie';

function isValidationIssues(value: unknown): value is ApiValidationIssue[] {
    return Array.isArray(value) && value.every(issue =>
        issue !== null && typeof issue === 'object' && isString(issue.code) && isString(issue.message)
        && Array.isArray(issue.path) && issue.path.every((part: unknown) => isString(part) || isNumber(part))
    );
}

/** Public context only. Each field validator also defines the type seen by clients. */
const detailFields = {
    E_VALIDATION_FAILED: { issues: isValidationIssues },
    E_RESET_TOKEN_EXPIRED: { maxAgeSeconds: isNumber },
    E_PLAYLIST_NOT_FOUND: { playlistUUID: isString },
    E_PLAYLIST_ITEM_NOT_FOUND: { playlistUUID: isString, itemUUID: isString },
    E_FRANCHISE_NOT_FOUND: { franchiseId: isString },
    E_FRANCHISE_ALREADY_EXISTS: { franchiseId: isString },
    E_SERIES_NOT_FOUND: { seriesUUID: isString },
    E_SERIES_IGNORED: { seriesUUID: isString, lang: (value: unknown) => value === null || isString(value) },
    E_SEASON_NOT_FOUND: { seriesUUID: isString, seasonUUID: isString },
    E_NO_EPISODES_FOUND: { seasonUUID: isString },
    E_MOVIE_NOT_FOUND: { movieUUID: isString },
    E_WATCH_TIME_INVALID: { minSeconds: isNumber, maxSeconds: isNumber },
    E_WATCHABLE_NOT_FOUND: { watchableUUID: isString },
    E_WATCHABLE_ENTITY_NOT_FOUND: { watchableEntityUUID: isString },
    E_WATCHABLE_SERIES_MISMATCH: { watchableUUID: isString, seriesUUID: isString },
    E_WATCHABLE_ENTITY_MISMATCH: { watchableEntityUUID: isString, watchableUUID: isString },
    E_WATCHABLE_TYPE_MISMATCH: { watchableUUID: isString, expected: isWatchableType, actual: isWatchableType },
    E_IMAGE_FETCH_FAILED: { seriesUUID: isString },
    E_IMAGE_TRANSFORM_FAILED: { parameter: isString, expected: isString },
    E_VIDEO_FILE_NOT_FOUND: { watchableEntityUUID: isString },
    E_SUBSYSTEM_NOT_CONNECTED: { watchableEntityUUID: isString },
    E_SUBSYSTEM_REQUEST_FAILED: { watchableEntityUUID: isString },
    E_SCRAPER_NOT_CONNECTED: { seriesUUID: isString },
    E_SCRAPER_REQUEST_FAILED: { seriesUUID: isString },
    E_JOB_NOT_FOUND: { jobUUID: isString },
    E_JOB_ALREADY_RUNNING: { jobType: isString },
    E_JOB_FAILED: { jobType: isString },
    E_CACHE_NOT_FOUND: { cacheName: isString },
    E_CACHE_ITEM_NOT_FOUND: { cacheName: isString },
    E_CONFIG_KEY_BLOCKED: { key: isString },
    E_CONFIG_KEY_INVALID: { key: isString },
    E_IGNORANCE_ITEM_NOT_FOUND: { seriesUUID: isString },
} satisfies Partial<Record<ApiErrorCode, Record<string, (value: unknown) => boolean>>>;

type DetailFields = typeof detailFields;
type FieldValue<T> = T extends (value: unknown) => value is infer V ? V : never;

export type ApiErrorDetails<Code extends ApiErrorCode> = Code extends keyof DetailFields
    ? { [Field in keyof DetailFields[Code]]: FieldValue<DetailFields[Code][Field]> }
    : never;

export type ApiErrorResponse<Code extends ApiErrorCode = ApiErrorCode> = {
    [C in Code]: {
        status: 'error';
        message: string;
        code: C;
        details?: ApiErrorDetails<C>;
    }
}[Code];

function hasValidDetails(code: string, details: unknown) {
    if (!Object.hasOwn(detailFields, code) || typeof details !== 'object' || details === null || Array.isArray(details)) return false;
    const fields = detailFields[code as keyof DetailFields];
    return Object.entries(fields).every(([key, validate]) =>
        Object.hasOwn(details, key) && validate((details as Record<string, unknown>)[key])
    );
}

export function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
    return typeof value === 'object' && value !== null
        && 'status' in value && value.status === 'error'
        && 'message' in value && typeof value.message === 'string'
        && 'code' in value && typeof value.code === 'string' && Object.hasOwn(errors, value.code)
        && (!('details' in value) || value.details === undefined || hasValidDetails(value.code, value.details));
}
