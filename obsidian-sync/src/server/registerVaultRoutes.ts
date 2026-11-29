import type { FastifyInstance } from 'fastify';
import { registerMtlsCallerAllowlist } from 'senaev-utils/src/utils/mtls/registerMtlsCallerAllowlist';

import { OBSIDIAN_VAULT_PATH } from '../env';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { ALLOWED_CALLERS } from './callers';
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

/**
 * The published `?note=`/`?file=` files for nextjs-app, and the metrics for vmagent. Only for the
 * plain HTTP instance, so it must never get a route that reads or edits anything else.
 */
export function registerPublicVaultRoutes(server: Pick<FastifyInstance, 'get'>): void {
    registerVaultMetricsRoutes(server, OBSIDIAN_VAULT_PATH);
    // Registered last because it installs a catch-all GET route.
    registerPublicFileRoutes(server);
}
