import { App } from 'obsidian';
import type { DiaryCheck } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { getDailyHeaderNav, noteMentionsSex } from './dailyHeaderNav';
import { headerTooltip, SEX_MENTION_REASON } from './headerTooltip';
import { attachInternalLink } from './internalLink';

const NBSP = '\u00A0';

/**
 * Renders the previous/current/next-day navigation row for `noteDate` into
 * `containerEl`: `⬅️ Weekday ➡️` (or `👈` if yesterday has an unchecked
 * reminder or a diary check of `checks` that is not marked, or mentions "sex" in its body, `⏺️` if tomorrow's note doesn't exist yet). Clicking the weekday
 * name always jumps to today's actual daily note. Each link has the day it opens as its tooltip,
 * and `👈` also says why that day is not finished.
 *
 * `containerEl` is cleared and repopulated on every call, so it's safe to
 * call this repeatedly to refresh an already-mounted widget.
 */
export function renderDailyHeaderWidget(app: App, containerEl: HTMLElement, noteDate: Date, checks: readonly DiaryCheck[]): void {
	containerEl.empty();

	const nav = getDailyHeaderNav(app, noteDate, checks);

	if (nav.yesterday) {
		const { day, reasons } = nav.yesterday;
		const link = containerEl.createEl('a', {
			cls: 'internal-link',
			text: reasons.length > 0 ? '👈' : '⬅️',
			// Obsidian shows `aria-label` as the hover tooltip.
			attr: { 'aria-label': headerTooltip(day, reasons) },
		});
		attachInternalLink(app, link, nav.yesterday.path);
		containerEl.createSpan({ text: NBSP });

		// Reading the note is async, so the arrow is upgraded once the answer is in.
		noteMentionsSex(app, nav.yesterday.path)
			.then((mentionsSex) => {
				if (mentionsSex) {
					link.setText('👈');
					link.setAttribute('aria-label', headerTooltip(day, [...reasons, SEX_MENTION_REASON]));
				}
			})
			.catch(() => { /* keep the arrow as it is */ });
	}

	const todayLink = containerEl.createEl('a', {
		cls: 'internal-link',
		text: nav.weekdayName,
		attr: { 'aria-label': nav.todayDay },
	});
	attachInternalLink(app, todayLink, nav.todayPath);

	containerEl.createSpan({ text: NBSP });

	const tomorrowLink = containerEl.createEl('a', {
		cls: 'internal-link',
		text: nav.tomorrow.exists ? '➡️' : '⏺️',
		attr: { 'aria-label': nav.tomorrow.exists ? nav.tomorrow.day : `${nav.tomorrow.day} (not created yet)` },
	});
	attachInternalLink(app, tomorrowLink, nav.tomorrow.path);
}
