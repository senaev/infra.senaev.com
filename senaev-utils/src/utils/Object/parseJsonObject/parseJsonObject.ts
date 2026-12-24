import { isObject } from '../../../types/Object/Object';

/** Returns `null` when the text is not JSON, or when its value is not an object, e.g. a list. */
export function parseJsonObject(text: string): Record<string, unknown> | null {
    try {
        const value: unknown = JSON.parse(text);

        if (isObject(value)) {
            return value;
        }

        return null;
    } catch {
        return null;
    }
}
