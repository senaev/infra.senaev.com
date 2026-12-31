import { getMtlsName } from 'senaev-utils/src/utils/mtls/mtlsName';

// The mTLS names of the services that only cluster-helper calls.

export const CODE_TOOLS = getMtlsName({
    service: 'senaev-code-tools',
    namespace: 'senaev-com',
});

export const NODE_SHELL = getMtlsName({
    service: 'node-shell',
    namespace: 'senaev-com',
});

export const TRANSCRIBER = getMtlsName({
    service: 'transcriber',
    namespace: 'senaev-com',
});

/** The prompt API of the `senaev` LLM workspace. */
export const CLAUDE_CODE = getMtlsName({
    service: 'senaev-claude-code',
    namespace: 'senaev-com',
});

/** The prompt API of the `senaev` LLM workspace. */
export const CODEX = getMtlsName({
    service: 'senaev-codex',
    namespace: 'senaev-com',
});

export function getMediaServerHelperMtlsName(workspaceName: string): string {
    return getMtlsName({
        service: `${workspaceName}-media-server-helper`,
        namespace: 'senaev-com',
    });
}
