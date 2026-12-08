import {
    readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { convertAndAssertPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

import { createCertificates } from './certificates';
import { createMitmProxy, type LogEntry } from './proxy';
import { parseRules } from './rules';

const portEnv = requireEnv('MITM_PORT');
const PORT = convertAndAssertPositiveInteger(portEnv);
const SHARED_FOLDER = '/mitm-proxy';
const SYSTEM_CA_BUNDLE = '/etc/ssl/certs/ca-certificates.crt';

function log(entry: LogEntry): void {
    process.stdout.write(`${JSON.stringify({
        time: new Date().toISOString(),
        ...entry,
    })}\n`);
}

const rulesJson = requireEnv('MITM_RULES');
const rules = parseRules(rulesJson, process.env);
const certificates = createCertificates([...rules.keys()]);

const bundle = path.join(SHARED_FOLDER, 'ca-bundle.crt');

writeFileSync(`${bundle}.tmp`, `${readFileSync(SYSTEM_CA_BUNDLE, 'utf8')}\n${certificates.caCertificate}`);
renameSync(`${bundle}.tmp`, bundle);

createMitmProxy({
    rules,
    certificates,
    log,
}).listen(PORT, '127.0.0.1', () => {
    log({
        event: 'listening',
        port: PORT,
        hosts: [...rules.keys()].join(','),
    });
});

process.on('SIGTERM', () => process.exit(0));
