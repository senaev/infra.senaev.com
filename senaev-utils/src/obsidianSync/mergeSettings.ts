import { parseJsonObject } from '../utils/Object/parseJsonObject/parseJsonObject';
import { prettyStringify } from '../utils/prettyStringify';

/**
 * Merges two versions of a settings file by its top-level keys; the server value wins. The result is
 * the server text when one of them is not a JSON object, e.g. the list in `community-plugins.json`.
 */
export function mergeSettings(localText: string, serverText: string): string {
    const local = parseJsonObject(localText);
    const server = parseJsonObject(serverText);

    if (local === null || server === null) {
        return serverText;
    }

    const merged = {
        ...local,
        ...server,
    };

    return prettyStringify(merged);
}
