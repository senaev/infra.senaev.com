import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

function requirePercentEnv(name: string): number {
    const rawValue = requireEnv(name);
    const value = Number(rawValue);

    if (!Number.isFinite(value) || value < 0 || value > 100) {
        throw new Error(`Invalid percent environment variable: ${name}=${rawValue}`);
    }

    return value;
}

export const PERCENT_TRIGGER_TO_REMOVE = requirePercentEnv('PERCENT_TRIGGER_TO_REMOVE');
export const PERCENT_REMOVE_TARGET = requirePercentEnv('PERCENT_REMOVE_TARGET');
export const DISK_USAGE_PATH = requireEnv('DISK_USAGE_PATH');
