import { App, Notice, TFile } from 'obsidian';
import { attachInternalLink } from '../dailyNote/internalLink';
import { HOW_I_FEEL_NOTE, HOW_I_FEEL_PROPERTY, HOW_I_FEEL_SCORES } from './howIFeelScore';

export const HOW_I_FEEL_CLASS = 'senaev-how-i-feel';
const SELECTED_CLASS = 'is-selected';

function markSelected(buttons: readonly HTMLButtonElement[], score: number | undefined): void {
	buttons.forEach((button, index) => button.toggleClass(SELECTED_CLASS, index === score));
}

/**
 * Renders `🩺 How I feel` and the scores 0–10 into `containerEl`. A click writes the score to the
 * `how-i-feel` property of `file`; a click on the selected score removes the property.
 */
export function renderHowIFeelSelector(app: App, containerEl: HTMLElement, file: TFile, score: number | undefined): void {
	containerEl.empty();
	containerEl.addClass(HOW_I_FEEL_CLASS);

	const link = containerEl.createEl('a', { cls: 'internal-link', text: HOW_I_FEEL_NOTE });
	attachInternalLink(app, link, HOW_I_FEEL_NOTE);

	const scoresEl = containerEl.createDiv({ cls: `${HOW_I_FEEL_CLASS}-scores` });
	let selected = score;
	const buttons = HOW_I_FEEL_SCORES.map((value) => scoresEl.createEl('button', { text: String(value) }));
	markSelected(buttons, selected);

	buttons.forEach((button, value) => {
		button.addEventListener('mousedown', (evt) => evt.preventDefault());
		button.addEventListener('click', (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
			const next = value === selected ? undefined : value;
			const previous = selected;
			selected = next;
			markSelected(buttons, selected);

			void app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
				if (next === undefined) {
					delete frontmatter[HOW_I_FEEL_PROPERTY];
				} else {
					frontmatter[HOW_I_FEEL_PROPERTY] = next;
				}
			}).catch((error: unknown) => {
				console.error('Could not save how I feel', error);
				selected = previous;
				markSelected(buttons, selected);
				new Notice('Could not save how I feel. See console for details.');
			});
		});
	});
}
