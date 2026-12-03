import {
    mkdtemp, readdir, readFile, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createOutageReport } from './outageReport';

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
    const prefix = join(systemTemporaryDirectory, 'outage-report-');

    directory = await mkdtemp(prefix);
    // The directory of the file does not exist yet, as on the first start with a new volume.
    stateDirectory = join(directory, 'state');
    filePath = join(stateDirectory, 'outage.json');
    mocks.loggerError.mockReset();
});

afterEach(async () => {
    await rm(directory, {
        recursive: true,
        force: true,
    });
});

describe('createOutageReport', () => {
    it('has no outage when the file does not exist, without an error', async () => {
        const outageReport = await createOutageReport(filePath);

        const outageReportOutage = outageReport.getOutage();

        expect(outageReportOutage).toBeNull();
        expect(mocks.loggerError).not.toHaveBeenCalled();
    });

    it('returns the outage that was set', async () => {
        const outageReport = await createOutageReport(filePath);

        await outageReport.setOutage({ silentSince: 1_796_288_000_000 });

        const outageReportOutage = outageReport.getOutage();

        expect(outageReportOutage).toEqual({ silentSince: 1_796_288_000_000 });
    });

    it('gives a new report the outage of the previous one, as after a restart', async () => {
        const firstReport = await createOutageReport(filePath);

        await firstReport.setOutage({ silentSince: 1_796_288_000_000 });
        const secondReport = await createOutageReport(filePath);

        const secondReportOutage = secondReport.getOutage();

        expect(secondReportOutage).toEqual({ silentSince: 1_796_288_000_000 });
    });

    it('gives a new report no outage after it was cleared', async () => {
        const firstReport = await createOutageReport(filePath);

        await firstReport.setOutage({ silentSince: 1_796_288_000_000 });
        await firstReport.setOutage(null);
        const secondReport = await createOutageReport(filePath);

        const secondReportOutage = secondReport.getOutage();

        expect(secondReportOutage).toBeNull();
    });

    it('leaves only the file in its directory after several saves', async () => {
        const outageReport = await createOutageReport(filePath);

        await outageReport.setOutage({ silentSince: 1 });
        await outageReport.setOutage(null);
        await outageReport.setOutage({ silentSince: 2 });

        const names = await readdir(stateDirectory);

        expect(names).toEqual(['outage.json']);
    });

    it('writes plain JSON that holds only the start time of the outage', async () => {
        const outageReport = await createOutageReport(filePath);

        await outageReport.setOutage({ silentSince: 1_796_288_000_000 });
        const content = await readFile(filePath, 'utf8');
        const fileContent: unknown = JSON.parse(content);

        expect(fileContent).toEqual({ reportedOutageSince: 1_796_288_000_000 });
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
        const firstReport = await createOutageReport(filePath);

        await firstReport.setOutage({ silentSince: 1 });
        await writeFile(filePath, content);
        const secondReport = await createOutageReport(filePath);

        const secondReportOutage = secondReport.getOutage();

        expect(secondReportOutage).toBeNull();
    });

    it('logs an error when the file holds invalid JSON, but not for a wrong shape', async () => {
        const firstReport = await createOutageReport(filePath);

        await firstReport.setOutage({ silentSince: 1 });
        await writeFile(filePath, '{"reportedOutageSince":"yesterday"}');
        await createOutageReport(filePath);
        expect(mocks.loggerError).not.toHaveBeenCalled();

        await writeFile(filePath, '{oops');
        await createOutageReport(filePath);
        expect(mocks.loggerError).toHaveBeenCalledTimes(1);
    });

    it('keeps the outage in memory when the save fails and saves it on the retry', async () => {
        // A regular file in place of the directory makes every save fail.
        await writeFile(stateDirectory, 'not a directory');
        const outageReport = await createOutageReport(filePath);

        // Reading through a file as a directory fails too and is logged on its own.
        mocks.loggerError.mockReset();

        await outageReport.setOutage({ silentSince: 5 });

        const outageReportOutage = outageReport.getOutage();

        expect(outageReportOutage).toEqual({ silentSince: 5 });
        expect(mocks.loggerError).toHaveBeenCalledTimes(1);

        await rm(stateDirectory);
        await outageReport.retrySave();
        const nextReport = await createOutageReport(filePath);

        const nextReportOutage = nextReport.getOutage();

        expect(nextReportOutage).toEqual({ silentSince: 5 });
        expect(mocks.loggerError).toHaveBeenCalledTimes(1);
    });

    it('does not write the file again when nothing changed', async () => {
        const outageReport = await createOutageReport(filePath);

        await outageReport.setOutage({ silentSince: 5 });
        await rm(stateDirectory, { recursive: true });
        await outageReport.retrySave();

        const reading = readdir(stateDirectory);

        await expect(reading).rejects.toThrow();
    });
});
