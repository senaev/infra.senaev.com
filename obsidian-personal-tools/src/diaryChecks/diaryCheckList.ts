import { App, Notice, TFile } from 'obsidian';
import {
	diaryCheckLinkPath,
	readDiaryCheckValue,
	type DiaryCheck,
	type DiaryCheckValue,
} from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { processFrontMatterWithoutScroll } from '../dailyNote/frontmatterWriteWithoutScroll';
import { renderNoteLabel } from '../dailyNote/noteLabel';
import { DIARY_CHECK_CANCELLED_COLOR, DIARY_CHECK_DONE_COLOR } from './diaryCheckColors';

const LIST_CLASS = 'senaev-diary-checks';
const SELECTED_CLASS = 'is-selected';


/**
 * The state for the CSS. Not `data-task`: themes strike through a whole cancelled task item, and here
 * that would strike through the switch too.
 */
function habitState(value: DiaryCheckValue): string {
	if (value === true) return 'done';
	if (value === false) return 'cancelled';
	return 'open';
}

/**
 * Renders `habits` of `dailyNote` as a list. In front of each habit, a two-part bar like the metric
 * selector: ✓ marks it done, ✕ marks it cancelled, and a click on the selected part clears it. The value
 * is written to the property of the habit in the frontmatter of `dailyNote`: `true`, `false`, or empty
 * (a cleared habit keeps its property). `day` is the `YYYY-MM-DD` of the daily note, for heading links.
 */
export function renderDiaryCheckList(
	app: App,
	containerEl: HTMLElement,
	dailyNote: TFile,
	day: string,
	habits: readonly DiaryCheck[],
	frontmatter: Readonly<JsonObject> | undefined,
): void {
	containerEl.empty();
	const listEl = containerEl.createEl('ul', { cls: LIST_CLASS });

	for (const habit of habits) {
		let value = readDiaryCheckValue(habit, frontmatter) ?? null;

		const itemEl = listEl.createEl('li', { cls: `${LIST_CLASS}-item` });
		const switchEl = itemEl.createDiv({ cls: `${LIST_CLASS}-switch` });
		const options: { option: boolean; label: string; text: string; color: string }[] = [
			{ option: true, label: 'Done', text: '✓', color: DIARY_CHECK_DONE_COLOR },
			{ option: false, label: 'Cancelled', text: '✕', color: DIARY_CHECK_CANCELLED_COLOR },
		];
		const buttons = options.map(({ label, text, color }) => {
			const button = switchEl.createEl('button', { text });
			button.setAttribute('aria-label', label);
			button.style.setProperty('--senaev-diary-check-color', color);
			return button;
		});

		// The link icon opens the note, or its heading of the day.
		renderNoteLabel(app, itemEl, habit.label, diaryCheckLinkPath(habit, day));

		const show = (): void => {
			itemEl.dataset.habit = habitState(value);
			buttons.forEach((button, index) => button.toggleClass(SELECTED_CLASS, options[index]?.option === value));
		};
		show();

		const save = (next: DiaryCheckValue): void => {
			const previous = value;
			value = next;
			show();

			void processFrontMatterWithoutScroll({
				app,
				file: dailyNote,
				change: (data: JsonObject) => {
					data[habit.property] = next;
				},
			}).catch((error: unknown) => {
				console.error('Could not save diary check', habit.property, error);
				value = previous;
				show();
				new Notice(`Could not save ${habit.property}. See console for details.`);
			});
		};

		buttons.forEach((button, index) => {
			const option = options[index]?.option ?? null;
			button.addEventListener('mousedown', (evt) => evt.preventDefault());
			button.addEventListener('click', (evt) => {
				evt.preventDefault();
				evt.stopPropagation();
				save(value === option ? null : option);
			});
		});
	}
}
