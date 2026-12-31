import { isString } from '../isString';

/** A UUID in the canonical form `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`, any version, any case. */
export type Uuid = string;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is Uuid {
    return isString(value) && UUID_PATTERN.test(value);
}
