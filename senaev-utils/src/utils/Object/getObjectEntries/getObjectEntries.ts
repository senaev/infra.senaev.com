export function getObjectEntries<Key extends string, Value>(object: Record<Key, Value>): [Key, Value][] {
    // eslint-disable-next-line no-restricted-properties -- the typed wrapper of the native helper
    return Object.entries(object) as [Key, Value][];
}
