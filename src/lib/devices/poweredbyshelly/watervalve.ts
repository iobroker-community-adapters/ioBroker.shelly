import type { DeviceDefinition } from '../../deviceTypes';
import * as shellyHelperGen2 from '../gen2-helper';
import * as shellyHelperDynamic from '../dynamic-helper';

/**
 * SHELLY_??? / watervalve
 * Frankever Smart Water Valve FK-V02T
 *
 * https://shelly-api-docs.shelly.cloud/ - not available -
 * https://www.shelly.com/de/products/frankever-smart-water-valve-fk-v02t
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/ShellyX/XT1/SmartWaterValve
 *
 * Component log see https://github.com/iobroker-community-adapters/ioBroker.shelly/issues/1191#issuecomment-3796990498
 *
 */

const watervalve: DeviceDefinition = {};

shellyHelperGen2.addTemperatureSensor(watervalve, 100);

shellyHelperDynamic.addVirtualBoolean(watervalve, 200, 'cr', {});

shellyHelperDynamic.addVirtualButton(watervalve, 200, 'cw', {});
shellyHelperDynamic.addVirtualButton(watervalve, 201, 'cw', {});

shellyHelperDynamic.addVirtualNumber(watervalve, 200, 'crw', { unit: '%', min: 0, max: 100 });

export { watervalve };
