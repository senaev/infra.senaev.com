import { App, Notice, TFile } from 'obsidian';
import { readDailyHabitValue, type DailyHabit, type DailyHabitValue } from 'senaev-utils/src/obsidianDailyNotes/dailyHabits';
import { attachInternalLink } from '../dailyNote/internalLink';

const LIST_CLASS = 'senaev-daily-habits';

/** The task status character that themes style: done, cancelled, open. */
function taskStatus(value: DailyHabitValue): string {
	if (value === true) return 'x';
	if (value === false) return '-';
	return ' ';
}

/** What the box shows: ✓ done, ✕ skipped, nothing while not marked. */
function boxMark(value: DailyHabitValue): string {
	if (value === true) return '✓';
	if (value === false) return '✕';
	return '';
}

/**
 * Renders `habits` of `dailyNote` as a task list. The box marks a habit done, the ✕ button marks it
 * skipped, and a click on the current state clears it. The value is written to the property of the habit
 * in the frontmatter of `dailyNote`; a cleared habit keeps its property with an empty value.
 */
export function renderDailyHabitList(
	app: App,
	containerEl: HTMLElement,
	dailyNote: TFile,
	habits: readonly DailyHabit[],
	frontmatter: Readonly<Record<string, unknown>> | undefined,
): void {
	containerEl.empty();
	const listEl = containerEl.createEl('ul', { cls: LIST_CLASS });

	for (const habit of habits) {
		let value = readDailyHabitValue(habit, frontmatter) ?? null;

		const itemEl = listEl.createEl('li', { cls: `${LIST_CLASS}-item` });
		// A box of our own: the theme styles task checkboxes only inside the note text, not in the widgets.
		const box = itemEl.createEl('button', { cls: `${LIST_CLASS}-box` });
		box.setAttribute('role', 'checkbox');

		const target = habit.notePath.replace(/\.md$/i, '');
		const link = itemEl.createEl('a', { cls: 'internal-link', text: target.slice(target.lastIndexOf('/') + 1) });
		attachInternalLink(app, link, target);

		const skip = itemEl.createEl('button', { cls: `${LIST_CLASS}-skip clickable-icon`, text: '✕' });
		skip.setAttribute('aria-label', 'Skipped');

		const show = (): void => {
			itemEl.dataset.task = taskStatus(value);
			box.setText(boxMark(value));
			box.setAttribute('aria-checked', value === true ? 'true' : 'false');
			skip.toggleClass('is-active', value === false);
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

		for (const element of [box, skip]) {
			element.addEventListener('mousedown', (evt) => evt.preventDefault());
		}
		box.addEventListener('click', (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
			save(value === true ? null : true);
		});
		skip.addEventListener('click', (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
			save(value === false ? null : false);
		});
	}
}
