import type { UnsignedInteger } from '../../types/Number/UnsignedInteger';
import { isFunction } from '../../utils/Function/isFunction';

/**
 * Lets the given number of calls through. The last of them does its work, but its answer is lost, and every later call
 * does nothing. `watch` adds the methods of an object to these calls.
 */
export function createInterruption(callsBefore: UnsignedInteger) {
    let calls = 0;

    return {
        watch: <T extends object>(object: T): T => new Proxy(object, {
            get: (target, name) => {
                const method: unknown = Reflect.get(target, name);

                if (!isFunction(method)) {
                    return method;
                }

                return async (...args: unknown[]): Promise<unknown> => {
                    calls += 1;

                    const answer: unknown = calls <= callsBefore ? await method(...args) : null;

                    if (calls >= callsBefore) {
                        throw new Error('Interrupted');
                    }

                    return answer;
                };
            },
        }),
        hasHappened: () => calls >= callsBefore,
    };
}
