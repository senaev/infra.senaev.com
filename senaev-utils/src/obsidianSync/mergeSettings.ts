import { isObject } from '../types/Object/Object';

function parseObject(text: string): Record<string, unknown> | null {
    try {
        const value: unknown = JSON.parse(text);

        return isObject(value) ? value : null;
    } catch {
        return null;
    }
}

/**
 * Merges two versions of a settings file by its top-level keys; the server value wins. The result is
 * the server text when one of them is not a JSON object, e.g. the list in `community-plugins.json`.
 */
export function mergeSettings(localText: string, serverText: string): string {
    const local = parseObject(localText);
    const server = parseObject(serverText);

    if (local === null || server === null) {
        return serverText;
    }

    const merged = {
        ...local,
        ...server,
    };

    return JSON.stringify(merged, null, 2);
}
