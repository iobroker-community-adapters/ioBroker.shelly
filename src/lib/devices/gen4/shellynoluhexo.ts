import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Nolu Hexo Gen4 / shellynoluhexo
 *
 * Product code: S4NL-0A11EUH
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen4/ShellyNoluHexoG4
 * https://www.shelly.com/de/blogs/documentation/nolu-lights
 * https://kb.shelly.cloud/knowledge-base/shelly-nolu-hexo-gen4
 */
const shellynoluhexo: DeviceDefinition = {};

shellyHelperGen2.addLedStrip(shellynoluhexo, 0);
shellyHelperGen2.addInput(shellynoluhexo, 0);
shellyHelperGen2.addInput(shellynoluhexo, 1);
shellyHelperGen2.addInput(shellynoluhexo, 2);

export { shellynoluhexo };
