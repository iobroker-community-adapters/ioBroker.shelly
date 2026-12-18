import type { DeviceDefinition, ShellyClient } from '../deviceTypes';
import * as shellyHelper from '../shelly-helper';

/**
 * Logs a message if the timezone configured on the device differs from the timezone of the ioBroker host.
 * Can be disabled with the instance option "ignoreTimezoneMismatch".
 *
 * @param timeZone - timezone which is configured on the device
 * @param self - client of the device
 * @returns the timezone of the device (unchanged)
 */
function checkTimezone(timeZone: string | undefined, self: ShellyClient): string | undefined {
    const systemTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    if (self.timezoneChecked) {
        return;
    }
    self.timezoneChecked = true;
    if (timeZone && timeZone !== systemTimeZone) {
        if (!self.adapter.config.ignoreTimezoneMismatch) {
            self.adapter.log.info(
                `[Sys.timezone] ${self.getLogInfo()}: Configured timezone "${timeZone}" and system timezone "${systemTimeZone}" do not match. Please check configuration`,
            );
        } else {
            self.adapter.log.debug(
                `[Sys.timezone] ${self.getLogInfo()}: Configured timezone "${timeZone}" and system timezone "${systemTimeZone}" do not match. Please check configuration`,
            );
        }
    }

    return timeZone;
}

/**
 * Default, used for all Shelly devices Gen 1
 * https://shelly-api-docs.shelly.cloud/gen1/
 */
const defaultsgen1: DeviceDefinition = {
    gen: {
        coap: {
            init_funct: self => self.getDeviceGen(),
        },
        mqtt: {
            init_funct: self => self.getDeviceGen(),
        },
        common: {
            name: 'Device generation',
            type: 'number',
            role: 'state',
            read: true,
            write: false,
            states: {
                1: 'Generation 1',
                2: 'Generation 2',
                3: 'Generation 3',
                4: 'Generation 4',
            },
        },
    },
    online: {
        coap: {
            init_funct: self => self.isOnline(),
        },
        mqtt: {
            init_funct: self => self.isOnline(),
        },
        common: {
            name: 'Device online',
            type: 'boolean',
            role: 'indicator.reachable',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('wifi'),
        },
    },
    firmware: {
        coap: {
            http_publish: '/status',
            http_publish_funct: value => (value ? JSON.parse(value).update.has_update : undefined),
        },
        mqtt: {
            http_publish: '/status',
            http_publish_funct: value => (value ? JSON.parse(value).update.has_update : undefined),
        },
        common: {
            name: 'New firmware available',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    firmwareupdate: {
        coap: {
            http_cmd: '/ota?update=true',
        },
        mqtt: {
            http_cmd: '/ota?update=true',
        },
        common: {
            name: 'Update firmware version',
            type: 'boolean',
            role: 'button',
            read: false,
            write: true,
            icon: shellyHelper.getIcon('update'),
        },
    },
    // the inverse of online: the type-detector and the visualizations read the reachability as UNREACH
    unreachable: {
        coap: {
            init_funct: self => !self.isOnline(),
        },
        mqtt: {
            init_funct: self => !self.isOnline(),
        },
        common: {
            name: 'Device unreachable',
            type: 'boolean',
            role: 'indicator.maintenance.unreach',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('wifi'),
        },
    },
    uptime: {
        coap: {
            http_publish: '/status',
            http_publish_funct: value => (value ? parseInt(JSON.parse(value).uptime) : undefined),
        },
        mqtt: {
            http_publish: '/status',
            http_publish_funct: value => (value ? parseInt(JSON.parse(value).uptime) : undefined),
        },
        common: {
            name: 'Device running since',
            type: 'number',
            role: 'value.interval',
            unit: 'sec',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('clock'),
        },
    },
    version: {
        coap: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).fw : undefined),
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).fw : undefined),
        },
        common: {
            name: 'Firmware version',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('chip'),
        },
    },
    versionShort: {
        coap: {
            http_publish: '/settings',
            http_publish_funct: value => {
                const fw = value ? JSON.parse(value).fw : undefined;
                if (!fw) {
                    return undefined;
                }
                const afterSlash = fw.includes('/') ? (fw.split('/').pop() ?? fw) : fw;
                const m = /^(\d+\.\d+\.\d+)/.exec(afterSlash);
                return m ? m[1] : undefined;
            },
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: value => {
                const fw = value ? JSON.parse(value).fw : undefined;
                if (!fw) {
                    return undefined;
                }
                const afterSlash = fw.includes('/') ? (fw.split('/').pop() ?? fw) : fw;
                const m = /^(\d+\.\d+\.\d+)/.exec(afterSlash);
                return m ? m[1] : undefined;
            },
        },
        common: {
            name: 'Firmware version short',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('chip'),
        },
    },
    hostname: {
        coap: {
            init_funct: self => self.getIP(),
        },
        mqtt: {
            init_funct: self => self.getHttpEndpoint(),
        },
        common: {
            name: 'Device IP address or hostname',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    ip: {
        coap: {
            no_display: true,
        },
        mqtt: {
            init_funct: self => self.getIP(),
        },
        common: {
            name: 'Device IP address',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    relayed: {
        coap: {
            no_display: true,
        },
        mqtt: {
            init_value: 0,
        },
        common: {
            name: 'Connection type',
            type: 'number',
            role: 'state',
            read: true,
            write: false,
            def: 0,
            states: {
                0: 'none',
                1: 'range extender',
                2: 'vpn',
            },
        },
    },
    id: {
        coap: {
            init_funct: self => self.getDeviceId(),
        },
        mqtt: {
            init_funct: self => self.getDeviceId(),
        },
        common: {
            name: 'Device ID',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    class: {
        coap: {
            init_funct: self => self.getDeviceClass(),
        },
        mqtt: {
            init_funct: self => self.getDeviceClass(),
        },
        common: {
            name: 'Device class',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    type: {
        coap: {
            init_funct: self => self.getDeviceType(),
        },
        mqtt: {
            init_funct: self => self.getDeviceType(),
        },
        common: {
            name: 'Device type',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    knowledgeBaseUrl: {
        coap: {
            init_funct: self => self.getKnowledgeBaseUrl(),
        },
        mqtt: {
            init_funct: self => self.getKnowledgeBaseUrl(),
        },
        common: {
            name: 'Knowledge base',
            type: 'string',
            role: 'url.blank',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('question'),
        },
    },
    authEnabled: {
        coap: {
            http_publish: '/settings',
            http_publish_funct: (value, self) => {
                const authEnabled = value ? JSON.parse(value)?.login?.enabled : undefined;

                if (!authEnabled && self.config.httppassword) {
                    self.adapter.log.info(
                        `[authEnabled] ${self.getLogInfo()}: This device is not protected via restricted login (see adapter documentation for details)`,
                    );
                }

                return authEnabled;
            },
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: (value, self) => {
                const authEnabled = value ? JSON.parse(value)?.login?.enabled : undefined;

                if (!authEnabled && self.config.httppassword) {
                    self.adapter.log.info(
                        `[authEnabled] ${self.getLogInfo()}: This device is not protected via restricted login (see adapter documentation for details)`,
                    );
                }

                return authEnabled;
            },
        },
        common: {
            name: 'Authentication enabled',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('auth'),
        },
    },
    rssi: {
        coap: {
            http_publish: '/status',
            http_publish_funct: value => (value ? JSON.parse(value)?.wifi_sta?.rssi : 0),
        },
        mqtt: {
            http_publish: '/status',
            http_publish_funct: value => (value ? JSON.parse(value)?.wifi_sta?.rssi : 0),
        },
        common: {
            name: 'Received Signal Strength Indication',
            type: 'number',
            role: 'value',
            unit: 'dBm',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('signal'),
        },
    },
    reboot: {
        coap: {
            http_cmd: '/reboot',
        },
        mqtt: {
            http_cmd: '/reboot',
        },
        common: {
            name: 'Reboot',
            type: 'boolean',
            role: 'button',
            read: false,
            write: true,
        },
    },
    protocol: {
        coap: {
            init_value: 'coap',
        },
        mqtt: {
            init_value: 'mqtt',
        },
        common: {
            name: 'Protocol',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    name: {
        coap: {
            http_publish: '/settings',
            http_publish_funct: async (value, self) =>
                value ? await shellyHelper.setDeviceName(self, JSON.parse(value).name) : undefined,
            http_cmd: '/settings',
            http_cmd_funct: value => ({ name: value }),
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: async (value, self) =>
                value ? await shellyHelper.setDeviceName(self, JSON.parse(value).name) : undefined,
            http_cmd: '/settings',
            http_cmd_funct: value => ({ name: value }),
        },
        common: {
            name: 'Device name',
            type: 'string',
            role: 'info.name',
            read: true,
            write: true,
            icon: shellyHelper.getIcon('signature'),
        },
    },
    'Sys.eco': {
        coap: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).eco_mode_enabled : undefined),
            http_cmd: '/settings',
            http_cmd_funct: value => ({ eco_mode_enabled: value }),
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).eco_mode_enabled : undefined),
            http_cmd: '/settings',
            http_cmd_funct: value => ({ eco_mode_enabled: value }),
        },
        common: {
            name: 'Eco Mode',
            type: 'boolean',
            role: 'switch.setting',
            read: true,
            write: true,
        },
    },
    'Sys.sntp': {
        coap: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).sntp.server : undefined),
            http_cmd: '/settings',
            http_cmd_funct: value => ({ sntp_server: value }),
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).sntp.server : undefined),
            http_cmd: '/settings',
            http_cmd_funct: value => ({ sntp_server: value }),
        },
        common: {
            name: 'SNTP Server',
            type: 'string',
            role: 'text.url',
            read: true,
            write: true,
        },
    },
    'Sys.timezone': {
        coap: {
            http_publish: '/settings',
            http_publish_funct: (value, self) => checkTimezone(value ? JSON.parse(value).timezone : undefined, self),
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: (value, self) => checkTimezone(value ? JSON.parse(value).timezone : undefined, self),
        },
        common: {
            name: 'Timezone',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'Sys.lat': {
        coap: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).lat : undefined),
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).lat : undefined),
        },
        common: {
            name: 'Latitude',
            type: 'number',
            role: 'value.gps.latitude',
            read: true,
            write: false,
        },
    },
    'Sys.lon': {
        coap: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).lng : undefined),
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: value => (value ? JSON.parse(value).lng : undefined),
        },
        common: {
            name: 'Longitude',
            type: 'number',
            role: 'value.gps.longitude',
            read: true,
            write: false,
        },
    },
    'Mqtt.topicPrefix': {
        coap: {
            no_display: true,
        },
        mqtt: {
            http_publish: '/settings',
            http_publish_funct: (value, self) => {
                const result = value ? JSON.parse(value)?.mqtt?.id : undefined;
                if (result && self.getMqttPrefix() && result !== self.getMqttPrefix()) {
                    self.adapter.log.warn(
                        `[Mqtt.topicPrefix] ${self.getLogInfo()}: Configured mqtt topic prefix "${result}" and actual topic prefix "${self.getMqttPrefix()}" do not match. Please check configuration`,
                    );
                }

                return result;
            },
        },
        common: {
            name: 'Topic prefix',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'Mqtt.clientId': {
        coap: {
            no_display: true,
        },
        mqtt: {
            init_funct: self => self.getId(),
            http_publish: '/settings',
            http_publish_funct: (value, self) => self.getId(),
        },
        common: {
            name: 'Client ID',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'Mqtt.connected': {
        coap: {
            no_display: true,
        },
        mqtt: {
            init_value: false,
        },
        common: {
            name: 'MQTT connected',
            type: 'boolean',
            role: 'indicator.reachable',
            read: true,
            write: false,
        },
    },
    connectIp: {
        coap: {
            no_display: true,
        },
        mqtt: {
            init_value: null,
        },
        common: {
            name: 'IP address the device has connected from',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    'Cloud.enabled': {
        coap: {
            http_publish: '/status',
            http_publish_funct: value => (value ? JSON.parse(value)?.cloud?.enabled : undefined),
        },
        mqtt: {
            http_publish: '/status',
            http_publish_funct: value => (value ? JSON.parse(value)?.cloud?.enabled : undefined),
        },
        common: {
            name: 'Cloud Connection',
            type: 'boolean',
            role: 'switch.enable',
            read: true,
            write: false,
        },
    },
};

/**
 * Default, used for all Shelly devices Gen 2+
 * https://shelly-api-docs.shelly.cloud/gen2/
 */
const defaultsgen2: DeviceDefinition = {
    gen: {
        mqtt: {
            init_funct: self => self.getDeviceGen(),
        },
        common: {
            name: 'Device generation',
            type: 'number',
            role: 'state',
            read: true,
            write: false,
            states: {
                1: 'Generation 1',
                2: 'Generation 2',
                3: 'Generation 3',
                4: 'Generation 4',
            },
        },
    },
    online: {
        mqtt: {
            init_funct: self => self.isOnline(),
        },
        common: {
            name: 'Device online',
            type: 'boolean',
            role: 'indicator.reachable',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('wifi'),
        },
    },
    // the inverse of online: the type-detector and the visualizations read the reachability as UNREACH
    // same state name as for Gen 1, deviceStatusUpdate() and setOnlineFalse() only know this one
    unreachable: {
        mqtt: {
            init_funct: self => !self.isOnline(),
        },
        common: {
            name: 'Device unreachable',
            type: 'boolean',
            role: 'indicator.maintenance.unreach',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('wifi'),
        },
    },
    firmware: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetStatus',
            http_publish_funct: value => {
                /*
                "sys": {
                    ...
                    "available_updates": {
                        "stable": {
                            "version": "0.13.0"
                        }
                    }
                }
                */
                if (value) {
                    const valueObj = JSON.parse(value);
                    if (valueObj?.sys?.available_updates?.stable?.version) {
                        return true;
                    }
                }

                return false;
            },
        },
        common: {
            name: 'New firmware available',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    firmwareupdate: {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Shelly.Update',
                    params: { stage: 'stable' },
                });
            },
        },
        common: {
            name: 'Update firmware version',
            type: 'boolean',
            role: 'button',
            read: false,
            write: true,
            icon: shellyHelper.getIcon('update'),
        },
    },
    firmwareupdateProgress: {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const valueObj = JSON.parse(value);
                if (valueObj?.method === 'NotifyEvent' && valueObj?.params?.events) {
                    for (const e in valueObj.params.events) {
                        const event = valueObj.params.events[e];

                        if (typeof event === 'object' && event.component === 'sys' && event.event === 'ota_progress') {
                            return event.progress_percent;
                        }
                    }
                }
                return undefined;
            },
        },
        common: {
            name: 'Firmware update progress',
            type: 'number',
            role: 'value',
            read: true,
            write: false,
            def: 0,
            unit: '%',
        },
    },
    uptime: {
        mqtt: {
            // Status notification - also works if the device is not reachable via HTTP (e.g. behind a range extender)
            mqtt_publish: '<mqttprefix>/status/sys',
            mqtt_publish_funct: value => {
                const uptime = value ? JSON.parse(value)?.uptime : undefined;
                return uptime !== undefined ? parseInt(uptime) : undefined;
            },
            http_publish: '/rpc/Shelly.GetStatus',
            http_publish_funct: value => (value ? parseInt(JSON.parse(value).sys.uptime) : undefined),
        },
        common: {
            name: 'Device running since',
            type: 'number',
            role: 'value.interval',
            unit: 'sec',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('clock'),
        },
    },
    version: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => (value ? JSON.parse(value).fw_id : undefined),
        },
        common: {
            name: 'Firmware version',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('chip'),
        },
    },
    versionShort: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => (value ? (JSON.parse(value).ver ?? undefined) : undefined),
        },
        common: {
            name: 'Firmware version short',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('chip'),
        },
    },
    hostname: {
        mqtt: {
            init_funct: self => self.getHttpEndpoint(),
        },
        common: {
            name: 'Device IP address or hostname',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    ip: {
        mqtt: {
            init_funct: self => self.getIP(),
        },
        common: {
            name: 'Device IP address',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    relayed: {
        mqtt: {
            init_value: 0,
        },
        common: {
            name: 'Connection type',
            type: 'number',
            role: 'state',
            read: true,
            write: false,
            def: 0,
            states: {
                0: 'none',
                1: 'range extender',
                2: 'vpn',
            },
        },
    },
    id: {
        mqtt: {
            init_funct: self => self.getDeviceId(),
        },
        common: {
            name: 'Device ID',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    class: {
        mqtt: {
            init_funct: self => self.getDeviceClass(),
        },
        common: {
            name: 'Device class',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    type: {
        mqtt: {
            init_funct: self => self.getDeviceType(),
        },
        common: {
            name: 'Device type',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    model: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => (value ? JSON.parse(value).model : undefined),
        },
        common: {
            name: 'Device model',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    knowledgeBaseUrl: {
        mqtt: {
            init_funct: self => self.getKnowledgeBaseUrl(),
        },
        common: {
            name: 'Knowledge base',
            type: 'string',
            role: 'url.blank',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('question'),
        },
    },
    authEnabled: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: (value, self) => {
                const authEnabled = value ? JSON.parse(value).auth_en : undefined;

                if (!authEnabled && self.config.httppassword) {
                    self.adapter.log.info(
                        `[authEnabled] ${self.getLogInfo()}: This device is not protected via restricted login (see adapter documentation for details)`,
                    );
                }

                return authEnabled;
            },
        },
        common: {
            name: 'Authentication enabled',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('auth'),
        },
    },
    authDomain: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => (value ? (JSON.parse(value).auth_domain ?? '') : undefined),
        },
        common: {
            name: 'Authentication domain',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    enhancedSecurity: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => (value ? (JSON.parse(value).enhanced_security ?? false) : undefined),
        },
        common: {
            name: 'Enhanced security (HTTPS)',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    mac: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => (value ? JSON.parse(value).mac : undefined),
        },
        common: {
            name: 'MAC address',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    app: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => (value ? JSON.parse(value).app : undefined),
        },
        common: {
            name: 'Application name',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    originalId: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => (value ? JSON.parse(value).id : undefined),
        },
        common: {
            name: 'Original device ID',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    matter: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => {
                const v = value ? JSON.parse(value) : undefined;
                return v && 'matter' in v ? v.matter : undefined;
            },
        },
        common: {
            name: 'Matter support',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    provision: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => {
                const v = value ? JSON.parse(value) : undefined;
                return v && 'provision' in v ? v.provision : undefined;
            },
        },
        common: {
            name: 'Provision status',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    profile: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => {
                const v = value ? JSON.parse(value) : undefined;
                return v && 'profile' in v ? v.profile : undefined;
            },
        },
        common: {
            name: 'Device profile',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    discoverable: {
        mqtt: {
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: value => {
                const v = value ? JSON.parse(value) : undefined;
                return v && 'discoverable' in v ? v.discoverable : undefined;
            },
        },
        common: {
            name: 'Discoverable',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    rssi: {
        mqtt: {
            // Status notification - also works if the device is not reachable via HTTP (e.g. behind a range extender)
            mqtt_publish: '<mqttprefix>/status/wifi',
            mqtt_publish_funct: value => (value ? JSON.parse(value)?.rssi : undefined),
            http_publish: '/rpc/Shelly.GetStatus',
            http_publish_funct: value => (value ? JSON.parse(value).wifi.rssi : undefined),
        },
        common: {
            name: 'Received Signal Strength Indication',
            type: 'number',
            role: 'value',
            unit: 'dBm',
            read: true,
            write: false,
            icon: shellyHelper.getIcon('signal'),
        },
    },
    reboot: {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({ id: self.getNextMsgId(), src: 'iobroker', method: 'Shelly.Reboot' });
            },
        },
        common: {
            name: 'Reboot',
            type: 'boolean',
            role: 'button',
            read: false,
            write: true,
        },
    },
    protocol: {
        mqtt: {
            init_value: 'mqtt',
        },
        common: {
            name: 'Protocol',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    name: {
        mqtt: {
            // Response of Shelly.GetDeviceInfo requested via MQTT - also works if the device is not reachable via HTTP (e.g. behind a range extender)
            mqtt_publish: 'iobroker-init/rpc',
            mqtt_publish_funct: async (value, self) => {
                const result = value ? JSON.parse(value)?.result : undefined;
                // Only the response of Shelly.GetDeviceInfo (contains fw_id) carries the device name
                return result?.fw_id && result.name ? await shellyHelper.setDeviceName(self, result.name) : undefined;
            },
            http_publish: '/rpc/Shelly.GetDeviceInfo',
            http_publish_funct: async (value, self) =>
                value ? await shellyHelper.setDeviceName(self, JSON.parse(value).name) : undefined,
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Sys.SetConfig',
                    params: { config: { device: { name: value } } },
                });
            },
        },
        common: {
            name: 'Device name',
            type: 'string',
            role: 'info.name',
            read: true,
            write: true,
            icon: shellyHelper.getIcon('signature'),
        },
    },
    'Sys.eco': {
        mqtt: {
            http_publish: '/rpc/Sys.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value).device.eco_mode : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Sys.SetConfig',
                    params: { config: { device: { eco_mode: value } } },
                });
            },
        },
        common: {
            name: 'Eco Mode',
            type: 'boolean',
            role: 'switch.setting',
            read: true,
            write: true,
        },
    },
    'Sys.sntp': {
        mqtt: {
            http_publish: '/rpc/Sys.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value).sntp.server : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Sys.SetConfig',
                    params: { config: { sntp: { server: value } } },
                });
            },
        },
        common: {
            name: 'SNTP Server',
            type: 'string',
            role: 'text.url',
            read: true,
            write: true,
        },
    },
    'Sys.timezone': {
        mqtt: {
            http_publish: '/rpc/Sys.GetConfig',
            http_publish_funct: (value, self) => checkTimezone(value ? JSON.parse(value).location.tz : undefined, self),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Sys.SetConfig',
                    params: { config: { location: { tz: value } } },
                });
            },
        },
        common: {
            name: 'Timezone',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    },
    'Sys.lat': {
        mqtt: {
            http_publish: '/rpc/Sys.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value).location.lat : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Sys.SetConfig',
                    params: { config: { location: { lat: value } } },
                });
            },
        },
        common: {
            name: 'Latitude',
            type: 'number',
            role: 'value.gps.latitude',
            read: true,
            write: true,
        },
    },
    'Sys.lon': {
        mqtt: {
            http_publish: '/rpc/Sys.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value).location.lon : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Sys.SetConfig',
                    params: { config: { location: { lon: value } } },
                });
            },
        },
        common: {
            name: 'Longitude',
            type: 'number',
            role: 'value.gps.longitude',
            read: true,
            write: true,
        },
    },
    'Sys.debugEnabled': {
        mqtt: {
            http_publish: '/rpc/Sys.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value).debug.mqtt.enable : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Sys.SetConfig',
                    params: { config: { debug: { mqtt: { enable: value } } } },
                });
            },
        },
        common: {
            name: 'Debug mode',
            type: 'boolean',
            role: 'switch.enable',
            read: true,
            write: true,
        },
    },
    'WiFi.apEnabled': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.ap?.enable : undefined), // e.g. Shelly Wall Display has no AP mode
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'WiFi.SetConfig',
                    params: { config: { ap: { enable: value } } },
                });
            },
        },
        common: {
            name: 'Access point enabled',
            type: 'boolean',
            role: 'switch.enable',
            read: true,
            write: true,
        },
    },
    'WiFi.apSsid': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.ap?.ssid : undefined),
        },
        common: {
            name: 'Access point SSID',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.apIsOpen': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.ap?.is_open : undefined),
        },
        common: {
            name: 'Access point open (no password)',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'WiFi.apRangeExtenderEnabled': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.ap?.range_extender?.enable : undefined),
        },
        common: {
            name: 'Range extender enabled',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'WiFi.staSsid': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.sta?.ssid : undefined),
        },
        common: {
            name: 'Station SSID',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.staIsOpen': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.sta?.is_open : undefined),
        },
        common: {
            name: 'Station open (no password)',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'WiFi.staEnabled': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.sta?.enable : undefined),
        },
        common: {
            name: 'Station enabled',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'WiFi.staIpv4mode': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.sta?.ipv4mode : undefined),
        },
        common: {
            name: 'Station IPv4 mode',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.staIp': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta?.ip ?? '') : undefined),
        },
        common: {
            name: 'Station IP address',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    'WiFi.staNetmask': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta?.netmask ?? '') : undefined),
        },
        common: {
            name: 'Station netmask',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.staGw': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta?.gw ?? '') : undefined),
        },
        common: {
            name: 'Station gateway',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    'WiFi.staDns': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta?.nameserver ?? '') : undefined),
        },
        common: {
            name: 'Station DNS server',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    'WiFi.sta1Ssid': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta1?.ssid ?? '') : undefined),
        },
        common: {
            name: 'Fallback station SSID',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.sta1IsOpen': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.sta1?.is_open : undefined),
        },
        common: {
            name: 'Fallback station open (no password)',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'WiFi.sta1Enabled': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.sta1?.enable : undefined),
        },
        common: {
            name: 'Fallback station enabled',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'WiFi.sta1Ipv4mode': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.sta1?.ipv4mode : undefined),
        },
        common: {
            name: 'Fallback station IPv4 mode',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.sta1Ip': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta1?.ip ?? '') : undefined),
        },
        common: {
            name: 'Fallback station IP address',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    'WiFi.sta1Netmask': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta1?.netmask ?? '') : undefined),
        },
        common: {
            name: 'Fallback station netmask',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.sta1Gw': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta1?.gw ?? '') : undefined),
        },
        common: {
            name: 'Fallback station gateway',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    'WiFi.sta1Dns': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta1?.nameserver ?? '') : undefined),
        },
        common: {
            name: 'Fallback station DNS server',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    'WiFi.roamRssiThr': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.roam?.rssi_thr : undefined),
        },
        common: {
            name: 'Roam RSSI threshold',
            type: 'number',
            role: 'value',
            unit: 'dBm',
            read: true,
            write: false,
        },
    },
    'WiFi.roamInterval': {
        mqtt: {
            http_publish: '/rpc/WiFi.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value)?.roam?.interval : undefined),
        },
        common: {
            name: 'Roam scan interval',
            type: 'number',
            role: 'value.interval',
            unit: 'sec',
            read: true,
            write: false,
        },
    },
    'apClients.count': {
        mqtt: {
            http_publish: '/rpc/WiFi.ListAPClients',
            http_publish_funct: async (value, self) => shellyHelper.updateWifiApClients(self, value),
        },
        common: {
            name: 'AP client count',
            type: 'number',
            role: 'value',
            read: true,
            write: false,
        },
    },
    'WiFi.staIpCurrent': {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const v = JSON.parse(value);
                if (v?.method === 'NotifyStatus' && v?.params?.wifi !== undefined) {
                    return v.params.wifi.sta_ip ?? '';
                }
                return undefined;
            },
            http_publish: '/rpc/WiFi.GetStatus',
            http_publish_funct: value => (value ? (JSON.parse(value)?.sta_ip ?? '') : undefined),
        },
        common: {
            name: 'Current IP address',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    'WiFi.connectionStatus': {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const v = JSON.parse(value);
                if (v?.method === 'NotifyStatus' && v?.params?.wifi !== undefined) {
                    return v.params.wifi.status;
                }
                return undefined;
            },
            http_publish: '/rpc/WiFi.GetStatus',
            http_publish_funct: value => (value ? JSON.parse(value)?.status : undefined),
        },
        common: {
            name: 'Connection status',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.connectedSsid': {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const v = JSON.parse(value);
                if (v?.method === 'NotifyStatus' && v?.params?.wifi !== undefined) {
                    return v.params.wifi.ssid ?? '';
                }
                return undefined;
            },
            http_publish: '/rpc/WiFi.GetStatus',
            http_publish_funct: value => (value ? (JSON.parse(value)?.ssid ?? '') : undefined),
        },
        common: {
            name: 'Connected SSID',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.bssid': {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const v = JSON.parse(value);
                if (v?.method === 'NotifyStatus' && v?.params?.wifi !== undefined) {
                    return v.params.wifi.bssid ?? '';
                }
                return undefined;
            },
            http_publish: '/rpc/WiFi.GetStatus',
            http_publish_funct: value => (value ? (JSON.parse(value)?.bssid ?? '') : undefined),
        },
        common: {
            name: 'BSSID of connected access point',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
    'WiFi.channel': {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const v = JSON.parse(value);
                if (v?.method === 'NotifyStatus' && v?.params?.wifi !== undefined) {
                    return v.params.wifi.channel;
                }
                return undefined;
            },
            http_publish: '/rpc/WiFi.GetStatus',
            http_publish_funct: value => (value ? JSON.parse(value)?.channel : undefined),
        },
        common: {
            name: 'WiFi channel',
            type: 'number',
            role: 'value',
            read: true,
            write: false,
        },
    },
    'WiFi.rssi': {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const v = JSON.parse(value);
                if (v?.method === 'NotifyStatus' && v?.params?.wifi !== undefined) {
                    return v.params.wifi.rssi;
                }
                return undefined;
            },
            http_publish: '/rpc/WiFi.GetStatus',
            http_publish_funct: value => (value ? JSON.parse(value)?.rssi : undefined),
        },
        common: {
            name: 'Signal strength',
            type: 'number',
            role: 'value',
            unit: 'dBm',
            read: true,
            write: false,
        },
    },
    'WiFi.apClientCount': {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const v = JSON.parse(value);
                if (v?.method === 'NotifyStatus' && v?.params?.wifi !== undefined) {
                    return v.params.wifi.ap_client_count;
                }
                return undefined;
            },
            http_publish: '/rpc/WiFi.GetStatus',
            http_publish_funct: value => (value ? JSON.parse(value)?.ap_client_count : undefined),
        },
        common: {
            name: 'AP client count',
            type: 'number',
            role: 'value',
            read: true,
            write: false,
        },
    },
    'Mqtt.topicPrefix': {
        mqtt: {
            http_publish: '/rpc/Mqtt.GetConfig',
            http_publish_funct: (value, self) => {
                const result = value ? JSON.parse(value).topic_prefix : undefined;
                if (result && self.getMqttPrefix() && result !== self.getMqttPrefix()) {
                    self.adapter.log.warn(
                        `[Mqtt.topicPrefix] ${self.getLogInfo()}: Configured mqtt topic prefix "${result}" and actual topic prefix "${self.getMqttPrefix()}" do not match. Please check configuration`,
                    );
                }

                return result;
            },
        },
        common: {
            name: 'Topic prefix',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'Mqtt.rpcNotifications': {
        mqtt: {
            http_publish: '/rpc/Mqtt.GetConfig',
            http_publish_funct: (value, self) => {
                const result = value ? JSON.parse(value).rpc_ntf : undefined;
                if (result === false) {
                    self.adapter.log.warn(
                        `[Mqtt.rpcNotifications] ${self.getLogInfo()}: "RPC Status Notifications" are disabled (see adapter documentation for details)`,
                    );
                }

                return result;
            },
        },
        common: {
            name: 'RPC status notifications enabled',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'Mqtt.statusNotifications': {
        mqtt: {
            http_publish: '/rpc/Mqtt.GetConfig',
            http_publish_funct: (value, self) => {
                const result = value ? JSON.parse(value).status_ntf : undefined;
                if (result === false) {
                    self.adapter.log.warn(
                        `[Mqtt.statusNotifications] ${self.getLogInfo()}: "General Status Notifications" are disabled (see adapter documentation for details)`,
                    );
                }

                return result;
            },
        },
        common: {
            name: 'Generic status notifications enabled',
            type: 'boolean',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'Mqtt.clientId': {
        mqtt: {
            http_publish: '/rpc/Mqtt.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value).client_id : undefined),
        },
        common: {
            name: 'Client ID',
            type: 'string',
            role: 'state',
            read: true,
            write: false,
        },
    },
    'Mqtt.connected': {
        mqtt: {
            init_value: false,
        },
        common: {
            name: 'MQTT connected',
            type: 'boolean',
            role: 'indicator.reachable',
            read: true,
            write: false,
        },
    },
    connectIp: {
        mqtt: {
            init_value: null,
        },
        common: {
            name: 'IP address the device has connected from',
            type: 'string',
            role: 'info.ip',
            read: true,
            write: false,
        },
    },
    'Cloud.enabled': {
        mqtt: {
            http_publish: `/rpc/Cloud.GetConfig`,
            http_publish_funct: value => (value ? JSON.parse(value)?.enable : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Cloud.SetConfig',
                    params: { config: { enable: value } },
                });
            },
        },
        common: {
            name: 'Cloud Connection',
            type: 'boolean',
            role: 'switch.enable',
            read: true,
            write: true,
        },
    },
    'BLE.Event': {
        mqtt: {
            mqtt_publish: `<mqttprefix>/events/ble`,
            mqtt_publish_funct: (value, self) => {
                try {
                    const val = JSON.parse(value);

                    self.adapter
                        .processBleMessage(val)
                        .catch(e => self.adapter.log.warn(`[BLE.Event] Unable process ble message "${value}": "${e}"`));
                    return JSON.stringify(val.payload, null, 2);
                } catch {
                    self.adapter.log.warn(`[BLE.Event] ${self.getLogInfo()}: Unable to parse json payload "${value}"`);

                    return JSON.stringify({ error: 'Unable to parse json' });
                }
            },
        },
        common: {
            name: 'BLE JSON-Payload',
            desc: 'Help: https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/master/docs/en/ble-devices.md',
            type: 'string',
            role: 'json',
            read: true,
            write: false,
        },
    },
    'BLE.scriptVersion': {
        mqtt: {
            // Same topic as BLE.Event - the version of the gateway script is part of every message,
            // so it is known without asking the device.
            mqtt_publish: `<mqttprefix>/events/ble`,
            mqtt_publish_funct: (value, self) => {
                try {
                    return JSON.parse(value).scriptVersion;
                } catch {
                    self.adapter.log.warn(
                        `[BLE.scriptVersion] ${self.getLogInfo()}: Unable to parse json payload "${value}"`,
                    );
                    return undefined;
                }
            },
        },
        common: {
            name: 'Version of the BLE gateway script',
            type: 'string',
            role: 'text',
            read: true,
            write: false,
        },
    },
};

const defaultsgen3 = Object.assign({}, defaultsgen2);
const defaultsgen4 = Object.assign({}, defaultsgen2);

export { defaultsgen1, defaultsgen2, defaultsgen3, defaultsgen4 };
