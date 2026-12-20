import { App, Component, Keymap, MarkdownRenderChild, MarkdownRenderer, TFile, setIcon } from 'obsidian';
import {
	CLOSED_EMOJI,
	DUE_DATE_EMOJI,
	PRIORITY_EMOJI,
	RECURRENCE_EMOJI,
	type ReminderFields,
} from 'senaev-utils/src/obsidianReminders/reminderLine';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { isActiveDailyDateFromToday } from './activeDailyDate';
import { selectDailyReminders } from './dailyReminderSelection';
import type { IndexedReminder } from './noteReminders';
import type { ReminderIndex } from './reminderIndex';
import { editReminderInNote } from './reminderCommands';
import { clickedStatus, expectLine, processReminderLine, showError, statusChangedLines } from './reminderLineWrites';

const LIST_CLASS = 'senaev-reminder-list';

function fieldsText({ priority, recurrence, dueDate, status, closedDate }: ReminderFields): string {
	return [
		PRIORITY_EMOJI[priority],
		recurrence === null ? '' : `${RECURRENCE_EMOJI} ${recurrence}`,
		dueDate === null ? '' : `${DUE_DATE_EMOJI} ${dueDate}`,
		closedDate === null || status === 'open' ? '' : `${CLOSED_EMOJI[status]} ${closedDate}`,
	].filter((part) => part !== '').join(' ');
}

/** Links in the description open on click; the widgets of the editor do not handle them. */
function openLinksOnClick({ app, component, el, sourcePath }: {
	app: App;
	component: Component;
	el: HTMLElement;
	sourcePath: string;
}): void {
	component.registerDomEvent(el, 'click', (event) => {
		const target = event.target as Node | null;
		const link = target?.instanceOf(HTMLElement) ? target.closest<HTMLAnchorElement>('a.internal-link') : null;
		const href = link?.dataset.href ?? link?.getAttribute('href');

		if (!href) return;

		event.preventDefault();
		event.stopPropagation();
		void app.workspace.openLinkText(href, sourcePath, Keymap.isModEvent(event));
	});
}

/**
 * The reminder list of a daily note, the one that the ```tasks``` block of the Tasks plugin showed:
 * a checkbox, the description, the fields, the note it is in and an edit button for each reminder.
 * It draws again when the reminders it lists change or when a new local day begins.
 */
export class DailyReminderList extends MarkdownRenderChild {
	private key: string | null = null;
	private items: Component | null = null;
	private readonly app: App;
	private readonly index: ReminderIndex;
	private readonly noteDate: DateString;

	constructor({ app, index, containerEl, noteDate }: {
		app: App;
		index: ReminderIndex;
		containerEl: HTMLElement;
		/** `YYYY-MM-DD` of the daily note. */
		noteDate: DateString;
	}) {
		super(containerEl);
		this.app = app;
		this.index = index;
		this.noteDate = noteDate;
	}

	override onload(): void {
		this.containerEl.addClass(LIST_CLASS);
		this.register(this.index.onChange(() => this.render()));

		const { win, doc } = this.containerEl;
		let timer: number | undefined;
		const refresh = () => {
			win.clearTimeout(timer);
			this.render();
			const now = new Date();
			const midnight = new Date(now);
			midnight.setHours(24, 0, 0, 0);
			timer = win.setTimeout(refresh, midnight.getTime() - now.getTime());
		};

		this.register(() => win.clearTimeout(timer));
		this.registerDomEvent(win, 'focus', refresh);
		this.registerDomEvent(doc, 'visibilitychange', () => {
			if (doc.visibilityState === 'visible') refresh();
		});
		refresh();
	}

	/** The list and its listeners leave the page with the plugin. */
	override onunload(): void {
		this.containerEl.empty();
	}

	private render(): void {
		const reminders = this.index.isReady
			? selectDailyReminders(this.index.all(), {
				noteDate: this.noteDate,
				isActiveNote: isActiveDailyDateFromToday(this.noteDate),
			})
			: null;
		const key = reminders === null ? 'loading' : JSON.stringify(reminders.map(({ path, line, raw }) => [path, line, raw]));

		if (key === this.key) return;

		this.key = key;
		if (this.items) this.removeChild(this.items);
		this.items = this.addChild(new Component());
		this.containerEl.empty();

		if (reminders === null) {
			this.containerEl.createDiv({ cls: `${LIST_CLASS}-loading`, text: 'Loading reminders…' });
			return;
		}

		const listEl = this.containerEl.createEl('ul', { cls: 'contains-task-list' });
		for (const reminder of reminders) this.renderItem({ listEl, reminder, component: this.items });
	}

	private renderItem({ listEl, reminder: { path, line, raw, reminder }, component }: {
		listEl: HTMLElement;
		reminder: IndexedReminder;
		/** Owns the rendered Markdown of the description. */
		component: Component;
	}): void {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;

		const itemEl = listEl.createEl('li', { cls: `${LIST_CLASS}-item task-list-item` });
		itemEl.dataset.status = reminder.status;

		const checkboxEl = itemEl.createSpan({ cls: `${LIST_CLASS}-checkbox` });
		const checkbox = checkboxEl.createEl('input', { type: 'checkbox' });
		checkbox.checked = reminder.status !== 'open';
		component.registerDomEvent(checkbox, 'click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			void processReminderLine(this.app, {
				file,
				line,
				transform: expectLine(raw, (text) => statusChangedLines(text, clickedStatus(reminder.status))),
			}).then(showError);
		});

		const descriptionEl = itemEl.createSpan({ cls: `${LIST_CLASS}-description` });
		void MarkdownRenderer.render(this.app, reminder.description, descriptionEl, path, component);
		openLinksOnClick({ app: this.app, component, el: descriptionEl, sourcePath: path });

		const fields = fieldsText(reminder);
		if (fields !== '') {
			itemEl.append(' ');
			itemEl.createSpan({ cls: `${LIST_CLASS}-fields`, text: fields });
		}

		itemEl.append(' ');
		this.renderNoteLink({ component, itemEl, file, line });

		itemEl.append(' ');
		const editEl = itemEl.createEl('a', { cls: `${LIST_CLASS}-edit clickable-icon` });
		editEl.setAttribute('aria-label', 'Edit reminder');
		setIcon(editEl, 'pencil');
		component.registerDomEvent(editEl, 'click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			editReminderInNote(this.app, { file, line, raw });
		});
	}

	/** The note of the reminder; a click opens it on the reminder line. */
	private renderNoteLink({ component, itemEl, file, line }: {
		component: Component;
		itemEl: HTMLElement;
		file: TFile;
		line: number;
	}): void {
		const linkEl = itemEl.createEl('a', { cls: `${LIST_CLASS}-note internal-link`, text: file.basename });
		component.registerDomEvent(linkEl, 'click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			void this.app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file, { eState: { line } });
		});
	}
}
