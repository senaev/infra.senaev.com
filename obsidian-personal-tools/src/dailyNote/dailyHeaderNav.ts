import { App, TFile } from 'obsidian';
import { readDiaryCheckValue, type DiaryCheck } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { getDailyNotePath } from './dailyNotePath';
import { hasSexMention } from './noteBodyMentions';

/** Yesterday's daily note, if it exists. */
export interface YesterdayNav {
	path: string;
	/** Whether yesterday's note has an unchecked reminder or an unmarked diary check. */
	hasUndoneReminder: boolean;
}

/** Tomorrow's daily note (may not exist yet). */
export interface TomorrowNav {
	path: string;
	exists: boolean;
}

export interface DailyHeaderNav {
	yesterday: YesterdayNav | null;
	/** Weekday name (e.g. `Saturday`) of the note being viewed. */
	weekdayName: string;
	/** Path of the daily note for the real "today", used as a quick jump-home link. */
	todayPath: string;
	tomorrow: TomorrowNav;
}

/** Whether the daily note at `path` mentions "sex" in its body. */
export async function noteMentionsSex(app: App, path: string): Promise<boolean> {
	const file = app.vault.getAbstractFileByPath(path);
	return file instanceof TFile && hasSexMention(await app.vault.cachedRead(file));
}

/**
 * Whether `file` has an unchecked (`- [ ]`) list item, or a diary check of `checks` whose property is
 * in its frontmatter but is neither `true` nor `false`.
 */
function hasUndoneReminder(app: App, file: TFile, checks: readonly DiaryCheck[]): boolean {
	const cache = app.metadataCache.getFileCache(file);
	const listItems = cache?.listItems ?? [];
	if (listItems.some((item) => item.task === ' ')) return true;

	const frontmatter = cache?.frontmatter;
	return checks.some((check) => readDiaryCheckValue(check, frontmatter) === null);
}

/**
 * Computes the previous/current/next-day navigation info shown at the top
 * and bottom of a daily note, mirroring the old `dailyHeader.js` Dataview
 * script but using only native Obsidian APIs (no Tasks-plugin dependency).
 */
export function getDailyHeaderNav(app: App, noteDate: Date, checks: readonly DiaryCheck[]): DailyHeaderNav {
	const yesterdayDate = new Date(noteDate);
	yesterdayDate.setDate(yesterdayDate.getDate() - 1);
	const yesterdayPath = getDailyNotePath(yesterdayDate);
	const yesterdayFile = app.vault.getAbstractFileByPath(yesterdayPath);

	const yesterday: YesterdayNav | null =
		yesterdayFile instanceof TFile
			? { path: yesterdayPath, hasUndoneReminder: hasUndoneReminder(app, yesterdayFile, checks) }
			: null;

	const tomorrowDate = new Date(noteDate);
	tomorrowDate.setDate(tomorrowDate.getDate() + 1);
	const tomorrowPath = getDailyNotePath(tomorrowDate);
	const tomorrowExists = app.vault.getAbstractFileByPath(tomorrowPath) instanceof TFile;

	return {
		yesterday,
		weekdayName: noteDate.toLocaleString('en-US', { weekday: 'long' }),
		todayPath: getDailyNotePath(new Date()),
		tomorrow: { path: tomorrowPath, exists: tomorrowExists },
	};
}
