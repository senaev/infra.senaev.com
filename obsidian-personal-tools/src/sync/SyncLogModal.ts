import { type App, Component, Modal, Notice, Setting } from 'obsidian';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import type { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import { subscribeValueSignalAndCallWithCurrentValue } from 'senaev-utils/src/utils/ValueSignal/subscribeValueSignalAndCallWithCurrentValue/subscribeValueSignalAndCallWithCurrentValue';
import { describeSyncStatus, type VaultSyncStatus } from './describeSyncStatus';
import type { SyncLog, SyncLogLine } from './SyncLog';

function formatLine({ time, text }: SyncLogLine): string {
	return `${new Date(time).toLocaleTimeString()} ${text}`;
}

/** Shows new lines while it is open. */
export class SyncLogModal extends Modal {
	private readonly subscriptions = new Component();

	constructor(app: App, private readonly options: { log: SyncLog; status: ValueSignal<VaultSyncStatus> }) {
		super(app);
	}

	override onOpen(): void {
		const { log, status } = this.options;
		this.subscriptions.load();
		this.titleEl.setText('Sync log');

		const statusEl = this.contentEl.createEl('p');
		const linesEl = this.contentEl.createDiv({ cls: 'senaev-sync-log-lines' });
		const scrollToEnd = () => { linesEl.scrollTop = linesEl.scrollHeight; };

		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText('Copy').onClick(() => void this.copy()));

		for (const line of log.getLines()) {
			linesEl.createDiv({ text: formatLine(line) });
		}

		scrollToEnd();

		this.subscriptions.register(subscribeValueSignalAndCallWithCurrentValue(status, (currentStatus) => {
			statusEl.setText(describeSyncStatus(currentStatus));
		}));
		this.subscriptions.register(log.lastLine.subscribe((line) => {
			if (line === null) {
				return;
			}

			// The user can scroll up to read, and new lines must not move the text then.
			const isAtEnd = linesEl.scrollHeight - linesEl.scrollTop - linesEl.clientHeight < 1;

			linesEl.createDiv({ text: formatLine(line) });

			if (linesEl.childElementCount > log.maxLines) {
				linesEl.firstElementChild?.remove();
			}

			if (isAtEnd) {
				scrollToEnd();
			}
		}));
	}

	override onClose(): void {
		this.subscriptions.unload();
		this.contentEl.empty();
	}

	private async copy(): Promise<void> {
		const text = this.options.log.getLines().map(formatLine).join('\n');

		try {
			await navigator.clipboard.writeText(text);
			new Notice('The sync log is copied.');
		} catch (error) {
			new Notice(`Could not copy the sync log: ${stringifyUnknownError(error)}`);
		}
	}
}
