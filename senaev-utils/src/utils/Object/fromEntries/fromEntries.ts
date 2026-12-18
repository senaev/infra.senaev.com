export function fromEntries<Key extends string, Value>(entries: Iterable<readonly [Key, Value]>): Record<Key, Value> {
    const object = {} as Record<Key, Value>;

    for (const [
        key,
        value,
    ] of entries) {
        object[key] = value;
    }

    return object;
}
