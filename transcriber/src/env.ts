import { convertAndAssertPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

export const GROQ_API_KEY = requireEnv('GROQ_API_KEY');
/** The public host of the upload URLs, mcp.senaev.com. */
export const MCP_DOMAIN = requireEnv('MCP_DOMAIN');
/** Temporary files: the uploads and one folder per transcription. Emptied at start. */
export const WORK_DIRECTORY: AbsolutePath = requireEnv('WORK_DIRECTORY');
export const DIARIZATION_MODELS_DIRECTORY: AbsolutePath = requireEnv('DIARIZATION_MODELS_DIRECTORY');
const diarizationThreads = requireEnv('DIARIZATION_THREADS');

export const DIARIZATION_THREADS = convertAndAssertPositiveInteger(diarizationThreads);
