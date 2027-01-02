import type { UnsignedInteger } from 'senaev-utils/src/types/Number/UnsignedInteger';
import type { UnixTimeMs } from 'senaev-utils/src/types/Time/UnixTimeMs';
import { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';

export type SyncLogLine = {
	time: UnixTimeMs;
	text: string;
};

/** What the sync did on this device since the start of Obsidian. */
export class SyncLog {
	readonly lastLine = new ValueSignal<SyncLogLine | null>(null);
	private lines: SyncLogLine[] = [];

	constructor(readonly maxLines: UnsignedInteger) {}

	add(line: SyncLogLine): void {
		this.lines = [...this.lines, line].slice(-this.maxLines);
		this.lastLine.dispatch(line);
	}

	getLines(): readonly SyncLogLine[] {
		return this.lines;
	}
}
