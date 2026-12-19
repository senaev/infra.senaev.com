import { MarkdownRenderChild, Plugin, TFile, editorInfoField } from 'obsidian';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { isReminderPathExcluded } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import { parseReminderLine } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import {
	clickedStatus,
	expectLine,
	processReminderLine,
	showError,
	statusChangedLines,
} from './reminderLineWrites';
import { stripCarriageReturn } from './noteReminders';

const CHECKBOX_SELECTOR = 'input.task-list-item-checkbox';

function isReminderCheckbox(target: EventTarget | null): target is HTMLInputElement {
	const node = target as Node | null;

	return node?.instanceOf(HTMLElement) === true && node.matches(CHECKBOX_SELECTOR);
}

/**
 * Live Preview: a click on the checkbox of a reminder closes or reopens it with its ✅/❌ day and adds
 * the next occurrence of a recurring one, instead of Obsidian's plain `[ ]` ↔ `[x]`.
 */
function createLivePreviewClicks(): ViewPlugin<{ destroy(): void }> {
	return ViewPlugin.define((view: EditorView) => {
		const onClick = (event: MouseEvent): void => {
			const { target } = event;
			const file = view.state.field(editorInfoField, false)?.file;

			if (!isReminderCheckbox(target) || !file || isReminderPathExcluded(file.path)) return;
			// CodeMirror maps nested widget clicks to the start of the widget.
			if (target.closest('.callout-content, .markdown-embed')) return;

			const line = view.state.doc.lineAt(view.posAtDOM(target));
			const parsed = parseReminderLine(line.text);
			if (!parsed?.ok) return;

			const status = clickedStatus(parsed.reminder.status);
			event.preventDefault();

			try {
				const lines = statusChangedLines(line.text, status);
				view.dispatch({ changes: { from: line.from, to: line.to, insert: lines.join(view.state.lineBreak) } });
				// Canceling the click restores the old checked state if CodeMirror reuses this input.
				window.setTimeout(() => {
					if (target.isConnected) target.checked = status !== 'open';
				}, 0);
			} catch (error) {
				showError(stringifyUnknownError(error));
			}
		};

		view.dom.addEventListener('click', onClick);

		return { destroy: () => view.dom.removeEventListener('click', onClick) };
	});
}

/**
 * Reading view: the same for the checkboxes of a rendered section. The listener runs in the capture
 * phase on the section, so it stops the click before Obsidian's own handler on the checkbox.
 */
function registerReadingViewClicks(plugin: Plugin): void {
	plugin.registerMarkdownPostProcessor((el, ctx) => {
		if (!el.querySelector(CHECKBOX_SELECTOR) || isReminderPathExcluded(ctx.sourcePath)) return;

		// A render child removes the listener when the section or the plugin unloads.
		const child = new MarkdownRenderChild(el);
		ctx.addChild(child);
		child.registerDomEvent(el, 'click', (event) => {
			const { target } = event;
			const item = isReminderCheckbox(target) ? target.closest<HTMLElement>('li[data-line]') : null;
			if (!item || !el.contains(item)) return;

			const section = ctx.getSectionInfo(el);
			if (!section) return;

			const file = plugin.app.vault.getAbstractFileByPath(ctx.sourcePath);
			// `data-line` counts from the section; `section.text` is the whole note.
			const line = section.lineStart + Number(item.dataset.line);
			if (!Number.isInteger(line) || line < section.lineStart || line > section.lineEnd) return;

			const text = stripCarriageReturn(section.text.split('\n')[line]);
			const parsed = text === undefined ? null : parseReminderLine(text);

			// A line that is not a supported reminder, `📅 2026-02-30` for example, toggles as Obsidian does.
			if (!(file instanceof TFile) || text === undefined || !parsed?.ok) return;

			event.preventDefault();
			event.stopPropagation();
			void processReminderLine(plugin.app, {
				file,
				line,
				transform: expectLine(text, (current) => statusChangedLines(current, clickedStatus(parsed.reminder.status))),
			}).then(showError);
		}, { capture: true });
	});
}

/** Takes over the checkbox clicks of reminders, in Live Preview and in Reading view. */
export function registerCheckboxClicks(plugin: Plugin): void {
	plugin.registerEditorExtension(createLivePreviewClicks());
	registerReadingViewClicks(plugin);
}
