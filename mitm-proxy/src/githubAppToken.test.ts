import {
    generateKeyPairSync, type KeyObject, verify,
} from 'node:crypto';

import {
    afterEach, beforeAll, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createGitCredentialsSource, createGitHubAppTokenSource } from './githubAppToken';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const HOUR = 3_600_000;

let privateKey: string;
let publicKey: KeyObject;

beforeAll(() => {
    const pair = generateKeyPairSync('rsa', { modulusLength: 1024 });
    const pem = pair.privateKey.export({
        type: 'pkcs8',
        format: 'pem',
    });

    privateKey = pem.toString();
    publicKey = pair.publicKey;
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function tokenResponse(token: string, expiresAt: number): Response {
    const expiry = new Date(expiresAt);
    const body = JSON.stringify({
        token,
        expires_at: expiry.toISOString(),
    });

    return new Response(body, { status: 201 });
}

function fetchReturning(...responses: Response[]) {
    const fetchMock = vi.fn<typeof fetch>();

    for (const response of responses) {
        fetchMock.mockResolvedValueOnce(response);
    }

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

function createSource() {
    return createGitHubAppTokenSource({
        clientId: 'Iv23-client',
        installationId: '42',
        privateKey,
    });
}

function decode(part: string): unknown {
    const json = Buffer.from(part, 'base64url').toString();

    return JSON.parse(json);
}

describe('createGitHubAppTokenSource', () => {
    it('asks for an installation token with a JWT signed by the app key', async () => {
        const response = tokenResponse('ghs_one', NOW + HOUR);
        const fetchMock = fetchReturning(response);
        const source = createSource();

        const token = await source();

        expect(token).toBe('ghs_one');
        expect(fetchMock).toHaveBeenCalledTimes(1);

        const [
            url,
            init,
        ] = fetchMock.mock.calls[0] ?? [];
        const headers = new Headers(init?.headers);
        const jwt = headers.get('authorization')?.replace('Bearer ', '') ?? '';
        const [
            header = '',
            payload = '',
            signature = '',
        ] = jwt.split('.');
        const claims = decode(payload);
        const data = Buffer.from(`${header}.${payload}`);
        const signatureBytes = Buffer.from(signature, 'base64url');
        const valid = verify('sha256', data, publicKey, signatureBytes);

        expect(url).toBe('https://api.github.com/app/installations/42/access_tokens');
        expect(init?.method).toBe('POST');
        expect(valid).toBe(true);
        expect(claims).toEqual({
            iat: NOW / 1000 - 60,
            exp: NOW / 1000 + 540,
            iss: 'Iv23-client',
        });
    });

    it('reuses the token until five minutes before it expires', async () => {
        const first = tokenResponse('ghs_one', NOW + HOUR);
        const second = tokenResponse('ghs_two', NOW + 2 * HOUR);
        const fetchMock = fetchReturning(first, second);
        const source = createSource();

        const initial = await source();

        vi.setSystemTime(NOW + HOUR - 300_001);
        const cached = await source();

        vi.setSystemTime(NOW + HOUR - 300_000);
        const renewed = await source();

        expect([
            initial,
            cached,
            renewed,
        ]).toEqual([
            'ghs_one',
            'ghs_one',
            'ghs_two',
        ]);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('makes one request for calls that come while it is pending', async () => {
        const response = tokenResponse('ghs_one', NOW + HOUR);
        const fetchMock = fetchReturning(response);
        const source = createSource();

        const tokens = await Promise.all([
            source(),
            source(),
        ]);

        expect(tokens).toEqual([
            'ghs_one',
            'ghs_one',
        ]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('fails on an error status without the answer, and tries again on the next call', async () => {
        const denied = new Response('{"message":"secret detail"}', { status: 401 });
        const response = tokenResponse('ghs_one', NOW + HOUR);

        fetchReturning(denied, response);
        const source = createSource();

        const failed = source();

        await expect(failed).rejects.toThrow('GitHub App token request failed with status 401');
        await expect(failed).rejects.not.toThrow(/secret/);

        const retried = source();

        await expect(retried).resolves.toBe('ghs_one');
    });

    it('fails on an answer that is not JSON, without its text', async () => {
        const html = new Response('<html>secret detail</html>', { status: 200 });

        fetchReturning(html);
        const source = createSource();

        const result = source();

        await expect(result).rejects.toThrow('GitHub App token response with status 200 is not JSON');
        await expect(result).rejects.not.toThrow(/secret/);
    });

    it('fails on an answer without a token', async () => {
        const empty = new Response('{}', { status: 201 });

        fetchReturning(empty);
        const source = createSource();

        const result = source();

        await expect(result).rejects.toThrow('GitHub App token response has no token');
    });

    it('rejects an installation id that is not a number', () => {
        const create = () => createGitHubAppTokenSource({
            clientId: 'Iv23-client',
            installationId: '42/../x',
            privateKey,
        });

        expect(create).toThrow('installation id must be a number');
    });
});

describe('createGitCredentialsSource', () => {
    it('makes Basic credentials of the app token for git', async () => {
        const source = createGitCredentialsSource(() => Promise.resolve('ghs_example'));

        const credentials = await source();
        const decoded = Buffer.from(credentials, 'base64').toString();

        expect(decoded).toBe('x-access-token:ghs_example');
    });
});
