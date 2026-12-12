import type { MarkdownView } from 'obsidian';
import type { EditorView } from '@codemirror/view';

/** The CodeMirror view behind an editor; Obsidian does not type it. */
export function getEditorView(view: MarkdownView): EditorView | null {
	return (view.editor as unknown as { cm?: EditorView } | undefined)?.cm ?? null;
}
