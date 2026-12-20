import {
    parseReminderLine, REMINDER_LINE_START, type ReminderLineParseResult,
} from 'senaev-utils/src/obsidianReminders/reminderLine';

import { findRawBlocks, isLineInRawBlock } from '../markdown/rawBlocks';

export type ReminderLine = {
    /** 1-based. */
    line: number;
    raw: string;
    parsed: ReminderLineParseResult;
};

/** A cheap test before the Markdown parse, which most notes without reminders can skip. */
const MAYBE_REMINDER = new RegExp(REMINDER_LINE_START, 'mu');

/**
 * Every reminder line outside frontmatter and raw Markdown blocks.
 */
export function findReminderLines(content: string): ReminderLine[] {
    if (!MAYBE_REMINDER.test(content)) {
        return [];
    }

    const rawBlocks = findRawBlocks(content);
    const result: ReminderLine[] = [];

    for (const [
        index,
        raw,
    ] of content.split('\n').entries()) {
        const parsed = parseReminderLine(raw);

        if (parsed !== null && !isLineInRawBlock(rawBlocks, index + 1)) {
            result.push({
                line: index + 1,
                raw,
                parsed,
            });
        }
    }

    return result;
}
