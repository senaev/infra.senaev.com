import { TRANSPORT_TIMEOUT_MS } from 'senaev-utils/src/operations/operationLimits';
import { TRANSCRIBER_TOOLS_PATH } from 'senaev-utils/src/transcriber/transcriberContract';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

import { callToolServer } from './chatGptMcp/callToolServer';
import type { ToolReply } from './chatGptMcp/toolFamilies';

export type TranscriberApi = ReturnType<typeof createTranscriberApi>;

/**
 * Every call to the transcriber goes through the client, because the transcriber rejects any
 * caller without the client certificate that the client presents.
 */
export function createTranscriberApi(client: Pick<MtlsClient, 'fetch'>) {
    /** Runs a transcriber tool with `POST /tools/<name>`. */
    function callTranscriberTool(toolName: string, args: unknown): Promise<ToolReply> {
        const encodedToolName = encodeURIComponent(toolName);

        return callToolServer({
            client,
            path: `${TRANSCRIBER_TOOLS_PATH}/${encodedToolName}`,
            args,
            timeoutMs: TRANSPORT_TIMEOUT_MS,
            serverName: 'transcriber',
        });
    }

    return { callTranscriberTool };
}
