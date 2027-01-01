import { formatDateInTimeZone } from '../formatDateInTimeZone/formatDateInTimeZone';

/**
 * The moment of a local time `YYYY-MM-DDTHH:mm:ss` in the time zone.
 * `null` when the time zone does not have this time, because the clocks skip it.
 */
export function parseDateInTimeZone(localTime: string, timeZone: string): Date | null {
    const withOffsetAt = (moment: Date): Date => {
        const offset = formatDateInTimeZone(moment, timeZone).slice(localTime.length);

        return new Date(`${localTime}${offset}`);
    };
    // The first result can have the offset from the other side of a change of the clocks. It is at most
    // some hours off, so the second one has the right offset.
    const almostDate = withOffsetAt(new Date(`${localTime}Z`));
    const date = withOffsetAt(almostDate);

    if (formatDateInTimeZone(date, timeZone).startsWith(localTime)) {
        return date;
    }

    return null;
}
