import { expect, it } from 'vitest';

import { parseCsvQuery } from './csvQueryTool';

const valid = {
    tables: [
        {
            name: 't',
            paths: ['a.csv'],
        },
    ],
    sql: 'SELECT * FROM t',
};

it('uses text-only parameters and bounded default output', () => {
    const csvQuery = parseCsvQuery(valid);

    expect(csvQuery).toEqual({
        ...valid,
        params: [],
        maxRows: 200,
    });
    expect(parseCsvQuery({
        ...valid,
        params: [
            '00123',
            null,
        ],
    }).params).toEqual([
        '00123',
        null,
    ]);
});

it.each([
    { tables: [] },
    {
        tables: [
            {
                name: 'sqlite_secret',
                paths: ['a.csv'],
            },
        ],
    },
    {
        tables: [
            {
                name: 't',
                paths: ['../a.csv'],
            },
        ],
    },
    {
        tables: [
            {
                name: 't',
                paths: ['a.txt'],
            },
        ],
    },
    {
        tables: [
            {
                name: 't',
                paths: [
                    'a.csv',
                    'a.csv',
                ],
            },
        ],
    },
    {
        tables: [
            {
                name: 't',
                paths: ['a.csv'],
                unknown: true,
            },
        ],
    },
    {
        tables: [
            {
                name: 't',
                paths: ['a.csv'],
            },
            {
                name: 'T',
                paths: ['b.csv'],
            },
        ],
    },
    { params: null },
    { maxRows: null },
    {
        params: [
            'x'.repeat(40000),
            'x'.repeat(40000),
        ],
    },
    { sql: '' },
    { sql: 'x'.repeat(16001) },
    { sql: 'SELECT\0' },
    { params: [1] },
    { maxRows: 0 },
    { maxRows: 1001 },
    { maxRows: 1.5 },
    { unknown: true },
])('rejects invalid request %#', (changes) => {
    expect(() => {
        return parseCsvQuery({
            ...valid,
            ...changes,
        });
    }).toThrow();
});

it('accepts version preconditions without adding an operation flag', () => {
    expect(parseCsvQuery({
        ...valid,
        tables: [
            {
                name: 't',
                paths: ['a.csv'],
                expectedHash: null,
            },
        ],
    }).tables[0]?.expectedHash).toBeNull();
    const expectedHash = 'a'.repeat(64);
    const versionedQuery = parseCsvQuery({
        ...valid,
        tables: [
            {
                name: 't',
                paths: ['a.csv'],
                expectedHash,
            },
        ],
    });

    expect(versionedQuery.tables[0]?.expectedHash).toBe(expectedHash);
});

it.each([
    {
        tables: [
            {
                name: 't',
                paths: ['a.csv'],
                expectedHash: 'bad',
            },
        ],
    },
    {
        tables: [
            {
                name: 't',
                paths: [
                    'a.csv',
                    'b.csv',
                ],
                expectedHash: 'a'.repeat(64),
            },
        ],
    },
    {
        tables: [
            {
                name: 't',
                paths: ['a.csv'],
            },
            {
                name: 'other',
                paths: ['a.csv'],
            },
        ],
    },
    { editing: true },
    { columns: ['id'] },
])('rejects invalid edit metadata or a separate mode/schema argument %#', (changes) => {
    expect(() => {
        return parseCsvQuery({
            ...valid,
            ...changes,
        });
    }).toThrow();
});

it('accepts yearly datasets containing 12 files, but rejects more than 16', () => {
    const paths = Array.from({ length: 12 }, (_, index) => {
        return `${2015 + index}.csv`;
    });

    expect(parseCsvQuery({
        ...valid,
        tables: [
            {
                name: 'transactions',
                paths,
            },
        ],
    }).tables[0]?.paths).toEqual(paths);
    expect(() => {
        return parseCsvQuery({
            ...valid,
            tables: [
                {
                    name: 'transactions',
                    paths: Array.from({ length: 17 }, (_, index) => {
                        return `${index}.csv`;
                    }),
                },
            ],
        });
    }).toThrow();
});

it('accepts read-only folder tables without paths', () => {
    expect(parseCsvQuery({
        ...valid,
        tables: [
            {
                name: 'transactions',
                folder: 'finances/transactions',
            },
        ],
    }).tables).toEqual([
        {
            name: 'transactions',
            folder: 'finances/transactions',
            paths: [],
        },
    ]);
});

it.each([
    {
        name: 't',
        folder: 'finances',
        paths: ['a.csv'],
    },
    {
        name: 't',
        folder: 'finances',
        expectedHash: null,
    },
    {
        name: 't',
        folder: 'finances',
        expectedHash: 'a'.repeat(64),
    },
    {
        name: 't',
        folder: '../secret',
    },
    {
        name: 't',
        folder: '',
    },
    {
        name: 't',
        folder: 5,
    },
    { name: 't' },
])('rejects ambiguous or writable folder mapping %#', (table) => {
    expect(() => {
        return parseCsvQuery({
            ...valid,
            tables: [table],
        });
    }).toThrow();
});
