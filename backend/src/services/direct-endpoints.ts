import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../app.js';
import { isHomeRequest, isSamePublicAddress } from './remote-access.js';
import { HttpError } from '../http-error.js';

/** True for vidalune.com and app.vidalune.com: they carry control, never the media itself. */
export function isAccountControlUrl(candidate: string, cloudUrl: string): boolean {
  try {
    const cloudHost = new URL(cloudUrl).hostname.toLowerCase();
    const host = new URL(candidate).hostname.toLowerCase();
    const accountHost = cloudHost.startsWith('app.') ? cloudHost.slice(4) : cloudHost;
    const appHost = cloudHost.startsWith('app.') ? cloudHost : `app.${cloudHost}`;
    return host === accountHost || host === appHost;
  } catch {
    return false;
  }
}

export interface DirectEndpoint {
  type: 'lan' | 'public';
  url: string;
}

/**
 * The server's own addresses a player fetches media from (never the account site): the home name
 * first, then the public address. `atHome`: the request came from the home network, or from the same
 * public address.
 */
export function directEndpoints(ctx: AppContext, request: FastifyRequest): { endpoints: DirectEndpoint[]; atHome: boolean } {
  const directAccess = ctx.cloud.status().directAccess;
  // At home the server's own name on the home network goes first (a certificate cannot cover a bare address).
  const localEndpoints = directAccess?.home?.url ? [{ type: 'lan' as const, url: directAccess.home.url }] : [];
  const atHome = isHomeRequest(request, ctx.settings.get().homeNetworks) || isSamePublicAddress(request.ip, directAccess?.publicIp);
  const publicEndpoints = [directAccess?.url, ctx.settings.serverUrl()]
    .filter((url): url is string => !!url && !isAccountControlUrl(url, ctx.config.cloudUrl))
    .map((url) => ({ type: 'public' as const, url }));
  const endpoints = [...new Map([...localEndpoints, ...publicEndpoints].map((endpoint) => [endpoint.url, endpoint])).values()];
  return { endpoints, atHome };
}

/** Playing away from home needs Vidalune remote access (402 otherwise); at home everything plays. */
export function makeRemoteGate(ctx: AppContext) {
  return async (request: FastifyRequest) => {
    if (isHomeRequest(request, ctx.settings.get().homeNetworks)) return;
    const direct = ctx.cloud.status().directAccess;
    if (direct?.portOpen && isSamePublicAddress(request.ip, direct.publicIp)) return;
    const access = await ctx.cloud.remoteAccess(request.user?.id);
    if (access === 'allowed') return;
    throw new HttpError(
      402,
      access === 'not_linked'
        ? 'Playing away from home needs Vidalune remote access. The administrator links this server to a Vidalune account with remote access (Admin → Vidalune account).'
        : 'Playing away from home needs Vidalune remote access. The owner of this server does not have it; you can take it for yourself on vidalune.com with your Vidalune account (Account → Account). At home everything keeps working.',
    );
  };
}
