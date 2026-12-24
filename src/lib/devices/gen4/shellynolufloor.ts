import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Nolu Floor Gen4 / shellynolufloor
 *
 * Product code: S4NL-0A12EUF
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen4/ShellyNoluFloorG4
 * https://www.shelly.com/de/blogs/documentation/nolu-lights
 * https://kb.shelly.cloud/knowledge-base/shelly-nolu-floor-gen4
 */
const shellynolufloor: DeviceDefinition = {};

shellyHelperGen2.addLedStrip(shellynolufloor, 0);
shellyHelperGen2.addInput(shellynolufloor, 0);

export { shellynolufloor };
