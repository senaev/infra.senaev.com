import { expect } from 'vitest';

import type { RelativePath } from '../../types/Path/RelativePath';
import type { SyncApi, SyncConflictReport } from '../SyncApi';
import { syncVault } from '../syncVault';

import { createMemorySyncClient, type MemorySyncClient } from './createMemorySyncClient.test-util';
import { createMemorySyncServer } from './createMemorySyncServer.test-util';

export function doNothing(): void {
    // This device has no change.
}

/** Two devices that have synced `prepare`, and then each made its own change while offline. The mac connects first. */
export async function syncAfterChanges({
    prepare, changeMac, changePhone,
}: {
    prepare: (mac: MemorySyncClient) => void;
    changeMac: (mac: MemorySyncClient) => void;
    changePhone: (phone: MemorySyncClient) => void;
}) {
    const { server } = createMemorySyncServer();
    const mac = createMemorySyncClient();
    const phone = createMemorySyncClient();
    const reports: { path: RelativePath; result: SyncConflictReport['result'] }[] = [];
    const reportingServer: SyncApi = {
        ...server,
        write: (request) => {
            const { path, change } = request;

            if (change.type === 'file' && change.conflict !== null) {
                reports.push({
                    path,
                    result: change.conflict.result,
                });
            }

            return server.write(request);
        },
    };
    const syncMac = () => syncVault(mac.device, reportingServer);
    const syncPhone = () => syncVault(phone.device, reportingServer);

    prepare(mac);
    await syncMac();
    await syncPhone();
    // Now the mac has also handled its own uploads.
    await syncMac();
    [
        mac,
        phone,
    ].forEach((device) => {
        device.takeActions();
        device.takeReadPaths();
    });

    changeMac(mac);
    changePhone(phone);
    await syncMac();
    await syncPhone();

    const macActions = mac.takeActions();
    const phoneActions = phone.takeActions();
    const readPaths = mac.takeReadPaths();

    await syncMac();
    mac.takeActions();
    mac.takeReadPaths();
    await syncMac();
    await syncPhone();

    // After each scenario both devices are equal, and one more sync does nothing.
    const contents = mac.getContents();
    const phoneContents = phone.getContents();
    const lateActions = [
        ...mac.takeActions(),
        ...phone.takeActions(),
    ];
    const lateReadPaths = mac.takeReadPaths();

    expect(contents).toEqual(phoneContents);
    expect(lateActions).toEqual([]);
    expect(lateReadPaths).toEqual([]);

    return {
        contents,
        macActions,
        phoneActions,
        readPaths,
        reports,
    };
}
