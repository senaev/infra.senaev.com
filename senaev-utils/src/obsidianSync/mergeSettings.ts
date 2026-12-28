import { isObject } from '../types/Object/Object';
import { deepEqual } from '../utils/Object/deepEqual/deepEqual';
import { fromEntries } from '../utils/Object/fromEntries/fromEntries';
import { getObjectEntries } from '../utils/Object/getObjectEntries/getObjectEntries';
import { prettyStringify } from '../utils/prettyStringify';

export type MergedSettings = {
    text: string;
    /** Both sides changed these keys, and the server value won. */
    keysWithLostLocalValue: string[];
};

/** `undefined` when it is not JSON. */
function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

function hasItem(list: unknown[], item: unknown): boolean {
    return list.some((other) => deepEqual(other, item));
}

/** What either side added stays, and what one side removed goes. */
function mergeLists({
    base, local, server,
}: { base: unknown[]; local: unknown[]; server: unknown[] }): unknown[] {
    const serverItems = server.filter((item) => hasItem(local, item) || !hasItem(base, item));
    const localItems = local.filter((item) => !hasItem(server, item) && !hasItem(base, item));

    return [
        ...serverItems,
        ...localItems,
    ];
}

/**
 * Merges two versions of a settings file: an object by its top-level keys, a list by its items. When both
 * sides changed the same key, the server value wins. Returns `null` when the texts are not both an object
 * or both a list.
 */
export function mergeSettings({
    baseText, localText, serverText,
}: {
    /** The last synced version. `null` when there is none, i.e. both sides created the file. */
    baseText: string | null;
    localText: string;
    serverText: string;
}): MergedSettings | null {
    const base = baseText === null ? undefined : parseJson(baseText);
    const local = parseJson(localText);
    const server = parseJson(serverText);

    if (Array.isArray(local) && Array.isArray(server)) {
        const list = mergeLists({
            base: Array.isArray(base) ? base : [],
            local,
            server,
        });

        return {
            text: prettyStringify(list),
            keysWithLostLocalValue: [],
        };
    }

    if (!isObject(local) || !isObject(server)) {
        return null;
    }

    const baseEntries = new Map(getObjectEntries(isObject(base) ? base : {}));
    const localEntries = new Map(getObjectEntries(local));
    const mergedEntries = new Map(getObjectEntries(server));
    const keysWithLostLocalValue: string[] = [];
    const keys = new Set([
        ...mergedEntries.keys(),
        ...localEntries.keys(),
    ]);

    for (const key of keys) {
        // JSON has no `undefined`, so here it means that there is no such key.
        const baseValue = baseEntries.get(key);
        const localValue = localEntries.get(key);
        const serverValue = mergedEntries.get(key);

        if (deepEqual(localValue, serverValue) || deepEqual(localValue, baseValue)) {
            continue;
        }

        if (deepEqual(serverValue, baseValue) || serverValue === undefined) {
            if (localValue === undefined) {
                mergedEntries.delete(key);
            } else {
                mergedEntries.set(key, localValue);
            }
        } else if (localValue !== undefined) {
            keysWithLostLocalValue.push(key);
        }
    }

    const merged = fromEntries(mergedEntries);

    return {
        text: prettyStringify(merged),
        keysWithLostLocalValue,
    };
}
