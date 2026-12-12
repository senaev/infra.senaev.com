import { App, Notice, TFile, setIcon } from 'obsidian';
import {
	dailyHabitLinkPath,
	readDailyHabitValue,
	type DailyHabit,
	type DailyHabitValue,
} from 'senaev-utils/src/obsidianDailyNotes/dailyHabits';
import { dailyMetricQualityColor } from 'senaev-utils/src/obsidianDailyNotes/dailyMetricColor';
import { attachInternalLink } from '../dailyNote/internalLink';

const LIST_CLASS = 'senaev-daily-habits';
const SELECTED_CLASS = 'is-selected';

/** The green and the red of the daily metric gradient, near its ends. */
const DONE_COLOR = dailyMetricQualityColor(0.9);
const SKIPPED_COLOR = dailyMetricQualityColor(0.1);

/**
 * The state for the CSS. Not `data-task`: themes strike through a whole cancelled task item, and here
 * that would strike through the switch too.
 */
function habitState(value: DailyHabitValue): string {
	if (value === true) return 'done';
	if (value === false) return 'skipped';
	return 'open';
}

/**
 * Renders `habits` of `dailyNote` as a list. In front of each habit, a two-part bar like the metric
 * selector: ✓ marks it done, ✕ marks it skipped, and a click on the selected part clears it. The value
 * is written to the property of the habit in the frontmatter of `dailyNote`: `true`, `false`, or empty
 * (a cleared habit keeps its property). `day` is the `YYYY-MM-DD` of the daily note, for heading links.
 */
export function renderDailyHabitList(
	app: App,
	containerEl: HTMLElement,
	dailyNote: TFile,
	day: string,
	habits: readonly DailyHabit[],
	frontmatter: Readonly<Record<string, unknown>> | undefined,
): void {
	containerEl.empty();
	const listEl = containerEl.createEl('ul', { cls: LIST_CLASS });

	for (const habit of habits) {
		let value = readDailyHabitValue(habit, frontmatter) ?? null;

		const itemEl = listEl.createEl('li', { cls: `${LIST_CLASS}-item` });
		const switchEl = itemEl.createDiv({ cls: `${LIST_CLASS}-switch` });
		const options: { option: boolean; label: string; text: string; color: string }[] = [
			{ option: true, label: 'Done', text: '✓', color: DONE_COLOR.background },
			{ option: false, label: 'Skipped', text: '✕', color: SKIPPED_COLOR.background },
		];
		const buttons = options.map(({ label, text, color }) => {
			const button = switchEl.createEl('button', { text });
			button.setAttribute('aria-label', label);
			button.style.setProperty('--senaev-daily-habit-color', color);
			return button;
		});

		// The label is plain text, the same in every state; a link icon after it opens the note (or its
		// heading of the day), so no visited-link style changes how the label looks.
		itemEl.createSpan({ cls: `${LIST_CLASS}-name`, text: habit.label });
		const link = itemEl.createEl('a', { cls: `${LIST_CLASS}-link clickable-icon` });
		link.setAttribute('aria-label', 'Open note');
		setIcon(link, 'link');
		attachInternalLink(app, link, dailyHabitLinkPath(habit, day));

		const show = (): void => {
			itemEl.dataset.habit = habitState(value);
			buttons.forEach((button, index) => button.toggleClass(SELECTED_CLASS, options[index]?.option === value));
		};
		show();

		const save = (next: DailyHabitValue): void => {
			const previous = value;
			value = next;
			show();

			void app.fileManager.processFrontMatter(dailyNote, (data: Record<string, unknown>) => {
				data[habit.property] = next;
			}).catch((error: unknown) => {
				console.error('Could not save daily habit', habit.property, error);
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
