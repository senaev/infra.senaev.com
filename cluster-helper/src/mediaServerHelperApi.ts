import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

const SEND_TIMEOUT_MS = 30_000;

export type MediaServerHelperApi = ReturnType<typeof createMediaServerHelperApi>;

export function createMediaServerHelperApi(client: Pick<MtlsClient, 'fetch'>) {
    /** Tries only once: when media-server-helper does not accept the file, the file is lost. */
    async function sendTorrentFile({ buffer, fileName }: {
        buffer: Buffer;
        fileName: string;
    }): Promise<void> {
        const response = await client.fetch('/torrent-files', {
            method: 'POST',
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                fileName,
                contentBase64: buffer.toString('base64'),
            }),
        });

        if (!response.ok) {
            throw new Error(`media-server-helper responded with status=[${response.status}]`);
        }
    }

    return { sendTorrentFile };
}
