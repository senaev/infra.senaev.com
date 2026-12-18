import { CLUSTER_HELPER, TRAEFIK } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

/** The MCP tools, forwarded by cluster-helper after its OAuth check. */
export const TOOL_CALLERS: readonly string[] = [CLUSTER_HELPER];

/** The uploads from mcp.senaev.com, authenticated by their one-time token. */
export const UPLOAD_CALLERS: readonly string[] = [TRAEFIK];
