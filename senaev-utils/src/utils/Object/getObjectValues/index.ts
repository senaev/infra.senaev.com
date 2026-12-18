export function getObjectValues<T extends Record<string, unknown>>(object: T): T[keyof T][] {
    // eslint-disable-next-line no-restricted-properties -- the typed wrapper of the native helper
    return Object.values(object) as T[keyof T][];
}
