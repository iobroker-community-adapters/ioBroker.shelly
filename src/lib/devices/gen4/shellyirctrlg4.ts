import type { DeviceDefinition, DynamicComponentsDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';
import * as shellyHelperDynamic from '../dynamic-helper';

/**
 * Shelly IR Controller Gen 4 / shellyirctrlg4
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen4/ShellyIRG4
 * https://kb.shelly.cloud/knowledge-base/shelly-ir-controller-gen4
 */
const shellyirctrlg4: DeviceDefinition = {};

shellyHelperGen2.addIR(shellyirctrlg4, 0);

shellyHelperGen2.addIRUI(shellyirctrlg4);

// Instances are created/deleted on the device, the states are added for the existing ones only
const shellyirctrlg4DynamicComponents: DynamicComponentsDefinition = {
    components: [
        { type: 'irdevice', add: shellyHelperDynamic.addIRDevice },
        { type: 'ircode', add: shellyHelperDynamic.addIRCode },
    ],
    refreshOnEvents: ['code_learned'],
};

export { shellyirctrlg4, shellyirctrlg4DynamicComponents };
