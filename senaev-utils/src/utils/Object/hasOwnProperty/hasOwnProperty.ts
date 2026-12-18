export function hasOwnProperty<O>(obj: O, key: string | number | symbol): key is keyof O {
    // eslint-disable-next-line no-restricted-properties -- the typed wrapper of the native helper
    return Object.prototype.hasOwnProperty.call(obj, key);
}
