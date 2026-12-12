import { App, Notice, TFile, setIcon } from 'obsidian';
import { diaryScoreValueQuality, type DiaryScore } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { diaryScoreQualityColor } from 'senaev-utils/src/obsidianDailyNotes/diaryScoreColor';
import { attachInternalLink } from '../dailyNote/internalLink';

const SELECTOR_CLASS = 'senaev-diary-score';
const SELECTED_CLASS = 'is-selected';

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

	// As in the diary checks: the name is plain text, and a link icon after it opens the score note.
	const target = metric.notePath.replace(/\.md$/i, '');
	const titleEl = containerEl.createDiv({ cls: `${SELECTOR_CLASS}-title` });
	titleEl.createSpan({ cls: `${SELECTOR_CLASS}-name`, text: target.slice(target.lastIndexOf('/') + 1) });
	const link = titleEl.createEl('a', { cls: `${SELECTOR_CLASS}-link clickable-icon` });
	link.setAttribute('aria-label', 'Open note');
	setIcon(link, 'link');
	attachInternalLink(app, link, target);

	const valuesEl = containerEl.createDiv({ cls: `${SELECTOR_CLASS}-values` });
	const values = Array.from({ length: metric.max - metric.min + 1 }, (_, index) => metric.min + index);
	const buttons = values.map((option) => {
		const button = valuesEl.createEl('button', { text: String(option) });
		// Dark red for the worst value, through yellow, to dark green for the best; the CSS shows it on hover and selection.
		const color = diaryScoreQualityColor(diaryScoreValueQuality(metric, option));
		button.style.setProperty('--senaev-diary-score-color', color.background);
		button.style.setProperty('--senaev-diary-score-text', color.darkText ? 'black' : 'white');
		return button;
	});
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
			void app.fileManager.processFrontMatter(dailyNote, (frontmatter: Record<string, unknown>) => {
				frontmatter[metric.property] = next ?? null;
			}).catch((error: unknown) => {
				console.error('Could not save diary score', metric.property, error);
				selected = previous;
				markSelected();
				new Notice(`Could not save ${metric.property}. See console for details.`);
			});
		});
	});
}
