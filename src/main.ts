import { createDecipheriv } from 'node:crypto';
import { EventEmitter } from 'node:events';
import tcpPing from 'tcp-ping';

import { Adapter, type AdapterOptions, I18n } from '@iobroker/adapter-core';

import { name as packageName } from '../package.json';
import { BleDecoder } from './lib/ble-decoder';
import { bleGatewayScriptVersion } from './lib/ble-gateway-script';
import * as datapoints from './lib/datapoints';
import DeviceManagement from './lib/deviceManager';
import ObjectHelper from './lib/objectHelper';
import { CoAPServer } from './lib/protocol/coap';
import type { BaseClient } from './lib/protocol/base';
import { MQTTServer } from './lib/protocol/mqtt';
import { parseHostnameWithPort } from './lib/shelly-helper';
import type { ShellyAdapterConfig } from './lib/types';

const adapterName = packageName.split('.').pop() ?? 'shelly';

/**
 * A gateway which did not receive a BLE device for this time is removed from its `receivedBy` list.
 * It must be clearly longer than the interval of the BLE advertisements, otherwise a gateway with a
 * weak reception would disappear from the list between two messages.
 */
const bleReceivedByTtlMs = 60 * 60 * 1000;

/**
 * A BLE message with the same packet id as the last one is only treated as a duplicate (the same
 * advertisement received by another gateway or repeated by the device) within this time. A device
 * which restarts begins again with a low packet id, so a later message with the same id is new.
 */
const bleDuplicatePidWindowMs = 30 * 1000;

export class ShellyAdapter extends Adapter {
    declare config: ShellyAdapterConfig;
    private serverMqtt: MQTTServer | null = null;
    private serverCoap: CoAPServer | null = null;
    private firmwareUpdateTimeout: ioBroker.Timeout | null | undefined = null;
    private onlineCheckTimeout: ioBroker.Timeout | null | undefined = null;
    private deviceScanTimeout: ioBroker.Timeout | null | undefined = null;
    private deviceManagement: DeviceManagement | null = null;
    /** Set of device ids currently considered online. */
    private onlineDevices: Record<string, boolean> = {};
    /** MQTT connection state per device id: true = connected, false = disconnected, undefined = not an MQTT device */
    private mqttConnectedDevices: Record<string, boolean> = {};
    /** Consecutive TCP ping failure count per device id. */
    private pingFailureCount: Record<string, number> = {};
    /** Per sleeping device while it is offline: sets unreachable when it did not report within its sleep time. */
    private sleepTimeouts: Record<string, ioBroker.Timeout | undefined> = {};
    private onlineCheckIsStartup = true;
    private readonly eventEmitter: EventEmitter = new EventEmitter();
    private readonly bleDecoder: BleDecoder = new BleDecoder();
    /** Last pending BLE message per BLE device (mac), so that the messages of one device are processed in order. */
    private bleQueues: Record<string, Promise<void>> = {};
    public isUnloaded = false;
    private readonly objectHelper: ObjectHelper;

    constructor(options: Partial<AdapterOptions> = {}) {
        super({
            ...options,
            name: adapterName,
        });

        this.objectHelper = new ObjectHelper(this);

        this.on('ready', this.onReady);
        this.on('stateChange', this.onStateChange);
        this.on('objectChange', this.onObjectChange);
        this.on('fileChange', this.onFileChange);
        this.on('unload', this.onUnload);
    }

    private onReady = async (): Promise<void> => {
        // Initialize i18n
        await I18n.init(__dirname, this).catch(error => this.log.error(`Cannot initialize i18n: ${error}`));

        try {
            this.deviceManagement = new DeviceManagement(this);

            // Upgrade older config
            if (await this.migrateConfig()) {
                return;
            }

            this.eventEmitter.setMaxListeners(Infinity);

            await this.mkdirAsync(this.namespace, 'scripts');
            await this.subscribeForeignFiles(this.namespace, '*');

            this.subscribeStates('*');

            const protocol = this.config.protocol || 'coap';

            await this.setOnlineFalse();

            // Start online check
            await this.onlineCheck();

            // Start MQTT server
            setImmediate(() => {
                if (protocol === 'both' || protocol === 'mqtt') {
                    this.validateQosConfig();

                    this.log.info(
                        `Starting in MQTT mode. Listening on ${this.config.bind}:${this.config.port} (QoS ${this.config.qos})`,
                    );

                    if (!this.config.mqttusername || this.config.mqttusername.length === 0) {
                        this.log.error('MQTT Username is missing!');
                    }
                    if (!this.config.mqttpassword || this.config.mqttpassword.length === 0) {
                        this.log.error('MQTT Password is missing!');
                    }

                    this.serverMqtt = new MQTTServer(this, this.objectHelper, this.eventEmitter);
                    this.serverMqtt.listen();
                }
            });

            // Start CoAP server
            setImmediate(() => {
                if (protocol === 'both' || protocol === 'coap') {
                    this.log.info(`Starting in CoAP mode. Listening on ${this.config.coapbind}:5683`);
                    this.serverCoap = new CoAPServer(this, this.objectHelper, this.eventEmitter);
                    this.serverCoap.listen();
                }
            });

            this.config.scanInterval = parseInt(this.config.scanInterval as string, 10) || 0;

            // Periodic device scan
            if (this.config.scanInterval > 0) {
                const interval = Math.max(this.config.scanInterval, 60); // minimum 60 seconds
                this.log.info(`[deviceScan] Periodic scan enabled every ${interval} seconds`);
                this.setTimeout(() => this.deviceScan(), interval * 1000);
            }

            if (this.config.autoupdate) {
                this.log.info(`[firmwareUpdate] Auto-Update enabled - devices will be updated automatically`);

                // Wait 10 seconds for devices to connect
                this.setTimeout(() => this.autoFirmwareUpdate(), 10 * 1000);
            } else {
                // Wait 10 seconds for devices to connect
                this.setTimeout(() => this.firmwareNotify(), 10 * 1000);
            }
        } catch (err) {
            this.log.error(`[onReady] Startup error: ${err}`);
        }
    };

    /**
     * Validates and normalizes the QoS configuration value.
     * This is the central place where config.qos is retrieved and validated.
     * Note: This modifies config.qos as a runtime override only; it does not persist to the configuration file.
     */
    private validateQosConfig(): void {
        // Default to 0 if qos is not set
        if (this.config.qos === undefined || this.config.qos === null) {
            this.config.qos = 0;
        }

        const qos: 0 | 1 | 2 = parseInt(String(this.config.qos), 10) as 0 | 1 | 2;

        // Check for invalid values (< 0 or > 2)
        if (isNaN(qos) || qos < 0 || qos > 2) {
            this.log.error(
                `[MQTT] Invalid QoS value configured: ${this.config.qos}. QoS must be 0, 1, or 2. Setting QoS to 0.`,
            );
            this.config.qos = 0;
            return;
        }

        // Log warning if QoS 2 is configured
        if (qos === 2) {
            this.log.warn(
                `[MQTT] QoS 2 is configured but not officially supported. Using QoS 2 anyway. Consider using QoS 0 or 1 instead.`,
            );
        }

        // Normalize to integer type
        this.config.qos = qos;
    }

    private onObjectChange = (id: string, obj: ioBroker.Object | null | undefined): void =>
        this.deviceManagement?.onObjectChange(
            id,
            obj as ioBroker.StateObject | ioBroker.ChannelObject | ioBroker.DeviceObject | null,
        );

    private onStateChange = (id: string, state: ioBroker.State | null | undefined): void => {
        this.deviceManagement?.onStateChange(id, state ?? null);

        // Warning, state can be null if it was deleted
        if (state && !state.ack) {
            const stateId = this.removeNamespace(id);

            if (stateId === 'info.update') {
                this.log.debug(`[onStateChange] "info.update" state changed - starting update on every device`);

                this.eventEmitter.emit('onFirmwareUpdate');
            } else if (stateId === 'info.downloadScripts') {
                this.log.debug(
                    `[onStateChange] "info.downloadScripts" state changed - starting script download of every device`,
                );

                this.eventEmitter.emit('onScriptDownload');
            } else if (stateId.startsWith('ble.') && stateId.endsWith('.encryptionKey')) {
                this.log.debug(`[onStateChange] "${stateId}" state changed - checking new encryption key`);

                const encryptionKey = String(state.val).replaceAll('-', '').toUpperCase();
                if (encryptionKey.length === 32) {
                    this.setState(stateId, { val: encryptionKey, ack: true }).catch(e =>
                        this.log.warn(`Cannot set state ${stateId}: ${e}`),
                    );
                }
            } else {
                this.log.debug(
                    `[onStateChange] "${id}" state changed: ${JSON.stringify(state)} - forwarding to objectHelper`,
                );

                this.objectHelper?.handleStateChange(id, state);
            }
        }
    };

    private onFileChange = (id: string, fileName: string, size: number | null): void =>
        this.log.debug(`[onFileChange]: id: ${id}, fileName: ${fileName}, size: ${size}`);

    /**
     * @param callback
     */
    private onUnload = async (callback: () => void): Promise<void> => {
        this.isUnloaded = true;
        await this.deviceManagement?.destroy();

        if (this.onlineCheckTimeout) {
            this.clearTimeout(this.onlineCheckTimeout);
            this.onlineCheckTimeout = null;
        }

        if (this.firmwareUpdateTimeout) {
            this.clearTimeout(this.firmwareUpdateTimeout);
            this.firmwareUpdateTimeout = null;
        }

        if (this.deviceScanTimeout) {
            this.clearTimeout(this.deviceScanTimeout);
            this.deviceScanTimeout = null;
        }

        try {
            await this.setOnlineFalse();
        } catch (e) {
            this.log.debug(`[onUnload] Error in setOnlineFalse: ${e}`);
        }

        try {
            this.log.debug('[onUnload] Closing adapter');

            if (this.serverCoap) {
                try {
                    this.log.debug(`[onUnload] Stopping CoAP server`);
                    this.serverCoap.destroy();
                } catch {
                    // ignore
                }
            }

            if (this.serverMqtt) {
                try {
                    this.log.debug(`[onUnload] Stopping MQTT server`);
                    this.serverMqtt.destroy();
                } catch {
                    // ignore
                }
            }

            callback();
        } catch {
            // this.log.error('Error');
            callback();
        }
    };

    /**
     * Online-Check via TCP ping (when using CoAP)
     */
    private async onlineCheck(): Promise<void> {
        if (this.onlineCheckTimeout) {
            this.clearTimeout(this.onlineCheckTimeout);
            this.onlineCheckTimeout = null;
        }

        const isStartup = this.onlineCheckIsStartup;
        this.onlineCheckIsStartup = false;

        try {
            const deviceIds = await this.getAllDeviceIds();
            for (const deviceId of deviceIds) {
                const stateHostName = await this.getStateAsync(`${deviceId}.hostname`);
                const valHostname = stateHostName?.val;

                if (valHostname) {
                    const { hostname, port } = parseHostnameWithPort(String(valHostname));
                    this.log.debug(`[onlineCheck] Checking ${deviceId} on ${hostname}:${port}`);

                    tcpPing.probe(hostname, port, (_error: Error | undefined, isAlive: boolean) => {
                        if (isStartup && isAlive) {
                            // On startup, devices connect via MQTT/CoAP and set their own online status.
                            // Marking devices online here before the protocol layer has initialized (e.g. IP not yet set)
                            // can cause premature actions such as firmware update attempts with an unknown IP address.
                            this.log.debug(
                                `[onlineCheck] Skipping online status update for ${deviceId} during startup`,
                            );
                            return;
                        }

                        if (isAlive) {
                            this.pingFailureCount[deviceId] = 0;
                        } else {
                            this.pingFailureCount[deviceId] = (this.pingFailureCount[deviceId] ?? 0) + 1;
                            const threshold = this.config.pingFailureThreshold ?? 3;
                            if (threshold > 0 && this.pingFailureCount[deviceId] >= threshold) {
                                const mqttClient = this.serverMqtt?.getClientByDeviceId(deviceId);
                                if (mqttClient) {
                                    this.log.info(
                                        `[onlineCheck] Disconnecting MQTT for ${deviceId} after ${this.pingFailureCount[deviceId]} consecutive ping failures`,
                                    );
                                    void mqttClient.destroy();
                                    this.pingFailureCount[deviceId] = 0;
                                }
                            }
                        }

                        void this.deviceStatusUpdate(deviceId, isAlive);
                    });
                }
            }
        } catch (e) {
            this.log.error(e.toString());
        }

        this.onlineCheckTimeout = this.setTimeout(async () => {
            this.onlineCheckTimeout = null;
            await this.onlineCheck();
        }, 60 * 1000); // Restart online check in 60 seconds
    }

    /**
     * Called by MQTTClient when a device connects or disconnects via MQTT.
     * Updates the Mqtt.connected state and gates online status on MQTT connectivity.
     *
     * @param deviceId - device id
     * @param connected - true when MQTT connection established, false when closed
     * @param ip - remote IP address of the MQTT connection
     */
    public async mqttConnectionUpdate(deviceId: string | undefined, connected: boolean, ip?: string): Promise<void> {
        if (this.isUnloaded || !deviceId) {
            return;
        }

        this.log.debug(`[mqttConnectionUpdate] ${deviceId}: ${connected}`);
        this.mqttConnectedDevices[deviceId] = connected;

        const mqttConnectedObj = await this.getObjectAsync(`${deviceId}.Mqtt.connected`);
        if (mqttConnectedObj) {
            await this.setState(`${deviceId}.Mqtt.connected`, { val: connected, ack: true });
        }

        const connectIpObj = await this.getObjectAsync(`${deviceId}.connectIp`);
        if (connectIpObj) {
            await this.setState(`${deviceId}.connectIp`, { val: connected ? (ip ?? null) : null, ack: true });
        }

        if (!connected) {
            await this.deviceStatusUpdate(deviceId, false);
        }
    }

    public async deviceStatusUpdate(deviceId: string | undefined, status: boolean): Promise<void> {
        if (this.isUnloaded) {
            return;
        }
        if (!deviceId) {
            return;
        }

        this.log.debug(`[deviceStatusUpdate] ${deviceId}: ${status}`);

        // Check if device object exists
        const knownDeviceIds = await this.getAllDeviceIds();
        if (!knownDeviceIds.includes(deviceId)) {
            this.log.silly(
                `[deviceStatusUpdate] ${deviceId} is not in list of known devices: ${JSON.stringify(knownDeviceIds)}`,
            );
            return;
        }

        // For MQTT devices: only go online when the MQTT connection is active
        const effectiveStatus =
            status && Object.prototype.hasOwnProperty.call(this.mqttConnectedDevices, deviceId)
                ? this.mqttConnectedDevices[deviceId]
                : status;

        // Update online status
        const idOnline = `${deviceId}.online`;
        const onlineState = await this.getStateAsync(idOnline);

        if (onlineState) {
            // Compare to previous value
            const prevValue = onlineState.val ? onlineState.val === 'true' || onlineState.val === true : false;

            if (prevValue != effectiveStatus) {
                await this.setState(idOnline, { val: effectiveStatus, ack: true });
            }
        }

        // The inverse for the type-detector and the visualizations, which read the reachability as UNREACH
        const idUnreachable = `${deviceId}.unreachable`;
        const unreachableState = await this.getStateAsync(idUnreachable);

        if (unreachableState) {
            const sleepTime = this.getSleepTime(deviceId);

            if (!effectiveStatus && sleepTime) {
                // A sleeping device closes the connection after every report: just now, or when it went offline before
                const wasOnline = onlineState?.val === true || onlineState?.val === 'true';
                const lastSeen = wasOnline ? Date.now() : (onlineState?.lc ?? Date.now());
                await this.watchSleep(deviceId, lastSeen, sleepTime);
            } else {
                this.clearSleepTimeout(deviceId);
                const prevUnreachable = unreachableState.val === 'true' || unreachableState.val === true;

                if (prevUnreachable !== !effectiveStatus) {
                    await this.setState(idUnreachable, { val: !effectiveStatus, ack: true });
                }
            }
        }

        // Update connection state
        const oldOnlineDeviceCount = Object.keys(this.onlineDevices).length;

        if (effectiveStatus) {
            this.onlineDevices[deviceId] = true;
        } else if (Object.prototype.hasOwnProperty.call(this.onlineDevices, deviceId)) {
            delete this.onlineDevices[deviceId];
        }

        const newOnlineDeviceCount = Object.keys(this.onlineDevices).length;

        // Check online devices
        if (oldOnlineDeviceCount !== newOnlineDeviceCount) {
            this.log.debug(`[deviceStatusUpdate] Online devices: ${JSON.stringify(Object.keys(this.onlineDevices))}`);
            if (newOnlineDeviceCount > 0) {
                await this.setState('info.connection', { val: true, ack: true });
            } else {
                await this.setState('info.connection', { val: false, ack: true });
            }
        }
    }

    public isOnline(deviceId: string | undefined): boolean {
        return Object.prototype.hasOwnProperty.call(this.onlineDevices, deviceId ?? '');
    }

    /**
     * The time (sec) after which a battery device which sleeps between its reports counts as unreachable
     *
     * @param deviceId - device id, e.g. shellyplussmoke#1#1 or SHWT-1#345F4553B42C#1
     */
    private getSleepTime(deviceId: string): number | undefined {
        return datapoints.getSleepTime(datapoints.getDeviceClassByType(deviceId.split('#')[0]));
    }

    private clearSleepTimeout(deviceId: string): void {
        const timeout = this.sleepTimeouts[deviceId];
        if (timeout) {
            this.clearTimeout(timeout);
            delete this.sleepTimeouts[deviceId];
        }
    }

    /**
     * Unreachable of a sleeping device which is offline: false until it did not report for its sleep time
     *
     * @param deviceId - device id
     * @param lastSeen - when it was last online (ms)
     * @param sleepTime - sec
     */
    private async watchSleep(deviceId: string, lastSeen: number, sleepTime: number): Promise<void> {
        const left = lastSeen + sleepTime * 1000 - Date.now();
        const idUnreachable = `${deviceId}.unreachable`;
        const state = await this.getStateAsync(idUnreachable);
        const prevUnreachable = state?.val === 'true' || state?.val === true;

        if (left <= 0) {
            this.clearSleepTimeout(deviceId);
            if (!prevUnreachable) {
                await this.setState(idUnreachable, { val: true, ack: true });
            }
            return;
        }
        if (prevUnreachable) {
            await this.setState(idUnreachable, { val: false, ack: true });
        }
        if (!this.sleepTimeouts[deviceId]) {
            this.sleepTimeouts[deviceId] = this.setTimeout(() => {
                delete this.sleepTimeouts[deviceId];
                if (!this.isUnloaded && !this.isOnline(deviceId)) {
                    this.log.debug(`[watchSleep] ${deviceId} did not report for ${sleepTime} sec`);
                    void this.setState(idUnreachable, { val: true, ack: true });
                }
            }, left);
        }
    }

    /**
     * The connection symbol of a sleeping device follows `unreachable`. Objects of previous versions still have
     * `onlineId`, which has priority in admin. extendObject cannot remove it, and admin cannot handle null there.
     *
     * @param deviceId - device id
     */
    private async removeOnlineIdOfSleepingDevice(deviceId: string): Promise<void> {
        const device = await this.getObjectAsync(deviceId);
        if (device?.type === 'device' && device.common.statusStates?.onlineId) {
            device.common.statusStates = { offlineId: `${this.namespace}.${deviceId}.unreachable` };
            await this.setObject(deviceId, device);
        }
    }

    private async getAllDeviceIds(): Promise<string[]> {
        const devices = await this.getDevicesAsync();
        return devices.map(device => this.removeNamespace(device._id));
    }

    private async setOnlineFalse(): Promise<void> {
        const deviceIds = await this.getAllDeviceIds();
        for (const deviceId of deviceIds) {
            const idOnline = `${deviceId}.online`;
            const onlineState = await this.getStateAsync(idOnline);

            if (onlineState) {
                await this.setState(idOnline, { val: false, ack: true });
            }

            const idUnreachable = `${deviceId}.unreachable`;
            const sleepTime = this.getSleepTime(deviceId);
            if (await this.getStateAsync(idUnreachable)) {
                if (sleepTime) {
                    // A sleeping device: unreachable only once it did not report for its sleep time
                    await this.watchSleep(deviceId, onlineState?.lc ?? onlineState?.ts ?? Date.now(), sleepTime);
                } else {
                    await this.setState(idUnreachable, { val: true, ack: true });
                }
            }

            await this.extendObject(deviceId, {
                common: {
                    color: null as unknown as string, // Remove color from previous versions
                },
            });

            if (sleepTime) {
                await this.removeOnlineIdOfSleepingDevice(deviceId);
            }
        }

        this.onlineDevices = {};
        await this.setState('info.connection', { val: false, ack: true });
    }

    private autoFirmwareUpdate(): void {
        if (this.isUnloaded) {
            return;
        }
        if (this.config.autoupdate) {
            this.log.debug(`[firmwareUpdate] Starting update on every device`);

            this.eventEmitter.emit('onFirmwareUpdate');

            this.firmwareUpdateTimeout = this.setTimeout(
                () => {
                    this.firmwareUpdateTimeout = null;
                    this.autoFirmwareUpdate();
                },
                15 * 60 * 1000,
            ); // Restart firmware update in 15 minutes
        }
    }

    private async firmwareNotify(): Promise<void> {
        if (this.isUnloaded) {
            return;
        }
        if (!this.config.autoupdate) {
            this.log.debug(`[firmwareNotify] Starting firmware check on every device`);

            const availableUpdates = [];

            try {
                const deviceIds = await this.getAllDeviceIds();
                for (const deviceId of deviceIds) {
                    const stateFirmware = await this.getStateAsync(`${deviceId}.firmware`);
                    const hasNewFirmware = stateFirmware && stateFirmware.ack ? stateFirmware.val : false;

                    if (hasNewFirmware) {
                        const deviceObj = await this.getObjectAsync(deviceId);
                        const deviceName =
                            typeof deviceObj?.common.name === 'string'
                                ? deviceObj.common.name
                                : (deviceObj?.common.name?.en ?? deviceId);

                        availableUpdates.push(`${deviceName} (${deviceId})`);
                    }
                }
            } catch (e) {
                this.log.error(e.toString());
            }

            if (availableUpdates.length > 0) {
                await this.registerNotification('shelly', 'deviceUpdates', availableUpdates.join('\n'));
            }

            this.firmwareUpdateTimeout = this.setTimeout(
                async () => {
                    this.firmwareUpdateTimeout = null;
                    await this.firmwareNotify();
                },
                15 * 60 * 1000,
            ); // Restart firmware check in 15 minutes
        }
    }

    private async deviceScan(): Promise<void> {
        if (this.isUnloaded) {
            return;
        }

        try {
            if (this.deviceManagement) {
                const newDevices = await this.deviceManagement.scanForNewDevices();

                if (newDevices.length > 0) {
                    const deviceList = newDevices.map(d => `${d.name} (${d.ip})`).join('\n');

                    this.log.info(
                        `[deviceScan] Found ${newDevices.length} new device(s): ${deviceList.replace(/\n/g, ', ')}`,
                    );

                    await this.registerNotification('shelly', 'newDevices', deviceList);
                } else {
                    this.log.debug('[deviceScan] No new devices found');
                }
            }
        } catch (err) {
            this.log.error(`[deviceScan] Error: ${err}`);
        }

        // Schedule next scan
        if (!this.isUnloaded && (this.config.scanInterval as number) > 0) {
            const interval = Math.max(this.config.scanInterval as number, 60);
            this.deviceScanTimeout = this.setTimeout(async () => {
                this.deviceScanTimeout = null;
                await this.deviceScan();
            }, interval * 1000);
        }
    }

    private convertFromHex(hexStr: string): number[] {
        const bytes: number[] = [];
        for (let i = 0; i < hexStr.length; i += 2) {
            const byte = parseInt(hexStr.slice(i, i + 2), 16);
            bytes.push(byte);
        }
        return bytes;
    }

    private classifyBleDevice(dataKeys: string[]): { model: string; icon: string } {
        if (dataKeys.includes('precipitation') || dataKeys.includes('gust_speed') || dataKeys.includes('rain_status')) {
            return { model: 'BLU Outdoor Weather Station', icon: 'ble-ht' };
        }
        if (dataKeys.includes('motion')) {
            return { model: 'BLU Motion Sensor', icon: 'ble-motion' };
        }
        if (dataKeys.includes('window') || dataKeys.includes('rotation')) {
            return { model: 'BLU Door/Window Sensor', icon: 'ble-door-window' };
        }
        if (dataKeys.includes('humidity') && dataKeys.includes('temperature')) {
            return { model: 'BLU H&T Sensor', icon: 'ble-ht' };
        }
        if (dataKeys.includes('button_4')) {
            return { model: 'BLU Button Tough 4', icon: 'ble-button4' };
        }
        if (dataKeys.includes('button_1')) {
            return { model: 'BLU Button 1', icon: 'ble-button1' };
        }
        return { model: 'Bluetooth', icon: 'ble-button1' };
    }

    /**
     * Process a BLE message received by a gateway. Several gateways usually forward the same
     * advertisement within a few milliseconds. The messages of one BLE device are processed one after
     * another, otherwise all of them could read the old packet id before the first one stored the new
     * one, and an event like a button press would be set several times.
     *
     * @param val the parsed message of the gateway script
     */
    public processBleMessage(val: unknown): Promise<void> {
        const mac = (val as { srcBle?: { mac?: string } } | null)?.srcBle?.mac;
        if (!mac) {
            return this.handleBleMessage(val);
        }
        const previous = this.bleQueues[mac] ?? Promise.resolve(); // This is a dummy to initialize queue
        const current = previous.catch(() => {}).then(() => this.handleBleMessage(val));
        this.bleQueues[mac] = current;
        const cleanup = (): void => {
            if (this.bleQueues[mac] === current) {
                delete this.bleQueues[mac];
            }
        };
        void current.then(cleanup, cleanup);
        return current;
    }

    private async handleBleMessage(val: unknown): Promise<void> {
        const valTyped = val as {
            scriptVersion: '1.2' | '1.3' | '1.4.0';
            src: string;
            srcBle: {
                mac: string;
                rssi: number;
            };
            payload: string;
        };
        if (valTyped?.scriptVersion && valTyped.src && valTyped.payload) {
            this.log.debug(
                `[processBleMessage] Received payload ${JSON.stringify(valTyped.payload)} from ${valTyped.src}`,
            );

            // Only major/minor is compared - a patch release of the script stays compatible
            const expectedScriptVersion = bleGatewayScriptVersion.split('.').slice(0, 2).join('.');
            if (!String(valTyped.scriptVersion).startsWith(expectedScriptVersion)) {
                this.log.warn(
                    `[BLE] ${valTyped.srcBle.mac} (via ${valTyped.src}): Script version ${valTyped.scriptVersion} is not supported (expected ${expectedScriptVersion}), see documentation for latest version`,
                );
            }

            await this.extendObject('ble', {
                type: 'folder',
                common: {
                    name: 'Bluetooth',
                    icon: 'icons/ble.svg',
                },
                native: {},
            });

            await this.extendObject(
                `ble.${valTyped.srcBle.mac}`,
                {
                    type: 'device',
                    common: {
                        name: valTyped.srcBle.mac,
                    },
                    native: {},
                },
                { preserve: { common: ['name', 'icon'] } },
            );

            await this.delObjectAsync(`ble.${valTyped.srcBle.mac}.rssi`); // moved to receivedBy

            await this.setObjectNotExistsAsync(`ble.${valTyped.srcBle.mac}.pid`, {
                type: 'state',
                common: {
                    name: I18n.getTranslatedObject('Packet ID') /*{
                        en: 'Packet ID',
                        de: 'Paket-ID',
                        ru: 'ID пакета',
                        pt: 'ID da embalagem',
                        nl: 'Pakket-ID',
                        fr: 'ID du paquet',
                        it: 'ID pacchetto',
                        es: 'ID de paquete',
                        pl: 'Identyfikator opakowania',
                        uk: 'Код товару',
                        'zh-cn': '软件包标识',
                    },*/,
                    type: 'number',
                    role: 'value',
                    read: true,
                    write: false,
                },
                native: {},
            });

            await this.setObjectNotExistsAsync(`ble.${valTyped.srcBle.mac}.receivedBy`, {
                type: 'state',
                common: {
                    name: I18n.getTranslatedObject('Received by devices'),
                    type: 'string',
                    role: 'json',
                    read: true,
                    write: false,
                    def: '{}',
                },
                native: {},
            });

            await this.setObjectNotExistsAsync(`ble.${valTyped.srcBle.mac}.lastRestart`, {
                type: 'state',
                common: {
                    name: I18n.getTranslatedObject('Last restart'),
                    type: 'number',
                    role: 'value.time',
                    read: true,
                    write: false,
                },
                native: {},
            });

            await this.setObjectNotExistsAsync(`ble.${valTyped.srcBle.mac}.encrypted`, {
                type: 'state',
                common: {
                    name: I18n.getTranslatedObject('Encrypted'),
                    type: 'boolean',
                    role: 'value',
                    read: true,
                    write: false,
                    def: false,
                },
                native: {},
            });

            await this.setObjectNotExistsAsync(`ble.${valTyped.srcBle.mac}.encryptionKey`, {
                type: 'state',
                common: {
                    name: I18n.getTranslatedObject('Encryption key'),
                    type: 'string',
                    role: 'value',
                    read: true,
                    write: true,
                    def: '00000000-0000-0000-0000-000000000000',
                },
                native: {},
            });

            const rawData = this.convertFromHex(valTyped.payload); // convert hex to bytes
            let unpackedData: Record<string, unknown> | null = this.bleDecoder.unpack(Buffer.from(rawData));

            if (unpackedData !== null) {
                this.log.debug(
                    `[processBleMessage] Received unpacked payload ${JSON.stringify(unpackedData)} from ${valTyped.src}`,
                );

                await this.setState(`ble.${valTyped.srcBle.mac}.encrypted`, {
                    val: unpackedData.encryption as boolean,
                    ack: true,
                });

                if (unpackedData.encryption) {
                    const encryptionKeyState = await this.getStateAsync(`ble.${valTyped.srcBle.mac}.encryptionKey`);
                    const encryptionKeyHex = encryptionKeyState
                        ? String(encryptionKeyState.val)
                        : '00000000-0000-0000-0000-000000000000';

                    const encryptionKey = Buffer.from(encryptionKeyHex.replaceAll('-', ''), 'hex');
                    const macBuffer = Buffer.from(valTyped.srcBle.mac.replaceAll(':', ''), 'hex');

                    const dataPrefix = Buffer.concat([Buffer.from('d2fc', 'hex'), Buffer.from(rawData)]);

                    const uuid = Buffer.from(dataPrefix.slice(0, 2));
                    const deviceInfo = Buffer.from([dataPrefix[2]]);
                    const ciphertext = Buffer.from(dataPrefix.slice(3, -8));
                    const counter = Buffer.from(dataPrefix.slice(-8, -4));
                    const mic = Buffer.from(dataPrefix.slice(-4));

                    const nonce = Buffer.concat([macBuffer, uuid, deviceInfo, counter]);

                    try {
                        const decipher = createDecipheriv('aes-128-ccm', encryptionKey, nonce, {
                            authTagLength: 4,
                        });
                        decipher.setAuthTag(mic);

                        const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

                        unpackedData = this.bleDecoder.unpack(decrypted, true);
                    } catch (err) {
                        this.log.error(
                            `[processBleMessage] unable to process encrypted payload by ${valTyped.src}: ${err}`,
                        );
                    }
                }

                if (unpackedData !== null) {
                    this.log.debug(
                        `[processBleMessage] Processing (decrypted) payload ${JSON.stringify(unpackedData)} from ${valTyped.src}`,
                    );

                    const typesList: Record<
                        string,
                        { type: ioBroker.CommonType; role?: string; unit?: string; states?: Record<string, string> }
                    > = {
                        battery: { type: 'number', role: 'value.battery', unit: '%' },
                        battery_low: { type: 'number' },
                        button: {
                            type: 'number',
                            states: {
                                0: 'Nothing',
                                1: 'Single',
                                2: 'Double',
                                3: 'Triple',
                                4: 'Long',
                                128: 'Hold',
                                254: 'Hold',
                            },
                        },
                        dewpoint: { type: 'number', role: 'value.temperature.dewpoint', unit: '°C' },
                        direction: { type: 'number', unit: '°' },
                        distance_m: { type: 'number', role: 'value.distance', unit: 'm' },
                        distance_mm: { type: 'number', role: 'value.distance', unit: 'mm' },
                        gust_speed: { type: 'number', unit: 'm/s' },
                        humidity: { type: 'number', role: 'value.humidity', unit: '%' },
                        illuminance: { type: 'number', role: 'value.brightness' },
                        light: { type: 'number', states: { 0: 'Dark', 1: 'Twilight', 2: 'Light' } },
                        moisture: { type: 'number', unit: '%' },
                        motion: { type: 'number', states: { 0: 'Clear', 1: 'Detected' } },
                        precipitation: { type: 'number', role: 'value.precipitation', unit: 'mm' },
                        pressure: { type: 'number', role: 'value.pressure', unit: 'hPa' },
                        rain_status: { type: 'number', states: { 0: 'Not raining', 1: 'Raining' } },
                        rotation: { type: 'number' },
                        speed: { type: 'number', role: 'value.speed', unit: 'm/s' },
                        temperature: { type: 'number', role: 'value.temperature', unit: '°C' },
                        uv_index: { type: 'number', role: 'value.uv' },
                        voltage: { type: 'number', role: 'value.voltage', unit: 'V' },
                        window: { type: 'number', states: { 0: 'Closed', 1: 'Open' } },
                    };

                    const pidState = await this.getStateAsync(`ble.${valTyped.srcBle.mac}.pid`);
                    const pidOld = pidState?.val ? pidState.val : -1;
                    const pidNew = unpackedData.pid as ioBroker.StateValue;

                    // The gateway list is updated for every message - also for a message which has
                    // already been received by another Shelly - so that it contains all gateways
                    // which currently receive this device and not only the receivers of one packet.
                    await this.updateBleReceivedBy(
                        valTyped.srcBle.mac,
                        valTyped.src,
                        valTyped.srcBle.rssi,
                        valTyped.scriptVersion,
                    );

                    // Check if same message has been received by other Shellys
                    const isDuplicate =
                        pidOld === pidNew && !!pidState && Date.now() - pidState.ts < bleDuplicatePidWindowMs;
                    if (!isDuplicate) {
                        await this.setState(`ble.${valTyped.srcBle.mac}.pid`, {
                            val: pidNew,
                            ack: true,
                            c: valTyped.src,
                        });

                        // A restarting device sends its device information and begins again with a low
                        // packet id. A wrap-around of the 8-bit packet id (e.g. 255 -> 0) is no restart.
                        if (
                            typeof pidOld === 'number' &&
                            typeof pidNew === 'number' &&
                            pidNew < pidOld &&
                            pidOld - pidNew < 128 &&
                            (unpackedData.device_type !== undefined || unpackedData.firmware_version !== undefined)
                        ) {
                            this.log.warn(
                                `[BLE] ${valTyped.srcBle.mac} has restarted (packet id ${pidOld} -> ${pidNew}). Frequent restarts usually indicate a weak battery`,
                            );
                            await this.setState(`ble.${valTyped.srcBle.mac}.lastRestart`, {
                                val: Date.now(),
                                ack: true,
                                c: valTyped.src,
                            });
                        }

                        for (const [key, value] of Object.entries(unpackedData)) {
                            const typeListKey = key.includes('button_') ? 'button' : key;

                            if (Object.keys(typesList).includes(typeListKey)) {
                                const stateType = typesList[typeListKey].type;
                                let stateValue: ioBroker.StateValue | undefined;
                                if (stateType === 'number') {
                                    stateValue = value as ioBroker.StateValue;
                                } else if (stateType === 'boolean') {
                                    stateValue = !!value;
                                }

                                await this.extendObject(`ble.${valTyped.srcBle.mac}.${key}`, {
                                    type: 'state',
                                    common: {
                                        name: key,
                                        type: stateType,
                                        role: typesList[typeListKey].role || 'value',
                                        read: true,
                                        write: false,
                                        unit: typesList[typeListKey]?.unit,
                                        states: typesList[typeListKey]?.states,
                                    },
                                    native: {},
                                });

                                if (stateValue != undefined) {
                                    await this.setState(`ble.${valTyped.srcBle.mac}.${key}`, {
                                        val: stateValue,
                                        ack: true,
                                        c: valTyped.src,
                                    });
                                }
                            } else {
                                this.log.debug(
                                    `[processBleMessage] skipping unknown attribute ${key} from ${valTyped.src}`,
                                );
                            }
                        }

                        // Classify BLE device and set name/icon if still default
                        const bleDeviceObj = await this.getObjectAsync(`ble.${valTyped.srcBle.mac}`);
                        if (bleDeviceObj) {
                            const dataKeys = Object.keys(unpackedData);
                            const bleType = this.classifyBleDevice(dataKeys);

                            const updates: { name?: string; icon?: string } = {};
                            if (bleDeviceObj.common.name === valTyped.srcBle.mac) {
                                updates.name = bleType.model;
                            }
                            if (!bleDeviceObj.common.icon || String(bleDeviceObj.common.icon).startsWith('data:')) {
                                updates.icon = `icons/${bleType.icon}.png`;
                            }
                            if (Object.keys(updates).length > 0) {
                                await this.extendObject(`ble.${valTyped.srcBle.mac}`, { common: updates });
                            }
                        }
                    }
                }
            }
        }
    }

    /**
     * Add a gateway to the `receivedBy` list of a BLE device. Gateways which did not receive the
     * device within `bleReceivedByTtlMs` are removed from the list, so a gateway which was switched
     * off or moved away does not stay in the list forever.
     *
     * @param mac MAC address of the BLE device
     * @param src Shelly device id of the gateway which received the message
     * @param rssi signal strength reported by the gateway
     * @param scriptVersion version of the BLE gateway script running on the gateway
     */
    private async updateBleReceivedBy(mac: string, src: string, rssi: number, scriptVersion: string): Promise<void> {
        try {
            const receivedByState = await this.getStateAsync(`ble.${mac}.receivedBy`);
            let deviceList: Record<string, { rssi: number; scriptVersion: string; ts: number }> = {};
            if (typeof receivedByState?.val === 'string' && receivedByState.val) {
                deviceList = JSON.parse(receivedByState.val);
            }

            const now = Date.now();
            for (const [device, info] of Object.entries(deviceList)) {
                if (typeof info?.ts !== 'number' || now - info.ts > bleReceivedByTtlMs) {
                    delete deviceList[device];
                }
            }
            deviceList[src] = { rssi, scriptVersion, ts: now };

            await this.setState(`ble.${mac}.receivedBy`, {
                val: JSON.stringify(deviceList, null, 2),
                ack: true,
            });
        } catch (err) {
            this.log.error(`[processBleMessage] Unable to extend device list (receivedBy) of ${mac}: ${err}`);
        }
    }

    /**
     * Connected MQTT client of a device, used by the device manager to talk to the device directly.
     * Only available for the MQTT protocol - Gen2+ devices are not supported by CoAP.
     *
     * @param deviceId ioBroker device id, e.g. `SNSN-0013A#a1b2c3#1`
     */
    public getClientByDeviceId(deviceId: string): BaseClient | undefined {
        return this.serverMqtt?.getClientByDeviceId(deviceId);
    }

    private removeNamespace(id: string): string {
        const re = new RegExp(`${this.namespace}*\\.`, 'g');
        return id.replace(re, '');
    }

    private async migrateConfig(): Promise<boolean> {
        const native: Record<string, unknown> = {};
        // Read legacy config keys that are no longer part of the typed AdapterConfig.
        const legacy = this.config as unknown as Record<string, unknown>;
        if (legacy?.http_username) {
            native.httpusername = legacy.http_username;
            native.http_username = '';
        }
        if (legacy?.http_password) {
            native.httppassword = legacy.http_password;
            native.http_password = '';
        }
        if (legacy?.user) {
            native.mqttusername = legacy.user;
            native.user = '';
        }
        if (legacy?.password) {
            native.mqttpassword = legacy.password;
            native.password = '';
        }
        if (legacy?.keys) {
            native.blacklist = (legacy.keys as { blacklist: string }[]).map(b => {
                return { id: b.blacklist };
            });
            native.keys = null;
        }

        if (this.config) {
            this.config.polltime = parseInt(String(this.config.polltime), 10);
        }

        if (Object.keys(native).length) {
            this.log.info('Migrate some data from old Shelly Adapter version. Restarting Shelly Adapter now!');
            await this.extendForeignObjectAsync(`system.adapter.${this.namespace}`, { native });

            return true;
        }

        return false;
    }
}

if (module.parent) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<AdapterOptions> | undefined): ShellyAdapter => new ShellyAdapter(options);
} else {
    // otherwise start the instance directly
    new ShellyAdapter();
}
