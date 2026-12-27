import { isApiErrorResponse, type ApiErrorResponse } from '@cinefinn/types/shared';

/** Both $fetch and useFetch put the parsed HTTP response body in error.data. */
export function getApiError(error: unknown): ApiErrorResponse | undefined {
    if (typeof error !== 'object' || error === null || !('data' in error)) return;
    return isApiErrorResponse(error.data) ? error.data : undefined;
}

export function apiErrorMessage(error: unknown, fallback = 'The request failed. Please try again.'): string {
    return getApiError(error)?.message || fallback;
}
