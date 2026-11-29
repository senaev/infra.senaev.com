import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

import {
    afterEach, expect, it, vi,
} from 'vitest';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { createTestVault, type TestVault } from '../createTestVault';
import { csvQueryTool } from '../tools/csvQueryTool';

import { publishCsv } from './publishCsv';
import {
    runCsvQuery, type CsvQueryInput, type CsvQueryResult,
} from './runCsvQuery';

// These tests assert real SQL and real file persistence, not child-process startup.
// Real permissions, cancellation/deadline and HTTP process wiring have separate integration coverage.
vi.mock('./runCsvQuery', async () => {
    const { createRequire } = await import('node:module');
    const { execute } = createRequire(__filename)('./queryWorker.cjs') as {
        execute: (input: CsvQueryInput) => { result?: CsvQueryResult; error?: string };
    };

    return {
        runCsvQuery: vi.fn((input: CsvQueryInput) => {
            const clonedInput = structuredClone(input);
            const reply = execute(clonedInput);

            if (reply.error || !reply.result) {
                throw new CommandError('invalid_arguments', reply.error ?? 'Invalid engine result');
            }

            return Promise.resolve(reply.result);
        }),
    };
});

let vault: TestVault | undefined;
const hash = (text: string) => {
    return createHash('sha256').update(text).digest('hex');
};
const request = (sql: string, expectedHash?: string | null) => {
    return {
        tables: [
            {
                name: 't',
                paths: ['data.csv'],
                ...expectedHash === undefined ? {} : { expectedHash },
            },
        ],
        sql,
    };
};

afterEach(async () => {
    await vault?.remove();
});

it('creates a CSV and uses its returned hash for the next INSERT', async () => {
    vault = await createTestVault({});
    const createRequest = request('CREATE TABLE t(id TEXT, value TEXT)', null);
    const created = await csvQueryTool(vault.config, createRequest);

    const expectedHash = hash('id,value\n');

    expect(created.hash).toBe(expectedHash);
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe('id,value\n');
    const inserted = await csvQueryTool(vault.config, {
        ...request('INSERT INTO t VALUES (?, ?)', created.hash as string),
        params: [
            '00123',
            'first',
        ],
    });

    expect(inserted).toMatchObject({
        affectedRows: 1,
        hash: hash('id,value\n00123,first\n'),
    });
});

it('updates through WITH and reads all source values as text', async () => {
    vault = await createTestVault({ 'data.csv': 'id,value\n00123,first\n' });
    const inserted = { hash: hash('id,value\n00123,first\n') };
    const queryRequest = request('WITH chosen AS (SELECT \'00123\' AS id) UPDATE t SET value=\'updated\' WHERE id IN (SELECT id FROM chosen)', inserted.hash as string);
    const updated = await csvQueryTool(vault.config, queryRequest);

    const expectedHash = hash('id,value\n00123,updated\n');

    expect(updated.hash).toBe(expectedHash);
    const selectRequest = request('SELECT id,value,typeof(id) FROM t');
    const selected = await csvQueryTool(vault.config, selectRequest);

    expect(selected).toMatchObject({
        hash: updated.hash,
        rows: [
            [
                '00123',
                'updated',
                'text',
            ],
        ],
    });
});

it('returns unchanged hashes for unmatched deletes and keeps headers after deleting all rows', async () => {
    vault = await createTestVault({ 'data.csv': 'id,value\n00123,updated\n' });
    const updated = { hash: hash('id,value\n00123,updated\n') };
    const deleteRequest2 = request('DELETE FROM t WHERE id=\'missing\'', updated.hash as string);
    const noop = await csvQueryTool(vault.config, deleteRequest2);

    expect(noop).toMatchObject({
        changed: false,
        affectedRows: 0,
        hash: updated.hash,
    });
    const deleteRequest = request('DELETE FROM t', updated.hash as string);
    const deleted = await csvQueryTool(vault.config, deleteRequest);

    const expectedHash = hash('id,value\n');

    expect(deleted.hash).toBe(expectedHash);
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe('id,value\n');
});

it('initializes a zero-byte CSV through CREATE TABLE without upload', async () => {
    vault = await createTestVault({ 'data.csv': '' });
    const expectedHash2 = hash('');
    const createRequest = request('CREATE TABLE t(id, value)', expectedHash2);
    const result = await csvQueryTool(vault.config, createRequest);

    const expectedHash = hash('id,value\n');

    expect(result.hash).toBe(expectedHash);
});

it('preserves hashes on errors and rejects stale hashes without overwriting data', async () => {
    const text = 'id,value\n00123,first\n';

    vault = await createTestVault({ 'data.csv': text });
    const placeholderHash = 'a'.repeat(64);
    const updateRequest = request('UPDATE t SET value=\'changed\'', placeholderHash);
    const updateQuery = csvQueryTool(vault.config, updateRequest);

    await expect(updateQuery).rejects.toMatchObject({
        code: 'conflict',
        details: { hash: hash(text) },
    });
    const textHash = hash(text);
    const insertRequest = request('INSERT INTO t VALUES (\'x\',NULL)', textHash);
    const insertQuery = csvQueryTool(vault.config, insertRequest);

    await expect(insertQuery).rejects.toMatchObject({
        code: 'invalid_arguments',
        details: { hash: hash(text) },
    });
    const updateRequest2 = request('UPDATE t SET value=\'changed\'', undefined);
    const updateQuery2 = csvQueryTool(vault.config, updateRequest2);

    await expect(updateQuery2).rejects.toMatchObject({
        code: 'invalid_arguments',
        details: { hash: hash(text) },
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('rechecks the file hash at publication and rejects create races', async () => {
    vault = await createTestVault({ 'data.csv': 'id\nnew\n' });
    const publication = {
        path: 'data.csv',
        expectedHash: hash('id\nold\n'),
        original: 'id\nold\n',
        csv: 'id\nedited\n',
    };
    const execution = createCommandExecution();
    const publishCsvResult = publishCsv(vault.config, publication, execution);

    await expect(publishCsvResult).rejects.toMatchObject({ code: 'conflict' });
    const createRequest = request('CREATE TABLE t(id)', null);
    const createQuery = csvQueryTool(vault.config, createRequest);

    await expect(createQuery).rejects.toMatchObject({ code: 'conflict' });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe('id\nnew\n');
});

it.each([
    'DROP TABLE t',
    'ALTER TABLE t RENAME COLUMN value TO extra',
    'CREATE TRIGGER x AFTER UPDATE ON t BEGIN DELETE FROM t; END',
    'ATTACH DATABASE \'/tmp/x\' AS x',
    'UPDATE t SET value=\'x\'; DELETE FROM t',
    'UPDATE t SET value=x\'FF\'',
    'UPDATE t SET value=\'x\' RETURNING *',
])('rejects unsupported or unsafe SQL without changing the CSV: %s', async (sql) => {
    const text = 'id,value\n00123,first\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const queryRequest = request(sql, textHash);
    const csvQueryResult = csvQueryTool(vault.config, queryRequest);

    await expect(csvQueryResult).rejects.toMatchObject({
        code: 'invalid_arguments',
        details: { hash: hash(text) },
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('preserves BOM, CRLF, quoting, Unicode and leading zeros across edits', async () => {
    const text = '\uFEFFid,value\r\n00123,"café, 猫"\r\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const result = await csvQueryTool(vault.config, {
        ...request('UPDATE t SET value=?', textHash),
        params: ['new,"quoted"\nline'],
    });

    const dataPath2 = vault.path('data.csv');
    const updated = await readFile(dataPath2, 'utf8');

    const startsWithResult = updated.startsWith('\uFEFFid,value\r\n');

    expect(startsWithResult).toBe(true);
    const updatedHash = hash(updated);

    expect(result.hash).toBe(updatedHash);
    const selectRequest = request('SELECT id,value FROM t');

    expect((await csvQueryTool(vault.config, selectRequest)).rows).toEqual([
        [
            '00123',
            'new,"quoted"\nline',
        ],
    ]);

    await writeFile(dataPath2, text);
});

it.each([
    'CREATE TABLE t(id INTEGER)',
    'CREATE TABLE t(id TEXT PRIMARY KEY)',
    'CREATE TABLE t(id TEXT DEFAULT \'x\')',
    'CREATE TABLE t(id TEXT CHECK(id<>\'\'))',
    'CREATE TABLE t(id TEXT COLLATE NOCASE)',
    'CREATE TABLE t(id TEXT REFERENCES other(id))',
    'CREATE TABLE t AS SELECT 1 AS id',
    'CREATE TABLE t(_source_path TEXT)',
    'CREATE TABLE other(id TEXT)',
    'PRAGMA writable_schema=ON',
    'UPDATE sqlite_master SET sql=\'x\'',
])('rejects unsafe/unpersistable CREATE/schema SQL without creating a file: %s', async (sql) => {
    vault = await createTestVault({});
    const queryRequest = request(sql, null);
    const csvQueryResult = csvQueryTool(vault.config, queryRequest);

    await expect(csvQueryResult).rejects.toMatchObject({
        code: 'invalid_arguments',
        details: { hash: null },
    });
    const dataPath = vault.path('data.csv');
    const dataRead = readFile(dataPath);

    await expect(dataRead).rejects.toMatchObject({ code: 'ENOENT' });
});

it('supports quoted keyword column names without treating their text as schema features', async () => {
    vault = await createTestVault({});
    const createRequest = request('CREATE TABLE t("CHECK" TEXT, "a""b" TEXT)', null);
    const result = await csvQueryTool(vault.config, createRequest);

    expect(result).toMatchObject({
        affectedRows: 0,
        hash: hash('CHECK,"a""b"\n'),
    });
});

it('can read a joined table while updating exactly one physical CSV', async () => {
    vault = await createTestVault({
        'data.csv': 'id,value\n001,first\n',
        'labels.csv': 'id,label\n001,updated\n',
    });
    const result = await csvQueryTool(vault.config, {
        tables: [
            {
                name: 't',
                paths: ['data.csv'],
                expectedHash: hash('id,value\n001,first\n'),
            },
            {
                name: 'labels',
                paths: ['labels.csv'],
            },
        ],
        sql: 'UPDATE t SET value=(SELECT label FROM labels WHERE labels.id=t.id)',
    });

    expect(result.hashes).toEqual([
        {
            path: 'data.csv',
            hash: hash('id,value\n001,updated\n'),
        },
        {
            path: 'labels.csv',
            hash: hash('id,label\n001,updated\n'),
        },
    ]);
    const labelsPath = vault.path('labels.csv');
    const labelsContents = await readFile(labelsPath, 'utf8');

    expect(labelsContents).toBe('id,label\n001,updated\n');
});

it('preserves byte formatting and hashes when an edit matches no rows', async () => {
    const text = '"id","value"\r\n"001","first"\r\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const updateRequest = request('UPDATE t SET value=\'x\' WHERE id=\'missing\'', textHash);
    const result = await csvQueryTool(vault.config, updateRequest);

    expect(result).toMatchObject({
        affectedRows: 0,
        changed: false,
        hash: hash(text),
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('rejects SQL edits that exceed export bounds without publishing partial changes', async () => {
    const text = 'id,value\n001,first\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const updateRequest = request('UPDATE t SET value=printf(\'%70000s\',\'x\')', textHash);
    const updateQuery = csvQueryTool(vault.config, updateRequest);

    await expect(updateQuery).rejects.toMatchObject({
        code: 'invalid_arguments',
        details: { hash: hash(text) },
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('keeps LF record delimiters when a quoted cell contains CRLF', async () => {
    const text = 'id,value\n001,"line1\r\nline2"\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const updateRequest = request('UPDATE t SET id=\'002\'', textHash);

    await csvQueryTool(vault.config, updateRequest);
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe('id,value\n002,"line1\r\nline2"\n');
});

it('rejects symlink paths for existing edits and new-file creation', async () => {
    const { symlink, mkdir } = await import('node:fs/promises');

    vault = await createTestVault({ 'original.csv': 'id\n001\n' });
    const originalPath = vault.path('original.csv');
    const dataPath = vault.path('data.csv');

    await symlink(originalPath, dataPath);
    const expectedHash2 = hash('id\n001\n');
    const updateRequest = request('UPDATE t SET id=\'002\'', expectedHash2);
    const updateQuery = csvQueryTool(vault.config, updateRequest);

    await expect(updateQuery).rejects.toMatchObject({ code: 'forbidden_path' });
    const realPath = vault.path('real');

    await mkdir(realPath);
    const aliasPath = vault.path('alias');

    await symlink(realPath, aliasPath);
    const csvQueryResult2 = csvQueryTool(vault.config, {
        tables: [
            {
                name: 't',
                paths: ['alias/new.csv'],
                expectedHash: null,
            },
        ],
        sql: 'CREATE TABLE t(id)',
    });

    await expect(csvQueryResult2).rejects.toMatchObject({ code: 'forbidden_path' });
    const originalContents = await readFile(originalPath, 'utf8');

    expect(originalContents).toBe('id\n001\n');
    const newPath = vault.path('real/new.csv');
    const newRead = readFile(newPath);

    await expect(newRead).rejects.toMatchObject({ code: 'ENOENT' });
});

it('rejects generated NUL values so edits cannot create an unreadable CSV', async () => {
    const text = 'id,value\n001,first\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const updateRequest = request('UPDATE t SET value=CAST(x\'00\' AS TEXT)', textHash);
    const updateQuery = csvQueryTool(vault.config, updateRequest);

    await expect(updateQuery).rejects.toMatchObject({
        code: 'invalid_arguments',
        details: { hash: hash(text) },
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('preserves a literal BOM inside the first column name', async () => {
    const text = '"\uFEFFid",value\n001,first\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const updateRequest = request('UPDATE t SET value=\'updated\'', textHash);

    await csvQueryTool(vault.config, updateRequest);
    const selectRequest = request('SELECT * FROM t');

    expect((await csvQueryTool(vault.config, selectRequest)).columns[0]?.name).toBe('\uFEFFid');
});

it('treats a SELECT with expectedHash as a read and checks its precondition', async () => {
    const text = '"id","value"\r\n"001","first"\r\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const selectRequest2 = request('SELECT id,value,_source_record FROM t', textHash);
    const selectResult = await csvQueryTool(vault.config, selectRequest2);

    expect(selectResult).toMatchObject({
        changed: false,
        hash: hash(text),
        rows: [
            [
                '001',
                'first',
                '1',
            ],
        ],
    });
    const placeholderHash = 'a'.repeat(64);
    const selectRequest = request('SELECT * FROM t', placeholderHash);
    const selectQuery = csvQueryTool(vault.config, selectRequest);

    await expect(selectQuery).rejects.toMatchObject({ code: 'conflict' });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('exports a full-size edited CSV under the production worker limits', async () => {
    // Exercise the byte boundary with few fields; the read stress test separately
    // covers 40,000 records / 100 columns without paying both costs in this fixture.
    const header = 'c0,c1,c2,c3\n';
    const count = 1000;
    const row = `${'x'.repeat(4000)},,,\n`;
    const padding = 10 * 1024 * 1024 - Buffer.byteLength(header) - count * Buffer.byteLength(row);
    const text = header + 'y'.repeat(padding % 1000) + Array.from({ length: count }, () => {
        const floorResult = Math.floor(padding / count);

        return 'y'.repeat(floorResult) + row;
    }).join('');
    const actual = await vi.importActual<typeof import('./runCsvQuery')>('./runCsvQuery');

    vi.mocked(runCsvQuery).mockImplementationOnce(actual.runCsvQuery);
    const byteLength2 = Buffer.byteLength(text);

    expect(byteLength2).toBe(10 * 1024 * 1024);
    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const updateRequest = request('UPDATE t SET c0=\'changed\' WHERE rowid=1', textHash);
    const result = await csvQueryTool(vault.config, updateRequest);
    const dataPath = vault.path('data.csv');
    const saved = await readFile(dataPath, 'utf8');

    expect(result).toMatchObject({
        affectedRows: 1,
        changed: true,
        hash: hash(saved),
    });
    const startsWithResult = saved.startsWith(`${header}changed,`);

    expect(startsWithResult).toBe(true);
    const splitResult = saved.split('\n');

    expect(splitResult).toHaveLength(count + 2);
}, 10000);

it('imports entirely empty records as empty TEXT cells alongside nonempty records', async () => {
    vault = await createTestVault({ 'data.csv': 'id,value\n,\n001,\n' });
    const selectRequest = request('SELECT id,value,typeof(id),typeof(value) FROM t');

    expect((await csvQueryTool(vault.config, selectRequest)).rows).toEqual([
        [
            '',
            '',
            'text',
            'text',
        ],
        [
            '001',
            '',
            'text',
            'text',
        ],
    ]);
});

it('initializes a BOM-only file instead of treating CREATE as an unmatched edit', async () => {
    vault = await createTestVault({ 'data.csv': '\uFEFF' });
    const expectedHash = hash('\uFEFF');
    const createRequest = request('CREATE TABLE t(id TEXT, value TEXT)', expectedHash);
    const result = await csvQueryTool(vault.config, createRequest);

    expect(result).toMatchObject({
        changed: true,
        affectedRows: 0,
        hash: hash('\uFEFFid,value\n'),
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe('\uFEFFid,value\n');
});

it.each([
    'ALTER TABLE t ADD COLUMN extra TEXT',
    'ALTER TABLE t ADD extra',
    'ALTER TABLE main.t ADD COLUMN "extra" TEXT;',
    '-- leading comment\nALTER /* boundary */ TABLE `t` ADD [extra] text; -- trailing comment',
    'ALTER TABLE \'t\' ADD COLUMN \'extra\' \'TEXT\'',
])('adds an empty TEXT column and returns its saved hash: %s', async (sql) => {
    const text = 'id,value\n00123,first\n';
    const saved = 'id,value,extra\n00123,first,\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const queryRequest = request(sql, textHash);
    const result = await csvQueryTool(vault.config, queryRequest);

    expect(result).toMatchObject({
        changed: true,
        affectedRows: 0,
        hash: hash(saved),
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(saved);
    const selectRequest = request('SELECT id,value,extra,typeof(extra) FROM t');

    expect((await csvQueryTool(vault.config, selectRequest)).rows).toEqual([
        [
            '00123',
            'first',
            '',
            'text',
        ],
    ]);
});

it.each([
    'ALTER TABLE t DROP COLUMN value',
    'ALTER TABLE t DROP value;',
    'ALTER TABLE "main"."t" DROP COLUMN [value] /* trailing comment */',
])('drops only the selected column and preserves row order: %s', async (sql) => {
    const text = 'id,value\n00123,first\n00124,second\n';
    const saved = 'id\n00123\n00124\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const queryRequest = request(sql, textHash);
    const csvQueryResult = await csvQueryTool(vault.config, queryRequest);

    expect(csvQueryResult).toMatchObject({
        changed: true,
        affectedRows: 0,
        hash: hash(saved),
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(saved);
});

it('changes headers in an empty table even though no rows are affected', async () => {
    vault = await createTestVault({ 'data.csv': 'id,value\n' });
    const expectedHash3 = hash('id,value\n');
    const alterRequest = request('ALTER TABLE t ADD extra', expectedHash3);
    const added = await csvQueryTool(vault.config, alterRequest);

    const expectedHash2 = hash('id,value,extra\n');

    expect(added.hash).toBe(expectedHash2);
    const alterRequest2 = request('ALTER TABLE t DROP value', added.hash as string);
    const dropped = await csvQueryTool(vault.config, alterRequest2);

    const expectedHash = hash('id,extra\n');

    expect(dropped.hash).toBe(expectedHash);
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe('id,extra\n');
});

it.each([
    'ALTER TABLE t RENAME TO other',
    'ALTER TABLE t RENAME COLUMN value TO other',
    'ALTER TABLE t ADD extra INTEGER',
    'ALTER TABLE t ADD extra TEXT DEFAULT \'x\'',
    'ALTER TABLE t ADD extra TEXT NOT NULL',
    'ALTER TABLE t ADD extra TEXT UNIQUE',
    'ALTER TABLE t ADD extra TEXT CHECK(length(extra)>0)',
    'ALTER TABLE t ADD extra TEXT REFERENCES other(id)',
    'ALTER TABLE t ADD extra TEXT COLLATE NOCASE',
    'ALTER TABLE t ADD extra TEXT GENERATED ALWAYS AS (id)',
    'ALTER TABLE t ADD _source_path TEXT',
    'ALTER TABLE t ADD rowid TEXT',
    'ALTER TABLE t ADD ID TEXT',
    'ALTER TABLE t DROP _source_record',
    'ALTER TABLE t DROP missing',
    'ALTER TABLE t ADD extra TEXT; DELETE FROM t',
    'ALTER TABLE temp.t ADD extra TEXT',
    'ALTER TABLE missing ADD extra TEXT',
])('rejects unsupported or invalid schema changes without publication: %s', async (sql) => {
    const text = 'id,value\n00123,first\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash = hash(text);
    const queryRequest = request(sql, textHash);
    const csvQueryResult = csvQueryTool(vault.config, queryRequest);

    await expect(csvQueryResult).rejects.toMatchObject({
        code: 'invalid_arguments',
        details: { hash: hash(text) },
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('requires the latest hash and a single-file target for column changes', async () => {
    const text = 'id,value\n00123,first\n';

    vault = await createTestVault({
        'data.csv': text,
        'second.csv': text,
    });
    const alterRequest2 = request('ALTER TABLE t ADD extra', undefined);
    const alterQuery = csvQueryTool(vault.config, alterRequest2);

    await expect(alterQuery).rejects.toMatchObject({ code: 'invalid_arguments' });
    const placeholderHash = 'a'.repeat(64);
    const alterRequest = request('ALTER TABLE t DROP value', placeholderHash);
    const alterQuery2 = csvQueryTool(vault.config, alterRequest);

    await expect(alterQuery2).rejects.toMatchObject({ code: 'conflict' });
    const csvQueryResult3 = csvQueryTool(vault.config, {
        tables: [
            {
                name: 't',
                paths: [
                    'data.csv',
                    'second.csv',
                ],
            },
        ],
        sql: 'ALTER TABLE t ADD extra',
    });

    await expect(csvQueryResult3).rejects.toMatchObject({ code: 'invalid_arguments' });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('rejects dropping the last column and adding a 101st column', async () => {
    const wide = `${Array.from({ length: 100 }, (_, index) => {
        return `c${index}`;
    }).join(',')}\n`;

    vault = await createTestVault({
        'data.csv': 'id\n00123\n',
        'wide.csv': wide,
    });
    const expectedHash2 = hash('id\n00123\n');
    const alterRequest = request('ALTER TABLE t DROP id', expectedHash2);
    const alterQuery = csvQueryTool(vault.config, alterRequest);

    await expect(alterQuery).rejects.toMatchObject({ code: 'invalid_arguments' });
    const csvQueryResult2 = csvQueryTool(vault.config, {
        tables: [
            {
                name: 't',
                paths: ['wide.csv'],
                expectedHash: hash(wide),
            },
        ],
        sql: 'ALTER TABLE t ADD extra',
    });

    await expect(csvQueryResult2).rejects.toMatchObject({ code: 'invalid_arguments' });
    const widePath = vault.path('wide.csv');
    const wideContents = await readFile(widePath, 'utf8');

    expect(wideContents).toBe(wide);
});

it('quotes column identifiers safely and preserves BOM and CRLF across schema changes', async () => {
    const text = '\uFEFFid,value\r\n00123,"café, 猫"\r\n';

    vault = await createTestVault({ 'data.csv': text });
    const textHash2 = hash(text);
    const alterRequest = request('ALTER TABLE t ADD COLUMN "x""; DROP TABLE t; --" TEXT', textHash2);
    const result = await csvQueryTool(vault.config, alterRequest);
    const dataPath = vault.path('data.csv');
    const saved = await readFile(dataPath, 'utf8');

    expect(saved).toBe('\uFEFFid,value,"x""; DROP TABLE t; --"\r\n00123,"café, 猫",\r\n');
    const savedHash = hash(saved);

    expect(result.hash).toBe(savedHash);
    const selectRequest = request('SELECT id,value FROM t');

    expect((await csvQueryTool(vault.config, selectRequest)).rows).toEqual([
        [
            '00123',
            'café, 猫',
        ],
    ]);
    const alterRequest2 = request('ALTER TABLE t DROP COLUMN "x""; DROP TABLE t; --"', result.hash as string);
    const dropped = await csvQueryTool(vault.config, alterRequest2);

    const textHash = hash(text);

    expect(dropped.hash).toBe(textHash);
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('runs ADD and DROP through the restricted subprocess and atomic publisher', async () => {
    const text = 'id,value\n00123,first\n';
    const actual = await vi.importActual<typeof import('./runCsvQuery')>('./runCsvQuery');

    vault = await createTestVault({ 'data.csv': text });
    vi.mocked(runCsvQuery).mockImplementationOnce(actual.runCsvQuery);
    const textHash2 = hash(text);
    const alterRequest = request('ALTER TABLE t ADD extra TEXT', textHash2);
    const added = await csvQueryTool(vault.config, alterRequest);

    const expectedHash = hash('id,value,extra\n00123,first,\n');

    expect(added.hash).toBe(expectedHash);
    vi.mocked(runCsvQuery).mockImplementationOnce(actual.runCsvQuery);
    const alterRequest2 = request('ALTER TABLE t DROP extra', added.hash as string);
    const dropped = await csvQueryTool(vault.config, alterRequest2);

    const textHash = hash(text);

    expect(dropped.hash).toBe(textHash);
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

// Full header-size parsing is the behavior under test: retain real CSV/SQLite
// execution as a large-input integration check, separate from the 100 ms unit budget.
it('rejects header growth beyond import limits without rewriting the CSV', async () => {
    const headers = Array.from({ length: 99 }, (_, index) => {
        return `c${index}_${'a'.repeat(600)}`;
    });
    const text = `${headers.join(',')}\n`;

    expect(headers.reduce((bytes, header) => {
        return bytes + Buffer.byteLength(header);
    }, 0) + 6500).toBeGreaterThan(65536);

    vault = await createTestVault({ 'data.csv': text });
    const statement = `ALTER TABLE t ADD COLUMN "${'b'.repeat(6500)}" TEXT`;
    const textHash = hash(text);
    const queryRequest = request(statement, textHash);
    const csvQueryResult = csvQueryTool(vault.config, queryRequest);

    await expect(csvQueryResult).rejects.toMatchObject({
        code: 'invalid_arguments',
        details: { hash: hash(text) },
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('loads sidecar sorting on INSERT, UPDATE and DELETE through the production subprocess', async () => {
    const actual = await vi.importActual<typeof import('./runCsvQuery')>('./runCsvQuery');
    const text = '\uFEFFid,value\r\na,2\r\nb,10\r\nc,2\r\n';

    vault = await createTestVault({
        'data.csv': text,
        'csv.params.json': JSON.stringify({
            sort: [
                {
                    expression: 'CAST(value AS REAL)',
                    direction: 'DESC',
                },
            ],
        }),
    });
    vi.mocked(runCsvQuery).mockImplementationOnce(actual.runCsvQuery);
    const textHash = hash(text);
    const insertRequest = request('INSERT INTO t VALUES (\'d\',\'3\')', textHash);
    const inserted = await csvQueryTool(vault.config, insertRequest);

    const dataPath2 = vault.path('data.csv');
    const dataContents2 = await readFile(dataPath2, 'utf8');

    expect(dataContents2).toBe('\uFEFFid,value\r\nb,10\r\nd,3\r\na,2\r\nc,2\r\n');
    const updateRequest = request('UPDATE t SET value=\'20\' WHERE id=\'c\'', inserted.hash as string);
    const updated = await csvQueryTool(vault.config, updateRequest);

    const dataContents3 = await readFile(dataPath2, 'utf8');

    expect(dataContents3).toBe('\uFEFFid,value\r\nc,20\r\nb,10\r\nd,3\r\na,2\r\n');
    const deleteRequest = request('DELETE FROM t WHERE id=\'d\'', updated.hash as string);

    await csvQueryTool(vault.config, deleteRequest);
    const dataContents = await readFile(dataPath2, 'utf8');

    expect(dataContents).toBe('\uFEFFid,value\r\nc,20\r\nb,10\r\na,2\r\n');
});

it('does not publish edits with invalid sidecars or removed sort columns', async () => {
    const text = 'id,value\na,2\nb,10\n';

    vault = await createTestVault({
        'data.csv': text,
        'csv.params.json': JSON.stringify({
            sort: [
                {
                    expression: 'value',
                    direction: 'DESC',
                },
            ],
        }),
    });
    const textHash2 = hash(text);
    const alterRequest = request('ALTER TABLE t DROP value', textHash2);
    const alterQuery = csvQueryTool(vault.config, alterRequest);

    await expect(alterQuery).rejects.toMatchObject({ code: 'invalid_arguments' });
    const csvParamsPath = vault.path('csv.params.json');

    await writeFile(csvParamsPath, '{invalid');
    const textHash = hash(text);
    const updateRequest = request('UPDATE t SET id=id', textHash);
    const updateQuery = csvQueryTool(vault.config, updateRequest);

    await expect(updateQuery).rejects.toMatchObject({ code: 'invalid_arguments' });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('bounds sidecar reads and rejects invalid UTF-8 and symlinks without changing the CSV', async () => {
    const { symlink, unlink } = await import('node:fs/promises');
    const text = 'id,value\na,2\n';

    vault = await createTestVault({
        'data.csv': text,
        'csv.params.json': 'x'.repeat(16385),
    });
    const textHash = hash(text);
    const updateRequest = request('UPDATE t SET id=id', textHash);
    const updateQuery = csvQueryTool(vault.config, updateRequest);

    await expect(updateQuery).rejects.toMatchObject({ code: 'file_too_large' });
    const csvParamsPath2 = vault.path('csv.params.json');
    const buffer = Buffer.from([255]);

    await writeFile(csvParamsPath2, buffer);
    const textHash3 = hash(text);
    const updateRequest3 = request('UPDATE t SET id=id', textHash3);
    const updateQuery2 = csvQueryTool(vault.config, updateRequest3);

    await expect(updateQuery2).rejects.toMatchObject({ code: 'invalid_arguments' });

    await unlink(csvParamsPath2);
    const dataPath2 = vault.path('data.csv');

    await symlink(dataPath2, csvParamsPath2);
    const textHash2 = hash(text);
    const updateRequest2 = request('UPDATE t SET id=id', textHash2);
    const updateQuery3 = csvQueryTool(vault.config, updateRequest2);

    await expect(updateQuery3).rejects.toMatchObject({ code: 'forbidden_path' });
    const dataContents = await readFile(dataPath2, 'utf8');

    expect(dataContents).toBe(text);
});

it('preserves an unmatched edit even when sidecar order differs', async () => {
    const text = 'id,value\na,2\nb,10\n';

    vault = await createTestVault({
        'data.csv': text,
        'csv.params.json': JSON.stringify({
            sort: [
                {
                    expression: 'id',
                    direction: 'DESC',
                },
            ],
        }),
    });
    const textHash = hash(text);
    const deleteRequest = request('DELETE FROM t WHERE id=\'missing\'', textHash);
    const deleteResult = await csvQueryTool(vault.config, deleteRequest);

    expect(deleteResult).toMatchObject({
        changed: false,
        hash: hash(text),
    });
    const dataPath = vault.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('applies one folder sorting policy to all sibling CSV files, with no per-file overrides', async () => {
    const params = JSON.stringify({
        sort: [
            {
                expression: 'CAST(value AS INTEGER)',
                direction: 'DESC',
            },
        ],
    });

    vault = await createTestVault({
        'finances/2025.csv': 'id,value\na,2\nb,10\n',
        'finances/2026.csv': 'id,value\nc,3\nd,20\n',
        'finances/csv.params.json': params,
        'finances/2025.csv.params.json': JSON.stringify({
            sort: [
                {
                    expression: 'id',
                    direction: 'ASC',
                },
            ],
        }),
    });
    const edit = (path: string, text: string) => {
        return csvQueryTool(vault!.config, {
            tables: [
                {
                    name: 't',
                    paths: [path],
                    expectedHash: hash(text),
                },
            ],
            sql: 'INSERT INTO t VALUES (\'z\', \'1\')',
        });
    };

    await edit('finances/2025.csv', 'id,value\na,2\nb,10\n');
    await edit('finances/2026.csv', 'id,value\nc,3\nd,20\n');

    const filePath = vault.path('finances/2025.csv');
    const fileContents = await readFile(filePath, 'utf8');

    expect(fileContents).toBe('id,value\nb,10\na,2\nz,1\n');
    const filePath2 = vault.path('finances/2026.csv');
    const fileContents2 = await readFile(filePath2, 'utf8');

    expect(fileContents2).toBe('id,value\nd,20\nc,3\nz,1\n');
});

it('does not inherit a parent folder sorting policy into subfolders', async () => {
    const text = 'id,value\na,2\nb,10\n';

    vault = await createTestVault({
        'csv.params.json': JSON.stringify({
            sort: [
                {
                    expression: 'value',
                    direction: 'DESC',
                },
            ],
        }),
        'nested/data.csv': text,
    });
    await csvQueryTool(vault.config, {
        tables: [
            {
                name: 't',
                paths: ['nested/data.csv'],
                expectedHash: hash(text),
            },
        ],
        sql: 'UPDATE t SET value=value',
    });

    const dataPath = vault.path('nested/data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(text);
});

it('copies selected rows between CSVs using SQL while writing only the hash-guarded destination', async () => {
    const original = 'id,occurred_datetime,value_datetime\na,2025-01-10,\nb,,2025-07-01\nc,2026-03-01,\n';
    const target = 'id,occurred_datetime,value_datetime\n';

    vault = await createTestVault({
        'finances/transactions.csv': original,
        'finances/2025.csv': target,
        'finances/csv.params.json': JSON.stringify({
            sort: [
                {
                    expression: 'COALESCE(NULLIF(occurred_datetime, \'\'), NULLIF(value_datetime, \'\'))',
                    direction: 'DESC',
                },
            ],
        }),
    });
    const result = await csvQueryTool(vault.config, {
        tables: [
            {
                name: 'source',
                paths: ['finances/transactions.csv'],
            },
            {
                name: 'year',
                paths: ['finances/2025.csv'],
                expectedHash: hash(target),
            },
        ],
        sql: 'INSERT INTO year SELECT id, occurred_datetime, value_datetime FROM source WHERE SUBSTR(COALESCE(NULLIF(occurred_datetime, \'\'), NULLIF(value_datetime, \'\')), 1, 4) = \'2025\'',
    });

    expect(result.affectedRows).toBe(2);
    const filePath = vault.path('finances/2025.csv');
    const fileContents = await readFile(filePath, 'utf8');

    expect(fileContents)
        .toBe('id,occurred_datetime,value_datetime\nb,,2025-07-01\na,2025-01-10,\n');
    const transactionsPath = vault.path('finances/transactions.csv');
    const transactionsContents = await readFile(transactionsPath, 'utf8');

    expect(transactionsContents).toBe(original);
});
