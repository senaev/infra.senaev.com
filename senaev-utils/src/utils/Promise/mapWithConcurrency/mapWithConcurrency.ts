/**
 * Calls `callback` for every item, with at most `concurrency` calls running at once, and returns
 * the results in the order of `items`. When a call rejects, no new calls start and the promise
 * rejects with that error; the calls already running are not awaited.
 */
export function mapWithConcurrency<Item, Result>(
    items: readonly Item[],
    concurrency: number,
    callback: (item: Item, index: number) => Promise<Result>
): Promise<Result[]> {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
        throw new Error(`mapWithConcurrency: concurrency must be a positive integer, got ${concurrency}`);
    }

    const results = new Array<Result>(items.length);
    let nextIndex = 0;
    let failed = false;

    const work = async (): Promise<void> => {
        while (!failed && nextIndex < items.length) {
            const index = nextIndex;

            nextIndex += 1;

            try {
                results[index] = await callback(items[index] as Item, index);
            } catch (error) {
                failed = true;
                throw error;
            }
        }
    };
    const workerCount = Math.min(concurrency, items.length);
    const workers = Array.from({ length: workerCount }, work);

    return Promise.all(workers).then(() => results);
}
