import { Component, Keymap, MarkdownRenderChild, MarkdownRenderer, TFile, type App, type Plugin } from 'obsidian';
import { DAILY_REMINDER_QUERY, dailyDateFromPath, dailyNoteDayChecksLine } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { parseMarkdown } from 'senaev-utils/src/obsidianMarkdown/parseMarkdown';
import { CLOSED_EMOJI, DUE_DATE_EMOJI, PRIORITY_EMOJI, RECURRENCE_EMOJI, type ReminderFields } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { isActiveDailyDateFromToday } from './activeDailyDate';
import type { IndexedReminder } from './noteReminders';
import { selectDailyReminders } from './selectDailyReminders';
import type { VaultRemindersIndex } from './vaultRemindersIndex';

const DAILY_REMINDER_QUERY_COMPACT = DAILY_REMINDER_QUERY.replace(/\s+/gu, '');

function isDailyReminderQuery(source: string): boolean {
	return source.replace('filterTasksForDaily', 'filterRemindersForDaily').replace(/\s+/gu, '') === DAILY_REMINDER_QUERY_COMPACT;
}

function dailyReminderQueryLine(content: string): number | null {
	const node = parseMarkdown(content).children.find((node) => (
		node.type === 'code' && node.lang === 'tasks' && isDailyReminderQuery(node.value)
	));
	if (node?.position === undefined) return null;

	return node.position.start.line - 1;
}

function fieldsText({ priority, recurrence, dueDate, status, closedDate }: ReminderFields): string {
	return [
		PRIORITY_EMOJI[priority],
		recurrence === null ? '' : `${RECURRENCE_EMOJI} ${recurrence}`,
		dueDate === null ? '' : `${DUE_DATE_EMOJI} ${dueDate}`,
		closedDate === null || status === 'open' ? '' : `${CLOSED_EMOJI[status]} ${closedDate}`,
	].filter((part) => part !== '').join(' ');
}

function renderReminder({ app, component, listEl, entry }: {
	app: App;
	component: Component;
	listEl: HTMLElement;
	entry: IndexedReminder;
}): void {
	const { path, line, reminder } = entry;
	const file = app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) return;

	const item = listEl.createEl('li');
	const description = item.createSpan({ cls: 'senaev-daily-reminder-description' });
	void MarkdownRenderer.render(app, reminder.description, description, path, component).catch(() => {
		description.setText(reminder.description);
	});
	component.registerDomEvent(description, 'click', (event) => {
		const target = event.target as Node | null;
		const link = target?.instanceOf(HTMLElement) ? target.closest<HTMLAnchorElement>('a.internal-link') : null;
		const href = link?.dataset.href;
		if (href === undefined) return;

		event.preventDefault();
		event.stopPropagation();
		void app.workspace.openLinkText(href, path, Keymap.isModEvent(event));
	});

	const fields = fieldsText(reminder);
	if (fields !== '') {
		item.append(' ');
		item.createSpan({ cls: 'senaev-daily-reminder-fields', text: fields });
	}
	item.append(' ');
	const source = item.createEl('a', { cls: 'internal-link', text: file.basename, href: file.path });
	component.registerDomEvent(source, 'click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file, { eState: { line } });
	});
}

export function registerDailyReminderList({ plugin, index }: { plugin: Plugin; index: VaultRemindersIndex }): void {
	const { app } = plugin;
	plugin.registerMarkdownPostProcessor((el, ctx) => {
		const noteDate = dailyDateFromPath(ctx.sourcePath);
		if (noteDate === null) return;

		const code = el.querySelector('pre > code.language-tasks');
		const divider = el.querySelector('hr');
		if (code === null && divider === null) return;

		const initial = ctx.getSectionInfo(el);
		if (initial === null) return;

		const includes = (line: number | null): boolean => (
			line !== null && line >= initial.lineStart && line <= initial.lineEnd
		);
		const queryLine = dailyReminderQueryLine(initial.text);
		const query = code !== null && includes(queryLine) && isDailyReminderQuery(code.textContent) ? code.parentElement : null;
		if (query === null && (divider === null || !includes(dailyNoteDayChecksLine(initial.text)))) return;

		const container = el.doc.createElement('div');
		container.addClass('senaev-daily-reminders');
		if (query !== null) {
			query.replaceWith(container);
		} else {
			divider?.before(container);
		}
		const child = new MarkdownRenderChild(container);
		const { win, doc } = el;
		let entries: Component | null = null;
		let previousKey: string | null = null;
		let content = initial.text;
		let showList = query !== null || queryLine === null;

		const render = () => {
			const reminders = showList && index.isReady ? selectDailyReminders(index.all(), {
				noteDate,
				isActiveNote: isActiveDailyDateFromToday(noteDate),
			}) : null;
			const key = showList ? JSON.stringify(reminders?.map(({ path, line, raw }) => [path, line, raw]) ?? null) : '';
			if (key === previousKey) return;
			previousKey = key;

			if (entries !== null) child.removeChild(entries);
			entries = null;
			container.empty();
			if (!showList) return;
			if (reminders === null) {
				container.setText('Loading reminders…');
				return;
			}
			if (reminders.length === 0) return;

			entries = child.addChild(new Component());
			const listEl = container.createEl('ul');
			for (const entry of reminders) renderReminder({ app, component: entries, listEl, entry });
		};

		let timer: number | undefined;
		const refresh = () => {
			win.clearTimeout(timer);
			const now = new Date();
			const midnight = new Date(now);
			midnight.setHours(24, 0, 0, 0);
			timer = win.setTimeout(refresh, midnight.getTime() - now.getTime());
			render();
		};
		child.register(() => win.clearTimeout(timer));
		child.registerDomEvent(win, 'focus', refresh);
		child.registerDomEvent(doc, 'visibilitychange', () => {
			if (doc.visibilityState === 'visible') refresh();
		});
		child.registerEvent(app.metadataCache.on('changed', (file, data) => {
			if (file.path !== ctx.sourcePath || data === content) return;
			content = data;
			if (query === null) showList = dailyReminderQueryLine(data) === null;
			render();
		}));
		child.register(index.onChange(render));
		ctx.addChild(child);
		refresh();
	}, -1); // Replace the standard daily query before the Tasks code-block processor runs.
}
