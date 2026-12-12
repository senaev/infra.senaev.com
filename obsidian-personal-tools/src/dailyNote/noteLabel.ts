import { App, setIcon } from 'obsidian';
import { attachInternalLink } from './internalLink';

export const NOTE_LABEL_CLASS = 'senaev-note-label';

/**
 * Appends `label` as plain text to `containerEl`, then a small link icon that opens `linkPath`. The
 * label looks the same in every state, as no visited-link style applies to it. Diary checks and
 * diary scores show their names this way.
 */
export function renderNoteLabel(app: App, containerEl: HTMLElement, label: string, linkPath: string): void {
	containerEl.createSpan({ cls: NOTE_LABEL_CLASS, text: label });
	const link = containerEl.createEl('a', { cls: `${NOTE_LABEL_CLASS}-link clickable-icon` });
	link.setAttribute('aria-label', 'Open note');
	setIcon(link, 'link');
	attachInternalLink(app, link, linkPath);
}
