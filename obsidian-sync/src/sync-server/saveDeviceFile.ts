import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type {
    SyncVersion, SyncWriteRequest, SyncWriteResponse,
} from 'senaev-utils/src/obsidianSync/SyncApi';

import type { VaultDeviceTimes, VaultFileManager } from '../vault-store/VaultFileManager';

import type { ServerIndex } from './ServerIndex';

export type DeviceFile = Pick<SyncWriteRequest, 'path' | 'stateId' | 'replacedVersion'> & {
    content: Uint8Array;
    times: VaultDeviceTimes;
};

/**
 * Saves the file only when the device has seen the last version of the path. Fails when the disk has a change that the
 * index does not know yet, for example by `ob`: the next quick check finds it.
 */
export function saveDeviceFile({ index, files }: {
    index: ServerIndex;
    files: Pick<VaultFileManager, 'runWithoutOtherWrites' | 'writeFromDevice'>;
}, {
    path, stateId, replacedVersion, content, times,
}: DeviceFile): Promise<SyncWriteResponse> {
    const execution = createCommandExecution();
    const getVersion = (): SyncVersion => index.getRow(path)?.version ?? 0;

    return files.runWithoutOtherWrites({
        paths: [path],
        execution,
        run: async () => {
            if (index.getLastChange().stateId !== stateId || getVersion() !== replacedVersion) {
                return { result: 'outdated' };
            }

            const replaced = index.getRow(path)?.entry;

            await files.writeFromDevice({
                path,
                content,
                deviceTimes: times,
                expectedHash: replaced?.type === 'file' ? replaced.hash : null,
                execution,
            });

            return {
                result: 'saved',
                version: getVersion(),
            };
        },
    });
}
