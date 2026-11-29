import {
    describe,
    expect,
    test,
} from 'vitest';

import { sha256, sha256Hex } from './sha256';

describe('sha256', () => {
    test('gives the known digest of a string, as bytes and as hex', () => {
        const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

        const sha256HexResult = sha256Hex('abc');

        expect(sha256HexResult).toBe(digest);
        const text = sha256('abc').toString('hex');

        expect(text).toBe(digest);
    });
});
