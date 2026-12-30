import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Pro 1CB / shellypro1cb / SPCB-01VENEU
 *
 * Circuit breaker (1 pole) with remote control and voltage monitoring.
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen2/ShellyProCB
 * https://kb.shelly.cloud/knowledge-base/shelly-pro-cbs
 */
const shellypro1cb: DeviceDefinition = {};

shellyHelperGen2.addCB(shellypro1cb, 0);

shellyHelperGen2.addVoltmeterSensor(shellypro1cb, 0, false);

export { shellypro1cb };
