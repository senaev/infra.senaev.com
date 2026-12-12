import type { DiaryCheckValue } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';

import type { DailyNoteMigration } from './migrateDailyNote';

export type NoteResult = { day: string; migration: DailyNoteMigration };

function valueName(value: unknown): string {
    if (value === true || value === false) {
        return String(value);
    }

    return value === null || value === undefined || value === '' ? 'empty' : JSON.stringify(value);
}

function countValues(values: readonly DiaryCheckValue[]): string {
    const count = (wanted: DiaryCheckValue): number => values.filter((value) => value === wanted).length;

    return `true ${count(true)}, false ${count(false)}, empty ${count(null)}`;
}

/** `lines` grouped and counted, the most frequent first. */
function grouped(lines: readonly string[]): string[] {
    const counts = new Map<string, number>();

    for (const line of lines) {
        counts.set(line, (counts.get(line) ?? 0) + 1);
    }

    return [...counts.entries()]
        .sort(([
            leftLine,
            left,
        ], [
            rightLine,
            right,
        ]) => right - left || leftLine.localeCompare(rightLine))
        .map(([
            line,
            count,
        ]) => `  ${count}× ${line}`);
}

/** The plain-text report of a month: totals, then the line shapes and the notes to look at. */
export function formatMigrationReport(month: string, apply: boolean, checkCount: number, results: readonly NoteResult[]): string {
    const changed = results.flatMap(({ day, migration }) => migration.status === 'changed'
        ? [
            {
                day,
                ...migration,
            },
        ]
        : []);
    const skipped = results.flatMap(({ day, migration }) => migration.status === 'skipped' ? [`  ${day}: ${migration.reason}`] : []);
    const written = changed.flatMap(({ written: properties }) => Object.values(properties));
    const converted = changed.flatMap(({ converted: lines }) => lines.map(({ shape, property }) => `${shape}  →  ${property}`));
    const others = results.flatMap(({ migration }) => migration.status === 'skipped' ? [] : migration.otherCheckboxes);
    const uncertain = results.flatMap(({ day, migration }) => migration.status === 'skipped' ? [] : migration.uncertain.map((text) => `${day}  ${text}`));
    const kept = changed.flatMap(({ day, kept: values }) => values.map(({
        property, existing, checkbox,
    }) => `  ${day}: ${property} stays ${valueName(existing)} (checkbox ${valueName(checkbox)})`));
    const unchanged = results.length - changed.length - skipped.length;

    return [
        `${month}: ${apply ? 'APPLIED' : 'dry run, nothing written'}. ${checkCount} diary checks defined.`,
        `Notes: ${results.length} in the month, ${changed.length} ${apply ? 'changed' : 'to change'}, ${unchanged} without checks, ${skipped.length} skipped.`,
        `Lines removed: ${converted.length}. Properties written: ${written.length} (${countValues(written)}).`,
        '',
        'Converted lines:',
        ...grouped(converted),
        '',
        `Lines with a check link and other text that does not repeat, left as they are: ${uncertain.length}`,
        ...uncertain.map((line) => `  ${line}`),
        '',
        `Other checkbox lines, left as they are: ${others.length}`,
        ...grouped(others),
        '',
        `Existing values kept: ${kept.length}`,
        ...kept,
        '',
        `Skipped notes: ${skipped.length}`,
        ...skipped,
        '',
        'Per note:',
        ...changed.map(({
            day, converted: lines, written: properties,
        }) => {
            const values = Object.values(properties);

            return `  ${day}: ${lines.length} lines → ${values.length} properties (${countValues(values)})`;
        }),
        '',
    ].join('\n');
}
