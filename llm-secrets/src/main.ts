import {
    readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import type http from 'node:http';
import path from 'node:path';

import { convertAndAssertPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

import { createCertificates } from './certificates';
import { CODEX_REVIEW_PATH, createCodexReviewListener } from './codexReview';
import { createGitCredentialsSource, createGitHubAppTokenSource } from './githubAppToken';
import { createMitmProxy, type LogEntry } from './proxy';
import { parseRules, type Variables } from './rules';

const portEnv = requireEnv('MITM_PORT');
const PORT = convertAndAssertPositiveInteger(portEnv);
const SHARED_FOLDER = '/llm-secrets';
const SYSTEM_CA_BUNDLE = '/etc/ssl/certs/ca-certificates.crt';

function log(entry: LogEntry): void {
    process.stdout.write(`${JSON.stringify({
        time: new Date().toISOString(),
        ...entry,
    })}\n`);
}

/** A workspace without git has no GitHub App: then only the API key rules work. */
const githubAppClientId = process.env.GITHUB_APP_CLIENT_ID;
const githubAppToken = githubAppClientId
    ? createGitHubAppTokenSource({
        clientId: githubAppClientId,
        installationId: requireEnv('GITHUB_APP_INSTALLATION_ID'),
        privateKey: requireEnv('GITHUB_APP_PRIVATE_KEY'),
    })
    : undefined;
const githubVariables: Variables = githubAppToken
    ? {
        GITHUB_APP_TOKEN: githubAppToken,
        GITHUB_APP_GIT_CREDENTIALS: createGitCredentialsSource(githubAppToken),
    }
    : {};

const variables: Variables = {
    ...process.env,
    ...githubVariables,
};

const localRoutes = new Map<string, http.RequestListener>();

if (githubAppToken) {
    const repositories = requireEnv('CODEX_REVIEW_REPOSITORIES').split(',');
    const codexReview = createCodexReviewListener({
        repositories: new Set(repositories),
        appToken: githubAppToken,
        adminCommentToken: requireEnv('GITHUB_ADMIN_COMMENT_TOKEN'),
        log,
    });

    localRoutes.set(CODEX_REVIEW_PATH, codexReview);
}

const rulesJson = requireEnv('MITM_RULES');
const rules = parseRules(rulesJson, variables);
const certificates = createCertificates([...rules.keys()]);

const bundle = path.join(SHARED_FOLDER, 'ca-bundle.crt');

writeFileSync(`${bundle}.tmp`, `${readFileSync(SYSTEM_CA_BUNDLE, 'utf8')}\n${certificates.caCertificate}`);
renameSync(`${bundle}.tmp`, bundle);

createMitmProxy({
    rules,
    certificates,
    log,
    localRoutes,
}).listen(PORT, '127.0.0.1', () => {
    log({
        event: 'listening',
        port: PORT,
        hosts: [...rules.keys()].join(','),
    });
});

process.on('SIGTERM', () => process.exit(0));
