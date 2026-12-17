import * as https from 'https';

export type OperatingSystem = 'android';

export interface HostItem {
    type: OperatingSystem;
    secure: boolean;
    hostname: string;
    port: number;
    pathname?: string;
    useProxy?: boolean;
}

export interface HostsItem {
    // Plain strings so legacy config files (e.g. `type: ios`) still parse; Config#getHostList filters them.
    type: string | string[];
    secure: boolean;
    hostname: string;
    port: number;
    pathname?: string;
    useProxy?: boolean;
}

export type ExtendedServerOption = https.ServerOptions & {
    certPath?: string;
    keyPath?: string;
};

export interface ServerItem {
    secure: boolean;
    port: number;
    // Address to listen on, e.g. 127.0.0.1. All interfaces when unset.
    host?: string;
    options?: ExtendedServerOption;
    redirectToSecure?:
        | {
              port?: number;
              host?: string;
          }
        | boolean;
}

export interface AdbServerConfig {
    label: string;
    host?: string;
    port?: number;
    scrcpyForwardPort?: number;
}

// The configuration file must contain a single object with this structure
export interface Configuration {
    server?: ServerItem[];
    runGoogTracker?: boolean;
    announceGoogTracker?: boolean;
    remoteHostList?: HostsItem[];
    adbServers?: AdbServerConfig[];
    // Enable the generic `action=proxy-ws` relay to arbitrary WebSocket URLs (default: false).
    allowWebsocketProxy?: boolean;
}
