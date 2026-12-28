/** SHA-256 in hex. It uses Web Crypto, because Obsidian on Android has no `node:crypto`. */
export async function hashFileContent(content: Uint8Array): Promise<string> {
    const copy = new Uint8Array(content);
    const digest = await crypto.subtle.digest('SHA-256', copy);

    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
