import { createHash } from 'node:crypto';

import type { Sha256Hash } from './Sha256Hash';

/** The SHA-256 digest of a UTF-8 string. */
export function sha256(value: string): Buffer {
    return createHash('sha256').update(value, 'utf8').digest();
}

/** The SHA-256 digest of a UTF-8 string. */
export function sha256Hex(value: string): Sha256Hash {
    return sha256(value).toString('hex');
}
