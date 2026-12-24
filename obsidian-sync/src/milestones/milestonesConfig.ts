import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNumber } from 'senaev-utils/src/types/Number/Number';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

/**
 * Mirrors `milestones.schema.json` of the senaev-personal-tools Obsidian plugin, which owns
 * the config. It is read from the synced vault, so the plugin and this service always
 * apply the same rules. Only the matching rules are read: this service returns structured
 * data, so `template` and `tomorrowEmoji` are left to the plugin.
 */
export interface MilestoneType {
    property: string;
    ruleProperty?: string;
    monthMilestones?: number[];
    emoji: string;
}

export interface MilestonesConfig {
    hiddenProperty: string;
    minKnownYear: number;
    types: MilestoneType[];
}

const SUPPORTED_VERSION = 1;

function requireNonEmptyString(source: JsonObject, key: string): string {
    const value = source[key];

    if (!isString(value) || value === '') {
        throw new Error(`Milestones config: "${key}" must be a non-empty string`);
    }

    return value;
}

function parseMilestoneType(value: unknown, index: number): MilestoneType {
    if (!isObjectOrArray(value)) {
        throw new Error(`Milestones config: types[${index}] must be an object`);
    }

    const type: MilestoneType = {
        property: requireNonEmptyString(value, 'property'),
        emoji: requireNonEmptyString(value, 'emoji'),
    };

    if (value.ruleProperty !== undefined) {
        type.ruleProperty = requireNonEmptyString(value, 'ruleProperty');
    }

    const { monthMilestones } = value;

    if (monthMilestones !== undefined) {
        if (!Array.isArray(monthMilestones) || !monthMilestones.every((months) => Number.isInteger(months) && months > 0)) {
            throw new Error(`Milestones config: types[${index}].monthMilestones must be an array of positive integers`);
        }

        type.monthMilestones = monthMilestones;
    }

    return type;
}

export function parseMilestonesConfig(value: unknown): MilestonesConfig {
    if (!isObjectOrArray(value)) {
        throw new Error('Milestones config must be a JSON object');
    }

    if (value.version !== SUPPORTED_VERSION) {
        throw new Error(`Milestones config: unsupported version ${String(value.version)}, expected ${SUPPORTED_VERSION}`);
    }

    const { minKnownYear, types } = value;

    if (!isNumber(minKnownYear) || !Number.isInteger(minKnownYear)) {
        throw new Error('Milestones config: "minKnownYear" must be an integer');
    }

    if (!Array.isArray(types) || types.length === 0) {
        throw new Error('Milestones config: "types" must be a non-empty array');
    }

    return {
        hiddenProperty: requireNonEmptyString(value, 'hiddenProperty'),
        minKnownYear,
        types: types.map(parseMilestoneType),
    };
}
