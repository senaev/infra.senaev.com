import type { SyncConflictReport } from 'senaev-utils/src/obsidianSync/SyncApi';
import { isUnsignedInteger } from 'senaev-utils/src/types/Number/UnsignedInteger';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';
import { parseJsonObject } from 'senaev-utils/src/utils/Object/parseJsonObject/parseJsonObject';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

function isHashOrNull(value: unknown): value is Sha256Hash | null {
    return value === null || isNonEmptyString(value);
}

function parseResult(value: unknown): SyncConflictReport['result'] | undefined {
    if (!isObject(value)) {
        return undefined;
    }

    const {
        type, linesKeptTwice, keysWithLostLocalValue, originalPath,
    } = value;

    if (type === 'merged_texts' && isUnsignedInteger(linesKeptTwice)) {
        return {
            type,
            linesKeptTwice,
        };
    }

    if (type === 'merged_settings' && Array.isArray(keysWithLostLocalValue) && keysWithLostLocalValue.every(isString)) {
        return {
            type,
            keysWithLostLocalValue,
        };
    }

    if (type === 'conflicted_copy' && isNonEmptyString(originalPath)) {
        return {
            type,
            originalPath,
        };
    }

    return undefined;
}

/** Returns `undefined` for anything that is not the JSON of a report. */
export function parseConflictReport(json: unknown): SyncConflictReport | undefined {
    const report = isString(json) ? parseJsonObject(json) : null;

    if (report === null) {
        return undefined;
    }

    const {
        lastSyncedHash, localHash, serverHash,
    } = report;
    const result = parseResult(report.result);

    if (!isHashOrNull(lastSyncedHash) || !isHashOrNull(localHash) || !isHashOrNull(serverHash)) {
        return undefined;
    }

    return result && {
        lastSyncedHash,
        localHash,
        serverHash,
        result,
    };
}
