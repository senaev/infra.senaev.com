export function getObjectKeys<T extends Record<string, unknown>>(object: T): (keyof T)[] {
    // eslint-disable-next-line no-restricted-properties -- the typed wrapper of the native helper
    return Object.keys(object);
}
