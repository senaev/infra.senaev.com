import {
    ALERTMANAGER, N8N, OBSIDIAN_SYNC, TRAEFIK, VPN_SUBSCRIPTION,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import { getMtlsName } from 'senaev-utils/src/utils/mtls/mtlsName';

import { MEDIA_WORKSPACES } from './env';
import { getMediaServerHelperMtlsName } from './MTLS_SERVERS';

export function getQbittorrentMtlsName(workspaceName: string): string {
    return getMtlsName({
        service: `${workspaceName}-qbittorrent`,
        namespace: 'senaev-com',
    });
}

/** The qBittorrent of each media workspace. */
export const QBITTORRENT_CALLERS: readonly string[] = MEDIA_WORKSPACES.map(({ name }) => getQbittorrentMtlsName(name));

/** The media-server-helper of each media workspace. */
export const MEDIA_SERVER_HELPER_CALLERS: readonly string[] = MEDIA_WORKSPACES.map(({ name }) => getMediaServerHelperMtlsName(name));

export const ALLOWED_CALLERS: readonly string[] = [
    VPN_SUBSCRIPTION,
    ALERTMANAGER,
    ...QBITTORRENT_CALLERS,
    ...MEDIA_SERVER_HELPER_CALLERS,
    N8N,
    // Reports the changes of a daily note with a diary tracking items message.
    OBSIDIAN_SYNC,
    // Forwards the public routes (`createPublicRoutes`).
    TRAEFIK,
];
