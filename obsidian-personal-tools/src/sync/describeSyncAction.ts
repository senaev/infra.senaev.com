import type { ClientSyncAction } from 'senaev-utils/src/obsidianSync/ClientSyncAction';
import type { SyncConflictReport } from 'senaev-utils/src/obsidianSync/SyncApi';

function describeConflictResult(result: SyncConflictReport['result']): string {
	if (result.type === 'merged_texts') {
		return result.linesKeptTwice === 0 ? 'Merged' : `Merged, lines kept twice: ${result.linesKeptTwice}`;
	}

	return result.type === 'merged_settings' ? 'Merged settings' : `Saved a copy of ${result.originalPath}`;
}

/** One line of the sync log. */
export function describeSyncAction(action: ClientSyncAction): string {
	switch (action.type) {
		case 'reading_files':
			return `🔎 Reading new and changed files: ${action.count}`;
		case 'already_same':
			return `✅ Already the same: ${action.path}`;
		case 'uploaded':
			return `⬆️ Uploaded: ${action.path}`;
		case 'downloaded':
			return `⬇️ Downloaded: ${action.path}`;
		case 'deleted_here':
			return `🗑️ Deleted here: ${action.path}`;
		case 'deleted_on_server':
			return `🗑️ Deleted on the server: ${action.path}`;
		case 'conflict_resolved':
			return `🔀 ${describeConflictResult(action.result)}: ${action.path}`;
		case 'upload_outdated':
			return `🔁 The server has a newer version, trying again: ${action.path}`;
		case 'failed':
			return `❌ Failed: ${action.path}: ${action.message}`;
		case 'interrupted':
			return `⚠️ Interrupted: ${action.message}`;
		case 'resumed':
			return '▶️ Works again';
		case 'synced':
			return '☁️ Everything is synced';
	}
}
