import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Nolu Floor / shellynolufloor
 *
 * Floor lamp with addressable LED strip, light effects and audio reactive mode
 * Product code: S4NL-0A12EUF
 *
 * https://shelly-api-docs.shelly.cloud/gen2/
 * https://kb.shelly.cloud/knowledge-base/shelly-nolu-floor
 */
const shellynolufloor: DeviceDefinition = {};

shellyHelperGen2.addLedStrip(shellynolufloor, 0);

shellyHelperGen2.addInput(shellynolufloor, 0);

export { shellynolufloor };
