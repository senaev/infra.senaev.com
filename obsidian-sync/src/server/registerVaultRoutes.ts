import type { FastifyInstance } from 'fastify';
import { registerMtlsCallerAllowlist } from 'senaev-utils/src/utils/mtls/registerMtlsCallerAllowlist';

import { OBSIDIAN_VAULT_PATH } from '../env';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { ALLOWED_CALLERS, METRICS_ALLOWED_CALLERS } from './callers';
import { registerJobSearchRoutes } from './registerJobSearchRoutes';
import { registerMilestoneRoutes } from './registerMilestoneRoutes';
import { registerPublicFileRoutes } from './registerPublicFileRoutes';
import { registerPublicStaticRoutes } from './registerPublicStaticRoutes';
import { registerShortLinkRoutes } from './registerShortLinkRoutes';
import { registerReminderRoutes } from './registerReminderRoutes';
import { registerVaultMetricsRoutes } from './registerVaultMetricsRoutes';
import { registerVaultToolRoutes } from './registerVaultToolRoutes';

/**
 * Everything that reads or edits the vault. Only for the mTLS instance. Only the services in
 * `ALLOWED_CALLERS` may call any of these routes.
 */
export function registerProtectedVaultRoutes(server: Pick<FastifyInstance, 'addHook' | 'get' | 'post' | 'register'>): void {
    // First, so the check covers every route registered below. The caller is already
    // authenticated by `createMtlsFastifyServer`.
    registerMtlsCallerAllowlist(server, ALLOWED_CALLERS);
    const toolsConfig = createVaultToolsConfig(OBSIDIAN_VAULT_PATH);

    registerVaultToolRoutes(server, toolsConfig);
    registerReminderRoutes(server);
    registerJobSearchRoutes(server);
    registerShortLinkRoutes(server);
    registerMilestoneRoutes(server);
    registerPublicStaticRoutes(server);
}

/** The mTLS metrics listener serves only the vault inventory to vmagent. */
export function registerMetricsVaultRoutes(server: Pick<FastifyInstance, 'addHook' | 'get'>): void {
    registerMtlsCallerAllowlist(server, METRICS_ALLOWED_CALLERS);
    registerVaultMetricsRoutes(server, OBSIDIAN_VAULT_PATH);
}
