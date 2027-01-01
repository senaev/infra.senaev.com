import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

/** The message of an API error body shaped `{ error: { message } }`, as Groq and Gemini answer; '' otherwise. */
export function readApiErrorMessage(body: unknown): string {
    return isObject(body) && isObject(body.error) && isString(body.error.message) ? body.error.message : '';
}
