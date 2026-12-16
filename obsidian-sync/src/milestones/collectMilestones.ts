import { findMonthMilestone } from 'senaev-utils/src/obsidianMilestones/monthMilestones';
import { isString } from 'senaev-utils/src/utils/String/isString';

import {
    addDays, type CalendarDay, formatIsoCalendarDay,
} from './calendarDay';
import type { MilestonesConfig, MilestoneType } from './milestonesConfig';
import { ruleOccursOn } from './ruleOccursOn';

export interface VaultNote {
    /** Relative to the vault root. */
    path: string;
    /** File name without `.md`. */
    basename: string;
    frontmatter: Record<string, unknown>;
}

export interface Milestone {
    fileName: string;
    path: string;
    /** The note's frontmatter `aliases`, in their order; empty when it has none. */
    aliases: string[];
    /** The frontmatter property of the milestone type, e.g. `birthday`. */
    type: string;
    /** Years since the date; `null` for a placeholder year, a calculated date or a month milestone. */
    age: number | null;
    /** Months since the date for a month milestone (`monthMilestones` in the config), else `null`. */
    ageMonths: number | null;
    emoji: string;
}

export interface DayMilestones {
    /** `YYYY-MM-DD` */
    date: string;
    milestones: Milestone[];
}

export type InvalidRuleHandler = (note: VaultNote, rule: string, error: unknown) => void;

function parseFrontmatterDate(value: unknown): CalendarDay | null {
    // A YAML parser with timestamp support gives midnight UTC for an unquoted date.
    if (value instanceof Date) {
        return {
            year: value.getUTCFullYear(),
            month: value.getUTCMonth() + 1,
            date: value.getUTCDate(),
        };
    }

    if (isString(value)) {
        const trimmedValue = value.trim();

        const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmedValue);

        if (!match) {
            return null;
        }

        return {
            year: Number(match[1]),
            month: Number(match[2]),
            date: Number(match[3]),
        };
    }

    return null;
}

/**
 * The `aliases` of a note. Obsidian writes them as a list, but a single string is valid YAML
 * too; any other value and blank items are left out.
 */
function readAliases(frontmatter: Record<string, unknown>): string[] {
    const { aliases } = frontmatter;
    const items: unknown[] = Array.isArray(aliases) ? aliases : [aliases];

    return items
        .filter(isString)
        .map((alias) => alias.trim())
        .filter((alias) => alias !== '');
}

function computeAge(startYear: number, requestedYear: number, minKnownYear: number): number | undefined {
    if (startYear >= minKnownYear && startYear <= requestedYear) {
        return requestedYear - startYear;
    }

    return undefined;
}

interface DayScan {
    config: MilestonesConfig;
    day: CalendarDay;
    onInvalidRule: InvalidRuleHandler;
}

function matchMilestone(
    note: VaultNote,
    type: MilestoneType,
    {
        config, day, onInvalidRule,
    }: DayScan
): { age: number | undefined; ageMonths: number | undefined } | null {
    const date = parseFrontmatterDate(note.frontmatter[type.property]);

    if (date && date.date === day.date && date.month === day.month) {
        return {
            age: computeAge(date.year, day.year, config.minKnownYear),
            ageMonths: undefined,
        };
    }

    if (date && date.year >= config.minKnownYear && type.monthMilestones !== undefined) {
        const ageMonths = findMonthMilestone(date, type.monthMilestones, day);

        if (ageMonths !== undefined) {
            return {
                age: undefined,
                ageMonths,
            };
        }
    }

    const rule = type.ruleProperty === undefined ? undefined : note.frontmatter[type.ruleProperty];

    if (!isString(rule)) {
        return null;
    }

    try {
        return ruleOccursOn(rule, day)
            ? {
                age: undefined,
                ageMonths: undefined,
            }
            : null;
    } catch (error) {
        onInvalidRule(note, rule, error);

        return null;
    }
}

function collectDayMilestones(notes: readonly VaultNote[], scan: DayScan): DayMilestones {
    const milestones: Milestone[] = [];

    for (const note of notes) {
        // Only the YAML boolean hides, so a typo shows the milestone instead of hiding it.
        if (note.frontmatter[scan.config.hiddenProperty] === true) {
            continue;
        }

        for (const type of scan.config.types) {
            const match = matchMilestone(note, type, scan);

            if (!match) {
                continue;
            }

            milestones.push({
                fileName: note.basename,
                path: note.path,
                aliases: readAliases(note.frontmatter),
                type: type.property,
                age: match.age ?? null,
                ageMonths: match.ageMonths ?? null,
                emoji: type.emoji,
            });
        }
    }

    return {
        date: formatIsoCalendarDay(scan.day),
        milestones,
    };
}

export function collectMilestones(
    notes: readonly VaultNote[],
    config: MilestonesConfig,
    today: CalendarDay,
    onInvalidRule: InvalidRuleHandler
): { today: DayMilestones; tomorrow: DayMilestones } {
    return {
        today: collectDayMilestones(notes, {
            config,
            day: today,
            onInvalidRule,
        }),
        tomorrow: collectDayMilestones(notes, {
            config,
            day: addDays(today, 1),
            onInvalidRule,
        }),
    };
}
