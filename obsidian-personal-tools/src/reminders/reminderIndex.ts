import { CachedMetadata, Plugin, TAbstractFile, TFile, TFolder, Vault } from 'obsidian';
import { isReminderPathExcluded } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import { readNoteReminders, type IndexedReminder } from './noteReminders';

function taskLines(cache: CachedMetadata | null): number[] {
	return (cache?.listItems ?? [])
		.filter((item) => item.task !== undefined)
		.map((item) => item.position.start.line);
}

/**
 * Every reminder of the vault, kept up to date from Obsidian's metadata cache. Replaces the cache
 * of the Tasks plugin: the daily reminder list and the reminder calendars read it.
 */
export class ReminderIndex {
	private readonly byPath = new Map<string, IndexedReminder[]>();
	private readonly listeners = new Set<() => void>();
	/** Grows on every change, so a widget can tell that it must draw again. */
	revision = 0;
	/** The whole vault has been read once. */
	isReady = false;

	constructor(private readonly plugin: Plugin) {}

	all(): IndexedReminder[] {
		return [...this.byPath.values()].flat();
	}

	/** Calls `listener` after each change, until the returned function is called. */
	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Reads the vault once the layout is ready, then follows the changes of notes. */
	register(): void {
		const { app } = this.plugin;

		app.workspace.onLayoutReady(() => void this.readVault());
		this.plugin.registerEvent(app.metadataCache.on('changed', (file, data, cache) => {
			this.setNote(file.path, data, cache);
			this.emit();
		}));
		this.plugin.registerEvent(app.metadataCache.on('deleted', (file) => {
			if (this.byPath.delete(file.path)) this.emit();
		}));
		this.plugin.registerEvent(app.vault.on('rename', (file, oldPath) => void this.renamePath(file, oldPath)));
		this.plugin.register(() => this.listeners.clear());
	}

	/**
	 * A renamed note or folder: the notes under the old path leave the index, and the notes under the
	 * new one are read again, also those that leave an excluded folder.
	 */
	private async renamePath(file: TAbstractFile, oldPath: string): Promise<void> {
		for (const path of [...this.byPath.keys()]) {
			if (path === oldPath || path.startsWith(`${oldPath}/`)) this.byPath.delete(path);
		}

		const notes: TFile[] = [];
		const collect = (child: TAbstractFile): void => {
			if (child instanceof TFile && child.extension === 'md') notes.push(child);
		};

		if (file instanceof TFolder) {
			Vault.recurseChildren(file, collect);
		} else {
			collect(file);
		}
		await Promise.all(notes.map((note) => this.readNote(note)));
		this.emit();
	}

	private async readVault(): Promise<void> {
		const files = this.plugin.app.vault.getMarkdownFiles();

		await Promise.all(files.map((file) => this.readNote(file)));
		this.isReady = true;
		this.emit();
	}

	private async readNote(file: TFile): Promise<void> {
		const cache = this.plugin.app.metadataCache.getFileCache(file);

		if (taskLines(cache).length === 0 || isReminderPathExcluded(file.path)) return;

		this.setNote(file.path, await this.plugin.app.vault.cachedRead(file), cache);
	}

	private setNote(path: string, content: string, cache: CachedMetadata | null): void {
		const lines = isReminderPathExcluded(path) ? [] : taskLines(cache);
		const reminders = lines.length === 0 ? [] : readNoteReminders({ path, content, taskLines: lines });

		if (reminders.length === 0) {
			this.byPath.delete(path);
		} else {
			this.byPath.set(path, reminders);
		}
	}

	private emit(): void {
		this.revision++;
		for (const listener of this.listeners) listener();
	}
}
