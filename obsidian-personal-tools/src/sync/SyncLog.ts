import type { UnsignedInteger } from 'senaev-utils/src/types/Number/UnsignedInteger';
import type { UnixTimeMs } from 'senaev-utils/src/types/Time/UnixTimeMs';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';

export type SyncLogLine = {
	time: UnixTimeMs;
	text: string;
};

/** What the sync did on this device. */
export class SyncLog {
	readonly lastLine = new Signal<SyncLogLine | null>(null);
	private lines: SyncLogLine[] = [];

	constructor(readonly maxLines: UnsignedInteger) {}

	add(line: SyncLogLine): void {
		this.lines = [...this.lines, line].slice(-this.maxLines);
		this.lastLine.dispatch(line);
	}

	/** The lines from before the restart. */
	restore(lines: readonly SyncLogLine[]): void {
		this.lines = [...lines, ...this.lines].slice(-this.maxLines);
	}

	getLines():readonly SyncLogLine[] {
		return this.lines;
	}
}
