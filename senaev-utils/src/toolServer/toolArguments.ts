import { isString } from '../utils/String/isString';
import { isBoolean } from '../types/Boolean';
import { isNumber } from '../types/Number/Number';
import { isObject } from '../types/Object/Object';
import { invalidArguments } from '../commands/CommandError';
import { getObjectKeys } from '../utils/Object/getObjectKeys/getObjectKeys';
import type { JsonObject } from '../types/Object/JsonObject';

export type ToolArguments = JsonObject;

/**
 * Commands validate untrusted inputs through these helpers. Unknown keys are rejected so that a typo in
 * a field name fails loudly instead of being silently ignored.
 */
export function readToolArguments(value: unknown, allowedKeys: readonly string[]): ToolArguments {
    const args = value ?? {};

    if (!isObject(args)) {
        throw invalidArguments('Arguments must be a JSON object');
    }

    const unknownKeys = getObjectKeys(args).filter((key) => !allowedKeys.includes(key));

    if (unknownKeys.length > 0) {
        throw invalidArguments(`Unknown argument(s): ${unknownKeys.join(', ')}. Allowed: ${allowedKeys.join(', ')}`);
    }

    return args;
}

export function optionalString(args: ToolArguments, key: string, maxLength = Infinity): string | undefined {
    const value = args[key];

    if (value === undefined || value === null) {
        return undefined;
    }

    if (!isString(value)) {
        throw invalidArguments(`"${key}" must be a string`);
    }

    if (value.length > maxLength) {
        throw invalidArguments(`"${key}" must be at most ${maxLength} characters long`);
    }

    return value;
}

export function requiredString(args: ToolArguments, key: string, maxLength = Infinity): string {
    const value = optionalString(args, key, maxLength);

    if (value === undefined) {
        throw invalidArguments(`"${key}" is required`);
    }

    return value;
}

export function requiredNonEmptyString(args: ToolArguments, key: string, maxLength = Infinity): string {
    const value = requiredString(args, key, maxLength);

    if (value === '') {
        throw invalidArguments(`"${key}" must not be empty`);
    }

    return value;
}

export function optionalBoolean(args: ToolArguments, key: string): boolean | undefined {
    const value = args[key];

    if (value === undefined || value === null) {
        return undefined;
    }

    if (!isBoolean(value)) {
        throw invalidArguments(`"${key}" must be a boolean`);
    }

    return value;
}

export function optionalInteger(
    args: ToolArguments,
    key: string,
    { min, max }: { min: number; max: number }
): number | undefined {
    const value = args[key];

    if (value === undefined || value === null) {
        return undefined;
    }

    const isInteger = isNumber(value) && Number.isInteger(value);

    if (!isInteger || value < min || value > max) {
        throw invalidArguments(`"${key}" must be an integer from ${min} to ${max}`);
    }

    return value;
}

/**
 * For paging values: a number above `max` is reduced to `max` instead of failing. Models
 * often ask for "100" without reading the schema, and one failed call helps nobody.
 */
export function optionalCappedInteger(
    args: ToolArguments,
    key: string,
    { min, max }: { min: number; max: number }
): number | undefined {
    const value = args[key];
    const capped = isNumber(value) && Number.isInteger(value) && value > max ? max : value;

    return optionalInteger({ [key]: capped }, key, {
        min,
        max,
    });
}

export function optionalEnum<T extends string>(args: ToolArguments, key: string, values: readonly T[]): T | undefined {
    const value = args[key];

    if (value === undefined || value === null) {
        return undefined;
    }

    if (!isString(value) || !(values as readonly string[]).includes(value)) {
        throw invalidArguments(`"${key}" must be one of: ${values.join(', ')}`);
    }

    return value as T;
}

export function optionalStringArray(
    args: ToolArguments,
    key: string,
    { maxItems, maxLength = Infinity }: { maxItems: number; maxLength?: number }
): string[] | undefined {
    const value = args[key];

    if (value === undefined || value === null) {
        return undefined;
    }

    if (!Array.isArray(value) || value.length === 0 || value.length > maxItems) {
        throw invalidArguments(`"${key}" must be an array of 1 to ${maxItems} strings`);
    }

    return value.map((item, index) => {
        if (!isString(item) || item === '') {
            throw invalidArguments(`"${key}[${index}]" must be a non-empty string`);
        }

        if (item.length > maxLength) {
            throw invalidArguments(`"${key}[${index}]" must be at most ${maxLength} characters long`);
        }

        return item;
    });
}

export function optionalObject(args: ToolArguments, key: string): ToolArguments | undefined {
    const value = args[key];

    if (value === undefined || value === null) {
        return undefined;
    }

    if (!isObject(value)) {
        throw invalidArguments(`"${key}" must be a JSON object`);
    }

    return value;
}

/** Shared offset/limit decoding; each command retains its own existing page limits. */
export function readPageArguments(args: ToolArguments, limits: { maxOffset: number; maxLimit: number; defaultLimit: number }): { offset: number; limit: number } {
    return {
        offset: optionalCappedInteger(args, 'offset', {
            min: 0,
            max: limits.maxOffset,
        }) ?? 0,
        limit: optionalCappedInteger(args, 'limit', {
            min: 1,
            max: limits.maxLimit,
        }) ?? limits.defaultLimit,
    };
}
