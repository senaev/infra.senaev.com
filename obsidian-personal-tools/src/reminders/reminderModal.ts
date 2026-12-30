import { Component, Modal, Setting, type App } from 'obsidian';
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
import { dateStringToUtcDate } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { ReminderEditChanges } from './getReminderEditUpdate';
import { parseArbitraryDueDate } from './parseArbitraryDueDate';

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
	cancelled: `${CLOSED_EMOJI.cancelled} Cancelled`,
};

const DAY_FORMAT = new Intl.DateTimeFormat(undefined, {
	timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
});

const FIELD_CLASS = 'senaev-reminder-modal-field';

let nextRadioGroupId = 0;

export class ReminderModal extends Modal {
	private readonly listeners = new Component();
	private readonly fields: Pick<ReminderEditChanges, 'status' | 'description' | 'priority'>;
	private dateText: string;
	private recurrenceText: string;
	private isSaving = false;

	constructor(
		app: App,
		private readonly options: {
			title: string;
			reminder: ReminderFields;
			/** Returns an error message, or `null` when the reminder is saved. */
			save: (changes: ReminderEditChanges) => string | null | Promise<string | null>;
		},
	) {
		super(app);
		const { status, description, priority, dueDate, recurrence } = options.reminder;
		this.fields = { status, description, priority };
		this.dateText = dueDate ?? '';
		this.recurrenceText = recurrence ?? '';
	}

	override onOpen(): void {
		this.listeners.load();
		const { contentEl } = this;
		this.titleEl.setText(this.options.title);
		contentEl.addClass('senaev-reminder-modal');

		const errorEl = contentEl.createDiv({ cls: 'senaev-reminder-modal-error', attr: { role: 'alert' } });
		const submit = () => void this.submit(errorEl);

		new Setting(contentEl).setClass(FIELD_CLASS).setName('Description').addText((text) => {
			text.setValue(this.fields.description).onChange((value) => { this.fields.description = value; });
			this.submitOnEnter(text.inputEl, submit);
			text.inputEl.focus();
		});

		this.addRadioGroup({
			name: 'Priority',
			values: REMINDER_PRIORITIES,
			labels: PRIORITY_LABELS,
			selected: this.fields.priority,
			onChange: (priority) => { this.fields.priority = priority; },
		});

		const dateSetting = new Setting(contentEl).setClass(FIELD_CLASS).setName('Due date');
		const showDate = (): void => {
			const text = this.dateText.trim();
			if (text === '') {
				dateSetting.setDesc('No due date');
				return;
			}
			const day = parseArbitraryDueDate(text, new Date());
			dateSetting.setDesc(day === null ? 'Enter a valid date' : `${day}, ${DAY_FORMAT.format(dateStringToUtcDate(day))}`);
		};
		dateSetting.addText((text) => {
			text.setPlaceholder('Next week or 2027-01-31').setValue(this.dateText).onChange((value) => {
				this.dateText = value;
				showDate();
			});
			this.submitOnEnter(text.inputEl, submit);
		});
		showDate();

		const recurrenceSetting = new Setting(contentEl).setClass(FIELD_CLASS).setName('Recurrence');
		const showRecurrence = (): void => {
			const text = this.recurrenceText.trim();
			recurrenceSetting.setDesc(text === '' ? 'Does not repeat' : validateRecurrence(text) ?? `Repeats ${text}`);
		};
		recurrenceSetting.addText((text) => {
			text.setPlaceholder('Every month').setValue(this.recurrenceText).onChange((value) => {
				this.recurrenceText = value;
				showRecurrence();
			});
			this.submitOnEnter(text.inputEl, submit);
		});
		showRecurrence();

		this.addRadioGroup({
			name: 'Status',
			values: REMINDER_STATUSES,
			labels: STATUS_LABELS,
			selected: this.fields.status,
			onChange: (status) => { this.fields.status = status; },
		});

		contentEl.append(errorEl);
		new Setting(contentEl)
			.setClass('senaev-reminder-modal-buttons')
			.addButton((button) => button.setButtonText('Cancel').onClick(() => this.close()))
			.addButton((button) => button.setButtonText('Save').setCta().onClick(submit));
	}

	override onClose(): void {
		this.listeners.unload();
		this.contentEl.empty();
	}

	private addRadioGroup<Value extends string>({ name, values, labels, selected, onChange }: {
		name: string;
		values: readonly Value[];
		labels: Record<Value, string>;
		selected: Value;
		onChange: (value: Value) => void;
	}): void {
		const setting = new Setting(this.contentEl).setClass(FIELD_CLASS).setName(name);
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

	private submitOnEnter(inputEl: HTMLInputElement, submit: () => void): void {
		this.listeners.registerDomEvent(inputEl, 'keydown', (event) => {
			if (event.key === 'Enter' && !event.isComposing) {
				event.preventDefault();
				submit();
			}
		});
	}

	private async submit(errorEl: HTMLElement): Promise<void> {
		if (this.isSaving) return;

		const dateText = this.dateText.trim();
		const dueDate = dateText === '' ? null : parseArbitraryDueDate(dateText, new Date());
		if (dateText !== '' && dueDate === null) {
			errorEl.setText('Enter a valid due date.');
			return;
		}

		this.isSaving = true;
		const error = await this.options.save({
			...this.fields,
			description: this.fields.description.trim(),
			dueDate,
			recurrence: this.recurrenceText.trim() || null,
		});
		this.isSaving = false;
		if (error === null) {
			this.close();
			return;
		}
		errorEl.setText(error);
	}
}
