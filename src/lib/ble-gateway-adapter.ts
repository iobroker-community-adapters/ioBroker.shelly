/**
 * Reception of Shelly BLU (BTHome) advertisements through the ioBroker adapter "ble-gateway", which owns
 * the Bluetooth controller of the ioBroker host and shares the received advertisements with other
 * adapters. Not to be confused with `ble-gateway-script.ts`, the "ioBroker BLE Gateway" script on a
 * Shelly Gen2+ device: both deliver the same kind of message to `processBleMessage()`, so decoding,
 * encryption keys, objects and states are shared.
 */
import type { BleGatewayFilter, BleGatewayPacket } from './ble-gateway-client';

/** Instance of the ble-gateway adapter used if none is configured */
export const bleGatewayAdapterDefaultInstance = 'ble-gateway.0';

/** Service UUID of BTHome. The Shelly script forwards only this service data as well. */
export const bthomeServiceUuid = 'fcd2';

/** ID of the subscription at the ble-gateway adapter */
export const bleGatewayAdapterSubscriptionId = 'bthome';

/** All devices which send BTHome service data - the same devices the Shelly script forwards */
export const bleGatewayAdapterFilter: BleGatewayFilter = { serviceUuids: [bthomeServiceUuid] };

/**
 * A BLE message as handled by `processBleMessage()`: the fields of a message of the Shelly script,
 * but without the script information.
 */
export interface BleGatewayAdapterMessage {
    /** Instance of the ble-gateway adapter which received the advertisement (instead of the ID of a Shelly) */
    src: string;
    /** Marks a message of the ble-gateway adapter - a message of the Shelly script has a `scriptVersion` instead */
    srcAdapter: 'ble-gateway';
    srcBle: {
        /** MAC address of the BLE device, lower case like the one reported by a Shelly */
        mac: string;
        rssi: number;
    };
    /** BTHome service data as HEX string */
    payload: string;
}

/** Time within which an identical advertisement of the same device is dropped (milliseconds) */
export const bleGatewayAdapterRepeatWindowMs = 5000;

/**
 * Drops repeated advertisements before they reach `processBleMessage()`. The ble-gateway adapter scans
 * all the time and delivers every repetition of an advertisement, while the Shelly script scans only
 * about a third of the time. A repetition carries the same payload (incl. the same packet id), so it
 * would only cost object and state operations before the packet id check discards it.
 */
export class BleGatewayAdapterRepeatFilter {
    private readonly lastPayloads = new Map<string, { payload: string; ts: number }>();

    /**
     * @param windowMs time within which an identical payload of the same device is a repetition
     */
    constructor(private readonly windowMs: number = bleGatewayAdapterRepeatWindowMs) {}

    /**
     * Whether the message repeats the last one of the same device within the time window
     *
     * @param message converted advertisement
     * @param now current time in milliseconds
     */
    isRepeat(message: BleGatewayAdapterMessage, now: number = Date.now()): boolean {
        const mac = message.srcBle.mac;
        const last = this.lastPayloads.get(mac);
        if (last && last.payload === message.payload && now - last.ts < this.windowMs) {
            return true;
        }

        if (!last && this.lastPayloads.size >= 1000) {
            // Forget devices which have not been seen within the window (e.g. devices of the neighbours)
            for (const [key, value] of this.lastPayloads) {
                if (now - value.ts >= this.windowMs) {
                    this.lastPayloads.delete(key);
                }
            }
        }
        this.lastPayloads.set(mac, { payload: message.payload, ts: now });

        return false;
    }
}

/**
 * Instance of the ble-gateway adapter from the configuration, e.g. `ble-gateway.0`
 *
 * @param configured value of the instance setting
 */
export function getBleGatewayAdapterInstance(configured: unknown): string {
    const instance = typeof configured === 'string' ? configured.trim().replace(/^system\.adapter\./, '') : '';

    return instance || bleGatewayAdapterDefaultInstance;
}

/**
 * Whether a service UUID (short or long form) is the one of BTHome
 *
 * @param uuid service UUID as reported by the ble-gateway adapter
 */
function isBthomeServiceUuid(uuid: string | undefined): boolean {
    const normalized = (uuid || '').toLowerCase().replace(/[^0-9a-f]/g, '');

    return normalized === bthomeServiceUuid || normalized === `0000${bthomeServiceUuid}00001000800000805f9b34fb`;
}

/**
 * Convert an advertisement received by the ble-gateway adapter into a BLE message for
 * `processBleMessage()`. Returns `null` if the advertisement has no BTHome service data.
 *
 * @param packet advertisement as delivered by the ble-gateway client
 * @param gatewayInstance instance of the ble-gateway adapter, e.g. `ble-gateway.0`
 */
export function convertBleGatewayPacket(
    packet: BleGatewayPacket | null | undefined,
    gatewayInstance: string,
): BleGatewayAdapterMessage | null {
    if (!packet?.address) {
        return null;
    }

    const serviceData = packet.serviceData?.find(sd => isBthomeServiceUuid(sd.uuid));
    if (!serviceData?.data?.length) {
        return null;
    }

    return {
        src: gatewayInstance,
        srcAdapter: 'ble-gateway',
        srcBle: {
            mac: packet.address.toLowerCase(),
            rssi: packet.rssi,
        },
        payload: serviceData.data.toString('hex'),
    };
}
