import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Nolu Trigon Gen4 / shellynolutrigon
 *
 * Product code: S4NL-0A11EUT
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen4/ShellyNoluTrigonG4
 * https://www.shelly.com/de/blogs/documentation/nolu-lights
 * https://kb.shelly.cloud/knowledge-base/shelly-nolu-trigon-gen4
 */
const shellynolutrigon: DeviceDefinition = {};

shellyHelperGen2.addLedStrip(shellynolutrigon, 0);
shellyHelperGen2.addInput(shellynolutrigon, 0);
shellyHelperGen2.addInput(shellynolutrigon, 1);
shellyHelperGen2.addInput(shellynolutrigon, 2);

export { shellynolutrigon };
