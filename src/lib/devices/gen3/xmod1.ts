import type { DeviceDefinition, DynamicComponentsDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly X Mod1 / xmod1 / S3MX-0A
 *
 * Embeddable module with a total of 8 inputs and on/off outputs (no power metering), supports DS18B20 and DHT22 sensors.
 *
 * NOTE: The device-id is the product prefix of the product configuration (JWS) applied to the module.
 *       'xmod1' is reported if the prefix is 'XMOD1', some modules report 'shellyxmod1'. For any other prefix the MQTT client-id of the module
 *       has to be changed to 'xmod1-<something unique>'.
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/ShellyX/XMOD1
 */
const xmod1: DeviceDefinition = {};

shellyHelperGen2.addPlusAddon(xmod1);

/** First id used by the components of the sensor add-on, those are added by addPlusAddon() */
const FIRST_ADDON_ID = 100;

function addModuleInput(deviceObj: DeviceDefinition, inputId: number): void {
    if (inputId < FIRST_ADDON_ID) {
        shellyHelperGen2.addInput(deviceObj, inputId);
    }
}

function addModuleSwitch(deviceObj: DeviceDefinition, switchId: number): void {
    if (switchId < FIRST_ADDON_ID) {
        shellyHelperGen2.addSwitch(deviceObj, switchId, false);
    }
}

// The number of inputs and outputs is part of the product configuration, the states are added for the existing ones only
const xmod1DynamicComponents: DynamicComponentsDefinition = {
    components: [
        { type: 'input', add: addModuleInput },
        { type: 'switch', add: addModuleSwitch },
    ],
    includeStatic: true,
};

export { xmod1, xmod1DynamicComponents };
