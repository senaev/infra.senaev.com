import type { App, TFile } from 'obsidian';
import {
	buildMentionCalendar,
	buildReminderCalendar,
	checkCalendarEntries,
	type CalendarReminder,
} from 'senaev-utils/src/obsidianCalendar/noteCalendar';
import type { CalendarEntry } from 'senaev-utils/src/obsidianCalendar/calendarModel';
import { hasDiaryCheck, readDiaryChecks } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { DIARY_TRACKING_DEFAULT_PERSON } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingSettings';
import { isDailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { CLOSED_EMOJI, type ReminderStatus } from 'senaev-utils/src/obsidianReminders/reminderLine';
import type { VaultRemindersIndex } from '../reminders/vaultRemindersIndex';
import { getNoteCalendarKinds } from './calendarProperties';
import { renderCalendar } from './renderCalendar';

const REMINDER_STYLES = {
	open: { emoji: '👉', label: 'To do' },
	cancelled: { emoji: CLOSED_EMOJI.cancelled, label: 'Cancelled' },
	done: { emoji: CLOSED_EMOJI.done, label: 'Done' },
} satisfies Record<ReminderStatus, { emoji: string; label: string }>;

const MENTION_STYLES = {
	mention: { emoji: '📅', label: 'Mentions' },
};

/** When `file` defines a diary check, its values from the frontmatter of every daily note. */
function readCheckEntries(app: App, file: TFile): CalendarEntry<ReminderStatus>[] {
	const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
	if (!frontmatter || !hasDiaryCheck(frontmatter)) return [];

	// The calendar of the note shows the values of the default person.
	const habit = readDiaryChecks([{ path: file.path, frontmatter }], () => {})
		.find(({ person }) => person === DIARY_TRACKING_DEFAULT_PERSON);
	if (!habit) return [];

	const dailyNotes = app.vault.getMarkdownFiles()
		.filter(({ path }) => isDailyNotePath(path))
		.map(({ path }) => ({ path, frontmatter: app.metadataCache.getCache(path)?.frontmatter }));

	return checkCalendarEntries(dailyNotes, habit);
}

/** The reminders of daily notes, or `null` until the first scan finishes. */
function getDailyNoteReminders(index: VaultRemindersIndex): CalendarReminder[] | null {
	if (!index.isReady) return null;

	return index.dailyNotes().map(({ path, reminder }) => ({ path, description: reminder.description, status: reminder.status }));
}

/**
 * Renders the calendars that the frontmatter of `file` asks for (`reminders-calendar`,
 * `mentions-calendar`) into `containerEl`, which is cleared first.
 */
export function renderNoteCalendars({ app, containerEl, file, index }: {
	app: App;
	containerEl: HTMLElement;
	file: TFile;
	index: VaultRemindersIndex;
}): void {
	containerEl.empty();

	for (const kind of getNoteCalendarKinds(app, file)) {
		const sectionEl = containerEl.createDiv();

		if (kind === 'reminders') {
			const reminders = getDailyNoteReminders(index);

			if (reminders === null) {
				sectionEl.createSpan({ cls: 'senaev-calendar-note', text: 'Loading reminders…' });
				continue;
			}

			renderCalendar(app, sectionEl, buildReminderCalendar(reminders, { name: file.basename, path: file.path }, (linkpath, sourcePath) =>
				app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath)?.path ?? null, readCheckEntries(app, file)), {
				scrollKey: `${file.path}|reminders`,
				emptyText: 'No reminders',
				kindStyles: REMINDER_STYLES,
			});
		} else {
			renderCalendar(
				app,
				sectionEl,
				buildMentionCalendar(app.metadataCache.resolvedLinks, file.path),
				{
					scrollKey: `${file.path}|mentions`,
					emptyText: 'No mentions',
					kindStyles: MENTION_STYLES,
				},
			);
		}
	}
}
