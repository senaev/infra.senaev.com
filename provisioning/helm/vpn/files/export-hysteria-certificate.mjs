import { createPrivateKey, X509Certificate } from 'node:crypto';
import {
    chmodSync, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';

const [
    serverName,
    acmePath,
    bundlePath,
] = process.argv.slice(2);

function exportCertificate() {
    const source = readFileSync(acmePath, 'utf8');
    const acme = JSON.parse(source);
    const certificates = acme.letsencrypt?.Certificates ?? [];
    const match = certificates.find(({ domain }) =>
        domain?.main === serverName && (domain.sans ?? []).every((name) => name === serverName));

    if (!match) {
        throw new Error('Missing certificate for the configured hostname');
    }

    const chain = Buffer.from(match.certificate, 'base64').toString('utf8');
    const key = Buffer.from(match.key, 'base64').toString('utf8');
    const leaf = new X509Certificate(chain);
    const privateKey = createPrivateKey(key);

    if (leaf.subjectAltName !== `DNS:${serverName}` || !leaf.checkPrivateKey(privateKey)) {
        throw new Error('Certificate does not match the hostname and key');
    }

    const bundle = `${chain.trimEnd()}\n${key.trimEnd()}\n`;

    const bundleIsCurrent = existsSync(bundlePath) && readFileSync(bundlePath, 'utf8') === bundle;

    if (bundleIsCurrent && (statSync(bundlePath).mode & 0o777) === 0o600) {
        return;
    }

    // Both PEM blocks go into one rename so a failed refresh cannot leave a mixed pair on disk.
    const temporaryPath = `${bundlePath}.tmp`;

    rmSync(temporaryPath, { force: true });

    try {
        writeFileSync(temporaryPath, bundle, {
            flag: 'wx',
            mode: 0o600,
        });
        chmodSync(temporaryPath, 0o600);
        renameSync(temporaryPath, bundlePath);
    } finally {
        rmSync(temporaryPath, { force: true });
    }

    process.stdout.write(`Published TLS bundle for ${serverName}\n`);
}

try {
    exportCertificate();
} catch {
    // JSON parse errors can include the contents of the ACME store.
    process.stderr.write(`Could not export a dedicated TLS bundle for ${serverName}. Keeping the previous bundle if present.\n`);
    process.exitCode = 1;
}
