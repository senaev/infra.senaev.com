import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

/** The message of an API error body shaped `{ error: { message } }`, as Gemini answers; '' otherwise. */
export function readApiErrorMessage(body: unknown): string {
    if (isObject(body) && isObject(body.error) && isString(body.error.message)) {
        return body.error.message;
    }

    return '';
}
