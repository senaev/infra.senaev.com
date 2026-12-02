import { createLogger } from 'senaev-utils/src/utils/createLogger';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

import { NOTES_REMOTE_URL } from '../../const/NOTES_REMOTE_URL';

/** The whole request, from the connection to the end of the body. */
const NOTES_REMOTE_TIMEOUT_MS = 30_000;

const logger = createLogger({ name: 'nextjs-app' });

let client: Promise<MtlsClient> | undefined;

/**
 * The mTLS client with the certificate nextjs-app-tls, mounted at `/etc/mtls`. It is created on
 * the first request, so the build never reads the certificate. When that fails (the Secret is
 * not mounted yet), the next request tries again.
 */
function getClient(): Promise<MtlsClient> {
    if (client) {
        return client;
    }

    const created = watchTlsCredentials({ logger }).then(({ credentials }) => createMtlsClient({
        origin: NOTES_REMOTE_URL,
        credentials,
    }));

    client = created;
    created.catch(() => {
        client = undefined;
    });

    return created;
}

/** GET from obsidian-sync, for example `/?note=<name>`. */
export async function fetchNotesRemote(path: string): Promise<Response> {
    const notesClient = await getClient();

    return notesClient.fetch(path, { signal: AbortSignal.timeout(NOTES_REMOTE_TIMEOUT_MS) });
}
