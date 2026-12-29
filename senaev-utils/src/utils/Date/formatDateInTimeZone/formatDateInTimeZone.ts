/** The moment as RFC 3339 with the UTC offset of the time zone, e.g. `2026-12-30T10:50:00+01:00`. */
export function formatDateInTimeZone(date: Date, timeZone: string): string {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
        timeZoneName: 'longOffset',
    }).formatToParts(date);
    const read = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? '';
    // `GMT+01:00`, and for UTC only `GMT` in some versions of ICU.
    const offset = read('timeZoneName').slice('GMT'.length) || '+00:00';

    return `${read('year')}-${read('month')}-${read('day')}T${read('hour')}:${read('minute')}:${read('second')}${offset}`;
}
