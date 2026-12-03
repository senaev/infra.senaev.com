import {
    mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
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

beforeEach(() => {
    const systemTemporaryDirectory = tmpdir();
    const prefix = join(systemTemporaryDirectory, 'outage-report-');

    directory = mkdtempSync(prefix);
    // The directory of the file does not exist yet, as on the first start with a new volume.
    stateDirectory = join(directory, 'state');
    filePath = join(stateDirectory, 'outage.json');
    mocks.loggerError.mockReset();
});

afterEach(() => {
    rmSync(directory, {
        recursive: true,
        force: true,
    });
});

describe('createOutageReport', () => {
    it('has no outage when the file does not exist, without an error', () => {
        const outageReport = createOutageReport(filePath);

        const outageReportOutage = outageReport.getOutage();

        expect(outageReportOutage).toBeNull();
        expect(mocks.loggerError).not.toHaveBeenCalled();
    });

    it('returns the outage that was set', () => {
        const outageReport = createOutageReport(filePath);

        outageReport.setOutage({ silentSince: 1_796_288_000_000 });

        const outageReportOutage = outageReport.getOutage();

        expect(outageReportOutage).toEqual({ silentSince: 1_796_288_000_000 });
    });

    it('gives a new report the outage of the previous one, as after a restart', () => {
        const firstReport = createOutageReport(filePath);

        firstReport.setOutage({ silentSince: 1_796_288_000_000 });
        const secondReport = createOutageReport(filePath);

        const secondReportOutage = secondReport.getOutage();

        expect(secondReportOutage).toEqual({ silentSince: 1_796_288_000_000 });
    });

    it('gives a new report no outage after it was cleared', () => {
        const firstReport = createOutageReport(filePath);

        firstReport.setOutage({ silentSince: 1_796_288_000_000 });
        firstReport.setOutage(null);
        const secondReport = createOutageReport(filePath);

        const secondReportOutage = secondReport.getOutage();

        expect(secondReportOutage).toBeNull();
    });

    it('removes the file when the outage is cleared, also when there is none', () => {
        const outageReport = createOutageReport(filePath);

        outageReport.setOutage(null);
        outageReport.setOutage({ silentSince: 1 });
        outageReport.setOutage(null);
        outageReport.setOutage(null);
        const names = readdirSync(stateDirectory);

        expect(names).toEqual([]);
    });

    it('leaves only the file in its directory after several saves', () => {
        const outageReport = createOutageReport(filePath);

        outageReport.setOutage({ silentSince: 1 });
        outageReport.setOutage(null);
        outageReport.setOutage({ silentSince: 2 });

        const names = readdirSync(stateDirectory);

        expect(names).toEqual(['outage.json']);
    });

    it('writes the outage as plain JSON', () => {
        const outageReport = createOutageReport(filePath);

        outageReport.setOutage({ silentSince: 1_796_288_000_000 });
        const content = readFileSync(filePath, 'utf8');
        const fileContent: unknown = JSON.parse(content);

        expect(fileContent).toEqual({ silentSince: 1_796_288_000_000 });
    });

    it.each([
        [
            'not JSON',
            '{oops',
        ],
        [
            'an unexpected shape',
            '{"silentSince":"yesterday"}',
        ],
        [
            'no outage field',
            '{}',
        ],
    ])('starts without an outage when the file holds %s', (_name, content) => {
        const firstReport = createOutageReport(filePath);

        firstReport.setOutage({ silentSince: 1 });
        writeFileSync(filePath, content);
        const secondReport = createOutageReport(filePath);

        const secondReportOutage = secondReport.getOutage();

        expect(secondReportOutage).toBeNull();
    });

    it('logs an error when the file holds invalid JSON, but not for a wrong shape', () => {
        const firstReport = createOutageReport(filePath);

        firstReport.setOutage({ silentSince: 1 });
        writeFileSync(filePath, '{"silentSince":"yesterday"}');
        createOutageReport(filePath);
        expect(mocks.loggerError).not.toHaveBeenCalled();

        writeFileSync(filePath, '{oops');
        createOutageReport(filePath);
        expect(mocks.loggerError).toHaveBeenCalledTimes(1);
    });

    it('keeps the outage in memory and logs when the save fails', () => {
        // A regular file in place of the directory makes every save fail.
        writeFileSync(stateDirectory, 'not a directory');
        const outageReport = createOutageReport(filePath);

        // Reading through a file as a directory fails too and is logged on its own.
        mocks.loggerError.mockReset();
        outageReport.setOutage({ silentSince: 5 });
        const outage = outageReport.getOutage();

        expect(outage).toEqual({ silentSince: 5 });
        expect(mocks.loggerError).toHaveBeenCalledTimes(1);
    });
});
