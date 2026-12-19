import { App, Component, Modal, Setting } from 'obsidian';
import {
	CLOSED_EMOJI,
	PRIORITY_EMOJI,
	REMINDER_PRIORITIES,
	REMINDER_STATUSES,
	type ReminderFields,
	type ReminderPriority,
	type ReminderStatus,
} from 'senaev-utils/src/obsidianReminders/reminderLine';
import { validateRecurrence } from 'senaev-utils/src/obsidianReminders/reminderRecurrence';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { parseReminderDate } from './reminderDate';

const PRIORITY_LABELS: Record<ReminderPriority, string> = {
	highest: `${PRIORITY_EMOJI.highest} Highest`,
	high: `${PRIORITY_EMOJI.high} High`,
	medium: `${PRIORITY_EMOJI.medium} Medium`,
	normal: 'Normal',
	low: `${PRIORITY_EMOJI.low} Low`,
	lowest: `${PRIORITY_EMOJI.lowest} Lowest`,
};

const STATUS_LABELS: Record<ReminderStatus, string> = {
	open: 'Open',
	done: `${CLOSED_EMOJI.done} Done`,
	cancelled: `${CLOSED_EMOJI.cancelled} Skipped`,
};

/** The fields that the window edits. */
export type ReminderModalChanges = Pick<ReminderFields, 'status' | 'description' | 'priority' | 'date' | 'recurrence'>;

/** Saves the changes; returns an error message to show in the window, or `null` to close it. */
export type SaveReminder = (changes: ReminderModalChanges) => string | null | Promise<string | null>;

const DAY_FORMAT = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
let nextRadioGroupId = 0;

/**
 * The window to create or edit one reminder: description, priority, the date in words ("next week",
 * "15th of December") or as `YYYY-MM-DD`, recurrence in the words of the Tasks format, and status.
 */
export class ReminderModal extends Modal {
	private readonly listeners = new Component();
	private readonly changes: ReminderModalChanges;
	private dateText: string;
	private recurrenceText: string;

	constructor(
		app: App,
		private readonly options: { title: string; reminder: ReminderFields; save: SaveReminder },
	) {
		super(app);
		const { status, description, priority, date, recurrence } = options.reminder;
		this.changes = { status, description, priority, date, recurrence };
		this.dateText = date ?? '';
		this.recurrenceText = recurrence ?? '';
	}

	override onOpen(): void {
		this.listeners.load();
		const { contentEl } = this;
		this.titleEl.setText(this.options.title);
		contentEl.addClass('senaev-reminder-modal');

		new Setting(contentEl).setName('Description').addText((text) => {
			text.setValue(this.changes.description).onChange((value) => {
				this.changes.description = value.trim();
			});
			text.inputEl.addClass('senaev-reminder-modal-description');
			this.submitOnEnter(text.inputEl);
			window.setTimeout(() => text.inputEl.focus(), 0);
		});

		this.addRadioGroup({
			name: 'Priority',
			values: REMINDER_PRIORITIES,
			labels: PRIORITY_LABELS,
			selected: this.changes.priority,
			onChange: (priority) => { this.changes.priority = priority; },
		});

		const dateSetting = new Setting(contentEl).setName('Date');
		const showDate = (): void => {
			const day = this.readDate();
			dateSetting.setDesc(day === undefined ? 'Not a date' : day === null ? 'No date' : this.describeDay(day));
		};
		dateSetting.addText((text) => {
			text.setPlaceholder('Next week, 15th of December, 2027-01-31').setValue(this.dateText).onChange((value) => {
				this.dateText = value;
				showDate();
			});
			this.submitOnEnter(text.inputEl);
		});
		showDate();

		const recurrenceSetting = new Setting(contentEl).setName('Recurrence');
		const showRecurrence = (): void => {
			const text = this.recurrenceText.trim();
			recurrenceSetting.setDesc(text === '' ? 'Does not repeat' : validateRecurrence(text) ?? `Repeats ${text}`);
		};
		recurrenceSetting.addText((text) => {
			text.setPlaceholder('Every month, every 90 days when done').setValue(this.recurrenceText).onChange((value) => {
				this.recurrenceText = value;
				showRecurrence();
			});
			this.submitOnEnter(text.inputEl);
		});
		showRecurrence();

		this.addRadioGroup({
			name: 'Status',
			values: REMINDER_STATUSES,
			labels: STATUS_LABELS,
			selected: this.changes.status,
			onChange: (status) => { this.changes.status = status; },
		});

		const errorEl = contentEl.createDiv({ cls: 'senaev-reminder-modal-error' });
		this.showError = (message) => errorEl.setText(message);

		new Setting(contentEl)
			.addButton((button) => button.setButtonText('Cancel').onClick(() => this.close()))
			.addButton((button) => button.setButtonText('Save').setCta().onClick(() => void this.submit()));
	}

	override onClose(): void {
		this.listeners.unload();
		this.contentEl.empty();
	}

	private showError: (message: string) => void = () => {};

	private addRadioGroup<Value extends string>({ name, values, labels, selected, onChange }: {
		name: string;
		values: readonly Value[];
		labels: Record<Value, string>;
		selected: Value;
		onChange: (value: Value) => void;
	}): void {
		const setting = new Setting(this.contentEl).setName(name);
		const groupName = `senaev-reminder-option-${nextRadioGroupId++}`;
		setting.nameEl.id = `${groupName}-label`;
		const groupEl = setting.controlEl.createDiv({
			cls: 'senaev-reminder-modal-radios',
			attr: { role: 'radiogroup', 'aria-labelledby': setting.nameEl.id },
		});
		for (const value of values) {
			const labelEl = groupEl.createEl('label');
			const inputEl = labelEl.createEl('input', { type: 'radio', attr: { name: groupName, value } });
			inputEl.checked = value === selected;
			labelEl.append(labels[value]);
			this.listeners.registerDomEvent(inputEl, 'change', () => onChange(value));
		}
	}

	private submitOnEnter(inputEl: HTMLInputElement): void {
		this.listeners.registerDomEvent(inputEl, 'keydown', (event) => {
			if (event.key === 'Enter' && !event.isComposing) {
				event.preventDefault();
				void this.submit();
			}
		});
	}

	/** The date of the date field: a day, `null` when empty, `undefined` when it names no day. */
	private readDate(): DateString | null | undefined {
		const text = this.dateText.trim();

		return text === '' ? null : parseReminderDate(text, new Date()) ?? undefined;
	}

	private describeDay(day: DateString): string {
		const [year, month, date] = day.split('-').map(Number);

		return `${day}, ${DAY_FORMAT.format(new Date(year ?? 0, (month ?? 1) - 1, date ?? 1))}`;
	}

	private async submit(): Promise<void> {
		const date = this.readDate();
		const recurrence = this.recurrenceText.trim();

		if (date === undefined) {
			this.showError(`"${this.dateText.trim()}" is not a date.`);
			return;
		}

		const error = await this.options.save({
			...this.changes,
			date,
			recurrence: recurrence === '' ? null : recurrence,
		});

		if (error === null) {
			this.close();
		} else {
			this.showError(error);
		}
	}
}
