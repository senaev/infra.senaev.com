import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

/**
 * Read by the `ob` CLI straight from the process environment during `ob login`.
 * Validated here so the container fails fast with a clear message instead of the
 * CLI erroring out halfway through startup.
 */
export const OBSIDIAN_AUTH_TOKEN = requireEnv('OBSIDIAN_AUTH_TOKEN');
export const OBSIDIAN_VAULT_NAME = requireEnv('OBSIDIAN_VAULT_NAME');
export const OBSIDIAN_VAULT_PATH = requireEnv('OBSIDIAN_VAULT_PATH');

/** The SQLite file with the index of our own sync. It is outside the vault, so it is never synced. */
export const SYNC_INDEX_PATH = requireEnv('SYNC_INDEX_PATH');

/** The devices send it with each request of our own sync. */
export const OBSIDIAN_SYNC_TOKEN = requireEnv('OBSIDIAN_SYNC_TOKEN');

/** Used by telegram-post-sync to rewrite the channel posts that notes are cloned into. */
export const TG_TOKEN_SENAEV_COM_BOT = requireEnv('TG_TOKEN_SENAEV_COM_BOT');
/** Destination for sync failures that can't be surfaced anywhere else. */
export const TG_CLUSTER_CHAT_ID = requireEnv('TG_CLUSTER_CHAT_ID');
