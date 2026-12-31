import { convertAndAssertPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

export const GROQ_API_KEY = requireEnv('GROQ_API_KEY');
/** The public host of the upload URLs, mcp.senaev.com. */
export const MCP_DOMAIN = requireEnv('MCP_DOMAIN');
const diarizationThreads = requireEnv('DIARIZATION_THREADS');

export const DIARIZATION_THREADS = convertAndAssertPositiveInteger(diarizationThreads);
