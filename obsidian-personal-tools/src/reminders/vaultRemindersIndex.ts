import { CachedMetadata, Plugin, TAbstractFile, TFile, TFolder, Vault } from 'obsidian';
import { isDailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { isReminderPathExcluded } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { parallelsLimitPromise } from 'senaev-utils/src/utils/parallelsLimitPromise';
import { readNoteReminders, type IndexedReminder } from './noteReminders';

const PARALLEL_READS = 32 as PositiveInteger;

function taskLines(cache: CachedMetadata | null): number[] {
	return (cache?.listItems ?? [])
		.filter((item) => item.task !== undefined)
		.map((item) => item.position.start.line);
}

/** Indexes reminders from notes for the daily list and calendars. */
export class VaultRemindersIndex {
	private readonly byPath = new Map<string, IndexedReminder[]>();
	private readonly listeners = new Set<() => void>();
	private readonly pendingReads = new Map<TFile, symbol>();
	private unloaded = false;
	/** The first scan is complete. */
	isReady = false;

	/** Reads notes with task items once the layout is ready, then follows changes to them. */
	constructor(private readonly plugin: Plugin) {
		const { app } = plugin;

		app.workspace.onLayoutReady(() => {
			if (!this.unloaded) void this.readVault();
		});
		plugin.registerEvent(app.metadataCache.on('changed', (file, data, cache) => {
			this.pendingReads.delete(file);
			if (this.setNote({ path: file.path, content: data, cache })) this.emit();
		}));
		plugin.registerEvent(app.metadataCache.on('deleted', (file) => {
			if (this.removeNote(file, file.path)) this.emit();
		}));
		plugin.registerEvent(app.vault.on('rename', (file, oldPath) => void this.renamePath(file, oldPath)));
		plugin.register(() => {
			this.unloaded = true;
			this.pendingReads.clear();
			this.listeners.clear();
		});
	}

	all(): IndexedReminder[] {
		return [...this.byPath.values()].flat();
	}

	dailyNotes(): IndexedReminder[] {
		return [...this.byPath.entries()]
			.filter(([path]) => isDailyNotePath(path))
			.flatMap(([, reminders]) => reminders);
	}

	/** Calls `listener` after each change, until the returned function is called. */
	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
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

		await parallelsLimitPromise(files.map((file) => () => this.readNote(file)), PARALLEL_READS);
		if (this.unloaded) return;
		this.isReady = true;
		this.emit();
	}

	private async readNote(file: TFile): Promise<void> {
		const { metadataCache, vault } = this.plugin.app;
		const { path } = file;
		this.pendingReads.delete(file);
		if (this.unloaded || file.extension !== 'md' || isReminderPathExcluded(path)) return;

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

	private setNote({ path, content, cache }: { path: string; content: string; cache: CachedMetadata | null }): boolean {
		const lines = isReminderPathExcluded(path) ? [] : taskLines(cache);
		const reminders = lines.length === 0 ? [] : readNoteReminders({ path, content, taskLines: lines });

		if (reminders.length === 0) {
			return this.byPath.delete(path);
		}

		const previous = this.byPath.get(path);
		if (previous?.length === reminders.length && reminders.every(({ line, raw }, index) => {
			const entry = previous[index];
			return entry?.line === line && entry.raw === raw;
		})) return false;

		this.byPath.set(path, reminders);
		return true;
	}

	private emit(): void {
		for (const listener of this.listeners) listener();
	}
}
