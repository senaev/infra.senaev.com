import { isNumber } from '../types/Number/Number';
import { readToolArguments, requiredNonEmptyString } from '../toolServer/toolArguments';
import { invalidArguments } from '../commands/CommandError';
import { hasOwnProperty } from '../utils/Object/hasOwnProperty/hasOwnProperty';
import type { JsonObject } from '../types/Object/JsonObject';

export const OPERATION_COMMAND_ARGUMENTS = {
    operations: [],
    operation_status: [
        'id',
        'cursor',
    ],
    operation_result: [
        'id',
        'cursor',
        'offset',
    ],
    operation_cancel: ['id'],
} as const;

export type OperationToolName = keyof typeof OPERATION_COMMAND_ARGUMENTS;

export function isOperationToolName(name: string): name is OperationToolName {
    return hasOwnProperty(OPERATION_COMMAND_ARGUMENTS, name);
}

/** Validate control arguments before looking up a record or cancelling any work. */
export function readOperationArguments(name: OperationToolName, value: unknown): JsonObject {
    const args = readToolArguments(value, OPERATION_COMMAND_ARGUMENTS[name]);

    if (name !== 'operations') {
        requiredNonEmptyString(args, 'id');
    }

    for (const key of [
        'cursor',
        'offset',
    ]) {
        const argument = args[key];

        const invalidInteger = argument !== undefined && (!isNumber(argument) || !Number.isInteger(argument));

        if (invalidInteger || (argument !== undefined && argument < 0)) {
            throw invalidArguments(`${key} must be a nonnegative integer`);
        }
    }

    return args;
}
