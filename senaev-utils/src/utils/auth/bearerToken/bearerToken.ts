import { timingSafeEqual } from 'node:crypto';

import { isString } from '../../String/isString';
import { sha256 } from '../../crypto/sha256/sha256';

const BEARER_HEADER = /^Bearer (\S+)$/i;

/** The `Authorization` header value that carries `token`. */
export function createBearerAuthorizationHeader(token: string): string {
    return `Bearer ${token}`;
}

/** The token of a `Bearer <token>` header, or `undefined` for anything else. */
export function parseBearerToken(header: unknown): string | undefined {
    if (isString(header)) {
        return BEARER_HEADER.exec(header)?.[1];
    }

    return undefined;
}

/**
 * Checks an `Authorization` header against the expected bearer token in constant time.
 *
 * Both sides are hashed first, because `timingSafeEqual` requires buffers of equal length,
 * and comparing lengths directly would leak the token length.
 */
export function isValidBearerAuthorizationHeader(header: unknown, expectedToken: string): boolean {
    const token = parseBearerToken(header);

    if (token === undefined || expectedToken === '') {
        return false;
    }

    const sha256Result = sha256(token);

    const sha256Result2 = sha256(expectedToken);

    return timingSafeEqual(sha256Result, sha256Result2);
}
