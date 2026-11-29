export type FormatUtcDateTimeOptions = {
    /**
     * Append `:ss`. Off by default, because most report lines only need minute
     * resolution.
     */
    withSeconds?: boolean;
};

/**
 * Formats a date as `DD-MM-YYYY HH:mm` in UTC, optionally with seconds.
 *
 * UTC is used rather than local time so that output does not depend on the
 * timezone of the container that happens to render it.
 */
export function formatUtcDateTime(date: Date, { withSeconds = false }: FormatUtcDateTimeOptions = {}): string {
    const dayOfMonth = date.getUTCDate();
    const day = String(dayOfMonth).padStart(2, '0');
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const year = date.getUTCFullYear();
    const hour = date.getUTCHours();
    const hours = String(hour).padStart(2, '0');
    const minute = date.getUTCMinutes();
    const minutes = String(minute).padStart(2, '0');

    let time = `${hours}:${minutes}`;

    if (withSeconds) {
        const seconds = date.getUTCSeconds();

        time += `:${String(seconds).padStart(2, '0')}`;
    }

    return `${day}-${month}-${year} ${time}`;
}
