import { createLogger } from 'senaev-utils/src/utils/createLogger';
import { OBSIDIAN_SYNC } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { getMtlsUrl } from 'senaev-utils/src/utils/mtls/mtlsName';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

/** The whole request, from the connection to the end of the body. */
const NOTES_REMOTE_TIMEOUT_MS = 30_000;

async function createNotesClient(): Promise<MtlsClient> {
    const { credentials } = await watchTlsCredentials({ logger: createLogger({ name: 'nextjs-app' }) });

    return createMtlsClient({
        origin: getMtlsUrl(OBSIDIAN_SYNC),
        credentials,
        responseTimeoutMs: undefined,
    });
}

/** Created on the first request, so the build never reads the certificate in `/etc/mtls`. */
let notesClient: Promise<MtlsClient> | undefined;

/** GET from obsidian-sync, for example `/?note=<name>`. */
export async function fetchNotesRemote(path: string): Promise<Response> {
    notesClient ??= createNotesClient();
    const client = await notesClient;

    return client.fetch(path, { signal: AbortSignal.timeout(NOTES_REMOTE_TIMEOUT_MS) });
}
