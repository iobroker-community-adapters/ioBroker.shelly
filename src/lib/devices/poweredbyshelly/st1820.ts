import type { DeviceDefinition } from '../../deviceTypes';
// import * as shellyHelperGen2 from '../gen2-helper';
import * as shellyHelperDynamic from '../dynamic-helper';

/**
 * SHELLY_PBS_ST_ST1820 / st1820
 * Shelly LinkedGo smartes Heizungsthermostat
 *
 * https://shelly-api-docs.shelly.cloud/ - not available -
 * https://www.shelly.com/de/blogs/documentation/ - not available -
 *
 */

// NOTE: This is only a temporary basic implemention to aid gathering more information

const st1820: DeviceDefinition = {};

shellyHelperDynamic.addVirtualBoolean(st1820, 200, 'crw', {}); // Anti-freeze
shellyHelperDynamic.addVirtualBoolean(st1820, 201, 'crw', {}); // Child lock
shellyHelperDynamic.addVirtualBoolean(st1820, 202, 'crw', {}); // Enable thermostat

shellyHelperDynamic.addVirtualNumber(st1820, 200, 'cr', { unit: '%', min: 0, max: 100 }); // Current humidity
shellyHelperDynamic.addVirtualNumber(st1820, 201, 'cr', { unit: 'C/F' }); // Current temperature
shellyHelperDynamic.addVirtualNumber(st1820, 202, 'crw', { unit: 'C/F' }); // Target temperature

export { st1820 };
