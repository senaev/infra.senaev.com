import { editorInfoField, type App, type TFile } from 'obsidian';
import { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { QuietScrollNotes } from './quietScrollNotes';

const quietNotes = new QuietScrollNotes();

/**
 * `processFrontMatter` for a tap on a widget: the editor of the note stays where it is instead of
 * scrolling to the cursor when Obsidian reloads the note.
 */
export function processFrontMatterWithoutScroll({ app, file, change }: {
	app: App;
	file: TFile;
	change: (frontmatter: JsonObject) => void;
}): Promise<void> {
	return quietNotes.keepQuietDuring(file.path, () => app.fileManager.processFrontMatter(file, change));
}

/** Drops the scrolls to the cursor of a note that a widget is writing to. */
export const keepScrollOnWidgetWrites: Extension = EditorView.scrollHandler.of((view) => {
	const path = view.state.field(editorInfoField, false)?.file?.path;

	return path !== undefined && quietNotes.isQuiet(path);
});
