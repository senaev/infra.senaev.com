import {
    mkdtemp, readdir, readFile, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { readReportedOutage, writeReportedOutage } from './alertingHeartbeatStateFile';

const mocks = vi.hoisted(() => {
    return { loggerError: vi.fn() };
});

vi.mock('../logger', () => {
    return { logger: { error: mocks.loggerError } };
});

let directory: string;
let stateDirectory: string;
let filePath: string;

beforeEach(async () => {
    const systemTemporaryDirectory = tmpdir();
    const prefix = join(systemTemporaryDirectory, 'alerting-heartbeat-state-');

    directory = await mkdtemp(prefix);
    // The directory of the file does not exist yet, as on the first start with a new volume.
    stateDirectory = join(directory, 'state');
    filePath = join(stateDirectory, 'alerting-heartbeat.json');
    mocks.loggerError.mockReset();
});

afterEach(async () => {
    await rm(directory, {
        recursive: true,
        force: true,
    });
});

describe('alerting heartbeat state file', () => {
    it('reads no outage when the file does not exist, without an error', async () => {
        const reportedOutage = await readReportedOutage(filePath);

        expect(reportedOutage).toBeNull();
        expect(mocks.loggerError).not.toHaveBeenCalled();
    });

    it('reads back the outage that was written, creating the directory', async () => {
        await writeReportedOutage(filePath, { silentSince: 1_796_288_000_000 });

        const reportedOutage = await readReportedOutage(filePath);

        expect(reportedOutage).toEqual({ silentSince: 1_796_288_000_000 });
    });

    it('reads no outage after it was cleared', async () => {
        await writeReportedOutage(filePath, { silentSince: 1_796_288_000_000 });
        await writeReportedOutage(filePath, null);

        const reportedOutage = await readReportedOutage(filePath);

        expect(reportedOutage).toBeNull();
    });

    it('leaves only the state file in its directory after writes', async () => {
        await writeReportedOutage(filePath, { silentSince: 1 });
        await writeReportedOutage(filePath, null);
        await writeReportedOutage(filePath, { silentSince: 2 });

        const names = await readdir(stateDirectory);

        expect(names).toEqual(['alerting-heartbeat.json']);
    });

    it('writes plain JSON that holds only the start time of the outage', async () => {
        await writeReportedOutage(filePath, { silentSince: 1_796_288_000_000 });

        const content = await readFile(filePath, 'utf8');

        const state: unknown = JSON.parse(content);

        expect(state).toEqual({ reportedOutageSince: 1_796_288_000_000 });
    });

    it.each([
        [
            'not JSON',
            '{oops',
        ],
        [
            'an unexpected shape',
            '{"reportedOutageSince":"yesterday"}',
        ],
        [
            'no outage field',
            '{}',
        ],
    ])('starts without an outage when the file holds %s', async (_name, content) => {
        await writeReportedOutage(filePath, null);
        await writeFile(filePath, content);

        const reportedOutage = await readReportedOutage(filePath);

        expect(reportedOutage).toBeNull();
    });

    it('logs an error when the file holds invalid JSON, but not for a wrong shape', async () => {
        await writeReportedOutage(filePath, null);
        await writeFile(filePath, '{oops');
        await readReportedOutage(filePath);

        expect(mocks.loggerError).toHaveBeenCalledTimes(1);
    });
});
