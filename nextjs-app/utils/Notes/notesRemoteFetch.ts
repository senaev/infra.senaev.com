import { createLogger } from 'senaev-utils/src/utils/createLogger';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

import { NOTES_REMOTE_URL } from '../../const/NOTES_REMOTE_URL';

/** The whole request, from the connection to the end of the body. */
const NOTES_REMOTE_TIMEOUT_MS = 30_000;

async function createNotesClient(): Promise<MtlsClient> {
    const { credentials } = await watchTlsCredentials({ logger: createLogger({ name: 'nextjs-app' }) });

    return createMtlsClient({
        origin: NOTES_REMOTE_URL,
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
