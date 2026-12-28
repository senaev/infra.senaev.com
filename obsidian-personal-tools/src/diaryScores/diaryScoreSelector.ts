import { App, Notice, TFile } from 'obsidian';
import {
	DIARY_SCORE_MAX,
	DIARY_SCORE_MIN,
	diaryScoreValueQuality,
	type DiaryScore,
} from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { diaryScoreQualityColor } from 'senaev-utils/src/obsidianDailyNotes/diaryScoreColor';
import { readDiaryScoreDescriptions } from 'senaev-utils/src/obsidianDailyNotes/diaryScoreNote';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { processFrontMatterWithoutScroll } from '../dailyNote/frontmatterWriteWithoutScroll';
import { renderNoteLabel } from '../dailyNote/noteLabel';

const SELECTOR_CLASS = 'senaev-diary-score';
const SELECTED_CLASS = 'is-selected';

/**
 * Gives each value button the description of its value from the table in the note of `metric` as a
 * tooltip (`aria-label`, as the diary checks have "Done" and "Cancelled"). A value without a row gets none.
 */
function showDescriptions(app: App, metric: DiaryScore, values: readonly number[], buttons: readonly HTMLButtonElement[]): void {
	const file = app.vault.getAbstractFileByPath(metric.notePath);
	if (!(file instanceof TFile)) return;

	void app.vault.cachedRead(file).then((text) => {
		const descriptions = readDiaryScoreDescriptions(text);
		buttons.forEach((button, index) => {
			const description = descriptions.get(values[index] ?? Number.NaN);
			if (description !== undefined) button.setAttribute('aria-label', description);
		});
	}).catch((error: unknown) => {
		console.error('Could not read diary score descriptions', metric.notePath, error);
	});
}

/**
 * Renders the name of `metric` with a link icon to its note, and under it a button for each of its values. A click
 * writes the value to the metric property of `dailyNote`; a click on the selected value empties it.
 */
export function renderDiaryScoreSelector(
	app: App,
	containerEl: HTMLElement,
	dailyNote: TFile,
	metric: DiaryScore,
	value: number | undefined,
): void {
	containerEl.empty();
	containerEl.addClass(SELECTOR_CLASS);

	const target = metric.notePath.replace(/\.md$/i, '');
	const titleEl = containerEl.createDiv({ cls: `${SELECTOR_CLASS}-title` });
	renderNoteLabel(app, titleEl, target.slice(target.lastIndexOf('/') + 1), target);

	const valuesEl = containerEl.createDiv({ cls: `${SELECTOR_CLASS}-values` });
	const values = Array.from({ length: DIARY_SCORE_MAX - DIARY_SCORE_MIN + 1 }, (_, index) => DIARY_SCORE_MIN + index);
	const buttons = values.map((option) => {
		const button = valuesEl.createEl('button', { text: String(option) });
		// Dark red for the worst value, through yellow, to dark green for the best; the CSS shows it on hover and selection.
		const color = diaryScoreQualityColor(diaryScoreValueQuality(metric, option));
		button.style.setProperty('--senaev-diary-score-color', color.background);
		button.style.setProperty('--senaev-diary-score-text', color.darkText ? 'black' : 'white');
		return button;
	});
	showDescriptions(app, metric, values, buttons);

	let selected = value;
	const markSelected = (): void => {
		buttons.forEach((button, index) => button.toggleClass(SELECTED_CLASS, values[index] === selected));
	};
	markSelected();

	buttons.forEach((button, index) => {
		const option = values[index];
		button.addEventListener('mousedown', (evt) => evt.preventDefault());
		button.addEventListener('click', (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
			const previous = selected;
			const next = option === selected ? undefined : option;
			selected = next;
			markSelected();

			// Cleared, the property stays empty: the note shows a selector only for the scores it has.
			void processFrontMatterWithoutScroll({
				app,
				file: dailyNote,
				change: (frontmatter: JsonObject) => {
					frontmatter[metric.property] = next ?? null;
				},
			}).catch((error: unknown) => {
				console.error('Could not save diary score', metric.property, error);
				selected = previous;
				markSelected();
				new Notice(`Could not save ${metric.property}. See console for details.`);
			});
		});
	});
}
