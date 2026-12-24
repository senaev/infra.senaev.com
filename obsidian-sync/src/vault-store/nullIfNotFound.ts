import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';

/** The result of `operation`, or `null` when it fails because there is no such file or folder. */
export async function nullIfNotFound<T>(operation: Promise<T>): Promise<T | null> {
    try {
        return await operation;
    } catch (error) {
        if (isCommandErrorWithCode(error, 'not_found')) {
            return null;
        }

        throw error;
    }
}
