import type { SyncStatus } from 'senaev-utils/src/obsidianSync/startSyncLoop';

/** In the keychain of Obsidian. It is separate for each vault and does not sync. */
export const TOKEN_SECRET_NAME = 'senaev-sync-token';

export type VaultSyncStatus = SyncStatus | { type: 'off' };

export function describeSyncStatus(status: VaultSyncStatus): string {
	if (status.type === 'off') {
		return `Sync is off. To turn it on, add the secret ${TOKEN_SECRET_NAME} in Settings → Keychain.`;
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
