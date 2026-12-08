import type {
    FastifyInstance, FastifyPluginAsync, RawServerBase,
} from 'fastify';

import { registerMtlsCallerAllowlist } from './registerMtlsCallerAllowlist';

/**
 * A group of routes that only `allowedCallers` may call, on a server of
 * `createMtlsFastifyServer`, whose own list must contain them too. Registers a Fastify scope
 * with the allowlist and resolves once its routes are registered.
 *
 * The routes are added in `registerRoutes`, not on a returned scope: Fastify gives a route the
 * hooks of the plugin that is open when the route is added, so a route added to a scope after its
 * plugin has finished would skip the allowlist.
 */
export async function createMtlsScopeForFastifyServer<RawServer extends RawServerBase>(
    server: FastifyInstance<RawServer>,
    allowedCallers: readonly string[],
    registerRoutes: (scope: FastifyInstance<RawServer>) => void | Promise<void>
): Promise<void> {
    const plugin: FastifyPluginAsync<Record<never, never>, RawServer> = async (scope) => {
        // First, so the check covers every route of the scope.
        registerMtlsCallerAllowlist(scope, allowedCallers);
        await registerRoutes(scope);
    };

    await server.register(plugin);
}
