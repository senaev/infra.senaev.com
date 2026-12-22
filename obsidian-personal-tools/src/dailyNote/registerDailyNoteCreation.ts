import { Notice, TFile } from 'obsidian';
import type { App, Plugin } from 'obsidian';
import { createDailyNoteInitializer } from './dailyNoteInitializer';
import type { ReminderSource } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { readDefinitionNotes } from './definitionNotes';
import {
	dailyDateFromPath,
	dailyNotePathForRootNote,
	definesDailyNoteContent,
	isDailyNotePath,
} from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { DAILY_NOTE_FOLDER, formatDailyNoteBasename, getDailyNotePath } from './dailyNotePath';

async function ensureDailyFolder(app: App): Promise<void> {
	const segments = DAILY_NOTE_FOLDER.split('/').filter(Boolean);
	const folders = segments.map((_, index) => segments.slice(0, index + 1).join('/'));
	for (const folder of folders) {
		if (!app.vault.getAbstractFileByPath(folder)) {
			try { await app.vault.createFolder(folder); }
			catch (error) { if (!app.vault.getAbstractFileByPath(folder)) throw error; }
		}
	}
}

/** Only a blank note is moved, so a date-named note with content stays where its author put it. */
async function moveRootDailyNote(app: App, file: TFile): Promise<void> {
	const target = dailyNotePathForRootNote(file.path);
	if (!target || app.vault.getAbstractFileByPath(target)) return;
	if ((await app.vault.read(file)).trim() !== '') return;
	await ensureDailyFolder(app);
	if (app.vault.getAbstractFileByPath(target)) return;
	await app.fileManager.renameFile(file, target);
}

function readDefinitions(app: App): ReminderSource {
	return {
		notes: readDefinitionNotes(app, definesDailyNoteContent),
		onInvalidReminder: (path, property) => { console.warn('Invalid diary check or score', path, property); },
	};
}

/** Handles all vault entry points rather than depending on one note-creation command. */
export function registerDailyNoteCreation(plugin: Plugin): void {
	const { app } = plugin;
	const initializer = createDailyNoteInitializer<TFile>({
		read: file => app.vault.read(file),
		process: (file, transform) => app.vault.process(file, transform),
	}, () => readDefinitions(app));
	plugin.register(() => initializer.dispose());
	const initialize = (file: unknown): void => {
		if (!(file instanceof TFile) || !isDailyNotePath(file.path)) return;
		void initializer.initialize(file).catch((error: unknown) => {
			console.error('Daily note initialization failed', error);
			new Notice('Could not initialize daily note. See console for details.');
		});
	};
	// A blank note of today or a later day can be one that was created while the plugin was unloaded. A
	// blank note of a past day stays as it is: a note without text is a normal daily note.
	const initializeOpened = (file: TFile | null): void => {
		const day = file && dailyDateFromPath(file.path);
		if (day && day >= formatDailyNoteBasename(new Date())) initialize(file);
	};
	const moveToDailyFolder = (file: unknown): void => {
		if (!(file instanceof TFile)) return;
		void moveRootDailyNote(app, file).catch((error: unknown) => {
			console.error(`Could not move daily note to ${DAILY_NOTE_FOLDER}`, error);
			new Notice(`Could not move daily note to ${DAILY_NOTE_FOLDER}. See console for details.`);
		});
	};
	// Registered after the layout is ready, to ignore the initial vault enumeration.
	plugin.app.workspace.onLayoutReady(() => {
		plugin.registerEvent(app.vault.on('create', moveToDailyFolder));
		plugin.registerEvent(app.vault.on('create', initialize));
		plugin.registerEvent(app.vault.on('rename', initialize));
		plugin.registerEvent(app.workspace.on('file-open', initializeOpened));
		initializeOpened(app.workspace.getActiveFile());
	});
	plugin.addCommand({
		id: 'open-or-create-daily-note',
		name: 'Open or create today’s daily note',
		callback: () => {
			void (async () => {
				const path = getDailyNotePath(new Date());
				await ensureDailyFolder(app);
				let file = app.vault.getAbstractFileByPath(path);
				if (!file) {
					try { file = await app.vault.create(path, ''); }
					catch (error) {
						file = app.vault.getAbstractFileByPath(path);
						if (!file) throw error;
					}
				}
				if (!(file instanceof TFile)) throw new Error('Daily note path is not a file');
				await initializer.initialize(file);
				await app.workspace.getLeaf(false).openFile(file);
			})().catch((error: unknown) => {
				console.error('Could not open daily note', error);
				new Notice('Could not open daily note. See console for details.');
			});
		},
	});
}
