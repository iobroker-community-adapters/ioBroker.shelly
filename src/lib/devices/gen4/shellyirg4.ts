import type { DeviceDefinition, DynamicComponentsDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly IR Controller Gen 4 / shellyirg4
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen4/ShellyIRG4
 * https://kb.shelly.cloud/knowledge-base/shelly-ir-controller-gen4
 */
const shellyirg4: DeviceDefinition = {};

shellyHelperGen2.addIR(shellyirg4, 0);

shellyHelperGen2.addIRUI(shellyirg4);

// Instances are created/deleted on the device, the states are added for the existing ones only
const shellyirg4DynamicComponents: DynamicComponentsDefinition = {
    components: [
        { type: 'irdevice', add: shellyHelperGen2.addIRDevice },
        { type: 'ircode', add: shellyHelperGen2.addIRCode },
    ],
    refreshOnEvents: ['code_learned'],
};

export { shellyirg4, shellyirg4DynamicComponents };
