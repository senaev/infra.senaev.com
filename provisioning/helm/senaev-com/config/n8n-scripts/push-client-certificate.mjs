// Sidecar of the n8n pod. n8n keeps the client certificate for cluster-helper in the "SSL
// Certificates" credential, which takes PEM text, not a file. This pushes the files of the
// Secret n8n-tls into n8n's credential overwrite endpoint when the sidecar starts and whenever
// cert-manager renews them, so n8n needs no restart. n8n stores the overwrite in its db
// (CREDENTIALS_OVERWRITE_PERSISTENCE) and fills the empty fields of every httpSslAuth credential
// from it on each run. It never logs a certificate, a key, the endpoint path or the token.
import {
    createHash, createPrivateKey, X509Certificate,
} from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const CERTIFICATE_DIRECTORY = requireEnv('CERTIFICATE_DIRECTORY');
const N8N_URL = requireEnv('N8N_URL');
const ENDPOINT_FILE = requireEnv('ENDPOINT_FILE');
const TOKEN_FILE = requireEnv('TOKEN_FILE');

// The kubelet updates a mounted Secret about a minute after it changes; renewal is 72 h before expiry.
const POLL_INTERVAL_MS = 30_000;

function requireEnv(name) {
    const value = process.env[name];

    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }

    return value;
}

function log(message, details = {}) {
    process.stdout.write(`${JSON.stringify({
        time: new Date().toISOString(),
        msg: message,
        ...details,
    })}\n`);
}

function readCertificateFile(name) {
    return readFile(`${CERTIFICATE_DIRECTORY}/${name}`, 'utf8');
}

async function readCertificateFiles() {
    return {
        ca: await readCertificateFile('ca.crt'),
        cert: await readCertificateFile('tls.crt'),
        key: await readCertificateFile('tls.key'),
    };
}

// The kubelet swaps all files of the Secret at once, but a read can still fall between two
// versions: never push a certificate with the key of another one.
function describeCertificate({ cert, key }) {
    const certificate = new X509Certificate(cert);
    const privateKey = createPrivateKey(key);

    if (!certificate.checkPrivateKey(privateKey)) {
        return undefined;
    }

    return {
        serialNumber: certificate.serialNumber,
        validTo: certificate.validTo,
    };
}

async function pushCertificate(files) {
    const endpoint = (await readFile(ENDPOINT_FILE, 'utf8')).trim();
    const token = (await readFile(TOKEN_FILE, 'utf8')).trim();
    const response = await fetch(`${N8N_URL}/${endpoint}`, {
        method: 'POST',
        headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
        },
        body: JSON.stringify({ httpSslAuth: files }),
    });

    if (!response.ok) {
        // Only the status: n8n's 404 page repeats the request path, which is secret.
        throw new Error(`n8n credential overwrite failed with ${response.status}`);
    }
}

async function main() {
    let pushedHash;

    for (;;) {
        try {
            const files = await readCertificateFiles();
            const serializedFiles = JSON.stringify(files);
            const hash = createHash('sha256').update(serializedFiles).digest('hex');

            if (hash !== pushedHash) {
                const certificate = describeCertificate(files);

                if (certificate === undefined) {
                    log('Client certificate does not match its key, retrying', {});
                } else {
                    await pushCertificate(files);
                    pushedHash = hash;
                    log('Pushed client certificate into n8n', certificate);
                }
            }
        } catch (error) {
            // n8n is not listening yet after a pod start: retry on the next poll.
            log('Failed to push client certificate into n8n', { error: String(error) });
        }

        await sleep(POLL_INTERVAL_MS);
    }
}

await main();
