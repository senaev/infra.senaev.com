export function mapMapValues<K, V, R>(map: Map<K, V>, callback: (value: V, key: K) => R): Map<K, R> {
    const result = new Map<K, R>();

    map.forEach((value, key) => {
        const callbackResult = callback(value, key);

        result.set(key, callbackResult);
    });

    return result;
}
