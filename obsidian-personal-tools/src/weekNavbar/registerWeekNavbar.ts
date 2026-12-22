import { Keymap, MarkdownView, TFile, type App, type Plugin } from 'obsidian';
import type { DiaryCheck } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { getNoteUndoneReasons } from '../dailyNote/dailyHeaderNav';
import { formatDailyNoteBasename, getDailyNoteDate, getDailyNotePath } from '../dailyNote/dailyNotePath';
import type { DefinitionStore } from '../dailyNote/definitionStore';
import { DIARY_CHECK_CANCELLED_COLOR } from '../diaryChecks/diaryCheckColors';
import { addWeeks, getNavbarDayGroups } from './weekDays';

const NAVBAR_CLASS = 'senaev-week-navbar';
/** Two-letter labels of the days of the week, indexed by `Date.getDay`. */
const WEEKDAY_LABELS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** Hides the title of the tab while the navbar takes its place. */
const HIDDEN_CLASS = 'senaev-week-navbar-hidden';

function getTitleContainer(view: MarkdownView): HTMLElement | null {
	return view.containerEl.querySelector<HTMLElement>('.view-header-title-container');
}

/** Removes the navbar from the title container and shows the title again. */
function removeNavbar(container: HTMLElement): void {
	container.querySelectorAll(`:scope > .${NAVBAR_CLASS}`).forEach((el) => el.remove());
	for (const child of Array.from(container.children)) {
		child.removeClass(HIDDEN_CLASS);
	}
}

/**
 * The week that the navbar of a view shows, in weeks from the week of its note. The « and » buttons
 * change it without opening a note; it starts again from the note's own week when another note opens.
 */
type ShownWeek = { notePath: string; weekOffset: number };

/** Shows the days of the week of the daily note in `view` in place of its title. */
function renderNavbar({
	app,
	view,
	checks,
	shownWeeks,
}: {
	app: App;
	view: MarkdownView;
	checks: DefinitionStore<DiaryCheck>;
	shownWeeks: WeakMap<MarkdownView, ShownWeek>;
}): void {
	const container = getTitleContainer(view);
	if (!container) {
		return;
	}

	removeNavbar(container);
	// Another note in the view, daily or not, forgets the shown week: coming back shows the note's own week.
	if (shownWeeks.get(view)?.notePath !== view.file?.path) {
		shownWeeks.delete(view);
	}

	const noteDate = getDailyNoteDate(view.file);
	if (view.file === null || noteDate === null) {
		return;
	}

	for (const child of Array.from(container.children)) {
		child.addClass(HIDDEN_CLASS);
	}

	const notePath = view.file.path;
	const weekOffset = shownWeeks.get(view)?.weekOffset ?? 0;
	const navbar = container.createDiv({ cls: NAVBAR_CLASS });
	const noteDay = formatDailyNoteBasename(noteDate);
	const today = formatDailyNoteBasename(new Date());
	const shiftWeek = (weeks: number): void => {
		shownWeeks.set(view, { notePath, weekOffset: weekOffset + weeks });
		renderNavbar({ app, view, checks, shownWeeks });
	};

	renderShiftButton({ bar: navbar, text: '«', label: 'Previous week', onClick: () => shiftWeek(-1) });
	// The shown week, between the Sunday before it and the Monday after it, with no borders.
	// Opening one of those two shows its own week here, with the note's week on its side.
	// Those two have no weekday label.
	getNavbarDayGroups(addWeeks(noteDate, weekOffset)).forEach((group) => {
		const isShownWeek = group.length > 1;
		group.forEach((date) => {
			const button = renderDayButton({ app, bar: navbar, date, noteDay, today, checks });
			if (isShownWeek) {
				button.createSpan({ cls: 'senaev-week-navbar-weekday', text: WEEKDAY_LABELS[date.getDay()] });
			}
		});
	});
	renderShiftButton({ bar: navbar, text: '»', label: 'Next week', onClick: () => shiftWeek(1) });
}

/** A « or » button that shows another week without opening a note. */
function renderShiftButton({
	bar,
	text,
	label,
	onClick,
}: {
	bar: HTMLElement;
	text: string;
	label: string;
	onClick: () => void;
}): void {
	const button = bar.createEl('button', {
		cls: 'senaev-week-navbar-day senaev-week-navbar-shift',
		text,
		attr: { 'aria-label': label },
	});
	button.addEventListener('click', onClick);
}

/** One day of the navbar: its day of the month, and a click that opens its note. */
function renderDayButton({
	app,
	bar,
	date,
	noteDay,
	today,
	checks,
}: {
	app: App;
	bar: HTMLElement;
	date: Date;
	noteDay: string;
	today: string;
	checks: DefinitionStore<DiaryCheck>;
}): HTMLButtonElement {
	const day = formatDailyNoteBasename(date);
	const path = getDailyNotePath(date);
	const file = app.vault.getAbstractFileByPath(path);
	const button = bar.createEl('button', {
		cls: 'senaev-week-navbar-day',
		attr: { 'aria-label': day },
	});
	button.createSpan({ cls: 'senaev-week-navbar-number', text: String(date.getDate()) });

	button.toggleClass('is-active', day === noteDay);
	button.toggleClass('is-today', day === today);
	if (file instanceof TFile) {
		// A yellow dot next to the number while the note has something left to do.
		if (getNoteUndoneReasons({ app, file, checks: checks.items }).length > 0) {
			button.addClass('is-undone');
			button.style.setProperty('--senaev-week-navbar-dot', DIARY_CHECK_CANCELLED_COLOR);
		}
	} else {
		button.addClass('is-missing');
	}

	button.addEventListener('click', (event) => {
		const inNewTab = Keymap.isModEvent(event) !== false;
		if (day === noteDay && !inNewTab) {
			return;
		}

		// Opens the note like a `[[periodic/day/YYYY-MM-DD]]` link, which creates a missing one.
		void app.workspace.openLinkText(path, '', inNewTab);
	});

	return button;
}

/**
 * Shows a navbar with the days of the week, from Monday to Sunday, in place of the title of every
 * daily note: the open note filled blue, today in bold blue, a missing note faint, and a yellow dot
 * at the top right of the number of a day whose note has something left to do (`getNoteUndoneReasons`).
 * A click opens the note of that day, creating a missing one; with Ctrl or Cmd, in a new tab.
 * « and » show the week before or after without opening a note.
 */
export function registerWeekNavbar(plugin: Plugin, checks: DefinitionStore<DiaryCheck>): void {
	const { app } = plugin;
	const shownWeeks = new WeakMap<MarkdownView, ShownWeek>();
	const refresh = (): void => {
		for (const leaf of app.workspace.getLeavesOfType('markdown')) {
			if (leaf.view instanceof MarkdownView) {
				renderNavbar({ app, view: leaf.view, checks, shownWeeks });
			}
		}
	};

	// The plugin can unload before the layout is ready; then the navbar never appears.
	let stopped = false;
	app.workspace.onLayoutReady(() => {
		if (stopped) {
			return;
		}

		refresh();
		plugin.registerEvent(app.workspace.on('file-open', refresh));
		plugin.registerEvent(app.workspace.on('active-leaf-change', refresh));
		plugin.registerEvent(app.workspace.on('layout-change', refresh));
		// A note of the week that appears or disappears, or a task or check marked in it, changes its day.
		plugin.registerEvent(app.vault.on('create', refresh));
		plugin.registerEvent(app.vault.on('delete', refresh));
		plugin.registerEvent(app.vault.on('rename', refresh));
		plugin.registerEvent(app.metadataCache.on('changed', refresh));
	});

	plugin.register(() => {
		stopped = true;
		for (const leaf of app.workspace.getLeavesOfType('markdown')) {
			const container = leaf.view instanceof MarkdownView ? getTitleContainer(leaf.view) : null;
			if (container) {
				removeNavbar(container);
			}
		}
	});
}
