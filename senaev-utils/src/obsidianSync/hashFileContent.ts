import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';

/** It uses Web Crypto, because Obsidian on Android has no `node:crypto`. */
export async function hashFileContent(content: Uint8Array): Promise<Sha256Hash> {
    const copy = new Uint8Array(content);
    const digest = await crypto.subtle.digest('SHA-256', copy);

    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
