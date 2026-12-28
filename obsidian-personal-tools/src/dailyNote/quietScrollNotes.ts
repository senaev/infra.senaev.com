/** How long after a write of its own the note keeps still: Obsidian reloads the editor after the write. */
export const QUIET_AFTER_WRITE_MS = 1000;

/**
 * The notes whose editor must not scroll to the cursor now. A write of a widget to the frontmatter
 * reloads the note in the editor, and Obsidian then scrolls to the cursor, away from the widget the
 * user tapped. A note is quiet while a write of ours goes on and for `QUIET_AFTER_WRITE_MS` after it.
 */
export class QuietScrollNotes {
	private readonly writing = new Map<string, number>();
	private readonly quietUntil = new Map<string, number>();

	constructor(private readonly now: () => number) {}

	/** Runs `write` of the note at `path`, keeping the note quiet. */
	async keepQuietDuring(path: string, write: () => Promise<void>): Promise<void> {
		this.writing.set(path, (this.writing.get(path) ?? 0) + 1);
		try {
			await write();
		} finally {
			const left = (this.writing.get(path) ?? 1) - 1;
			if (left === 0) this.writing.delete(path);
			else this.writing.set(path, left);
			this.quietUntil.set(path, this.now() + QUIET_AFTER_WRITE_MS);
		}
	}

	isQuiet(path: string): boolean {
		if (this.writing.has(path)) return true;

		const until = this.quietUntil.get(path);
		if (until === undefined) return false;
		if (this.now() < until) return true;

		this.quietUntil.delete(path);
		return false;
	}
}
