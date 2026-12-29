import {
    describe, expect, it,
} from 'vitest';

import type { UnsignedInteger } from '../types/Number/UnsignedInteger';
import type { RelativePath } from '../types/Path/RelativePath';
import { getObjectKeys } from '../utils/Object/getObjectKeys/getObjectKeys';

import { syncVault } from './syncVault';
import { createInterruption } from './test-utils/createInterruption.test-util';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';
import { doNothing } from './test-utils/syncAfterChanges.test-util';
import { editFiles } from './test-utils/writeFiles.test-util';
import type { ClientDevice } from './ClientDevice';
import type { SyncApi } from './SyncApi';

type Interruption = 'app_closed' | 'connection_lost';

type Scenario = {
    changeMac: (mac: MemorySyncClient) => void;
    changePhone: (phone: MemorySyncClient) => void;
};

/** The mac has synced its change, and then the sync of the phone is interrupted. */
async function syncWithInterruption({
    scenario, interruption, callsBefore,
}: {
    scenario: Scenario;
    interruption: Interruption;
    callsBefore: UnsignedInteger;
}) {
    const { server } = createMemorySyncServer();
    const mac = createMemorySyncClient();
    const phone = createMemorySyncClient();
    let reports = 0;
    const countingServer: SyncApi = {
        ...server,
        write: async (request) => {
            const response = await server.write(request);

            if (response.result === 'saved' && request.change.type === 'file' && request.change.conflict !== null) {
                reports += 1;
            }

            return response;
        },
    };

    for (const path of [
        'note.md',
        'image.png',
        'folder/one.md',
        'folder/two.md',
    ]) {
        mac.edit({
            path,
            text: `first line\nmiddle\n${path}`,
            modifiedAt: 1,
        });
    }

    await syncVault(mac.device, server);
    await syncVault(phone.device, server);
    scenario.changeMac(mac);
    scenario.changePhone(phone);
    await syncVault(mac.device, countingServer);

    const { watch, hasHappened } = createInterruption(callsBefore);
    const interruptedDevice: ClientDevice = interruption === 'app_closed'
        ? {
            ...phone.device,
            fileSystem: watch(phone.device.fileSystem),
            syncState: watch(phone.device.syncState),
        }
        : phone.device;
    const interruptedServer = watch(countingServer);

    await syncVault(interruptedDevice, interruptedServer).catch(doNothing);

    const isInterrupted = hasHappened();

    await syncVault(phone.device, countingServer);
    await syncVault(mac.device, countingServer);

    const { lastChange } = await server.getChanges(null);

    return {
        isInterrupted,
        result: {
            phoneContents: phone.getContents(),
            macContents: mac.getContents(),
            // The same number of changes means that nothing was uploaded twice.
            version: lastChange.version,
            reports,
        },
    };
}

describe('G1–G5: a sync that is interrupted after any step ends as one without an interruption', () => {
    const scenarios: (Scenario & { name: string; paths: RelativePath[] })[] = [
        {
            name: 'files are changed, created and deleted here',
            changeMac: doNothing,
            changePhone: (phone) => {
                editFiles(phone, {
                    'note.md': 'changed',
                    'new/new.md': 'new',
                });
                phone.remove('folder');
            },
            paths: [
                'image.png',
                'new',
                'new/new.md',
                'note.md',
            ],
        },
        {
            name: 'files are changed, created and deleted there',
            changeMac: (mac) => {
                editFiles(mac, {
                    'note.md': 'changed',
                    'new/new.md': 'new',
                });
                mac.remove('folder');
            },
            changePhone: doNothing,
            paths: [
                'image.png',
                'new',
                'new/new.md',
                'note.md',
            ],
        },
        {
            name: 'a folder is renamed in letter case there',
            changeMac: (mac) => {
                mac.remove('folder');
                editFiles(mac, {
                    'Folder/one.md': 'one',
                    'Folder/two.md': 'two',
                });
            },
            changePhone: doNothing,
            paths: [
                'Folder',
                'Folder/one.md',
                'Folder/two.md',
                'image.png',
                'note.md',
            ],
        },
        {
            name: 'a note is changed on both sides',
            changeMac: (mac) => editFiles(mac, { 'note.md': 'first line, mac\nmiddle\nnote.md' }),
            changePhone: (phone) => editFiles(phone, { 'note.md': 'first line\nmiddle\nnote.md, phone' }),
            paths: [
                'folder',
                'folder/one.md',
                'folder/two.md',
                'image.png',
                'note.md',
            ],
        },
        {
            name: 'an image is changed on both sides',
            changeMac: (mac) => editFiles(mac, { 'image.png': 'mac' }),
            changePhone: (phone) => editFiles(phone, { 'image.png': 'phone' }),
            paths: [
                'folder',
                'folder/one.md',
                'folder/two.md',
                'image (Conflicted copy).png',
                'image.png',
                'note.md',
            ],
        },
        {
            name: 'a folder here, a file there',
            changeMac: (mac) => {
                mac.remove('folder');
                editFiles(mac, { folder: 'a file' });
            },
            changePhone: (phone) => editFiles(phone, { 'folder/one.md': 'changed' }),
            paths: [
                'folder',
                'folder (Conflicted copy)',
                'folder/one.md',
                'image.png',
                'note.md',
            ],
        },
    ];

    const cases = scenarios.flatMap((scenario) => [
        {
            ...scenario,
            interruption: 'app_closed' as const,
        },
        {
            ...scenario,
            interruption: 'connection_lost' as const,
        },
    ]);

    it.each(cases)('$interruption: $name', async ({
        interruption, paths, ...scenario
    }) => {
        const { result: expected } = await syncWithInterruption({
            scenario,
            interruption,
            callsBefore: Infinity,
        });
        const expectedPaths = getObjectKeys(expected.phoneContents).sort();

        expect(expectedPaths).toEqual(paths);
        expect(expected.macContents).toEqual(expected.phoneContents);

        let callsBefore = 0;
        let isInterrupted = true;

        while (isInterrupted) {
            const interrupted = await syncWithInterruption({
                scenario,
                interruption,
                callsBefore,
            });

            expect(interrupted.result, `interrupted after ${callsBefore} calls`).toEqual(expected);
            isInterrupted = interrupted.isInterrupted;
            callsBefore += 1;
        }
    });
});
