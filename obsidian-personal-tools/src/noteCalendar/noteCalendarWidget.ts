import type { App, TFile } from 'obsidian';
import {
	buildMentionCalendar,
	buildReminderCalendar,
	checkCalendarEntries,
	type CalendarReminder,
} from 'senaev-utils/src/obsidianCalendar/noteCalendar';
import type { CalendarEntry } from 'senaev-utils/src/obsidianCalendar/calendarModel';
import { hasDiaryCheck, readDiaryChecks } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { DAILY_NOTE_FOLDER, dailyDateFromPath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { CLOSED_EMOJI, type ReminderStatus } from 'senaev-utils/src/obsidianReminders/reminderLine';
import type { ReminderIndex } from '../reminders/reminderIndex';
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

	const [habit] = readDiaryChecks([{ path: file.path, frontmatter }], () => {});
	if (!habit) return [];

	const dailyNotes = app.vault.getMarkdownFiles()
		.filter(({ path }) => dailyDateFromPath(path) !== null)
		.map(({ path }) => ({ path, frontmatter: app.metadataCache.getCache(path)?.frontmatter }));

	return checkCalendarEntries(dailyNotes, habit);
}

/** The reminders of daily notes, or `null` until the index has read the vault. */
function getDailyNoteReminders(index: ReminderIndex): CalendarReminder[] | null {
	if (!index.isReady) return null;

	return index.all()
		.filter(({ path }) => path.startsWith(DAILY_NOTE_FOLDER))
		.map(({ path, reminder }) => ({ path, description: reminder.description, status: reminder.status }));
}

/**
 * Renders the calendars that the frontmatter of `file` asks for (`reminders-calendar`,
 * `mentions-calendar`) into `containerEl`, which is cleared first.
 */
export function renderNoteCalendars({ app, containerEl, file, index }: {
	app: App;
	containerEl: HTMLElement;
	file: TFile;
	index: ReminderIndex;
}): void {
	containerEl.empty();

	for (const kind of getNoteCalendarKinds(app, file)) {
		const sectionEl = containerEl.createDiv();

		if (kind === 'reminders') {
			const reminders = getDailyNoteReminders(index);

			if (reminders === null) {
				// The index draws the calendars again when it has read the vault.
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
