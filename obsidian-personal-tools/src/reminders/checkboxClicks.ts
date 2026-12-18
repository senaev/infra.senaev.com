import { MarkdownRenderChild, Plugin, TFile, editorInfoField } from 'obsidian';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { isReminderPathExcluded } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import { parseReminderLine } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import {
	clickedStatus,
	processReminderLine,
	showError,
	statusChangedLines,
} from './reminderLineWrites';
import { stripCarriageReturn } from './noteReminders';

const CHECKBOX_SELECTOR = 'input.task-list-item-checkbox';

/** The lines that a click on the checkbox of `text` writes, or `null` to leave the click to Obsidian. */
function clickedLines(text: string): string[] | null {
	const parsed = parseReminderLine(text);

	return parsed?.ok ? statusChangedLines(text, clickedStatus(parsed.reminder.status)) : null;
}

function isReminderCheckbox(target: EventTarget | null): target is HTMLInputElement {
	const node = target as Node | null;

	return node?.instanceOf(HTMLElement) === true && node.matches(CHECKBOX_SELECTOR) && !node.closest('.callout-content');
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

			const line = view.state.doc.lineAt(view.posAtDOM(target));
			let lines: string[] | null;

			try {
				lines = clickedLines(line.text);
			} catch (error) {
				event.preventDefault();
				showError(stringifyUnknownError(error));
				return;
			}

			if (lines === null) return;

			event.preventDefault();
			view.dispatch({ changes: { from: line.from, to: line.to, insert: lines.join('\n') } });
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
			const section = item ? ctx.getSectionInfo(el) : null;
			const file = plugin.app.vault.getAbstractFileByPath(ctx.sourcePath);
			// `data-line` counts from the section; `section.text` is the whole note.
			const line = (section?.lineStart ?? 0) + Number(item?.dataset.line);
			const text = stripCarriageReturn(section?.text.split('\n')[line]);

			// A line that is not a supported reminder, `📅 2026-02-30` for example, toggles as Obsidian does.
			if (!section || !(file instanceof TFile) || text === undefined || parseReminderLine(text)?.ok !== true) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			void processReminderLine(plugin.app, {
				file,
				line,
				transform: (current) => clickedLines(current) ?? [current],
			}).then(showError);
		}, { capture: true });
	});
}

/** Takes over the checkbox clicks of reminders, in Live Preview and in Reading view. */
export function registerCheckboxClicks(plugin: Plugin): void {
	plugin.registerEditorExtension(createLivePreviewClicks());
	registerReadingViewClicks(plugin);
}
