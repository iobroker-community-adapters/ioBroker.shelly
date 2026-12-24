import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Nolu Mosaic Gen4 / shellynolumosaic
 *
 * Product code: S4NL-0A11EUM
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen4/ShellyNoluMosaicG4
 * https://www.shelly.com/de/blogs/documentation/shelly-nolu-mosaic-gen4
 * https://kb.shelly.cloud/knowledge-base/shelly-nolu-mosaic-gen4
 */
const shellynolumosaic: DeviceDefinition = {};

shellyHelperGen2.addLedStrip(shellynolumosaic, 0);
shellyHelperGen2.addInput(shellynolumosaic, 0);

export { shellynolumosaic };
