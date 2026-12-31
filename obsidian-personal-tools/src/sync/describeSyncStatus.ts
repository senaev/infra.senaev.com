import type { SyncStatus } from 'senaev-utils/src/obsidianSync/startSyncLoop';

export type VaultSyncStatus = SyncStatus | { type: 'off' };

export function describeSyncStatus(status: VaultSyncStatus): string {
	if (status.type === 'off') {
		return 'Sync is off';
	}

	if (status.type === 'syncing') {
		return 'Syncing…';
	}

	if (status.type === 'synced') {
		return `Synced at ${new Date(status.syncedAt).toLocaleTimeString()}`;
	}

	if (status.type === 'interrupted') {
		return `Sync error: ${status.message}`;
	}

	return `Not synced yet: ${status.paths.join(', ')}`;
}
