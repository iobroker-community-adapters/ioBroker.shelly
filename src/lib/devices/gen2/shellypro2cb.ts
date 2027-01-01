import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';

/**
 * Shelly Pro 2CB / shellypro2cb / SPCB-02VENEU
 *
 * Circuit breaker (2 pole) with remote control and voltage monitoring.
 *
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen2/ShellyProCB
 * https://kb.shelly.cloud/knowledge-base/shelly-pro-cbs
 */
const shellypro2cb: DeviceDefinition = {};

shellyHelperGen2.addCB(shellypro2cb, 0);

shellyHelperGen2.addVoltmeterSensor(shellypro2cb, 0, false);
shellyHelperGen2.addVoltmeterSensor(shellypro2cb, 1, false);

export { shellypro2cb };
