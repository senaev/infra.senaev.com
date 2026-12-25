import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

/** One media server: an entry of `mediaWorkspaces` in the senaev-com Helm chart. */
export interface MediaWorkspace {
    name: string;
    telegramChatId: string;
    /** Its web interfaces are at `<service>.<domain>`. */
    domain: string;
    /** The DNS name in the client certificate of its qBittorrent. */
    qbittorrentMtlsName: string;
}

function isMediaWorkspace(value: unknown): value is MediaWorkspace {
    return isObjectOrArray(value) && [
        value.name,
        value.telegramChatId,
        value.domain,
        value.qbittorrentMtlsName,
    ].every(isNonEmptyString);
}

/** Parses the `MEDIA_WORKSPACES` environment variable, a JSON array that the Helm chart builds. */
export function parseMediaWorkspaces(text: string): readonly MediaWorkspace[] {
    const workspaces: unknown = JSON.parse(text);

    if (!Array.isArray(workspaces) || !workspaces.every(isMediaWorkspace)) {
        throw new Error('MEDIA_WORKSPACES must be a JSON array of media workspaces');
    }

    for (const field of [
        'name',
        'telegramChatId',
        'qbittorrentMtlsName',
    ] as const) {
        const values = new Set(workspaces.map((workspace) => workspace[field]));

        // They select the workspace of a message or an event, so a duplicate would mix two of them.
        if (values.size !== workspaces.length) {
            throw new Error(`MEDIA_WORKSPACES has two workspaces with the same ${field}`);
        }
    }

    return workspaces;
}
