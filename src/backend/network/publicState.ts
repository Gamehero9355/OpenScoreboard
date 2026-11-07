/**
 * The one builder of the public state payload.
 *
 * Both the WebSocket `hello`/`state` path and the HTTP `/api/state` fallback
 * hand clients the same shape; a second copy would let them drift -- an event
 * window widened in one and forgotten in the other, or a link set that only
 * one channel hands out.
 */
import type { NetworkInfo, PublicState, TournamentState } from '../../shared/types';
import { PROTOCOL_VERSION } from '../../shared/types';
import type { SessionScope } from '../auth/access';
import { allLinks, publicLinks, type LinkContext } from '../net/links';

/** How many event lines a fresh client gets with its full state. */
export const CLIENT_EVENT_LIMIT = 60;

export function buildPublicState(args: {
  state: TournamentState;
  network: NetworkInfo;
  scope: SessionScope;
  linkContext: () => LinkContext;
}): PublicState {
  const { state, network, scope, linkContext } = args;

  return {
    protocol: PROTOCOL_VERSION,
    state: { ...state, events: state.events.slice(-CLIENT_EVENT_LIMIT) },
    network,
    // The host sees the public join links *and* the control links; everybody
    // else only ever sees links that cannot change a score.
    links: scope.role === 'admin' ? allLinks(linkContext()) : publicLinks(linkContext()),
    role: scope.role,
    tokenScope: scope.fieldId,
  };
}
