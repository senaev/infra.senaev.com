import type { ClientSyncAction } from 'senaev-utils/src/obsidianSync/ClientSyncAction';
import { isInSettingsFolder } from 'senaev-utils/src/obsidianSync/syncedPaths';

/** The sync changed a file of the settings on this device, so Obsidian can still use the old version. */
export function changesSettingsHere(action: ClientSyncAction): boolean {
	switch (action.type) {
		case 'downloaded':
		case 'deleted_here':
		case 'conflict_resolved':
			return isInSettingsFolder(action.path);
		default:
			return false;
	}
}
