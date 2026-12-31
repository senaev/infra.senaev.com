import type { App } from 'obsidian';
import { isNameAllowedOnAndroid } from 'senaev-utils/src/obsidianSync/isNameAllowedOnDevices';
import type { SyncApi } from 'senaev-utils/src/obsidianSync/SyncApi';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { isString } from 'senaev-utils/src/utils/String/isString';

type SkippedPathsStorage = Pick<App, 'loadLocalStorage' | 'saveLocalStorage'>;

const SKIPPED_PATHS_KEY = 'senaev-sync-skipped-paths';

function isPathAllowed(path: RelativePath): boolean {
	return path.split('/').every(isNameAllowedOnAndroid);
}

/** The paths that the server has and this device cannot save. */
export function readSkippedPaths(storage: SkippedPathsStorage): RelativePath[] {
	const saved: unknown = storage.loadLocalStorage(SKIPPED_PATHS_KEY);

	return Array.isArray(saved) ? saved.filter(isString) : [];
}

/** For Android. Without this, the device would try to save such a file again and again, and never finish a sync. */
export function skipForbiddenNames(server: SyncApi, { storage, onSkip }: {
	/** The server lists a change only once, so the skipped paths must survive a restart. */
	storage: SkippedPathsStorage;
	onSkip: (path: RelativePath) => void;
}): SyncApi {
	return {
		...server,
		getChanges: async (after) => {
			const { lastChange, changes } = await server.getChanges(after);
			const hasEveryPath = after?.stateId !== lastChange.stateId;
			const skippedPaths = new Set(hasEveryPath ? [] : readSkippedPaths(storage));

			for (const { path, entry } of changes.filter((change) => !isPathAllowed(change.path))) {
				if (entry.type === 'deleted') {
					skippedPaths.delete(path);
				} else {
					skippedPaths.add(path);
					onSkip(path);
				}
			}

			storage.saveLocalStorage(SKIPPED_PATHS_KEY, [...skippedPaths]);

			return {
				lastChange,
				changes: changes.filter(({ path }) => isPathAllowed(path)),
			};
		},
	};
}
