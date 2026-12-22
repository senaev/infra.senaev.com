import { ViewPlugin, type EditorView } from '@codemirror/view';
import { Component, editorInfoField, MarkdownRenderChild, Notice, TFile, type MarkdownPostProcessorContext, type Plugin } from 'obsidian';
import { isReminderPathExcluded } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import { toggleReminderLineStatus } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';
import { applyReminderUpdateToNote } from './applyReminderUpdateToNote';
import { getReminderEditorChanges } from './getReminderEditorChanges';

const CHECKBOX_SELECTOR = 'input.task-list-item-checkbox';

function reminderCheckbox(event: MouseEvent): HTMLInputElement | null {
	const target = event.target as Node | null;
	if (event.defaultPrevented || target?.instanceOf(HTMLInputElement) !== true || !target.matches(CHECKBOX_SELECTOR)) {
		return null;
	}
	// Rendered widgets and Tasks queries have their own source mapping and click handlers.
	if (target.closest('.markdown-embed, .callout-content, .plugin-tasks-list-item') !== null) {
		return null;
	}
	return target;
}

function getClickUpdate(line: string, event: MouseEvent) {
	return toggleReminderLineStatus({
		line,
		target: event.metaKey || event.altKey ? 'cancelled' : undefined,
		today: formatDailyNoteBasename(new Date()),
	});
}

function handleLivePreviewClick(view: EditorView, event: MouseEvent): void {
	const target = reminderCheckbox(event);
	if (!target) {
		return;
	}

	const { editor, file } = view.state.field(editorInfoField, false) ?? {};
	if (!editor || !file || isReminderPathExcluded(file.path)) {
		return;
	}

	try {
		const source = view.state.doc.lineAt(view.posAtDOM(target));
		const update = getClickUpdate(source.text, event);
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

function registerReadingViewClicks(plugin: Plugin): void {
	const { vault } = plugin.app;
	plugin.registerMarkdownPostProcessor((el, ctx: MarkdownPostProcessorContext) => {
		if (isReminderPathExcluded(ctx.sourcePath) || !el.querySelector(CHECKBOX_SELECTOR)) {
			return;
		}
		const child = new MarkdownRenderChild(el);
		ctx.addChild(child);
		child.registerDomEvent(el, 'click', (event) => {
			const target = reminderCheckbox(event);
			if (!target?.closest('.markdown-reading-view') || target.dataset.line === undefined) {
				return;
			}
			const section = ctx.getSectionInfo(el);
			const file = vault.getAbstractFileByPath(ctx.sourcePath);
			if (section === null || !(file instanceof TFile) || file.extension !== 'md') {
				return;
			}
			// The checkbox's data-line is relative to the rendered section.
			const line = section.lineStart + Number(target.dataset.line);
			if (!Number.isInteger(line) || line < section.lineStart || line > section.lineEnd) {
				return;
			}
			const source = section.text.split('\n')[line];
			if (source === undefined) {
				return;
			}

			try {
				const update = getClickUpdate(source, event);
				if (!update?.ok) {
					return;
				}
				event.preventDefault();
				event.stopImmediatePropagation();
				void vault.process(file, (content) => {
					if (content !== section.text) {
						throw new Error('The note changed. Refresh Reading view and try the reminder checkbox again.');
					}
					return applyReminderUpdateToNote({ content, line, update });
				}).catch((error: unknown) => new Notice(stringifyUnknownError(error)));
			} catch (error) {
				event.preventDefault();
				event.stopImmediatePropagation();
				new Notice(stringifyUnknownError(error));
			}
		}, { capture: true });
	});
}

export function registerReminderCheckboxClicks(plugin: Plugin): void {
	plugin.registerEditorExtension(ViewPlugin.define((view) => {
		const component = new Component();
		component.registerDomEvent(view.contentDOM, 'click', (event) => handleLivePreviewClick(view, event), { capture: true });
		component.load();
		return { destroy: () => component.unload() };
	}));
	registerReadingViewClicks(plugin);
}
