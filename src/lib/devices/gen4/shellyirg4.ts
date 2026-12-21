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

export { shellyirg4 };
