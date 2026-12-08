import { isString } from '../isString';

import { HEX_SYMBOLS } from './HEX_SYMBOLS';
import { HexString } from './HexString';

export function isHexString(str: unknown): str is HexString {
    if (!isString(str)) {
        return false;
    }

    for (const char of str) {
        const toLowerCaseResult = char.toLowerCase();

        if (HEX_SYMBOLS.indexOf(toLowerCaseResult) < 0) {
            return false;
        }
    }

    return true;
}
