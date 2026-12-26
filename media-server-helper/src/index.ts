import { createMtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { CLUSTER_HELPER } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import { getMtlsUrl } from 'senaev-utils/src/utils/mtls/mtlsName';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

import { createClusterHelperApi } from './clusterHelperApi';
import { startDiskSpaceMonitor } from './disk-space-monitor/diskSpaceMonitor';
import { logger } from './logger';
import { runTorrentFileReceiver } from './torrentFileReceiver';
import { writeTorrentFile } from './torrentFileStorage';

async function main(): Promise<void> {
    const { credentials } = await watchTlsCredentials({ logger });
    const clusterHelperClient = createMtlsClient({
        origin: getMtlsUrl(CLUSTER_HELPER),
        credentials,
        responseTimeoutMs: undefined,
    });
    const clusterHelperApi = createClusterHelperApi(clusterHelperClient);

    startDiskSpaceMonitor(clusterHelperApi);
    await runTorrentFileReceiver(credentials, writeTorrentFile);
}

main().catch((error) => {
    logger.error(error, '❌ Failed to start server');
    process.exit(1);
});
