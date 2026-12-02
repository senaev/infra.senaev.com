import type { FastifyInstance } from 'fastify';
import { registerMtlsCallerAllowlist } from 'senaev-utils/src/utils/mtls/registerMtlsCallerAllowlist';

import { OBSIDIAN_VAULT_PATH } from '../env';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import {
    ALL_CALLERS, ALLOWED_CALLERS, PUBLISHED_FILE_CALLERS,
} from './callers';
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

    registerVaultMetricsRoutes(server, OBSIDIAN_VAULT_PATH);
    registerVaultToolRoutes(server, toolsConfig);
    registerReminderRoutes(server);
    registerJobSearchRoutes(server);
    registerShortLinkRoutes(server);
    registerMilestoneRoutes(server);
    registerPublicStaticRoutes(server);
}

/**
 * All routes of the one mTLS listener. Each group of routes is a Fastify scope with its own
 * allowlist, so a service reaches only its own routes on the shared port: the public-facing
 * nextjs-app reads published notes and files and cannot reach the vault API.
 */
export function registerVaultServerRoutes(server: FastifyInstance): void {
    // Covers the 404 handler, which is outside both scopes: an unknown service gets 403 there too.
    registerMtlsCallerAllowlist(server, ALL_CALLERS);
    void server.register((scope, _options, done) => {
        registerProtectedVaultRoutes(scope);
        done();
    });
    void server.register((scope, _options, done) => {
        registerMtlsCallerAllowlist(scope, PUBLISHED_FILE_CALLERS);
        registerPublicFileRoutes(scope);
        done();
    });
}
