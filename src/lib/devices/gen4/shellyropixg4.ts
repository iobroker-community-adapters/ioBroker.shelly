import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Nolu Ropix Gen4 / shellyropixg4
 *
 * Product code: S4IC-0A1PWW
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen4/ShellyNoluRopixG4
 * https://www.shelly.com/de/blogs/documentation/shelly-nolu-ropix-gen4
 * https://kb.shelly.cloud/knowledge-base/shelly-nolu-ropix-gen4
 */
const shellyropixg4: DeviceDefinition = {};

shellyHelperGen2.addLedStrip(shellyropixg4, 0);
shellyHelperGen2.addInput(shellyropixg4, 0);

export { shellyropixg4 };
