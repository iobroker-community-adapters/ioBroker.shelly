import type { DeviceDefinition } from '../../deviceTypes';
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

// IRDevice and IRCode are dynamic components (IDs 200-299), created/deleted via device API.
// Static instances are not added here - dynamic initialization from device will be handled separately.

export { shellyirg4 };
