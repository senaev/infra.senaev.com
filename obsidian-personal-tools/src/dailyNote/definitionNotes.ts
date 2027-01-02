import type { App } from 'obsidian';
import type { ReminderNote } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { definesDailyNoteContent } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { DAILY_NOTE_FOLDER } from './dailyNotePath';

/** Daily notes, plugin files and hidden or package folders never define diary checks or scores. */
function isDefinitionNotePath(path: string): boolean {
	return !path.startsWith(DAILY_NOTE_FOLDER) && !path.startsWith('plugins/') &&
		!path.endsWith('.excalidraw.md') &&
		!path.split('/').slice(0, -1).some(segment => segment.startsWith('.') || segment === 'node_modules');
}

/** All check and score definition notes from the metadata cache. */
export function readDefinitionNotes(app: App): ReminderNote[] {
	const notes: ReminderNote[] = [];
	for (const file of app.vault.getMarkdownFiles()) {
		if (!isDefinitionNotePath(file.path)) continue;
		const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
		if (frontmatter && definesDailyNoteContent(frontmatter)) notes.push({ path: file.path, frontmatter });
	}
	return notes;
}
