const PREFIX_RE = /^(\/[A-Za-z0-9._~-]+)+\/?$/;

/**
 * The public `host[/prefix]` under which browsers reach this server.
 * A reverse proxy (the hub) that mounts this server under a path sends that path in
 * `X-Forwarded-Prefix`. Anything that is not a plain absolute path is ignored.
 */
export function publicBase(host: string, prefixHeader: string | string[] | undefined): string {
    const prefix = Array.isArray(prefixHeader) ? prefixHeader[0] : prefixHeader;
    if (typeof prefix !== 'string' || !PREFIX_RE.test(prefix)) {
        return host;
    }
    const segments = prefix.split('/').filter((s) => s.length > 0);
    if (segments.some((s) => s === '.' || s === '..')) {
        return host;
    }
    return `${host}/${segments.join('/')}`;
}
