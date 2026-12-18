const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** The seven days of the week of `date`, from Monday to Sunday, each at noon local time. */
export function getWeekDays(date: Date): Date[] {
	const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
	// `getDay` is 0 on Sunday, which belongs to the week that started six days before.
	monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));

	return Array.from({ length: 7 }, (_, index) => {
		const day = new Date(monday);
		day.setDate(monday.getDate() + index);
		return day;
	});
}

/** The label of `date` in the week navbar, e.g. `Mon 15`. */
export function formatWeekDayLabel(date: Date): string {
	return `${WEEKDAY_LABELS[date.getDay()]} ${date.getDate()}`;
}
