import { Keymap, MarkdownView, TFile, type App, type Plugin } from 'obsidian';
import { formatDailyNoteBasename, getDailyNoteDate, getDailyNotePath } from '../dailyNote/dailyNotePath';
import { formatWeekdayName, getWeekDays } from './weekDays';

const WRAPPER_CLASS = 'senaev-week-navbar-wrapper';
const NAVBAR_CLASS = 'senaev-week-navbar';
/** Hides the title of the tab while the navbar takes its place. */
const HIDDEN_CLASS = 'senaev-week-navbar-hidden';

function getTitleContainer(view: MarkdownView): HTMLElement | null {
	return view.containerEl.querySelector<HTMLElement>('.view-header-title-container');
}

/** Removes the navbar from the title container and shows the title again. */
function removeNavbar(container: HTMLElement): void {
	container.querySelectorAll(`:scope > .${WRAPPER_CLASS}`).forEach((el) => el.remove());
	for (const child of Array.from(container.children)) {
		child.removeClass(HIDDEN_CLASS);
	}
}

/** Shows the days of the week of the daily note in `view` in place of its title. */
function renderNavbar(app: App, view: MarkdownView): void {
	const container = getTitleContainer(view);
	if (!container) {
		return;
	}

	removeNavbar(container);
	const noteDate = getDailyNoteDate(view.file);
	if (noteDate === null) {
		return;
	}

	for (const child of Array.from(container.children)) {
		child.addClass(HIDDEN_CLASS);
	}

	// The wrapper is the size container that decides whether the weekday names fit.
	const wrapper = container.createDiv({ cls: WRAPPER_CLASS });
	const navbar = wrapper.createDiv({ cls: NAVBAR_CLASS });
	const noteDay = formatDailyNoteBasename(noteDate);
	const today = formatDailyNoteBasename(new Date());

	for (const date of getWeekDays(noteDate)) {
		const day = formatDailyNoteBasename(date);
		const path = getDailyNotePath(date);
		const button = navbar.createEl('button', {
			cls: 'senaev-week-navbar-day',
			attr: { 'aria-label': day },
		});
		// The weekday name is hidden when the header is narrow (mobile), leaving the day of the month.
		button.createSpan({ cls: 'senaev-week-navbar-weekday', text: `${formatWeekdayName(date)} ` });
		button.createSpan({ text: String(date.getDate()) });

		button.toggleClass('is-active', day === noteDay);
		button.toggleClass('is-today', day === today);
		button.toggleClass('is-missing', !(app.vault.getAbstractFileByPath(path) instanceof TFile));
		button.addEventListener('click', (event) => {
			const inNewTab = Keymap.isModEvent(event) !== false;
			if (day === noteDay && !inNewTab) {
				return;
			}

			// Opens the note like a `[[periodic/day/YYYY-MM-DD]]` link, which creates a missing one.
			void app.workspace.openLinkText(path, '', inNewTab);
		});
	}
}

function renderAllNavbars(app: App): void {
	for (const leaf of app.workspace.getLeavesOfType('markdown')) {
		if (leaf.view instanceof MarkdownView) {
			renderNavbar(app, leaf.view);
		}
	}
}

/**
 * Shows a navbar with the days of the week, from Monday to Sunday, in place of the title of every
 * daily note: the open note is highlighted, today is in the accent color, and a missing note is
 * dimmed. A click opens the note of that day, creating a missing one; with Ctrl or Cmd, in a new tab.
 */
export function registerWeekNavbar(plugin: Plugin): void {
	const { app } = plugin;
	const refresh = (): void => renderAllNavbars(app);

	app.workspace.onLayoutReady(() => {
		refresh();
		plugin.registerEvent(app.workspace.on('file-open', refresh));
		plugin.registerEvent(app.workspace.on('active-leaf-change', refresh));
		plugin.registerEvent(app.workspace.on('layout-change', refresh));
		// A note of the week that appears or disappears changes how its day looks.
		plugin.registerEvent(app.vault.on('create', refresh));
		plugin.registerEvent(app.vault.on('delete', refresh));
		plugin.registerEvent(app.vault.on('rename', refresh));
	});

	plugin.register(() => {
		for (const leaf of app.workspace.getLeavesOfType('markdown')) {
			const container = leaf.view instanceof MarkdownView ? getTitleContainer(leaf.view) : null;
			if (container) {
				removeNavbar(container);
			}
		}
	});
}
