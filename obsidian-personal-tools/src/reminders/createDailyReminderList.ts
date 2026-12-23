import { Component, Keymap, MarkdownRenderChild, MarkdownRenderer, Notice, setIcon, TFile, type App } from 'obsidian';
import { serializeReminderMetadata } from 'senaev-utils/src/obsidianReminders/reminderLine';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isActiveDailyDateFromToday } from './activeDailyDate';
import { applyReminderUpdateToListedReminder } from './applyReminderUpdateToListedReminder';
import { getReminderEditUpdate } from './getReminderEditUpdate';
import type { IndexedReminder } from './noteReminders';
import { ReminderModal } from './reminderModal';
import { selectDailyReminders } from './selectDailyReminders';
import { toggleClickedReminderInNote } from './toggleClickedReminderInNote';
import type { VaultRemindersIndex } from './vaultRemindersIndex';

function openEditWindow({ app, file, entry }: { app: App; file: TFile; entry: IndexedReminder }): void {
	const { reminder } = entry;
	new ReminderModal(app, {
		title: 'Edit reminder',
		reminder,
		save: async (changes) => {
			try {
				const update = getReminderEditUpdate(reminder, changes);
				await app.vault.process(file, (content) => applyReminderUpdateToListedReminder({ content, entry, update }));
				return null;
			} catch (error) {
				return stringifyUnknownError(error);
			}
		},
	}).open();
}

function renderReminder({ app, component, listEl, entry }: {
	app: App;
	component: Component;
	listEl: HTMLElement;
	entry: IndexedReminder;
}): void {
	const { path, line, reminder } = entry;
	const file = app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) return;

	const item = listEl.createEl('li', { cls: 'senaev-daily-reminder' });
	item.toggleClass('is-closed', reminder.status !== 'open');
	const checkbox = item.createEl('input', { type: 'checkbox', cls: 'senaev-daily-reminder-checkbox' });
	checkbox.checked = reminder.status !== 'open';
	checkbox.setAttribute('aria-label', reminder.description);
	component.registerDomEvent(checkbox, 'click', (event) => {
		// The list draws the new status when the index reads the changed note.
		event.preventDefault();
		event.stopPropagation();
		void app.vault.process(file, (content) => toggleClickedReminderInNote({ content, entry, event }))
			.catch((error: unknown) => new Notice(stringifyUnknownError(error)));
	});
	const description = item.createSpan({ cls: 'senaev-daily-reminder-description' });
	void MarkdownRenderer.render(app, reminder.description, description, path, component).catch(() => {
		description.setText(reminder.description);
	});
	component.registerDomEvent(description, 'click', (event) => {
		const target = event.target as Node | null;
		const link = target?.instanceOf(HTMLElement) ? target.closest<HTMLAnchorElement>('a.internal-link') : null;
		const href = link?.dataset.href;
		if (href === undefined) return;

		event.preventDefault();
		event.stopPropagation();
		void app.workspace.openLinkText(href, path, Keymap.isModEvent(event));
	});

	const fields = serializeReminderMetadata(reminder);
	if (fields !== '') {
		item.append(' ');
		item.createSpan({ cls: 'senaev-daily-reminder-fields', text: fields });
	}
	item.append(' ');
	const source = item.createEl('a', { cls: 'internal-link', text: file.basename, href: file.path });
	component.registerDomEvent(source, 'click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file, { eState: { line } });
	});

	item.append(' ');
	const editButton = item.createEl('button', {
		cls: 'clickable-icon senaev-daily-reminder-edit',
		attr: { type: 'button', 'aria-label': 'Edit reminder' },
	});
	setIcon(editButton, 'pencil');
	component.registerDomEvent(editButton, 'click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		openEditWindow({ app, file, entry });
	});
}

export function createDailyReminderList({ app, index, noteDate, doc }: {
	app: App;
	index: VaultRemindersIndex;
	noteDate: DateString;
	doc: Document;
}): MarkdownRenderChild {
	const container = doc.createElement('div');
	container.addClass('senaev-daily-reminders');
	const child = new MarkdownRenderChild(container);
	const { win } = container;
	let entries: Component | null = null;
	let previousKey: string | undefined;

	const render = () => {
		const reminders = index.isReady ? selectDailyReminders(index.all(), {
			noteDate,
			isTodayOrLater: isActiveDailyDateFromToday(noteDate),
		}) : null;
		const key = JSON.stringify(reminders?.map(({ path, line, raw }) => [path, line, raw]) ?? null);
		if (key === previousKey) return;
		previousKey = key;

		if (entries !== null) child.removeChild(entries);
		entries = null;
		container.empty();
		if (reminders === null) {
			container.setText('Loading reminders…');
			return;
		}
		if (reminders.length === 0) return;

		entries = child.addChild(new Component());
		const listEl = container.createEl('ul');
		for (const entry of reminders) renderReminder({ app, component: entries, listEl, entry });
	};

	let timer: number | undefined;
	const refresh = () => {
		win.clearTimeout(timer);
		const now = new Date();
		const midnight = new Date(now);
		midnight.setHours(24, 0, 0, 0);
		timer = win.setTimeout(refresh, midnight.getTime() - now.getTime());
		render();
	};
	child.register(() => win.clearTimeout(timer));
	child.registerDomEvent(win, 'focus', refresh);
	child.registerDomEvent(doc, 'visibilitychange', () => {
		if (doc.visibilityState === 'visible') refresh();
	});
	child.register(index.onChange(render));
	refresh();
	return child;
}
