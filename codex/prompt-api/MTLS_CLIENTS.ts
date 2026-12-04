import { N8N } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

/** n8n runs the prompts of its workflows (job search rounds). */
export const ALLOWED_CALLERS: readonly string[] = [N8N];
