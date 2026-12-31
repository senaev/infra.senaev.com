import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

/**
 * Where `JSON.parse` failed, e.g. "at position 27 (line 2 column 3)". Only this part of its message:
 * the rest can quote the text, which can hold personal data.
 */
export function jsonErrorPosition(error: unknown): string | undefined {
    const message = stringifyUnknownError(error);
    const start = message.indexOf('at position ');

    return start === -1 ? undefined : message.slice(start);
}
