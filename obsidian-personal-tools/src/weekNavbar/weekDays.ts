/** The seven days of the week of `date`, from Monday to Sunday, each at noon local time. */
export function getWeekDays(date: Date): Date[] {
	const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
	// `getDay` is 0 on Sunday, which belongs to the week that started six days before.
	monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));

	return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

/**
 * The days of the navbar of `date`, in three groups: the Sunday before its week, the week from
 * Monday to Sunday, and the Monday after it.
 */
export function getNavbarDayGroups(date: Date): Date[][] {
	const week = getWeekDays(date);
	const monday = week[0];
	if (monday === undefined) {
		return [week];
	}

	return [[addDays(monday, -1)], week, [addDays(monday, 7)]];
}

/** The same day of the week, `weeks` weeks later (earlier when negative). */
export function addWeeks(date: Date, weeks: number): Date {
	return addDays(date, weeks * 7);
}

function addDays(date: Date, days: number): Date {
	const day = new Date(date);
	day.setDate(date.getDate() + days);
	return day;
}
