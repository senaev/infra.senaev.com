import type { App, TFile } from 'obsidian';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

/**
 * `processFrontMatter` for a tap on a daily note widget. A tap leaves the focus where it was, often in
 * the editor of the note, and when Obsidian reloads a focused editor after the write, it scrolls to the
 * cursor, away from the widget. So the focus leaves the editor first.
 */
export function processFrontMatterFromWidget({ app, file, change }: {
	app: App;
	file: TFile;
	change: (frontmatter: JsonObject) => void;
}): Promise<void> {
	const focused = activeDocument.activeElement;
	if (focused?.instanceOf(HTMLElement) === true && focused.closest('.cm-editor') !== null) focused.blur();

	return app.fileManager.processFrontMatter(file, change);
}
