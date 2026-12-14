import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type Certificates = {
    caCertificate: string;
    serverCertificate: string;
    serverKey: string;
};

export function createCertificates(hosts: readonly string[]): Certificates {
    const temporaryFolder = tmpdir();
    const temporaryFolderPrefix = path.join(temporaryFolder, 'llm-secrets-');
    const folder = mkdtempSync(temporaryFolderPrefix);
    const caKey = path.join(folder, 'ca.key');
    const caCrt = path.join(folder, 'ca.crt');
    const serverKey = path.join(folder, 'server.key');
    const serverCsr = path.join(folder, 'server.csr');
    const serverExt = path.join(folder, 'server.ext');
    const serverCrt = path.join(folder, 'server.crt');
    const dnsNames = hosts.map((host) => `DNS:${host}`);
    const permitted = dnsNames.map((name) => `permitted;${name}`).join(',');

    try {
        openssl(`req -x509 -nodes -days 3650 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1
            -subj /CN=llm-secrets-ca
            -addext basicConstraints=critical,CA:TRUE,pathlen:0
            -addext keyUsage=critical,keyCertSign
            -addext nameConstraints=critical,${permitted}
            -keyout ${caKey} -out ${caCrt}`);

        openssl(`req -new -nodes -newkey ec -pkeyopt ec_paramgen_curve:prime256v1
            -subj /CN=llm-secrets
            -keyout ${serverKey} -out ${serverCsr}`);

        const extensions = [
            `subjectAltName=${dnsNames.join(',')}`,
            'basicConstraints=critical,CA:FALSE',
            'keyUsage=critical,digitalSignature',
            'extendedKeyUsage=serverAuth',
        ].join('\n');

        writeFileSync(serverExt, extensions);
        const serial = randomBytes(16).toString('hex');

        openssl(`x509 -req -days 3650 -set_serial 0x${serial}
            -CA ${caCrt} -CAkey ${caKey}
            -in ${serverCsr} -extfile ${serverExt} -out ${serverCrt}`);

        return {
            caCertificate: readFileSync(caCrt, 'utf8'),
            serverCertificate: readFileSync(serverCrt, 'utf8'),
            serverKey: readFileSync(serverKey, 'utf8'),
        };
    } finally {
        rmSync(folder, {
            recursive: true,
            force: true,
        });
    }
}

function openssl(command: string): void {
    const words = command.trim().split(/\s+/);

    execFileSync('openssl', words, {
        stdio: [
            'ignore',
            'ignore',
            'pipe',
        ],
    });
}
