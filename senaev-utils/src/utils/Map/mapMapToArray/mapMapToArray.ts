export function mapMapToArray<K, V, R>(map: Map<K, V>, callback: (value: V, key: K) => R): R[] {
    const entries2 = map.entries();

    return Array.from(entries2, ([
        key,
        value,
    ]) => {
        return callback(value, key);
    });
}
