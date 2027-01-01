import type { JsonObject } from '../../../types/Object/JsonObject';
import { isObject } from '../../../types/Object/Object';
import { parseJson } from '../../parseJson/parseJson';

/** Returns `null` when the text is not JSON, or when its value is not an object, e.g. a list. */
export function parseJsonObject(text: string): JsonObject | null {
    const value = parseJson(text);

    if (isObject(value)) {
        return value;
    }

    return null;
}
