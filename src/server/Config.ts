import * as process from 'process';
import * as fs from 'fs';
import * as path from 'path';
import { AdbServerConfig, Configuration, HostItem, ServerItem } from '../types/Configuration';
import { EnvName } from './EnvName';
import YAML from 'yaml';

const DEFAULT_PORT = 8000;

const YAML_RE = /^.+\.(yaml|yml)$/i;
const JSON_RE = /^.+\.(json|js)$/i;

export class Config {
    private static instance?: Config;
    private static initConfig(userConfig: Configuration = {}): Required<Configuration> {
        let runGoogTracker = false;
        let announceGoogTracker = false;
        /// #if INCLUDE_GOOG
        runGoogTracker = true;
        announceGoogTracker = true;
        /// #endif

        const server: ServerItem[] = [
            {
                secure: false,
                port: DEFAULT_PORT,
            },
        ];
        const defaultAdbServer: AdbServerConfig = {
            label: 'default',
            host: process.env.ADB_HOST || '127.0.0.1',
            port: parseInt(process.env.ADB_PORT || '5037', 10),
        };
        const defaultConfig: Required<Configuration> = {
            runGoogTracker,
            announceGoogTracker,
            server,
            remoteHostList: [],
            adbServers: [defaultAdbServer],
            allowWebsocketProxy: false,
        };
        const merged = Object.assign({}, defaultConfig, userConfig);
        merged.server = merged.server.map((item) => this.parseServerItem(item));
        return merged;
    }
    public static parseServerItem(config: Partial<ServerItem> = {}): ServerItem {
        const secure = config.secure || false;
        const port = config.port || (secure ? 443 : 80);
        const options = config.options;
        const redirectToSecure = config.redirectToSecure || false;
        if (secure && !options) {
            throw Error('Must provide "options" for secure server configuration');
        }
        if (options?.certPath) {
            if (options.cert) {
                throw Error(`Can't use "cert" and "certPath" together`);
            }
            options.cert = this.readFile(options.certPath);
        }
        if (options?.keyPath) {
            if (options.key) {
                throw Error(`Can't use "key" and "keyPath" together`);
            }
            options.key = this.readFile(options.keyPath);
        }
        const serverItem: ServerItem = {
            secure,
            port,
            redirectToSecure,
        };
        if (typeof config.host === 'string' && config.host) {
            serverItem.host = config.host;
        }
        if (typeof options !== 'undefined') {
            serverItem.options = options;
        }
        if (typeof redirectToSecure === 'boolean') {
            serverItem.redirectToSecure = redirectToSecure;
        }
        return serverItem;
    }
    public static getInstance(): Config {
        if (!this.instance) {
            const configPath = process.env[EnvName.CONFIG_PATH];
            let userConfig: Configuration;
            if (!configPath) {
                userConfig = {};
            } else {
                if (configPath.match(YAML_RE)) {
                    userConfig = YAML.parse(this.readFile(configPath));
                } else if (configPath.match(JSON_RE)) {
                    userConfig = JSON.parse(this.readFile(configPath));
                } else {
                    throw Error(`Unknown file type: ${configPath}`);
                }
            }
            const fullConfig = this.initConfig(userConfig);
            this.instance = new Config(fullConfig);
        }
        return this.instance;
    }

    public static readFile(pathString: string): string {
        const isAbsolute = pathString.startsWith('/');
        const absolutePath = isAbsolute ? pathString : path.resolve(process.cwd(), pathString);
        if (!fs.existsSync(absolutePath)) {
            throw Error(`Can't find file "${absolutePath}"`);
        }
        return fs.readFileSync(absolutePath).toString();
    }

    constructor(private fullConfig: Required<Configuration>) {}

    public getHostList(): HostItem[] {
        if (!this.fullConfig.remoteHostList || !this.fullConfig.remoteHostList.length) {
            return [];
        }
        const hostList: HostItem[] = [];
        this.fullConfig.remoteHostList.forEach((item) => {
            const { hostname, port, pathname, secure, useProxy } = item;
            const types = Array.isArray(item.type) ? item.type : [item.type];
            types.forEach((type) => {
                if (type !== 'android') {
                    console.warn(
                        `[Config] ignoring remoteHostList entry for unsupported type "${type}" (${hostname}:${port})`,
                    );
                    return;
                }
                hostList.push({ hostname, port, pathname, secure, useProxy, type });
            });
        });
        return hostList;
    }

    public get runLocalGoogTracker(): boolean {
        return this.fullConfig.runGoogTracker;
    }

    public get announceLocalGoogTracker(): boolean {
        return this.fullConfig.runGoogTracker;
    }

    /** Problems worth logging at startup. Also logs ignored legacy host entries via getHostList. */
    public startupWarnings(): string[] {
        const warnings: string[] = [];
        const proxied = this.getHostList().filter((item) => item.useProxy);
        if (proxied.length && !this.allowWebsocketProxy) {
            const hosts = proxied.map((item) => `${item.hostname}:${item.port}`).join(', ');
            warnings.push(
                `[Config] remoteHostList entries with useProxy: true (${hosts}) need allowWebsocketProxy: true; ` +
                    'their proxied connections will be refused',
            );
        }
        return warnings;
    }

    public get allowWebsocketProxy(): boolean {
        return this.fullConfig.allowWebsocketProxy === true;
    }

    public get servers(): ServerItem[] {
        return this.fullConfig.server;
    }

    public get adbServers(): AdbServerConfig[] {
        return this.fullConfig.adbServers;
    }
}
