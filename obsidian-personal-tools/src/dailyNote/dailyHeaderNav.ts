import { App, TFile } from 'obsidian';
import { readDiaryCheckValue, type DiaryCheck } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { formatDailyNoteBasename, getDailyNotePath } from './dailyNotePath';
import { getUndoneReasons } from './headerTooltip';
import { findUndesiredWords, UNDESIRED_WORDS } from './undesiredWords';

/** Yesterday's daily note, if it exists. */
export interface YesterdayNav {
	path: string;
	/** `YYYY-MM-DD` of the note. */
	day: string;
	/** Why the note is not finished: its unchecked reminders and unmarked diary checks. Empty when it is. */
	undoneReasons: string[];
}

/** Tomorrow's daily note (may not exist yet). */
export interface TomorrowNav {
	path: string;
	/** `YYYY-MM-DD` of the note. */
	day: string;
	exists: boolean;
}

export interface DailyHeaderNav {
	yesterday: YesterdayNav | null;
	/** Weekday name (e.g. `Saturday`) of the note being viewed. */
	weekdayName: string;
	/** Path of the daily note for the real "today", used as a quick jump-home link. */
	todayPath: string;
	/** `YYYY-MM-DD` of the real "today". */
	todayDay: string;
	tomorrow: TomorrowNav;
}

/** The undesired words (`UNDESIRED_WORDS`) that the body of the daily note at `path` has. */
export async function findNoteUndesiredWords(app: App, path: string): Promise<string[]> {
	const file = app.vault.getAbstractFileByPath(path);
	return file instanceof TFile ? findUndesiredWords(await app.vault.cachedRead(file), UNDESIRED_WORDS) : [];
}

/**
 * Why `file` is not finished: it has unchecked (`- [ ]`) list items, or diary checks of `checks`
 * whose property is in its frontmatter but is neither `true` nor `false`.
 */
export function getNoteUndoneReasons({
	app,
	file,
	checks,
}: {
	app: App;
	file: TFile;
	checks: readonly DiaryCheck[];
}): string[] {
	const cache = app.metadataCache.getFileCache(file);
	const uncheckedCount = (cache?.listItems ?? []).filter((item) => item.task === ' ').length;
	const frontmatter = cache?.frontmatter;
	const unmarkedLabels = checks
		.filter((check) => readDiaryCheckValue(check, frontmatter) === null)
		.map((check) => check.label);

	return getUndoneReasons(uncheckedCount, unmarkedLabels);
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
			? {
				path: yesterdayPath,
				day: formatDailyNoteBasename(yesterdayDate),
				undoneReasons: getNoteUndoneReasons({ app, file: yesterdayFile, checks }),
			}
			: null;

	const tomorrowDate = new Date(noteDate);
	tomorrowDate.setDate(tomorrowDate.getDate() + 1);
	const tomorrowPath = getDailyNotePath(tomorrowDate);
	const tomorrowExists = app.vault.getAbstractFileByPath(tomorrowPath) instanceof TFile;

	return {
		yesterday,
		weekdayName: noteDate.toLocaleString('en-US', { weekday: 'long' }),
		todayPath: getDailyNotePath(new Date()),
		todayDay: formatDailyNoteBasename(new Date()),
		tomorrow: { path: tomorrowPath, day: formatDailyNoteBasename(tomorrowDate), exists: tomorrowExists },
	};
}
