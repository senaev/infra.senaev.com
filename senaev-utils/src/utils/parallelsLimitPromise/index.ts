import { type AsyncFunction, parallelLimit } from 'async';

import { PositiveInteger } from '../../types/Number/PositiveInteger';

export function parallelsLimitPromise<T>(functions: (() => Promise<T>)[], limit: PositiveInteger): Promise<T[]> {
    return new Promise<T[]>((resolve, reject) => {
        const tasks = functions.map<AsyncFunction<T>>((asyncFunction) => {
            return (callback) => {
                asyncFunction()
                    .then((result) => {
                        callback(null, result);
                    })
                    .catch((error) => {
                        callback(error);
                    });
            };
        });

        parallelLimit<T>(
            tasks,
            limit,
            (error, result) => {
                if (error) {
                    error.message = `parallelsLimitPromise error=[${error.message}]`;
                    reject(error);
                } else {
                    resolve(result as T[]);
                }
            }
        );
    });
}
