import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';
import * as shellyHotfixesGen2 from '../gen2-hotfixes';

/**
 * Shelly Pro 2 PM / shellypro2pm
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen2/ShellyPro2PM
 */
const shellypro2pm: DeviceDefinition = {
    'Sys.deviceMode': {
        mqtt: {
            init_funct: self => self.getDeviceMode(),
            http_publish: '/rpc/Sys.GetConfig',
            http_publish_funct: value => (value ? JSON.parse(value).device.profile : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Shelly.SetProfile',
                    params: { name: value },
                });
            },
        },
        common: {
            name: 'Mode / Profile',
            type: 'string',
            role: 'state',
            read: true,
            write: true,
            states: {
                switch: 'relay',
                cover: 'shutter',
            },
        },
    },
};

shellyHelperGen2.addSwitch(shellypro2pm, 0, true);
shellyHelperGen2.addSwitch(shellypro2pm, 1, true);

// Firmware bug: the switch output is reported outdated/inverted on the status topic
// right after a change (see issue #1318). Derive it from the NotifyStatus message instead.
shellyHotfixesGen2.fixMqttOutdatedSwitchStatus(shellypro2pm, 0);
shellyHotfixesGen2.fixMqttOutdatedSwitchStatus(shellypro2pm, 1);

shellyHelperGen2.addInput(shellypro2pm, 0);
shellyHelperGen2.addInput(shellypro2pm, 1);

shellyHelperGen2.addCover(shellypro2pm, 0, true);

shellyHelperGen2.addPlusAddon(shellypro2pm, 8);

export { shellypro2pm };
