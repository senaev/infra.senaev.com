import { gunzipSync } from 'node:zlib';

import { expect, it } from 'vitest';

import { packSqliteImage, unpackSqliteImage } from './sqliteFileFormat';

const IMAGE = Buffer.alloc(1000, 'a');

it('keeps the image of a file that is not compressed', async () => {
    const content = await packSqliteImage('data.sqlite', IMAGE);
    const image = await unpackSqliteImage({
        path: 'data.sqlite',
        content,
        maxImageBytes: 1000,
    });

    expect(content).toBe(IMAGE);
    expect(image).toBe(IMAGE);
});

it('packs a .sqlite.gz file as gzip and unpacks it', async () => {
    const content = await packSqliteImage('data.sqlite.gz', IMAGE);
    const image = await unpackSqliteImage({
        path: 'data.sqlite.gz',
        content,
        maxImageBytes: 1000,
    });
    const unpackedByGzip = gunzipSync(content);

    expect(content.byteLength).toBeLessThan(100);
    expect(unpackedByGzip).toEqual(IMAGE);
    expect(image).toEqual(IMAGE);
});

it('refuses a file that is too large when unpacked', async () => {
    const content = await packSqliteImage('data.sqlite.gz', IMAGE);
    const result = unpackSqliteImage({
        path: 'data.sqlite.gz',
        content,
        maxImageBytes: 999,
    });

    await expect(result).rejects.toThrow('data.sqlite.gz exceeds the limit of 999 bytes when unpacked');
});

it('refuses a .sqlite.gz file that is not gzip', async () => {
    const result = unpackSqliteImage({
        path: 'data.sqlite.gz',
        content: IMAGE,
        maxImageBytes: 1000,
    });

    await expect(result).rejects.toThrow('data.sqlite.gz is not a valid gzip file');
});
