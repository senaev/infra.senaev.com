import { isUnsignedInteger } from '../types/Number/UnsignedInteger';
import { isObject } from '../types/Object/Object';
import { isNonEmptyString } from '../utils/String/NonEmptyString/NonEmptyString';

import type {
    SyncChange, SyncChanges, SyncEntry, SyncLastHandledChange,
} from './SyncApi';

function parseEntry(value: unknown): SyncEntry | undefined {
    if (!isObject(value)) {
        return undefined;
    }

    const {
        type, hash, createdAt, modifiedAt,
    } = value;

    if (type === 'folder' || type === 'deleted') {
        return { type };
    }

    if (type !== 'file' || !isNonEmptyString(hash)) {
        return undefined;
    }

    if (!isUnsignedInteger(createdAt) || !isUnsignedInteger(modifiedAt)) {
        return undefined;
    }

    return {
        type,
        hash,
        createdAt,
        modifiedAt,
    };
}

function parseChange(value: unknown): SyncChange | undefined {
    if (!isObject(value)) {
        return undefined;
    }

    const { path, version } = value;
    const entry = parseEntry(value.entry);

    if (!isNonEmptyString(path) || !isUnsignedInteger(version) || entry === undefined) {
        return undefined;
    }

    return {
        path,
        version,
        entry,
    };
}

function parseLastChange(value: unknown): SyncLastHandledChange | undefined {
    if (!isObject(value)) {
        return undefined;
    }

    const { stateId, version } = value;

    if (!isNonEmptyString(stateId) || !isUnsignedInteger(version)) {
        return undefined;
    }

    return {
        stateId,
        version,
    };
}

/** Returns `undefined` also when only one change is wrong: the device would never ask for it again. */
export function parseSyncChanges(value: unknown): SyncChanges | undefined {
    if (!isObject(value) || !Array.isArray(value.changes)) {
        return undefined;
    }

    const lastChange = parseLastChange(value.lastChange);
    const changes = value.changes.map(parseChange);

    if (lastChange === undefined || !changes.every((change) => change !== undefined)) {
        return undefined;
    }

    return {
        lastChange,
        changes,
    };
}
