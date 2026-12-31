import type { SyncApi } from 'senaev-utils/src/obsidianSync/SyncApi';
import { isSyncedFile, isSyncedFolder } from 'senaev-utils/src/obsidianSync/syncedPaths';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

/** The device does not list `.obsidian/` yet, so without this it would take its files for deleted ones. */
export function skipSettingsFolder(server: SyncApi, settingsFolder: RelativePath): SyncApi {
	return {
		...server,
		getChanges: async (after) => {
			const { lastChange, changes } = await server.getChanges(after);

			return {
				lastChange,
				changes: changes.filter(({ path }) => {
					const isInSettings = path === settingsFolder || path.startsWith(`${settingsFolder}/`);

					return !isInSettings && (isSyncedFile(path) || isSyncedFolder(path));
				}),
			};
		},
	};
}
