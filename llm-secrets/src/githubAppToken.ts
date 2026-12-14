import { createPrivateKey, sign } from 'node:crypto';

import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { ValueSource } from './rules';

export type GitHubAppTokenOptions = {
    clientId: string;
    installationId: string;
    privateKey: string;
};

const REFRESH_BEFORE_EXPIRY_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

export function createGitHubAppTokenSource(options: GitHubAppTokenOptions): ValueSource {
    if (!/^\d+$/.test(options.installationId)) {
        throw new Error('GitHub App installation id must be a number');
    }

    const key = createPrivateKey(options.privateKey);
    let cached: { token: string; expiresAt: number } | undefined;
    let pending: Promise<string> | undefined;

    const createJwt = (): string => {
        const milliseconds = Date.now();
        const seconds = Math.floor(milliseconds / 1000);
        const header = toBase64Url({
            alg: 'RS256',
            typ: 'JWT',
        });
        const payload = toBase64Url({
            iat: seconds - 60,
            exp: seconds + 540,
            iss: options.clientId,
        });
        const data = Buffer.from(`${header}.${payload}`);
        const signature = sign('sha256', data, key);

        return `${header}.${payload}.${signature.toString('base64url')}`;
    };

    const requestToken = async (): Promise<string> => {
        const response = await fetch(`https://api.github.com/app/installations/${options.installationId}/access_tokens`, {
            method: 'POST',
            headers: {
                accept: 'application/vnd.github+json',
                authorization: `Bearer ${createJwt()}`,
                'user-agent': 'llm-secrets',
                'x-github-api-version': '2022-11-28',
            },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (!response.ok) {
            throw new Error(`GitHub App token request failed with status ${response.status}`);
        }

        let body: unknown;

        try {
            body = await response.json();
        } catch {
            throw new Error(`GitHub App token response with status ${response.status} is not JSON`);
        }

        if (!isObject(body) || !isString(body.token) || !isString(body.expires_at)) {
            throw new Error('GitHub App token response has no token');
        }

        const expiresAt = Date.parse(body.expires_at);

        if (Number.isNaN(expiresAt)) {
            throw new Error('GitHub App token response has no valid expiry');
        }

        cached = {
            token: body.token,
            expiresAt,
        };

        return body.token;
    };

    return () => {
        const time = Date.now();

        if (cached && cached.expiresAt - REFRESH_BEFORE_EXPIRY_MS > time) {
            return Promise.resolve(cached.token);
        }

        pending ??= requestToken().finally(() => {
            pending = undefined;
        });

        return pending;
    };
}

/** HTTP Basic credentials with which git over HTTPS authenticates as the app. */
export function createGitCredentialsSource(appToken: ValueSource): ValueSource {
    return async () => {
        const token = await appToken();

        return Buffer.from(`x-access-token:${token}`).toString('base64');
    };
}

function toBase64Url(value: object): string {
    const json = JSON.stringify(value);

    return Buffer.from(json).toString('base64url');
}
