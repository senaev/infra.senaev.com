import { Signal } from '../Signal/Signal';

import { createMtlsClient, type MtlsClient } from './mtlsClient';
import { issueTestCertificate, type TestCa } from './testPki';
import { parseTlsCredentials } from './tlsCredentials';

/** For tests: a client of the service at `origin`, with a client certificate for `dnsName` from `ca`. */
export async function createTestMtlsClient({
    ca, origin, dnsName,
}: { ca: TestCa; origin: string; dnsName: string }): Promise<MtlsClient> {
    const files = await issueTestCertificate({
        ca,
        dnsName,
        usage: 'client',
    });

    return createMtlsClient({
        origin,
        credentials: new Signal(parseTlsCredentials(files)),
        responseTimeoutMs: undefined,
    });
}
