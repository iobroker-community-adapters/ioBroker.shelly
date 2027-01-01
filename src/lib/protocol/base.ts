import * as datapoints from '../datapoints';
import { bleGatewayScriptCode, bleGatewayScriptName, bleGatewayScriptVersion } from '../ble-gateway-script';
import { parseHostnameWithPort, RELAYED_NONE, RELAYED_RANGE_EXTENDER } from '../shelly-helper';
import axios, { type AxiosRequestConfig } from 'axios';
import { I18n } from '@iobroker/adapter-core';
import * as crypto from 'node:crypto';
import type { EventEmitter } from 'node:events';
import type { DeviceDefinition, DeviceState, ShellyClient } from '../deviceTypes';
import type { ShellyAdapter } from '../../main';
import type { ShellyAdapterConfig } from '../types';
import type ObjectHelper from '../objectHelper';

/**
 * Whether `funct` is an `async` function (so the caller knows to `await` its result).
 *
 * @param funct
 */
function isAsync(funct: unknown): boolean | undefined {
    if (typeof funct === 'function' && funct.constructor) {
        return funct.constructor.name === 'AsyncFunction';
    }
    return undefined;
}

/**
 * Base class shared by the MQTT and CoAP protocol clients. Holds the per-device state and
 * implements the generic state<->device mapping: it walks the device definition, wires up the
 * `*_publish_funct`/`*_cmd_funct` callbacks, polls HTTP, and creates/deletes ioBroker objects.
 * Abstract pieces (serial id, device class/type, value publishing) are implemented by subclasses.
 */
export class BaseClient implements ShellyClient {
    type: 'mqtt' | 'coap';
    config: ShellyAdapterConfig;
    adapter: ShellyAdapter;
    /**
     * The shared object/state queue helper (build/lib/objectHelper). Heterogeneous partial-object
     * factory whose `setOrUpdateObject(id, { type?, common, native? }, …)` fills in defaults, so it is
     * deliberately left untyped here rather than fighting its loose contract.
     */
    objectHelper: ObjectHelper;
    eventEmitter: EventEmitter;
    httpIoBrokerStateTimeout: NodeJS.Timeout | null;
    msgId: number;
    /** Last value written per full state id, used to suppress duplicate updates. */
    stateValueCache: Record<string, ioBroker.StateValue | undefined>;
    /** The resolved device definition for the connected device. */
    device: DeviceDefinition;
    /** Map of HTTP poll url -> list of state ids served by that url. */
    http: Record<string, string[]>;
    deviceId: string | undefined; // e.g. SHBDUO-1#8CAAB5616291#2 (used in object IDs)
    ip: string | undefined; // e.g. 192.168.1.2
    httpEndpoint: string | undefined; // e.g. 192.168.1.2:80 or 192.168.1.3:23456 (range extender NAT)
    id: string | undefined; // e.g. ShellyBulbDuo-8CAAB5616291
    deviceType: string | undefined; // e.g. SHBDUO-1 or SHRGBW2
    deviceMode: string | undefined; // e.g. color or white / relay or roller
    deviceFirmwareVersion: string | undefined; // parsed semver, e.g. 1.7.1
    deviceClass: string | undefined; // e.g. ShellyBulbDuo or shellyrgbw2
    /** Keys of the dynamic components which exist on the device, e.g. irdevice:200 */
    dynamicComponents: string[] = [];
    private dynamicComponentsRefresh: Promise<void> = Promise.resolve();
    /** Urls of `http_publish_on_change` states which do not have to be read again */
    private readonly httpReadUrls = new Set<string>();
    private httpReadGeneration = 0;
    private httpPollRunning = false;
    private httpPollRequested = false;
    serialId: string | undefined; // e.g. 8CAAB5616291
    deviceGen: number | undefined; // 1 or 2
    nonceCount: number;
    lastNonce: string | undefined;
    httpTimeout: number;
    timezoneChecked: boolean;
    /** sys.cfg_rev of the last complete poll of the configuration (Gen 2+). */
    lastCfgRev: number | undefined;
    /** Handlers registered on the shared event emitter, removed again in destroy(). */
    private readonly onFirmwareUpdateHandler: () => Promise<void>;
    private readonly onScriptDownloadHandler: () => Promise<void>;
    constructor(type: 'mqtt' | 'coap', adapter: ShellyAdapter, objectHelper: ObjectHelper, eventEmitter: EventEmitter) {
        this.type = type; // mqtt or coap

        this.adapter = adapter;
        this.config = adapter.config;
        this.objectHelper = objectHelper;
        this.eventEmitter = eventEmitter;

        this.httpIoBrokerStateTimeout = null;

        this.msgId = 1;
        this.stateValueCache = {};
        this.device = {};
        this.http = {};

        this.nonceCount = 0;
        this.lastNonce = undefined;
        this.httpTimeout = 8 * 1000;
        this.timezoneChecked = false;

        // The emitter is shared by all clients and a new client is created for every
        // MQTT connection, so the handlers must be removed in destroy() - otherwise every
        // reconnect leaves a listener (and the whole client) behind.
        this.onFirmwareUpdateHandler = async (): Promise<void> => await this.firmwareUpdate();
        this.onScriptDownloadHandler = async (): Promise<void> => await this.downloadAllScripts();

        // Handle firmware updates
        this.eventEmitter.on('onFirmwareUpdate', this.onFirmwareUpdateHandler);

        // Handle script download
        this.eventEmitter.on('onScriptDownload', this.onScriptDownloadHandler);
    }

    /**
     * Perform an HTTP request to the device. Without `postData` a GET request is sent, otherwise the
     * data is sent as JSON body of a POST request - which is required for RPC calls with a payload
     * too large for the URL (e.g. `Script.PutCode`).
     *
     * @param url path of the request, e.g. `/rpc/Script.List`
     * @param postData body of a POST request. If omitted, a GET request is performed.
     */
    async requestAsync(url: string, postData?: unknown): Promise<string> {
        const method = postData === undefined ? 'get' : 'post';
        let httpDebugDir = '';

        if (this.adapter.config.saveHttpResponses) {
            httpDebugDir = `httpDebug/${this.getDirectoryName()}`;
            await this.adapter.mkdirAsync(this.adapter.namespace, 'httpDebug');
            await this.adapter.mkdirAsync(this.adapter.namespace, httpDebugDir);
        }

        return new Promise((resolve, reject) => {
            if (!this.getHttpEndpoint()) {
                reject(
                    new Error(
                        `[requestAsync] Unable to perform HTTP request "${url}" - HTTP endpoint is unknown of ${this.getLogInfo()}`,
                    ),
                );
                return;
            }

            const httpDebugFilePath = `${httpDebugDir}/${url.replace(/[^a-zA-Z0-9-_.]/g, '_')}.json`;

            // Use the request target exactly as it goes over the wire. Axios (WHATWG URL) percent-encodes
            // characters like '"' in the query (e.g. owner="service:0" -> owner=%22service:0%22). The digest
            // "uri" must match the request target (RFC 7616), otherwise the device answers every request
            // with 401 (e.g. role based virtual components of "Powered by Shelly" devices)
            url = BaseClient.normalizeRequestTarget(url);

            let axiosRequestObj: AxiosRequestConfig = {
                method,
                responseType: 'text',
                transformResponse: (res: string) => {
                    return res; // Avoid automatic json parse
                },
                baseURL: `http://${this.getHttpEndpoint()}`,
                timeout: this.httpTimeout,
                url,
                data: postData,
            };

            if (this.getDeviceGen() === 1) {
                if (this.adapter.config.httpusername && this.adapter.config.httppassword) {
                    // Add basic auth if configured
                    this.adapter.log.silly(
                        `[requestAsync] HTTP request to gen 1 device with basic auth: "${axiosRequestObj.baseURL}${url}"`,
                    );

                    axiosRequestObj = {
                        ...axiosRequestObj,
                        auth: {
                            username: this.adapter.config.httpusername,
                            password: this.adapter.config.httppassword,
                        },
                    };
                } else {
                    this.adapter.log.silly(
                        `[requestAsync] HTTP request to gen 1 device: "${axiosRequestObj.baseURL}${url}"`,
                    );
                }

                axios(axiosRequestObj)
                    .then(response => {
                        this.adapter.log.silly(
                            `[requestAsync] HTTP response of gen 1 device: "${axiosRequestObj.baseURL}${url}" -> "${response.data}"`,
                        );

                        if (this.adapter.config.saveHttpResponses) {
                            this.adapter.log.silly(`[requestAsync] Saving HTTP debug file to ${httpDebugFilePath}`);
                            this.adapter
                                .writeFileAsync(this.adapter.namespace, httpDebugFilePath, response.data)
                                .catch((e: unknown) =>
                                    this.adapter.log.debug(
                                        `[requestAsync] Could not save HTTP debug file: ${String(e)}`,
                                    ),
                                );
                        }

                        resolve(response.data);
                    })
                    .catch(reject);
            } else if (this.getDeviceGen() >= 2) {
                this.adapter.log.silly(
                    `[requestAsync] HTTP request to Gen 2+ device (with digest auth): "${axiosRequestObj.baseURL}${url}"`,
                );

                const saveAndResolve = (data: string): void => {
                    if (this.adapter.config.saveHttpResponses) {
                        this.adapter.log.silly(`[requestAsync] Saving HTTP debug file to ${httpDebugFilePath}`);
                        let fileContent = data;
                        try {
                            fileContent = JSON.stringify(JSON.parse(data), null, 2);
                        } catch {
                            // keep raw response if it is not valid JSON
                        }
                        this.adapter
                            .writeFileAsync(this.adapter.namespace, httpDebugFilePath, fileContent)
                            .catch((e: unknown) =>
                                this.adapter.log.debug(`[requestAsync] Could not save HTTP debug file: ${String(e)}`),
                            );
                    }

                    resolve(data);
                };

                // Send the request; on a 401 digest challenge (re)compute the Authorization header and
                // retry. Firmware 2.x manages nonces per RFC 7616 and may answer an authenticated request
                // with "401 stale=true" once a nonce expires - in that case retry once with the fresh nonce
                // instead of treating it as a credential error.
                const attempt = (config: AxiosRequestConfig, staleRetriesLeft: number): void => {
                    axios(config)
                        .then(response => {
                            this.adapter.log.silly(
                                `[requestAsync] HTTP response of Gen 2+ device: "${axiosRequestObj.baseURL}${url}" -> "${response.data}"`,
                            );
                            saveAndResolve(response.data);
                        })
                        .catch(err => {
                            const wwwAuthenticate =
                                err?.response?.status === 401 && err.response?.headers?.['www-authenticate'];

                            if (!wwwAuthenticate) {
                                reject(err instanceof Error ? err : new Error(String(err)));
                                return;
                            }

                            const wasAuthenticated = !!(config.headers as Record<string, string> | undefined)
                                ?.Authorization;
                            const authDetails = this.parseDigestChallenge(wwwAuthenticate as string);
                            const isStale = String(authDetails.stale).toLowerCase() === 'true';

                            // Already authenticated and the device still rejects with a non-stale nonce
                            // -> genuine credential error. Also stop once the stale retries are exhausted.
                            if (wasAuthenticated && (!isStale || staleRetriesLeft <= 0)) {
                                reject(err instanceof Error ? err : new Error(String(err)));
                                return;
                            }

                            const authorization = this.buildDigestAuthHeader(authDetails, method, url);
                            attempt(
                                { ...axiosRequestObj, headers: { Authorization: authorization } },
                                wasAuthenticated ? staleRetriesLeft - 1 : staleRetriesLeft,
                            );
                        });
                };

                attempt(axiosRequestObj, 1);
            }
        });
    }

    /**
     * Parse a Gen2+ "WWW-Authenticate: Digest ..." challenge header into a key/value map.
     * The value is split on the FIRST "=" only so Base64 nonces (which end in "=" padding per
     * RFC 7616) are kept intact.
     *
     * @param header the raw www-authenticate header value
     */
    private parseDigestChallenge(header: string): Record<string, string> {
        header = header.replace(/^\s*Digest\s+/i, '');
        // Split on commas that are NOT inside quoted strings (e.g. qop="auth,auth-int")
        const parts: string[] = [];
        let buf = '';
        let inQuotes = false;
        for (let i = 0; i < header.length; i++) {
            const ch = header[i];
            if (ch === '"' && header[i - 1] !== '\\') {
                inQuotes = !inQuotes;
            }
            if (ch === ',' && !inQuotes) {
                parts.push(buf);
                buf = '';
                continue;
            }
            buf += ch;
        }
        if (buf) {
            parts.push(buf);
        }

        return parts.reduce((acc: Record<string, string>, pair: string) => {
            const eq = pair.indexOf('=');
            if (eq === -1) {
                return acc;
            }
            const key = pair.slice(0, eq).trim();
            const value = pair
                .slice(eq + 1)
                .trim()
                .replace(/^"|"$/g, '');
            acc[key] = value;
            return acc;
        }, {});
    }

    /**
     * Build a Gen2+ digest Authorization header for the given challenge.
     *
     * @param authDetails parsed challenge (realm/nonce/...)
     * @param method the HTTP method of the request
     * @param url the request URI
     */
    buildDigestAuthHeader(authDetails: Record<string, string>, method: string, url: string): string {
        const username = 'admin';
        const password = this.adapter.config.httppassword;

        if (authDetails.nonce !== this.lastNonce) {
            this.lastNonce = authDetails.nonce;
            this.nonceCount = 0;
        }
        this.nonceCount++;
        const nonceCount = this.nonceCount.toString(16).padStart(8, '0');
        const cnonce = crypto.randomBytes(24).toString('hex');

        const realm = authDetails.realm;
        const nonce = authDetails.nonce;

        const sha256 = (str: string): string => crypto.createHash('sha256').update(str).digest('hex');

        const HA1 = sha256(`${username}:${realm}:${password}`);
        const HA2 = sha256(`${method.toUpperCase()}:${url}`);
        const response = sha256(`${HA1}:${nonce}:${nonceCount}:${cnonce}:auth:${HA2}`);

        return `Digest username="${username}", realm="${realm}", nonce="${nonce}", uri="${url}", cnonce="${cnonce}", nc=${nonceCount}, qop=auth, response="${response}", algorithm=SHA-256`;
    }

    /**
     * Returns path and query of the given url as they are sent over the wire (percent-encoded like axios does it)
     *
     * @param url relative request url, e.g. /rpc/Number.GetStatus?owner="service:0"&role="energy_charge"
     */
    static normalizeRequestTarget(url: string): string {
        try {
            const parsed = new URL(url, 'http://localhost');
            return `${parsed.pathname}${parsed.search}`;
        } catch {
            return url;
        }
    }

    getNextMsgId(): number {
        return this.msgId++ & 0xffff;
    }

    /**
     * Returns the polltime for a device (in seconds)
     */
    getPollTime(): number {
        if (this.adapter.config.polltime === 0) {
            return 0;
        }

        const configPollTime = parseInt(this.adapter.config.polltime as string, 10) || 0;

        const deviceClass = this.getDeviceClass();
        let pollTime: number | undefined;

        if (deviceClass) {
            pollTime = datapoints.getPollTime(deviceClass) ?? configPollTime;
            if (configPollTime > pollTime) {
                pollTime = configPollTime;
            }
            return pollTime;
        }

        return configPollTime; // Default = instance config
    }

    /**
     * ID of the Shelly device
     * Example: shellyplug-s-12345
     *
     * @returns
     */
    getId(): string | undefined {
        return this.id;
    }

    /**
     * Whether this client is the current connection of its device. Only the current client may mark
     * the device offline when it is destroyed.
     */
    protected isCurrentClient(): boolean {
        return true;
    }

    /**
     * Serial id of the Shelly device
     * Example: shellyplug-s-12345
     */
    getSerialId(): string {
        throw new Error('You have to implement the method getSerialId!');
    }

    /**
     * @returns
     */
    getDeviceClass(): string {
        throw new Error('You have to implement the method getDeviceClass!');
    }

    /**
     * @returns
     */
    getDeviceType(): string | undefined {
        throw new Error('You have to implement the method getDeviceType!');
    }

    /** MQTT topic prefix for this device; implemented by the MQTT client subclass. */
    getMqttPrefix(): string {
        throw new Error('You have to implement the method getMqttPrefix!');
    }

    publishStateValue(cmd: string, value: unknown): void {
        throw new Error(`You have to implement the method publishStateValue! ${cmd} ${String(value)}`);
    }

    getDirectoryName(): string {
        // The id is cleared by destroy(), so it can be undefined while an async operation is still running
        return (this.getId() ?? 'unknown').replace(/[^a-zA-Z0-9-_.]/g, '_');
    }

    getDeviceMode(): string | undefined {
        return this.deviceMode;
    }

    async setDeviceMode(newDeviceMode: string): Promise<void> {
        if (newDeviceMode !== this.deviceMode) {
            if (this.deviceMode) {
                this.adapter.log.info(
                    `Device mode of ${this.getLogInfo()} changed from "${this.deviceMode}" to "${newDeviceMode}" - recreating states NOW!`,
                );
            }

            this.deviceMode = newDeviceMode;
            await this.adapter.setState(`${this.getDeviceId()}.Sys.deviceMode`, { val: newDeviceMode, ack: true });

            await this.deleteOldStates();
            await this.createObjects();
        }
    }

    async initDeviceModeFromState(): Promise<void> {
        if (!this.deviceMode) {
            const deviceModeState = await this.adapter.getStateAsync(`${this.getDeviceId()}.Sys.deviceMode`);
            if (deviceModeState && deviceModeState?.val) {
                this.deviceMode = deviceModeState.val as string;
                this.adapter.log.debug(
                    `Configured device mode of ${this.getLogInfo()} by state "${this.getDeviceId()}.Sys.deviceMode" (fallback): ${this.deviceMode}`,
                );
            }
        }
    }

    async initDynamicComponentsFromState(): Promise<void> {
        if (!datapoints.getDynamicComponents(this.getDeviceClass())) {
            return;
        }

        const componentsState = await this.adapter.getStateAsync(`${this.getDeviceId()}.Sys.dynamicComponents`);
        if (componentsState?.val) {
            try {
                this.dynamicComponents = JSON.parse(String(componentsState.val));
            } catch (err) {
                this.adapter.log.debug(`[initDynamicComponentsFromState] ${this.getLogInfo()}: ${err}`);
            }
        }
    }

    /**
     * Read the dynamic components of the device and recreate the states if the list has changed.
     * Calls are executed one after the other.
     */
    refreshDynamicComponents(): Promise<void> {
        this.dynamicComponentsRefresh = this.dynamicComponentsRefresh.then(() => this.updateDynamicComponents());
        return this.dynamicComponentsRefresh;
    }

    /**
     * Read the dynamic components and the configuration values of the device again
     *
     * @param readNow false if the values are going to be read anyway
     */
    async refreshConfiguration(readNow = true): Promise<void> {
        this.invalidateHttpStates();
        await this.refreshDynamicComponents();

        if (readNow && this.hasOnChangeStates()) {
            void this.httpIoBrokerState();
        }
    }

    /**
     * Whether a notification of the device indicates that its configuration has been changed
     *
     * @param payload message received on <mqttprefix>/events/rpc
     */
    isConfigChange(payload: string): boolean {
        try {
            const message = JSON.parse(payload);
            if (message?.method === 'NotifyStatus') {
                return message.params?.sys?.cfg_rev !== undefined;
            }
            if (message?.method === 'NotifyEvent') {
                const events = [
                    'config_changed',
                    'component_added',
                    'component_removed',
                    ...(datapoints.getDynamicComponents(this.getDeviceClass())?.refreshOnEvents ?? []),
                ];
                return !!message.params?.events?.some((e: { event: string }) => events.includes(e?.event));
            }
        } catch {
            // not a valid notification
        }

        return false;
    }

    /**
     * Read one page of the dynamic components of the device. HTTP is used here,
     * protocols which can reach the device otherwise override this method.
     *
     * @param offset index of the first component
     */
    protected async getDynamicComponentsPage(
        offset: number,
    ): Promise<{ components: { key: string }[]; total: number }> {
        const body = await this.requestWithRetry(`/rpc/Shelly.GetComponents?dynamic_only=true&offset=${offset}`);
        return JSON.parse(body);
    }

    private async updateDynamicComponents(): Promise<void> {
        const types = datapoints.getDynamicComponents(this.getDeviceClass())?.components.map(c => c.type);
        if (!types || !this.getDeviceId() || !this.getHttpEndpoint()) {
            return;
        }

        try {
            const keys: string[] = [];
            let offset = 0;
            let total = 0;

            do {
                const result = await this.getDynamicComponentsPage(offset);

                keys.push(...result.components.map(component => component.key));
                offset += result.components.length;
                total = result.components.length ? result.total : 0;
            } while (offset < total);

            const components = keys.filter(key => types.includes(key.split(':')[0])).sort();

            // The connection may have been closed while waiting for the device
            if (!this.getDeviceId() || JSON.stringify(components) === JSON.stringify(this.dynamicComponents)) {
                return;
            }

            this.adapter.log.info(
                `[updateDynamicComponents] Components of ${this.getLogInfo()} changed to "${components.join(', ')}" - recreating states`,
            );
            for (const key of components.filter(c => !this.dynamicComponents.includes(c))) {
                this.adapter.log.debug(`[updateDynamicComponents] ${this.getLogInfo()}: adding component "${key}"`);
            }
            for (const key of this.dynamicComponents.filter(c => !components.includes(c))) {
                this.adapter.log.debug(`[updateDynamicComponents] ${this.getLogInfo()}: removing component "${key}"`);
            }

            this.dynamicComponents = components;
            // States of a re-added component must be written again
            this.stateValueCache = {};

            await this.deleteOldStates();
            await this.createObjects();
            await this.adapter.setState(`${this.getDeviceId()}.Sys.dynamicComponents`, {
                val: JSON.stringify(components),
                ack: true,
            });
        } catch (err) {
            // Keep the known components - a failed request must not delete any states
            // Devices which do not support dynamic components are not an error
            this.adapter.log.debug(
                `[updateDynamicComponents] Unable to read components of ${this.getLogInfo()}: ${err}`,
            );
        }
    }

    async initDeviceFirmwareVersionFromState(): Promise<void> {
        if (!this.deviceFirmwareVersion) {
            const versionState = await this.adapter.getStateAsync(`${this.getDeviceId()}.versionShort`);
            if (versionState?.val) {
                this.deviceFirmwareVersion = versionState.val as string;
                this.adapter.log.debug(
                    `Configured firmware version of ${this.getLogInfo()} by state "${this.getDeviceId()}.versionShort" (fallback): ${this.deviceFirmwareVersion}`,
                );
            }
        }
    }

    /**
     * Parse a semver string from a Shelly firmware version string.
     * Input example: "20250924-062655/1.7.1-gd336f31" or "1.7.1-gd336f31"
     * Returns the semver string (e.g. "1.7.1") or undefined if not parseable.
     *
     * @param rawVersion - raw firmware version string
     */
    static parseFirmwareSemver(rawVersion: string): string | undefined {
        // Extract the part after the last '/' if present
        const afterSlash = rawVersion.includes('/') ? (rawVersion.split('/').pop() ?? rawVersion) : rawVersion;
        const match = /^(\d+\.\d+\.\d+)/.exec(afterSlash);
        return match ? match[1] : undefined;
    }

    /**
     * Compare two semver strings. Returns true if a >= b.
     *
     * @param a - semver string
     * @param b - semver string
     */
    static isSemverAtLeast(a: string, b: string): boolean {
        const parse = (v: string): number[] => v.split('.').map(Number);
        const [aMaj, aMin, aPat] = parse(a);
        const [bMaj, bMin, bPat] = parse(b);
        if (aMaj !== bMaj) {
            return aMaj > bMaj;
        }
        if (aMin !== bMin) {
            return aMin > bMin;
        }
        return aPat >= bPat;
    }

    getDeviceFirmwareVersion(): string | undefined {
        return this.deviceFirmwareVersion;
    }

    async setDeviceFirmwareVersion(rawVersionString: string): Promise<void> {
        const parsed = BaseClient.parseFirmwareSemver(rawVersionString);
        this.adapter.log.debug(
            `[setDeviceFirmwareVersion] ${this.getLogInfo()} raw: "${rawVersionString}", parsed: ${parsed ?? '<unknown>'}`,
        );

        if (!parsed) {
            // Cannot determine version — treat as too old, no PLUGS_UI
            return;
        }

        if (parsed !== this.deviceFirmwareVersion) {
            const wasAboveThreshold =
                this.deviceFirmwareVersion !== undefined &&
                BaseClient.isSemverAtLeast(this.deviceFirmwareVersion, '2.0.0');
            const isAboveThreshold = BaseClient.isSemverAtLeast(parsed, '2.0.0');

            this.deviceFirmwareVersion = parsed;

            // Re-create objects only if the PLUGS_UI eligibility changed
            if (wasAboveThreshold !== isAboveThreshold) {
                this.adapter.log.info(
                    `[setDeviceFirmwareVersion] ${this.getLogInfo()} firmware version changed to ${parsed} - recreating states`,
                );
                await this.deleteOldStates();
                await this.createObjects();
            }
        }
    }

    /**
     * IP of Shelly device
     * Example 192.168.1.2
     *
     * @returns
     */
    getIP(): string | undefined {
        return this.ip;
    }

    getHttpEndpoint(): string | undefined {
        return this.httpEndpoint;
    }

    async setHttpEndpoint(endpoint: string, source: string): Promise<void> {
        const changed = endpoint !== this.httpEndpoint;
        this.httpEndpoint = endpoint;

        if (changed) {
            this.adapter.log.debug(
                `[setHttpEndpoint] HTTP endpoint for ${this.getDeviceId()}: ${endpoint} (source: ${source})`,
            );
        }

        const deviceId = this.getDeviceId();
        if (deviceId) {
            const hostNameObj = await this.adapter.getObjectAsync(`${deviceId}.hostname`);
            if (hostNameObj) {
                await this.adapter.setState(`${deviceId}.hostname`, { val: endpoint, ack: true, c: source });
            }

            const relayed = this.ip && endpoint !== `${this.ip}:80` ? RELAYED_RANGE_EXTENDER : RELAYED_NONE;
            const relayedObj = await this.adapter.getObjectAsync(`${deviceId}.relayed`);
            if (relayedObj) {
                await this.adapter.setState(`${deviceId}.relayed`, { val: relayed, ack: true, c: source });
            }
        }
    }

    async setIP(ip: string | undefined, source: string, skipDefaultEndpoint = false): Promise<void> {
        if (!ip) {
            return;
        }

        this.ip = ip;
        this.adapter.log.debug(`[setIP] New IP for device ${this.getDeviceId()}: ${ip} (source: ${source})`);

        if (!skipDefaultEndpoint) {
            await this.setHttpEndpoint(`${ip}:80`, source);
        }

        const deviceId = this.getDeviceId();
        if (deviceId) {
            const ipObj = await this.adapter.getObjectAsync(`${deviceId}.ip`);
            if (ipObj) {
                await this.adapter.setState(`${deviceId}.ip`, { val: ip, ack: true, c: source });
            }
        }
    }

    async initIPFromState(): Promise<void> {
        if (!this.ip) {
            const hostnameState = await this.adapter.getStateAsync(`${this.getDeviceId()}.hostname`);
            if (hostnameState?.val) {
                const { hostname, port } = parseHostnameWithPort(String(hostnameState.val));
                this.ip = hostname;
                this.httpEndpoint = `${hostname}:${port}`;
                this.adapter.log.debug(
                    `Configured IP of ${this.getLogInfo()} by state "${this.getDeviceId()}.hostname" (fallback): ${this.ip}`,
                );
            }
        }
    }

    /**
     * Returns a string for logging with the IP address, name of device and type
     *
     * @returns
     */
    getLogInfo(): string {
        const ip = this.getIP() ?? '';
        const endpoint = this.httpEndpoint;
        const via = endpoint && endpoint !== `${ip}:80` ? ` via ${endpoint}` : '';
        return `${ip}${via} (${this.getDeviceClass()} / ${this.getId()} / ${this.getDeviceId()})`.trim();
    }

    /**
     * Change Device ID from #2 to #1 (firmware version >= 1.8)
     * Example SHRGBW2#1234#2 will change to SHRGBW2#1234#1
     *
     * @param deviceId
     */
    getOldDeviceInfo(deviceId: string | undefined): string | undefined {
        if (deviceId && deviceId.substr(-2) === '#2') {
            return `${deviceId.substr(0, deviceId.length - 2)}#1`;
        }
        return deviceId;
    }

    /**
     * Get the Shelly Device type with the serial number of the device back.
     * Device type could be for example SHRGBW2. The serial number of the
     * device like 1234 will be added
     * Example: SHRGBW2#1234#1
     */
    getDeviceId(): string | undefined {
        return this.deviceId ? this.getOldDeviceInfo(this.deviceId) : undefined;
    }

    /**
     * Shelly device configuration exists
     * If missing: Add the configuration in the ./lib/devices directory (see docs)
     */
    deviceExists(): boolean {
        return !!datapoints.getDeviceTypeByClass(this.getDeviceClass());
    }

    /**
     * Checks if Shelly supports rpc api
     * you have to add a configuration in the ./lib/devices directory
     */
    getDeviceGen(): number {
        if (this.deviceGen === undefined) {
            const deviceClass = this.getDeviceClass();
            this.deviceGen = datapoints.getDeviceGen(deviceClass);
        }

        return this.deviceGen ?? 1;
    }

    /**
     * Returns the url to Shelly knowledge base
     */
    getKnowledgeBaseUrl(): string | undefined {
        return datapoints.getKnowledgeBaseUrlByClass(this.getDeviceClass());
    }

    isOnline(): boolean {
        return this.adapter.isOnline(this.getDeviceId());
    }

    getAllTypePublishStates(): DeviceState[] {
        const states = [];
        for (const i in this.device) {
            const state = this.device[i];

            if (this.type === 'mqtt') {
                if (state?.mqtt?.mqtt_publish) {
                    states.push(state);
                }
            } else if (this.type === 'coap') {
                if (state?.coap?.coap_publish) {
                    states.push(state);
                }
            }
        }

        return states;
    }

    /**
     * Missing data will be pulled by HTTP
     */
    async httpIoBrokerState(): Promise<void> {
        // Never run two poll loops - a call during a running cycle repeats it afterwards
        if (this.httpPollRunning) {
            this.httpPollRequested = true;
            return;
        }
        this.httpPollRunning = true;

        try {
            do {
                this.httpPollRequested = false;
                if (this.httpIoBrokerStateTimeout) {
                    clearTimeout(this.httpIoBrokerStateTimeout);
                }
                await this.pollHttpStates();
            } while (this.httpPollRequested && this.getDeviceId());
        } finally {
            this.httpPollRunning = false;
        }
    }

    /** Whether the device has states which are only read after a configuration change */
    hasOnChangeStates(): boolean {
        return Object.values(this.device).some(state => state[this.type]?.http_publish_on_change);
    }

    /**
     * Read `http_publish_on_change` states again with the next poll cycle
     *
     * @param url only the states of this url, all if omitted
     */
    invalidateHttpStates(url?: string): void {
        this.invalidateConfig();

        if (url) {
            this.httpReadUrls.delete(url);
        } else {
            this.httpReadUrls.clear();
        }
    }

    /** Read the configuration (Gen 2+) again with the next poll cycle, even if sys.cfg_rev did not change */
    private invalidateConfig(): void {
        // A request which is in flight right now may return outdated data
        this.httpReadGeneration++;
        this.lastCfgRev = undefined;
    }

    private async pollHttpStates(): Promise<void> {
        if (!this.isOnline() || !this.getHttpEndpoint()) {
            this.adapter.log.silly(
                `[httpIoBrokerState] Device ${this.getLogInfo()} is offline (or HTTP endpoint is unknown) - waiting`,
            );

            this.httpIoBrokerStateTimeout = setTimeout(
                async () => await this.httpIoBrokerState(),
                (this.adapter.config.polltime as number) * 1000,
            );
            return;
        }

        this.adapter.log.silly(`[httpIoBrokerState] Running for ${this.getLogInfo()}: ${JSON.stringify(this.http)}`);

        let pollTime = this.getPollTime();
        const http = this.http;

        // Responses of this poll cycle - a combined request (e.g. Shelly.GetConfig) is sent only once
        const cycle = new Map<string, Promise<string>>();
        // The responses may be outdated if the configuration is invalidated while the cycle is running
        const generation = this.httpReadGeneration;

        // The configuration of a Gen 2+ device only changes if sys.cfg_rev changes. As long
        // as the revision is the same as in the last complete poll, the *.GetConfig and
        // Shelly.GetDeviceInfo requests are skipped - they made up most of the HTTP requests.
        let cfgRev: number | undefined;
        let skipConfig = false;
        if (this.getDeviceGen() >= 2 && Object.prototype.hasOwnProperty.call(http, '/rpc/Shelly.GetStatus')) {
            try {
                const status = JSON.parse(await this.cachedRequest('/rpc/Shelly.GetStatus', cycle));
                cfgRev = typeof status?.sys?.cfg_rev === 'number' ? status.sys.cfg_rev : undefined;
                skipConfig = cfgRev !== undefined && cfgRev === this.lastCfgRev;
            } catch {
                // handled below, when the states of Shelly.GetStatus are updated
            }
        }
        let configComplete = true;

        // Status first: a value which the device also pushes (e.g. a relay) may change while the other
        // requests are running - the combined response from the start of the cycle would set it back
        const isStatusUrl = (url: string): boolean => /\.GetStatus(\?|$)/.test(url);
        const httpUrls = Object.keys(http).sort((a, b) => Number(isStatusUrl(b)) - Number(isStatusUrl(a)));

        for (const httpUrl of httpUrls) {
            // Replaced by destroy() or createObjects() during a request - the repeated cycle uses the new list
            if (this.http !== http) {
                this.httpPollRequested = true;
                return;
            }
            const dps = http[httpUrl];
            const isConfigUrl = BaseClient.isConfigUrl(httpUrl);
            const onChangeOnly = dps.every(id => this.device[id]?.[this.type]?.http_publish_on_change);
            // `http_publish_on_change` states have their own bookkeeping, cfg_rev is for all other configurations
            if (onChangeOnly ? this.httpReadUrls.has(httpUrl) : skipConfig && isConfigUrl) {
                continue;
            }

            try {
                this.adapter.log.debug(
                    `[httpIoBrokerState] ${this.getDeviceId()} - requesting ${this.getHttpEndpoint()} ${httpUrl}`,
                );
                const body = await this.bundledRequest(httpUrl, cycle);
                if (onChangeOnly && generation === this.httpReadGeneration) {
                    this.httpReadUrls.add(httpUrl);
                }
                for (const id of dps) {
                    const dp = this.device[id];
                    if (dp?.state) {
                        const fullStateId = `${this.getDeviceId()}.${dp.state}`;
                        let value: any = body;
                        try {
                            this.adapter.log.silly(
                                `[httpIoBrokerState] Updating state ${fullStateId} for ${this.getLogInfo()}: ${body}`,
                            );

                            const block = dp[this.type];
                            if (block?.http_publish_funct) {
                                value = isAsync(block.http_publish_funct)
                                    ? await block.http_publish_funct(value, this)
                                    : block.http_publish_funct(value, this);
                            }

                            if (dp.common.type === 'boolean' && value === 'false') {
                                value = false;
                            }
                            if (dp.common.type === 'boolean' && value === 'true') {
                                value = true;
                            }
                            if (dp.common.type === 'number' && value !== undefined && value !== null) {
                                value = Number(value);
                            }

                            if (Object.prototype.hasOwnProperty.call(this.device, dp.state)) {
                                if (
                                    value !== undefined &&
                                    (!Object.prototype.hasOwnProperty.call(this.stateValueCache, fullStateId) ||
                                        this.stateValueCache[fullStateId] !== value ||
                                        this.adapter.config.updateUnchangedObjects)
                                ) {
                                    this.adapter.log.debug(
                                        `[httpIoBrokerState] State change ${this.getLogInfo()}: state: ${fullStateId}, value: ${JSON.stringify(value)}`,
                                    );
                                    this.stateValueCache[fullStateId] = value;
                                    this.objectHelper.setOrUpdateObject(
                                        fullStateId,
                                        {
                                            type: 'state',
                                            common: dp.common,
                                        },
                                        ['name'],
                                        value,
                                    );
                                }
                            }
                        } catch (err) {
                            if (err.name?.startsWith('TypeError')) {
                                this.adapter.log.debug(
                                    `[httpIoBrokerState] Could not find property for state ${fullStateId} for ${this.getLogInfo()} "${httpUrl}": ${err}`,
                                );
                            } else {
                                // try the configuration again in the next cycle
                                if (isConfigUrl) {
                                    configComplete = false;
                                }
                                this.adapter.log.error(
                                    `[httpIoBrokerState] Error for state ${fullStateId} for ${this.getLogInfo()} "${httpUrl}": ${err} - value: "${value}"`,
                                );
                            }
                        }
                    }
                }

                this.objectHelper.processObjectQueue(() => {});
            } catch (err) {
                // A component which is not supported answers 404 forever - that does not make the
                // configuration incomplete, any other error does (read it again next time)
                if (isConfigUrl && err?.response?.status != 404) {
                    configComplete = false;
                }
                // Increase polltime on http error
                if (pollTime > 0 && pollTime < 60) {
                    pollTime = 60;
                }
                if (err?.response?.status == 401) {
                    this.adapter.log.error(
                        `[httpIoBrokerState] HTTP request error for ${this.getLogInfo()} "${httpUrl}": Wrong http username or http password! Please enter user credentials for restricted login.`,
                    );
                } else if (err?.response?.status == 404) {
                    this.adapter.log.debug(
                        `[httpIoBrokerState] HTTP request error for ${this.getLogInfo()} "${httpUrl}": 404 Not Found - this can happen if the current device configuration doesn't support this feature.`,
                    );
                } else {
                    this.adapter.log.debug(
                        `[httpIoBrokerState] HTTP request error for ${this.getLogInfo()} "${httpUrl}": ${err}`,
                    );
                }
            }
        }

        if (!skipConfig && configComplete && generation === this.httpReadGeneration) {
            this.lastCfgRev = cfgRev;
        }

        if (this.http && Object.keys(this.http).length > 0 && pollTime > 0) {
            this.httpIoBrokerStateTimeout = setTimeout(async () => await this.httpIoBrokerState(), pollTime * 1000);
        }
    }

    /**
     * Requests which only return the configuration (or static device information) of a device.
     *
     * @param url path of the request, e.g. `/rpc/Switch.GetConfig?id=0`
     */
    static isConfigUrl(url: string): boolean {
        return /^\/rpc\/[A-Za-z0-9_]+\.GetConfig(\?|$)/.test(url) || url === '/rpc/Shelly.GetDeviceInfo';
    }

    /**
     * Perform a request only once per poll cycle, all users of the same url share the response.
     *
     * @param url path of the request
     * @param cycle responses of the current poll cycle
     */
    private cachedRequest(url: string, cycle: Map<string, Promise<string>>): Promise<string> {
        let request = cycle.get(url);
        if (!request) {
            request = this.requestAsync(url);
            cycle.set(url, request);
        }
        return request;
    }

    /**
     * Get the response for a poll url. Single component requests of Gen 2+ devices are answered
     * from one combined request per cycle: `/rpc/Switch.GetConfig?id=0` from `Shelly.GetConfig`
     * (key `switch:0`), `/rpc/WiFi.GetStatus` from `Shelly.GetStatus` (key `wifi`). If the
     * combined response does not contain the component, the original request is sent - so the
     * result is always the same as before.
     *
     * @param url path of the request
     * @param cycle responses of the current poll cycle
     */
    private async bundledRequest(url: string, cycle: Map<string, Promise<string>>): Promise<string> {
        try {
            if (this.getDeviceGen() >= 2) {
                const match = /^\/rpc\/(?!Shelly\.)([A-Za-z0-9_]+)\.(GetConfig|GetStatus)(?:\?id=(\d+))?$/.exec(url);
                if (match) {
                    const all = JSON.parse(await this.cachedRequest(`/rpc/Shelly.${match[2]}`, cycle));
                    const key = `${match[1].toLowerCase()}${match[3] !== undefined ? `:${match[3]}` : ''}`;
                    if (all && typeof all === 'object' && all[key] !== undefined && all[key] !== null) {
                        return JSON.stringify(all[key]);
                    }
                }
            }
        } catch {
            // combined request failed - fall back to the original request
        }

        return this.cachedRequest(url, cycle);
    }

    /**
     * Create objects in shelly.X. for a new Shelly device
     * The Shelly device must exist in the ./lib/devices/gen<X>/ directory
     */
    async createObjects(): Promise<boolean> {
        return new Promise((resolve, reject) => {
            try {
                this.adapter.log.debug(
                    `[createObjects] Starting object creation of ${this.getLogInfo()} for mode: ${this.getDeviceMode() ?? '<not set>'}`,
                );

                const deviceStatesHttp: Record<string, string[]> = {};
                const deviceStates = datapoints.getDeviceByClass(
                    this.getDeviceClass(),
                    this.type,
                    this.getDeviceMode(),
                    this.getDeviceFirmwareVersion(),
                    this.dynamicComponents,
                );

                if (deviceStates) {
                    for (const stateId in deviceStates) {
                        const state = deviceStates[stateId];
                        state.state = stateId;

                        let hasTypeCmd = false;
                        let hasTypePublishCmd = false;

                        if (this.type === 'coap') {
                            hasTypeCmd = !!state?.coap?.coap_cmd;
                            hasTypePublishCmd = !!state?.coap?.coap_publish;
                        }

                        if (this.type === 'mqtt') {
                            hasTypeCmd = !!state.mqtt?.mqtt_cmd;
                            hasTypePublishCmd = !!state?.mqtt?.mqtt_publish;
                        }

                        const deviceId = this.getDeviceId();
                        if (!deviceId) {
                            this.adapter.log.warn('No ID');
                            continue;
                        }
                        const iconName = datapoints.getDeviceIcon(this.getDeviceClass());
                        this.objectHelper.setOrUpdateObject(
                            deviceId,
                            {
                                type: 'device',
                                common: {
                                    name: `Device ${deviceId}`,
                                    desc: `Gen ${this.getDeviceGen()}`,
                                    icon: `icons/${iconName}.png`,
                                    statusStates: {
                                        onlineId: `${this.adapter.namespace}.${deviceId}.online`,
                                    },
                                },
                                native: {},
                            },
                            ['name'],
                        );

                        // Every level above the state needs an object: the first one is a channel (Cover0), the ones in between are folders (Cover0.FavoritePos1)
                        const path = stateId.split('.');
                        for (let level = 1; level < path.length; level++) {
                            const channel = path.slice(0, level).join('.');

                            this.objectHelper.setOrUpdateObject(
                                `${deviceId}.${channel}`,
                                {
                                    type: level === 1 ? 'channel' : 'folder',
                                    common: {
                                        name: `${level === 1 ? 'Channel' : 'Folder'} ${channel}`,
                                    },
                                },
                                ['name'],
                            );
                        }

                        // Second level channel, e.g. VIRTUAL.boolean200
                        const subChannel = stateId.split('.').slice(0, 2).join('.');
                        if (stateId.split('.').length > 2) {
                            this.objectHelper.setOrUpdateObject(
                                `${deviceId}.${subChannel}`,
                                {
                                    type: 'channel',
                                    common: {
                                        name: `Channel ${subChannel.split('.')[1]}`,
                                    },
                                },
                                ['name'],
                            );
                        }

                        const fullStateId = `${deviceId}.${stateId}`;
                        let controlFunction;

                        // HTTP
                        const httpBlock = state[this.type];
                        if (httpBlock?.http_cmd && !hasTypeCmd) {
                            this.adapter.log.silly(
                                `[http controlFunction] Found ${this.type}.http_cmd of state ${fullStateId} for ${this.getLogInfo()}`,
                            );
                            controlFunction = async (value: ioBroker.StateValue) => {
                                if (this.isOnline()) {
                                    let publishValue: any = value;

                                    this.adapter.log.silly(
                                        `[http controlFunction] Entered ${this.type}.http_cmd of state ${fullStateId} for ${this.getLogInfo()} with value: ${value}`,
                                    );

                                    // Modify value with http_cmd_funct (if exists)
                                    if (httpBlock?.http_cmd_funct) {
                                        try {
                                            publishValue = isAsync(httpBlock.http_cmd_funct)
                                                ? await httpBlock.http_cmd_funct(value, this)
                                                : httpBlock.http_cmd_funct(value, this);
                                            this.adapter.log.debug(
                                                `[http controlFunction] Executing state.${this.type}.http_cmd_funct of state ${fullStateId} for ${this.getLogInfo()} with value: ${value} -> ${JSON.stringify(publishValue)}`,
                                            );
                                        } catch (err) {
                                            this.adapter.log.error(
                                                `[http controlFunction] Error in function state.${this.type}.http_cmd_funct of state ${fullStateId} for ${this.getLogInfo()}: ${err}`,
                                            );
                                        }
                                    }

                                    let body;
                                    try {
                                        if (this.getDeviceGen() === 1) {
                                            // Append value parameters
                                            const url = new URL(
                                                `http://${this.getHttpEndpoint()}${httpBlock?.http_cmd}`,
                                            );
                                            if (typeof publishValue === 'object') {
                                                Object.keys(publishValue).forEach(key =>
                                                    url.searchParams.append(key, publishValue[key]),
                                                );
                                            }

                                            this.adapter.log.debug(
                                                `[http controlFunction] Executing gen 1 state.${this.type}.http_cmd of state ${fullStateId} for ${this.getLogInfo()} from url: ${url.href}`,
                                            );
                                            body = await this.requestAsync(url.pathname + url.search);

                                            if (body === 'Bad default state and button type combination!') {
                                                this.adapter.log.error(
                                                    `[http controlFunction] Error in function state.${this.type}.http_cmd of state ${fullStateId} for ${this.getLogInfo()}: ${body}`,
                                                );
                                            }
                                        } else if (this.getDeviceGen() >= 2) {
                                            // Not supported
                                            this.adapter.log.error(
                                                `[http controlFunction] Error in function state.${this.type}.http_cmd of state ${fullStateId} for ${this.getLogInfo()}: Not supported for Gen 2+ devices (${this.getDeviceGen()})`,
                                            );
                                        }
                                    } catch (err) {
                                        if (err?.response?.status == 401) {
                                            this.adapter.log.error(
                                                `[http controlFunction] Error in function state.${this.type}.http_cmd of state ${fullStateId} for ${this.getLogInfo()}: Wrong http username or http password! Please enter user credentials for restricted login.`,
                                            );
                                        } else {
                                            this.adapter.log.error(
                                                `[http controlFunction] Error in function state.${this.type}.http_cmd of state ${fullStateId} for ${this.getLogInfo()}: ${err}`,
                                            );
                                        }
                                    }

                                    if (value == this.stateValueCache?.[fullStateId]) {
                                        this.adapter.log.debug(
                                            `[http controlFunction] Ack state.${this.type}.http_cmd of state ${fullStateId} for ${this.getLogInfo()} in adapter: Value not changed`,
                                        );
                                        await this.adapter.setState(fullStateId, {
                                            val: value,
                                            ack: true,
                                            c: `UNCHANGED_AUTO_ACK`,
                                        });
                                    } else {
                                        // Remove from cache, since value changed
                                        delete this.stateValueCache[fullStateId];
                                        // read the configuration again in the next cycle, even if
                                        // sys.cfg_rev did not change (e.g. the device rejected the change)
                                        this.invalidateConfig();
                                    }
                                } else {
                                    this.adapter.log.warn(
                                        `[http controlFunction] Unable to perform request for state ${fullStateId} - device ${this.getLogInfo()} is offline`,
                                    );
                                }
                            };
                        }

                        // MQTT
                        if (this.type === 'mqtt' && httpBlock && hasTypeCmd) {
                            this.adapter.log.silly(
                                `[mqtt controlFunction] Found ${this.type}.mqtt_cmd of state ${fullStateId} for ${this.getLogInfo()}`,
                            );
                            controlFunction = async (value: ioBroker.StateValue) => {
                                if (this.isOnline()) {
                                    let publishValue: any = value;

                                    this.adapter.log.silly(
                                        `[mqtt controlFunction] Entered ${this.type}.mqtt_cmd of state ${fullStateId} for ${this.getLogInfo()} with value: ${value}`,
                                    );

                                    // Modify value with mqtt_cmd_funct (if exists)
                                    if (httpBlock?.mqtt_cmd_funct) {
                                        try {
                                            publishValue = isAsync(httpBlock.mqtt_cmd_funct)
                                                ? await httpBlock.mqtt_cmd_funct(value, this)
                                                : httpBlock.mqtt_cmd_funct(value, this);
                                            this.adapter.log.debug(
                                                `[mqtt controlFunction] Executing state.${this.type}.mqtt_cmd_funct of state ${fullStateId} for ${this.getLogInfo()} with value: ${value} -> ${publishValue}`,
                                            );
                                        } catch (err) {
                                            this.adapter.log.error(
                                                `[mqtt controlFunction] Error in function state.${this.type}.mqtt_cmd_funct of state ${fullStateId} for ${this.getLogInfo()}: ${err}`,
                                            );
                                        }
                                    }

                                    if (this.publishStateValue !== undefined) {
                                        this.publishStateValue(httpBlock?.mqtt_cmd ?? '', publishValue);
                                    }

                                    // Read the value back, even without a notification of the device
                                    if (httpBlock?.http_publish_on_change) {
                                        this.invalidateHttpStates(httpBlock.http_publish);
                                    }

                                    if (value == this.stateValueCache?.[fullStateId]) {
                                        this.adapter.log.debug(
                                            `[mqtt controlFunction] Ack state.${this.type}.mqtt_cmd of state ${fullStateId} for ${this.getLogInfo()} in adapter: Value not changed`,
                                        );
                                        await this.adapter.setState(fullStateId, {
                                            val: value,
                                            ack: true,
                                            c: `UNCHANGED_AUTO_ACK`,
                                        });
                                    } else {
                                        // Remove from cache, since value changed
                                        delete this.stateValueCache[fullStateId];
                                        // read the configuration again in the next cycle, even if
                                        // sys.cfg_rev did not change (e.g. the device rejected the change)
                                        this.invalidateConfig();
                                    }
                                } else {
                                    this.adapter.log.warn(
                                        `[mqtt controlFunction] Unable to perform request for state ${fullStateId} - device ${this.getLogInfo()} is offline`,
                                    );
                                }
                            };
                        }

                        // Action of the adapter itself, nothing is sent by this state directly
                        const localCmd = this.type === 'mqtt' ? httpBlock?.local_cmd : undefined;
                        if (localCmd) {
                            controlFunction = async () => {
                                if (this.isOnline()) {
                                    await localCmd(this);
                                } else {
                                    this.adapter.log.warn(
                                        `[local controlFunction] Unable to execute ${fullStateId} - device ${this.getLogInfo()} is offline`,
                                    );
                                }
                            };
                        }

                        // Fill this.http object for httpIoBrokerState()
                        // For MQTT a state may define both mqtt_publish (live push) and http_publish
                        // (periodic/connect reseed) - this is used for devices whose MQTT push value
                        // is unreliable (e.g. shelly1lg3, see issue #1318). For CoAP the historic
                        // either/or behaviour is kept.
                        if (httpBlock?.http_publish && (this.type === 'mqtt' || !hasTypePublishCmd)) {
                            const key = httpBlock.http_publish;
                            if (!deviceStatesHttp[key]) {
                                deviceStatesHttp[key] = [stateId];
                            } else {
                                deviceStatesHttp[key].push(stateId);
                            }
                        }

                        // Init value or funct
                        let value: ioBroker.StateValue | undefined;

                        if (httpBlock?.init_value) {
                            value = httpBlock.init_value;
                        } else if (httpBlock?.init_funct) {
                            value = httpBlock.init_funct(this);
                        }

                        this.objectHelper.setOrUpdateObject(
                            fullStateId,
                            {
                                type: 'state',
                                common: state.common,
                            },
                            ['name'],
                            value,
                            controlFunction,
                            false,
                        );
                    }
                }

                this.objectHelper.processObjectQueue(() => {
                    this.http = deviceStatesHttp;
                    this.device = deviceStates ?? {};
                    this.invalidateHttpStates();

                    this.adapter.log.debug(`[createObjects] Finished object creation of ${this.getLogInfo()}`);
                    resolve(true);
                });
            } catch (err) {
                reject(err instanceof Error ? err : new Error(String(err)));
            }
        });
    }

    /**
     * delete old states in objects unter shelly.X.
     * For example if the configuration for the device change
     */
    async deleteOldStates(): Promise<void> {
        const deviceId = this.getDeviceId();
        const objList = await this.adapter.getAdapterObjectsAsync();
        const dps = datapoints.getDeviceByClass(
            this.getDeviceClass(),
            this.type,
            this.getDeviceMode(),
            this.getDeviceFirmwareVersion(),
            this.dynamicComponents,
        );

        if (dps) {
            for (const o in objList) {
                const tmpObj = objList[o];

                if (tmpObj && tmpObj._id && tmpObj.type) {
                    // remove namespace
                    const stateId = tmpObj._id.replace(`${this.adapter.namespace}.${deviceId}.`, '');

                    // Just delete states of this device!
                    if (tmpObj.type === 'state' && tmpObj._id.startsWith(`${this.adapter.namespace}.${deviceId}`)) {
                        if (!dps[stateId] && !stateId.startsWith('apClients.')) {
                            try {
                                if (this.objectHelper.getObject(tmpObj._id)) {
                                    this.objectHelper.deleteObject(tmpObj._id);
                                } else {
                                    await this.adapter.delForeignObjectAsync(tmpObj._id);
                                }

                                delete objList[tmpObj._id];
                                delete this.device[stateId];

                                this.adapter.log.debug(`Deleted unused state "${tmpObj._id}"`);
                            } catch (err) {
                                this.adapter.log.error(`Could not delete unused state "${tmpObj._id}": ${err}`);
                            }
                        }
                    }
                }
            }
        }

        // Delete empty channels
        // Sorted list of state IDs to find states of a channel via binary search
        const sortedStateIds: string[] = [];
        for (const j in objList) {
            const tmpIDj = objList[j];
            if (tmpIDj?.type === 'state' && tmpIDj._id) {
                sortedStateIds.push(tmpIDj._id);
            }
        }
        sortedStateIds.sort();

        const hasStateWithPrefix = (prefix: string): boolean => {
            // find first ID >= prefix
            let lo = 0;
            let hi = sortedStateIds.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (sortedStateIds[mid] < prefix) {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            return lo < sortedStateIds.length && sortedStateIds[lo].startsWith(prefix);
        };

        for (const o in objList) {
            const tmpObj = objList[o];

            if (tmpObj && tmpObj.type && tmpObj._id && tmpObj.type === 'channel') {
                // Search for states in current channel
                if (!hasStateWithPrefix(tmpObj._id)) {
                    try {
                        if (this.objectHelper.getObject(tmpObj._id)) {
                            this.objectHelper.deleteObject(tmpObj._id);
                        } else {
                            await this.adapter.delForeignObjectAsync(tmpObj._id, { recursive: true });
                        }

                        delete objList[tmpObj._id];

                        this.adapter.log.debug(`Deleted unused channel "${tmpObj._id}"`);
                    } catch (err) {
                        this.adapter.log.error(`Could not delete unused channel "${tmpObj._id}": ${err}`);
                    }
                }
            }
        }
    }

    async firmwareUpdate(): Promise<void> {
        if (this.getDeviceId() === undefined) {
            return;
        }

        if (!this.isOnline() || !this.getIP()) {
            this.adapter.log.debug(`[firmwareUpdate] Device is offline (or IP is unknown) ${this.getLogInfo()}`);
            return;
        }

        try {
            const firmwareUpdateState = await this.adapter.getStateAsync(`${this.getDeviceId()}.firmware`);
            this.adapter.log.silly(
                `[firmwareUpdate] received state ${JSON.stringify(firmwareUpdateState)} for ${this.getLogInfo()}`,
            );

            // Check if device has firmware update
            if (firmwareUpdateState && firmwareUpdateState.val) {
                this.adapter.log.debug(
                    `[firmwareUpdate] Update available for ${this.getLogInfo()} - performing update process`,
                );

                if (this.getDeviceGen() === 1) {
                    const body = await this.requestAsync('/ota?update=true');
                    this.adapter.log.debug(`[firmwareUpdate] Update result for ${this.getLogInfo()}: ${body}`);
                } else if (this.getDeviceGen() >= 2) {
                    const body = await this.requestAsync('/rpc/Shelly.Update');
                    this.adapter.log.debug(`[firmwareUpdate] Update result for ${this.getLogInfo()}: ${body}`);
                }
            }
        } catch (err) {
            this.adapter.log.error(`[firmwareUpdate] Error in update request for ${this.getLogInfo()}: ${err}`);
        }
    }

    async downloadAllScripts(): Promise<void> {
        if (this.getDeviceId() === undefined) {
            return;
        }

        if (!this.isOnline()) {
            this.adapter.log.debug(`[downloadAllScripts] Device is offline ${this.getLogInfo()}`);
            return;
        }

        try {
            if (this.getDeviceGen() >= 2) {
                const scriptDir = `scripts/${this.getDirectoryName()}`;
                await this.adapter.mkdirAsync(this.adapter.namespace, scriptDir);

                const body = await this.requestWithRetry('/rpc/Script.List');

                this.adapter.log.debug(`[downloadAllScripts] Found scripts on device ${this.getLogInfo()}: ${body}`);

                const scriptList = JSON.parse(body);
                let downloadCounter = 0;

                for (const script of scriptList.scripts) {
                    if (script.id && script.name) {
                        const bodyCode = await this.requestAsync(`/rpc/Script.GetCode?id=${script.id}`);
                        const scriptCode = JSON.parse(bodyCode);

                        await this.adapter.writeFileAsync(
                            this.adapter.namespace,
                            `${scriptDir}/${script.id}-${script.name}.js`,
                            scriptCode.data,
                        );
                        downloadCounter++;
                    }
                }

                this.adapter.log.info(
                    `[downloadAllScripts] Downloaded ${downloadCounter} scripts of ${this.getLogInfo()} to files`,
                );
            }
        } catch (err) {
            this.adapter.log.error(`[downloadAllScripts] Error ${this.getLogInfo()}: ${err}`);
        }
    }

    /**
     * Look for the ioBroker BLE gateway script on the device and read its version out of the code.
     *
     * @returns information about the installed script or `null` if it is not installed
     */
    /**
     * Perform an HTTP request and retry it if the device answers with 429 (too many requests).
     * Shelly devices reject a request which arrives while they are still busy with another one - and
     * the adapter polls the same device over HTTP in parallel, so that happens easily.
     *
     * @param url path of the request, e.g. `/rpc/Script.List`
     * @param postData body of a POST request. If omitted, a GET request is performed.
     */
    protected async requestWithRetry(url: string, postData?: unknown): Promise<string> {
        let lastError: unknown;

        for (let attempt = 0; attempt < 4; attempt++) {
            if (attempt) {
                // 300 ms, 600 ms, 1200 ms - the device only needs to finish its current request
                const delay = 300 * 2 ** (attempt - 1);
                this.adapter.log.debug(
                    `[requestWithRetry] ${this.getLogInfo()}: device is busy (429), repeating "${url}" in ${delay} ms`,
                );
                await new Promise(resolve => setTimeout(resolve, delay));
            }

            try {
                return await this.requestAsync(url, postData);
            } catch (err) {
                if ((err as { response?: { status?: number } })?.response?.status !== 429) {
                    throw err;
                }
                lastError = err;
            }
        }

        throw lastError;
    }

    async getBleGatewayScript(): Promise<{ id: number; version: string | null; running: boolean } | null> {
        return (await this.getBleGatewayScripts())[0] ?? null;
    }

    /**
     * All scripts on the device which forward BLE advertisements to this adapter. There is normally
     * one, but a device can end up with several - e.g. if the script was added manually twice. They
     * all have to be found, otherwise an old one keeps running and keeps reporting its version.
     */
    private async getBleGatewayScripts(): Promise<
        { id: number; name: string; version: string | null; running: boolean }[]
    > {
        const body = await this.requestWithRetry('/rpc/Script.List');
        const scriptList = JSON.parse(body) as { scripts?: { id: number; name: string; running?: boolean }[] };
        const scripts = scriptList.scripts ?? [];

        // Our own name first, so it becomes the script which is updated
        const candidates = [
            ...scripts.filter(s => s.name === bleGatewayScriptName),
            ...scripts.filter(s => s.name !== bleGatewayScriptName),
        ];

        const found: { id: number; name: string; version: string | null; running: boolean }[] = [];

        for (const script of candidates) {
            // Scripts which were added manually (as described in the documentation) have any name,
            // so a script is also recognized by its content
            const code = await this.getScriptCode(script.id);

            if (script.name === bleGatewayScriptName || (code.includes('/events/ble') && code.includes('BTHOME'))) {
                const version = /SCRIPT_VERSION\s*=\s*'([^']+)'/.exec(code);

                found.push({
                    id: script.id,
                    name: script.name,
                    version: version ? version[1] : null,
                    running: !!script.running,
                });
            }
        }

        return found;
    }

    /**
     * Read the complete code of a script. The device answers `Script.GetCode` with a limited amount
     * of data and reports the remainder in `left`, so it has to be read in several requests.
     *
     * @param id id of the script on the device
     */
    private async getScriptCode(id: number): Promise<string> {
        let code = '';

        for (let guard = 0; guard < 20; guard++) {
            const body = await this.requestWithRetry(`/rpc/Script.GetCode?id=${id}&offset=${code.length}`);
            const chunk = JSON.parse(body) as { data?: string; left?: number };

            code += chunk.data ?? '';

            if (!chunk.left || !chunk.data) {
                break;
            }
        }

        return code;
    }

    /**
     * Install or update the ioBroker BLE gateway script on a Gen2+ device. An already installed
     * script with the current version is not touched, so this can be called for every device.
     *
     * Bluetooth is enabled first if required, because the script refuses to start without it. The
     * code is uploaded in chunks (the device rejects a single large request) and read back
     * afterwards - a `Script.PutCode` which is aborted in the middle leaves an incomplete script on
     * the device, and that must not be reported as success.
     *
     * @param force upload the code even if the installed version is already the expected one
     */
    async installBleGatewayScript(force = false): Promise<{
        status: 'installed' | 'updated' | 'uptodate' | 'error';
        version?: string;
        message: string;
        /** Bluetooth was switched on and the device must be restarted before the script can work */
        restartRequired?: boolean;
    }> {
        if (this.getDeviceGen() < 2) {
            return { status: 'error', message: 'Scripts are only supported by Gen2+ devices' };
        }
        if (!this.isOnline()) {
            return { status: 'error', message: 'Device is offline' };
        }

        try {
            this.adapter.log.info(
                `[installBleGatewayScript] ${this.getLogInfo()}: looking for the gateway script on the device`,
            );
            const foundScripts = await this.getBleGatewayScripts();
            const installed = foundScripts[0] ?? null;

            this.adapter.log.info(
                installed
                    ? `[installBleGatewayScript] ${this.getLogInfo()}: found script id ${installed.id} "${installed.name}", version ${installed.version ?? '<unknown>'}, ${installed.running ? 'running' : 'stopped'}`
                    : `[installBleGatewayScript] ${this.getLogInfo()}: no gateway script installed yet`,
            );

            // A second gateway script would keep sending its own (old) version, so stop the others
            for (const duplicate of foundScripts.slice(1)) {
                this.adapter.log.warn(
                    `[installBleGatewayScript] ${this.getLogInfo()}: stopping additional gateway script id ${duplicate.id} "${duplicate.name}" (version ${duplicate.version ?? '<unknown>'})`,
                );
                await this.requestWithRetry(`/rpc/Script.Stop?id=${duplicate.id}`).catch(() => {
                    /* may not be running */
                });
                await this.requestWithRetry('/rpc/Script.SetConfig', {
                    id: duplicate.id,
                    config: { enable: false },
                }).catch(() => {
                    /* not fatal - it is only stopped until the next restart then */
                });
            }

            // Also for an up to date script, because a running script without Bluetooth does nothing
            const restartRequired = await this.enableBle();

            if (!force && installed && installed.version === bleGatewayScriptVersion && installed.running) {
                this.adapter.log.info(
                    `[installBleGatewayScript] ${this.getLogInfo()}: version ${installed.version} is up to date and running - nothing to do`,
                );
                await this.setBleGatewayScriptVersionState(installed.version);
                return {
                    status: 'uptodate',
                    version: installed.version,
                    message: `Script version ${installed.version} is already installed`,
                    restartRequired,
                };
            }

            // The script must not run while its code is replaced
            let scriptId: number;
            if (installed) {
                scriptId = installed.id;
                this.adapter.log.info(`[installBleGatewayScript] ${this.getLogInfo()}: stopping script ${scriptId}`);
                await this.requestWithRetry(`/rpc/Script.Stop?id=${scriptId}`).catch(() => {
                    /* the script may not be running - not an error */
                });
            } else {
                const createBody = await this.requestWithRetry('/rpc/Script.Create', {
                    name: bleGatewayScriptName,
                });
                const created = JSON.parse(createBody) as { id?: number };
                if (typeof created.id !== 'number') {
                    return { status: 'error', message: `Device did not create a script: ${createBody}` };
                }
                scriptId = created.id;
                this.adapter.log.info(
                    `[installBleGatewayScript] ${this.getLogInfo()}: created script "${bleGatewayScriptName}" with id ${scriptId}`,
                );
            }

            // The device limits the size of a single request, so the code is sent in chunks. The
            // first chunk replaces the existing code, the following ones are appended.
            const chunkSize = 1024;
            const chunks = Math.ceil(bleGatewayScriptCode.length / chunkSize);
            this.adapter.log.info(
                `[installBleGatewayScript] ${this.getLogInfo()}: uploading version ${bleGatewayScriptVersion} (${bleGatewayScriptCode.length} bytes in ${chunks} chunks)`,
            );

            let storedLength = 0;
            for (let offset = 0; offset < bleGatewayScriptCode.length; offset += chunkSize) {
                this.adapter.log.debug(
                    `[installBleGatewayScript] ${this.getLogInfo()}: chunk ${Math.floor(offset / chunkSize) + 1}/${chunks}`,
                );
                const putResult = await this.requestWithRetry('/rpc/Script.PutCode', {
                    id: scriptId,
                    code: bleGatewayScriptCode.substring(offset, offset + chunkSize),
                    append: offset > 0,
                });
                storedLength = (JSON.parse(putResult) as { len?: number }).len ?? 0;
            }

            // The device reports the length of the stored code - comparing that is more reliable
            // than reading the code back, which the device only delivers in pieces.
            if (storedLength !== bleGatewayScriptCode.length) {
                this.adapter.log.warn(
                    `[installBleGatewayScript] ${this.getLogInfo()}: the device stored ${storedLength} of ${bleGatewayScriptCode.length} bytes`,
                );
                return {
                    status: 'error',
                    message: `Only ${storedLength} of ${bleGatewayScriptCode.length} bytes have been stored on the device - please retry`,
                };
            }
            this.adapter.log.debug(
                `[installBleGatewayScript] ${this.getLogInfo()}: ${storedLength} bytes stored, enabling and starting script ${scriptId}`,
            );

            // enable = start automatically after a reboot of the device. The name is set as well, so
            // an adopted script is found by its name the next time.
            await this.requestWithRetry('/rpc/Script.SetConfig', {
                id: scriptId,
                config: { enable: true, name: bleGatewayScriptName },
            });
            await this.requestWithRetry(`/rpc/Script.Start?id=${scriptId}`);

            const started = await this.getBleGatewayScript();
            this.adapter.log.info(
                `[installBleGatewayScript] ${this.getLogInfo()}: device reports script id ${started?.id ?? '?'}, version ${started?.version ?? '<unknown>'}, ${started?.running ? 'running' : 'NOT running'}`,
            );

            await this.setBleGatewayScriptVersionState(bleGatewayScriptVersion);

            this.adapter.log.info(
                `[installBleGatewayScript] ${this.getLogInfo()}: script version ${bleGatewayScriptVersion} is ${installed ? 'updated' : 'installed'} and started${restartRequired ? ' - the device must be restarted to activate Bluetooth' : ''}`,
            );

            return {
                status: installed ? 'updated' : 'installed',
                version: bleGatewayScriptVersion,
                message: `Script version ${bleGatewayScriptVersion} has been ${installed ? 'updated' : 'installed'}`,
                restartRequired,
            };
        } catch (err) {
            this.adapter.log.warn(`[installBleGatewayScript] Error for ${this.getLogInfo()}: ${err}`);

            // 429 survived all retries - the device is permanently busy, a plain axios message
            // ("Request failed with status code 429") would not tell the user anything
            const message =
                (err as { response?: { status?: number } })?.response?.status === 429
                    ? 'The device rejected the request because it is busy (429) - please try again in a moment'
                    : String(err);

            return { status: 'error', message };
        }
    }

    /**
     * Enable Bluetooth on the device if it is disabled - the gateway script does not run without it.
     *
     * @returns `true` if the device must be restarted to apply the change
     */
    private async enableBle(): Promise<boolean> {
        const bleConfigBody = await this.requestWithRetry('/rpc/BLE.GetConfig');
        const bleConfig = JSON.parse(bleConfigBody) as { enable?: boolean };

        if (bleConfig.enable === true) {
            this.adapter.log.debug(`[installBleGatewayScript] ${this.getLogInfo()}: Bluetooth is enabled`);
            return false;
        }

        this.adapter.log.info(`[installBleGatewayScript] Enabling Bluetooth of ${this.getLogInfo()}`);
        const result = await this.requestWithRetry('/rpc/BLE.SetConfig', { config: { enable: true } });

        return !!(JSON.parse(result) as { restart_required?: boolean }).restart_required;
    }

    private async setBleGatewayScriptVersionState(version: string): Promise<void> {
        const deviceId = this.getDeviceId();
        if (!deviceId) {
            return;
        }

        try {
            // The object is normally created by createObjects(), but not yet if the device connected
            // with an older adapter version and has not reconnected since - without it the value
            // would be lost and the version would stay invisible in the device manager.
            await this.adapter.extendObject(`${deviceId}.BLE`, {
                type: 'channel',
                common: { name: 'Channel BLE' },
                native: {},
            });
            await this.adapter.extendObject(`${deviceId}.BLE.scriptVersion`, {
                type: 'state',
                common: {
                    name: I18n.getTranslatedObject('Version of the BLE gateway script'),
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
                native: {},
            });
            await this.adapter.setState(`${deviceId}.BLE.scriptVersion`, { val: version, ack: true });
        } catch (err) {
            this.adapter.log.warn(
                `[installBleGatewayScript] ${this.getLogInfo()}: cannot set the script version state: ${err}`,
            );
        }
    }

    /**
     * Releases all resources of the client.
     *
     * @param updateDeviceStatus false for a connection which never belonged to the device (e.g. refused) -
     *     the device itself may still be online on another connection
     */
    destroy(updateDeviceStatus = true): void {
        this.adapter.log.debug(`[BaseClient] Destroying ${this.getLogInfo()}`);
        if (updateDeviceStatus && this.isCurrentClient()) {
            this.adapter
                .deviceStatusUpdate(this.getDeviceId(), false) // Device offline
                .catch((e: unknown) => this.adapter.log.error(`[BaseClient] deviceStatusUpdate failed: ${String(e)}`));
        }

        this.eventEmitter.removeListener('onFirmwareUpdate', this.onFirmwareUpdateHandler);
        this.eventEmitter.removeListener('onScriptDownload', this.onScriptDownloadHandler);

        if (this.httpIoBrokerStateTimeout) {
            clearTimeout(this.httpIoBrokerStateTimeout);
        }

        this.msgId = 1;
        this.stateValueCache = {};
        this.device = {};
        this.http = {};

        this.deviceId = undefined;
        this.ip = undefined;
        this.httpEndpoint = undefined;

        this.id = undefined;
        this.deviceType = undefined;
        this.deviceMode = undefined;
        this.deviceFirmwareVersion = undefined;
        this.deviceClass = undefined;
        this.dynamicComponents = [];
        this.serialId = undefined;
        this.deviceGen = undefined;
    }
}

/** Base class shared by the MQTT and CoAP servers (holds adapter/objectHelper/eventEmitter). */
export class BaseServer {
    adapter: ShellyAdapter;
    objectHelper: ObjectHelper;
    eventEmitter: EventEmitter;

    constructor(adapter: ShellyAdapter, objectHelper: ObjectHelper, eventEmitter: EventEmitter) {
        this.adapter = adapter;
        this.objectHelper = objectHelper;
        this.eventEmitter = eventEmitter;
    }

    destroy(): void {
        this.adapter.log.debug(`[BaseServer] Destroying`);
    }
}
