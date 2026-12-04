import { PositiveInteger } from '../../types/Number/PositiveInteger';

/**
 * Runs the functions with at most `limit` of them at once, and returns their results in the order
 * of `functions`. When one rejects, no new function starts and the promise rejects with its error;
 * the functions already running are not awaited.
 */
export function parallelsLimitPromise<T>(functions: readonly (() => Promise<T>)[], limit: PositiveInteger): Promise<T[]> {
    const results = new Array<T>(functions.length);
    let nextIndex = 0;
    let failed = false;

    const work = async (): Promise<void> => {
        while (!failed && nextIndex < functions.length) {
            const index = nextIndex;

            nextIndex += 1;

            try {
                results[index] = await functions[index]!();
            } catch (error) {
                failed = true;
                throw error;
            }
        }
    };
    const workers = Array.from({ length: Math.min(limit, functions.length) }, work);

    return Promise.all(workers).then(() => results);
}
