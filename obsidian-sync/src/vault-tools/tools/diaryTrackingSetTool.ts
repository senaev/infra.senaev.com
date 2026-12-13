import { createCommandAdapter } from 'senaev-utils/src/toolServer/createCommandAdapter';
import { readToolArguments, requiredString } from 'senaev-utils/src/toolServer/toolArguments';
import { invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { isDailyNoteDate } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { DIARY_TRACKING_SET_LIMITS } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import { isBoolean } from 'senaev-utils/src/types/Boolean';
import { isNumber } from 'senaev-utils/src/types/Number/Number';

import { readVaultToolArguments } from '../toolArguments';

import {
    type DiaryTrackingSetCommandInput, type DiaryTrackingValueInput, diaryTrackingSetCommand,
} from './diaryTrackingSetCommand';

function parseValue(input: unknown, index: number): DiaryTrackingValueInput {
    const field = `values[${index}]`;
    const args = readToolArguments(input, [
        'date',
        'id',
        'value',
    ]);
    const date = requiredString(args, 'date');
    const id = requiredString(args, 'id');
    const { value } = args;

    if (!isDailyNoteDate(date)) {
        throw invalidArguments(`"${field}.date" must be a day that exists, as YYYY-MM-DD`);
    }

    if (value !== null && !isBoolean(value) && !isNumber(value)) {
        throw invalidArguments(`"${field}.value" must be true, false, a number or null`);
    }

    return {
        date,
        id,
        value,
    };
}

function parseDiaryTrackingSetInput(input: unknown): DiaryTrackingSetCommandInput {
    const { values } = readVaultToolArguments(input, 'diary_tracking_set');

    if (!Array.isArray(values) || values.length === 0 || values.length > DIARY_TRACKING_SET_LIMITS.maxValues) {
        throw invalidArguments(`"values" must be an array of 1 to ${DIARY_TRACKING_SET_LIMITS.maxValues} values`);
    }

    return { values: values.map(parseValue) };
}

export const diaryTrackingSetTool = createCommandAdapter(parseDiaryTrackingSetInput, diaryTrackingSetCommand);
