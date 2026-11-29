export function getUniqueValues<T>(array: ReadonlyArray<T>): T[] {
    return array.filter((value, index, arr) => {
        return arr.indexOf(value) === index;
    });
}
