import { MwFactory } from './Mw';
import { WebsocketProxy } from './WebsocketProxy';
import { WebsocketMultiplexer } from './WebsocketMultiplexer';

/**
 * Middlewares that accept top-level WebSocket connections.
 * The generic `proxy-ws` relay forwards to any URL, so it is only included when explicitly allowed.
 */
export function topLevelMws(allowWebsocketProxy: boolean): MwFactory[] {
    const list: MwFactory[] = [WebsocketMultiplexer];
    if (allowWebsocketProxy) {
        list.unshift(WebsocketProxy);
    }
    return list;
}
