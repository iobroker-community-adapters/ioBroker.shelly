import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Pro 4CB / shellypro4cb / SPCB-04VENEU
 *
 * Circuit breaker (4 pole) with remote control and voltage monitoring.
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen2/ShellyProCB
 * https://kb.shelly.cloud/knowledge-base/shelly-pro-cbs
 */
const shellypro4cb: DeviceDefinition = {};

shellyHelperGen2.addCB(shellypro4cb, 0);

shellyHelperGen2.addVoltmeterSensor(shellypro4cb, 0, false);
shellyHelperGen2.addVoltmeterSensor(shellypro4cb, 1, false);
shellyHelperGen2.addVoltmeterSensor(shellypro4cb, 2, false);

export { shellypro4cb };
