import type { DeviceDefinition, DynamicComponentsDefinition } from '../../deviceTypes';
import * as shellyHelperDynamic from '../dynamic-helper';
/**
 * Shelly BLU Gateway Gen3 / shellyblugwg3
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen3/ShellyBluGwG3
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen3/ShellyBluGwG3/#blutrvcall
 */
const shellyblugwg3: DeviceDefinition = {};

// Instances are created/deleted on the device, the states are added for the existing ones only
const shellyblugwg3DynamicComponents: DynamicComponentsDefinition = {
    components: [{ type: 'blutrv', add: shellyHelperDynamic.addBluTrvCall }],
};

export { shellyblugwg3, shellyblugwg3DynamicComponents };
