import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

export const GEMINI_API_KEY = requireEnv('GEMINI_API_KEY');
/** The public host of the upload URLs, mcp.senaev.com. */
export const MCP_DOMAIN = requireEnv('MCP_DOMAIN');
