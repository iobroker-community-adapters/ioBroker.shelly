import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Nolu Neonix Gen4 / shellyneonixg4
 *
 * Product code: S4IC-0A1PWWMIC
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen4/ShellyNoluNeonixG4
 * https://www.shelly.com/de/blogs/documentation/nolu-lights
 * https://kb.shelly.cloud/knowledge-base/shelly-nolu-neonix-gen4
 */
const shellyneonixg4: DeviceDefinition = {};

shellyHelperGen2.addLedStrip(shellyneonixg4, 0);
shellyHelperGen2.addInput(shellyneonixg4, 0);

export { shellyneonixg4 };
