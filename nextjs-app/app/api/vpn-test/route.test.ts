import {
    describe, expect, it,
} from 'vitest';

import { GET, HEAD } from './route';

const request = (query = '', headers = {}) => {
    return new Request(`https://senaev.com/api/vpn-test${query}`, { headers });
};

describe('bounded VPN test response', () => {
    it.each([
        1,
        8192,
        16384,
        65536,
        524288,
    ])('returns exactly %i binary bytes', async (bytes) => {
        const requestResult = request(`?bytes=${bytes}`);
        const response = GET(requestResult);

        expect(response.status).toBe(200);
        const item2 = response.headers.get('content-length');
        const StringResult = String(bytes);

        expect(item2).toBe(StringResult);
        const item = response.headers.get('content-encoding');

        expect(item).toBe('identity');
        const item3 = response.headers.get('cache-control');

        expect(item3).toBe('no-store, no-transform');
        expect((await response.arrayBuffer()).byteLength).toBe(bytes);
    });

    it('uses deterministic prefixes and a 16 KiB default', async () => {
        const requestResult2 = request('?bytes=8192');
        const short = new Uint8Array(await GET(requestResult2).arrayBuffer());
        const requestResult = request();
        const normal = new Uint8Array(await GET(requestResult).arrayBuffer());

        expect(normal.length).toBe(16384);
        const slice = normal.slice(0, short.length);

        expect(short).toEqual(slice);
        expect(new Set(short).size).toBe(256);
    });

    it.each([
        '0',
        '-1',
        '524289',
        '999999999999999999',
        '1.5',
        '1e3',
        'Infinity',
        '',
        '0001',
    ])('rejects bytes=%s', (bytes) => {
        const requestResult = request(`?bytes=${bytes}`);

        expect(GET(requestResult).status).toBe(400);
    });

    it('rejects duplicate/unknown parameters and Range without allocating a payload', () => {
        const requestResult = request('?bytes=1&bytes=2');

        expect(GET(requestResult).status).toBe(400);
        const requestResult2 = request('?url=https://elsewhere.test');

        expect(GET(requestResult2).status).toBe(400);
        const requestResult3 = request('', { Range: 'bytes=0-8191' });

        expect(GET(requestResult3).status).toBe(400);
    });

    it('HEAD preserves metadata and has no body, including errors', async () => {
        const requestResult2 = request('?bytes=524288');
        const response = HEAD(requestResult2);

        expect(response.status).toBe(200);
        const item = response.headers.get('content-length');

        expect(item).toBe('524288');
        const text2 = await response.text();

        expect(text2).toBe('');
        const requestResult = request('?bytes=0');
        const invalid = HEAD(requestResult);

        expect(invalid.status).toBe(400);
        const text = await invalid.text();

        expect(text).toBe('');
    });
});
