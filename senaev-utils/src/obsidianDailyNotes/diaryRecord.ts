const RECORD_TIME_ZONE = 'Europe/Madrid';

/** `YYYY-MM-DD HH:mm` in the owner's local time. */
export function formatRecordTimestamp(now: Date, timeZone: string = RECORD_TIME_ZONE): string {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(now);

    const read = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? '';

    return `${read('year')}-${read('month')}-${read('day')} ${read('hour')}:${read('minute')}`;
}

/** The mark that starts every diary record except the first one of a call, which has the timestamp link. */
export const DIARY_RECORD_MIC = '🎙️ ';

/** The timestamp link that starts the first diary record written in one call. */
export function formatDiaryRecordStart(day: string, now: Date): string {
    return `[[${day}|🎙️ ${formatRecordTimestamp(now)}]]: `;
}

/** The mark that ends the last diary record of a day written in one call. */
export const DIARY_RECORD_END = ' ✍️';

/**
 * Adds `records`, in order, separated by blank lines and preserving their paragraphs, at the end of
 * the note. The existing text does not change.
 */
export function appendDiaryRecords(content: string, records: readonly string[]): string {
    let separator = '\n\n';

    if (content === '' || content.endsWith('\n\n')) {
        separator = '';
    } else if (content.endsWith('\n')) {
        separator = '\n';
    }

    const joinedRecords = records.map((record) => record.replace(/^\n+|\n+$/g, '')).join('\n\n');

    return `${content}${separator}${joinedRecords}\n`;
}
