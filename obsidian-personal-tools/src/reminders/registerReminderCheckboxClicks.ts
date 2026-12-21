import { ViewPlugin, type EditorView } from '@codemirror/view';
import { Component, editorInfoField, Notice, type Plugin } from 'obsidian';
import { isReminderPathExcluded } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import { toggleReminderLineStatus } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';
import { getReminderEditorChanges } from './getReminderEditorChanges';

function handleCheckboxClick(view: EditorView, event: MouseEvent): void {
	const target = event.target as Node | null;
	if (event.defaultPrevented || target?.instanceOf(HTMLInputElement) !== true || !target.matches('input.task-list-item-checkbox')) {
		return;
	}
	// CodeMirror maps rendered widgets to their start in the editor. Tasks query results handle their own clicks.
	if (target.closest('.markdown-embed, .callout-content, .plugin-tasks-list-item') !== null) {
		return;
	}

	const { editor, file } = view.state.field(editorInfoField, false) ?? {};
	if (!editor || !file || isReminderPathExcluded(file.path)) {
		return;
	}

	try {
		const source = view.state.doc.lineAt(view.posAtDOM(target));
		const update = toggleReminderLineStatus({
			line: source.text,
			target: event.metaKey || event.altKey ? 'cancelled' : undefined,
			today: formatDailyNoteBasename(new Date()),
		});
		if (!update?.ok) {
			return;
		}

		// Cancel the native activation so Obsidian cannot toggle the Markdown again on input.
		event.preventDefault();
		event.stopImmediatePropagation();
		editor.transaction({ changes: getReminderEditorChanges({ editor, line: source.number - 1, update }) });

		// The browser restores the old checked state after a cancelled click.
		target.win.setTimeout(() => {
			const task = target.dataset.task;
			if (task !== undefined) {
				target.checked = task.trim().length > 0;
			}
		}, 0);
	} catch (error) {
		event.preventDefault();
		event.stopImmediatePropagation();
		new Notice(stringifyUnknownError(error));
	}
}

export function registerReminderCheckboxClicks(plugin: Plugin): void {
	plugin.registerEditorExtension(ViewPlugin.define((view) => {
		const component = new Component();
		component.registerDomEvent(view.contentDOM, 'click', (event) => handleCheckboxClick(view, event), { capture: true });
		component.load();
		return { destroy: () => component.unload() };
	}));
}
