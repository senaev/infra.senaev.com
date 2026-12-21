import { CachedMetadata, Plugin, TAbstractFile, TFile, TFolder, Vault } from 'obsidian';
import { dailyDateFromPath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { readNoteReminders, type IndexedReminder } from './noteReminders';

function taskLines(cache: CachedMetadata | null): number[] {
	return (cache?.listItems ?? [])
		.filter((item) => item.task !== undefined)
		.map((item) => item.position.start.line);
}

/** Indexes reminders from daily notes for the calendars. */
export class ReminderIndex {
	private readonly byPath = new Map<string, IndexedReminder[]>();
	private readonly listeners = new Set<() => void>();
	private readonly pendingReads = new Map<TFile, symbol>();
	private unloaded = false;
	/** The first scan is complete. */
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

	/** Reads daily notes once the layout is ready, then follows changes to them. */
	register(): void {
		const { app } = this.plugin;

		app.workspace.onLayoutReady(() => {
			if (!this.unloaded) void this.readVault();
		});
		this.plugin.registerEvent(app.metadataCache.on('changed', (file, data, cache) => {
			this.pendingReads.delete(file);
			this.setNote({ path: file.path, content: data, cache });
			this.emit();
		}));
		this.plugin.registerEvent(app.metadataCache.on('deleted', (file) => {
			if (this.removeNote(file, file.path)) this.emit();
		}));
		this.plugin.registerEvent(app.vault.on('rename', (file, oldPath) => void this.renamePath(file, oldPath)));
		this.plugin.register(() => {
			this.unloaded = true;
			this.pendingReads.clear();
			this.listeners.clear();
		});
	}

	/** Remove each old entry and read the note at its new path. */
	private async renamePath(file: TAbstractFile, oldPath: string): Promise<void> {
		const newPath = file.path;
		const reads: Promise<void>[] = [];
		const reindex = (note: TAbstractFile): void => {
			if (!(note instanceof TFile)) return;
			this.removeNote(note, oldPath + note.path.slice(newPath.length));
			reads.push(this.readNote(note));
		};

		if (file instanceof TFolder) {
			Vault.recurseChildren(file, reindex);
		} else {
			reindex(file);
		}
		await Promise.all(reads);
		this.emit();
	}

	private removeNote(file: TFile, path: string): boolean {
		this.pendingReads.delete(file);
		return this.byPath.delete(path);
	}

	private async readVault(): Promise<void> {
		const files = this.plugin.app.vault.getMarkdownFiles();

		await Promise.all(files.map((file) => this.readNote(file)));
		this.isReady = true;
		this.emit();
	}

	private async readNote(file: TFile): Promise<void> {
		const { metadataCache, vault } = this.plugin.app;
		const { path } = file;
		this.pendingReads.delete(file);
		if (dailyDateFromPath(path) === null) return;

		const cache = metadataCache.getFileCache(file);
		if (!cache?.listItems?.some((item) => item.task !== undefined)) return;

		const read = Symbol();
		this.pendingReads.set(file, read);
		try {
			const content = await vault.cachedRead(file);
			if (this.pendingReads.get(file) === read && file.path === path && vault.getAbstractFileByPath(path) === file) {
				this.setNote({ path, content, cache });
			}
		} catch {
			if (this.pendingReads.get(file) === read) {
				console.warn('senaev-personal-tools: could not read a note for the reminder index');
			}
		} finally {
			if (this.pendingReads.get(file) === read) this.pendingReads.delete(file);
		}
	}

	private setNote({ path, content, cache }: { path: string; content: string; cache: CachedMetadata | null }): void {
		const lines = dailyDateFromPath(path) === null ? [] : taskLines(cache);
		const reminders = lines.length === 0 ? [] : readNoteReminders({ path, content, taskLines: lines });

		if (reminders.length === 0) {
			this.byPath.delete(path);
		} else {
			this.byPath.set(path, reminders);
		}
	}

	private emit(): void {
		for (const listener of this.listeners) listener();
	}
}
