import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Nolu Bars Gen4 / shellynolubars
 *
 * Product code: S4NL-0A11EUB
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen4/ShellyNoluBarsG4
 * https://www.shelly.com/de/blogs/documentation/nolu-lights
 * https://kb.shelly.cloud/knowledge-base/shelly-nolu-bars-gen4
 */
const shellynolubars: DeviceDefinition = {};

shellyHelperGen2.addLedStrip(shellynolubars, 0);
shellyHelperGen2.addInput(shellynolubars, 0);
shellyHelperGen2.addInput(shellynolubars, 1);
shellyHelperGen2.addInput(shellynolubars, 2);

export { shellynolubars };
