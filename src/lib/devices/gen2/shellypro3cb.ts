import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Pro 3CB / shellypro3cb / SPCB-03VENEU
 *
 * Circuit breaker (3 pole) with remote control and voltage monitoring.
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen2/ShellyProCB
 * https://kb.shelly.cloud/knowledge-base/shelly-pro-cbs
 */
const shellypro3cb: DeviceDefinition = {};

shellyHelperGen2.addCB(shellypro3cb, 0);

shellyHelperGen2.addVoltmeterSensor(shellypro3cb, 0, false);
shellyHelperGen2.addVoltmeterSensor(shellypro3cb, 1, false);
shellyHelperGen2.addVoltmeterSensor(shellypro3cb, 2, false);

export { shellypro3cb };
