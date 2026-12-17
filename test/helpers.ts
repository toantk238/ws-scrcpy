import { Configuration } from '../src/types/Configuration';

/** A complete configuration with empty defaults, overridden by `partial`. */
export function full(partial: Configuration): Required<Configuration> {
    return {
        server: [],
        runGoogTracker: true,
        announceGoogTracker: true,
        remoteHostList: [],
        adbServers: [],
        ...partial,
    } as Required<Configuration>;
}
