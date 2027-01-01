type CalendarDay = { year: number; month: number; date: number };

/**
 * The day `months` calendar months after `start`. A date past the end of the target
 * month moves to its last day: 31 January plus one month is 28 or 29 February.
 */
function addMonths(start: CalendarDay, months: number): CalendarDay {
    const monthIndex = start.month - 1 + months;
    const year = start.year + Math.floor(monthIndex / 12);
    const month = (monthIndex % 12) + 1;
    const lastDate = new Date(Date.UTC(year, month, 0)).getUTCDate();

    return {
        year,
        month,
        date: Math.min(start.date, lastDate),
    };
}

/**
 * Which of `monthMilestones` (e.g. `[1, 2, 3, 6, 18]`) falls on `day`, counted from `start`,
 * or `undefined` if none does. The caller checks that the year of `start` is a real one.
 */
export function findMonthMilestone(
    start: CalendarDay,
    monthMilestones: readonly number[],
    day: CalendarDay
): number | undefined {
    return monthMilestones.find((months) => {
        const milestone = addMonths(start, months);

        return milestone.year === day.year && milestone.month === day.month && milestone.date === day.date;
    });
}

/** `1` → `1 month`, `6` → `6 months`, `18` → `1.5 years`, `24` → `2 years`. */
export function formatMonthsAge(months: number): string {
    if (months < 12) {
        if (months === 1) {
            return '1 month';
        }

        return `${months} months`;
    }

    const years = months / 12;

    if (years === 1) {
        return '1 year';
    }

    return `${years} years`;
}
