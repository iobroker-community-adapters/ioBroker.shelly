const { expect } = require('chai');

const {
    BleGatewayAdapterRepeatFilter,
    bleGatewayAdapterDefaultInstance,
    bleGatewayAdapterFilter,
    bleGatewayAdapterSubscriptionId,
    convertBleGatewayPacket,
    getBleGatewayAdapterInstance,
} = require('../build/lib/ble-gateway-adapter');
const { BleGatewayClient } = require('../build/lib/ble-gateway-client');
const { BleDecoder } = require('../build/lib/ble-decoder');
const { bleGatewayScriptCode } = require('../build/lib/ble-gateway-script');

/** BTHome v2 advertisement of a BLU Button: packet id 42, battery 100 %, button 1 pressed once */
const BUTTON_PAYLOAD = '44002a01643a01';

/**
 * A packet as delivered by the ble-gateway client (binary fields are Buffers).
 *
 * @param overrides fields to replace
 */
function makePacket(overrides) {
    return {
        subscriptionId: bleGatewayAdapterSubscriptionId,
        address: 'aa:bb:cc:dd:ee:ff',
        addressType: 'public',
        rssi: -67,
        ts: 1717000000000,
        serviceData: [{ uuid: 'fcd2', data: Buffer.from(BUTTON_PAYLOAD, 'hex') }],
        ...overrides,
    };
}

/**
 * The `convertToHex()` function of the Shelly script, which creates the payload of a script message.
 */
function getScriptConvertToHex() {
    const match = /function convertToHex\(str\) \{[\s\S]*?\n\}/.exec(bleGatewayScriptCode);
    expect(match, 'convertToHex not found in the Shelly script').to.be.an('array');
    // `h` is not declared in the script - declare it here, so it does not leak into the global scope
    return new Function(`let h;\n${match[0]}\nreturn convertToHex;`)();
}

describe('Test BLE gateway adapter (ble-gateway)', function () {
    it('Subscribes to the BTHome service data, like the Shelly script', function () {
        expect(bleGatewayAdapterFilter).to.deep.equal({ serviceUuids: ['fcd2'] });
        expect(bleGatewayScriptCode).to.include("const BTHOME_SVC_ID_STR = 'fcd2';");
    });

    it('Converts a BTHome packet into a BLE message', function () {
        expect(convertBleGatewayPacket(makePacket(), 'ble-gateway.0')).to.deep.equal({
            src: 'ble-gateway.0',
            srcAdapter: 'ble-gateway',
            srcBle: { mac: 'aa:bb:cc:dd:ee:ff', rssi: -67 },
            payload: BUTTON_PAYLOAD,
        });
    });

    it('Drops repeated advertisements within the time window only', function () {
        const filter = new BleGatewayAdapterRepeatFilter(5000);
        const first = convertBleGatewayPacket(makePacket(), 'ble-gateway.0');
        const next = convertBleGatewayPacket(
            makePacket({ serviceData: [{ uuid: 'fcd2', data: Buffer.from('44002b01643a01', 'hex') }] }),
            'ble-gateway.0',
        );
        const otherDevice = convertBleGatewayPacket(makePacket({ address: '11:22:33:44:55:66' }), 'ble-gateway.0');

        expect(filter.isRepeat(first, 1000)).to.equal(false);
        expect(filter.isRepeat(first, 3000)).to.equal(true); // repetition
        expect(filter.isRepeat(otherDevice, 3000)).to.equal(false); // same payload, other device
        expect(filter.isRepeat(next, 3500)).to.equal(false); // new packet id
        expect(filter.isRepeat(first, 4000)).to.equal(false); // payload changed back
        expect(filter.isRepeat(first, 9000)).to.equal(false); // window passed since 4000
    });

    it('Uses the configured instance as source', function () {
        expect(convertBleGatewayPacket(makePacket(), 'ble-gateway.1').src).to.equal('ble-gateway.1');
    });

    it('Writes the MAC address in lower case, like a Shelly', function () {
        const message = convertBleGatewayPacket(makePacket({ address: 'AA:BB:CC:DD:EE:0F' }), 'ble-gateway.0');
        expect(message.srcBle.mac).to.equal('aa:bb:cc:dd:ee:0f');
    });

    it('Creates the same payload as the Shelly script', function () {
        const convertToHex = getScriptConvertToHex();
        const data = Buffer.from('4400ff01643a0102fe00f0ffff', 'hex');
        // The Shelly passes the service data to the script as binary string
        const scriptPayload = convertToHex(String.fromCharCode(...data));

        const message = convertBleGatewayPacket(makePacket({ serviceData: [{ uuid: 'fcd2', data }] }), 'ble-gateway.0');
        expect(message.payload).to.equal(scriptPayload);
    });

    it('The payload can be decoded as BTHome', function () {
        const message = convertBleGatewayPacket(makePacket(), 'ble-gateway.0');
        const decoded = new BleDecoder().unpack(Buffer.from(message.payload, 'hex'));

        expect(decoded).to.deep.equal({
            encryption: false,
            BTHome_version: 2,
            pid: 42,
            battery: 100,
            button_1: 1,
        });
    });

    it('Keeps the payload of an encrypted device unchanged', function () {
        // device information 0x45 = BTHome v2, trigger based, encrypted
        const encrypted = '45a1b2c3d4e5f6070809000102030405';
        const message = convertBleGatewayPacket(
            makePacket({ serviceData: [{ uuid: 'fcd2', data: Buffer.from(encrypted, 'hex') }] }),
            'ble-gateway.0',
        );

        expect(message.payload).to.equal(encrypted);
        expect(new BleDecoder().unpack(Buffer.from(message.payload, 'hex')).encryption).to.equal(true);
    });

    it('Finds the BTHome service data in the long UUID form and in upper case', function () {
        for (const uuid of ['0000fcd2-0000-1000-8000-00805f9b34fb', 'FCD2', '0000FCD2-0000-1000-8000-00805F9B34FB']) {
            const message = convertBleGatewayPacket(
                makePacket({ serviceData: [{ uuid, data: Buffer.from(BUTTON_PAYLOAD, 'hex') }] }),
                'ble-gateway.0',
            );
            expect(message, uuid).to.not.equal(null);
            expect(message.payload, uuid).to.equal(BUTTON_PAYLOAD);
        }
    });

    it('Uses only the BTHome service data if the device sends several', function () {
        const message = convertBleGatewayPacket(
            makePacket({
                serviceData: [
                    { uuid: 'fe95', data: Buffer.from('3020', 'hex') },
                    { uuid: 'fcd2', data: Buffer.from(BUTTON_PAYLOAD, 'hex') },
                ],
            }),
            'ble-gateway.0',
        );
        expect(message.payload).to.equal(BUTTON_PAYLOAD);
    });

    it('Ignores packets without BTHome service data', function () {
        const packets = [
            null,
            undefined,
            makePacket({ serviceData: undefined }),
            makePacket({ serviceData: [] }),
            makePacket({ serviceData: [{ uuid: 'fe95', data: Buffer.from('3020', 'hex') }] }),
            // 0xfcd2 as part of another 128 bit UUID is not BTHome
            makePacket({
                serviceData: [{ uuid: '1234fcd2-0000-1000-8000-00805f9b34fb', data: Buffer.from('44', 'hex') }],
            }),
            // the script does not forward empty service data either (no payload)
            makePacket({ serviceData: [{ uuid: 'fcd2', data: Buffer.alloc(0) }] }),
            makePacket({ address: '' }),
        ];
        for (const packet of packets) {
            expect(convertBleGatewayPacket(packet, 'ble-gateway.0'), JSON.stringify(packet)).to.equal(null);
        }
    });

    it('Reads the instance from the configuration', function () {
        expect(bleGatewayAdapterDefaultInstance).to.equal('ble-gateway.0');
        expect(getBleGatewayAdapterInstance('ble-gateway.2')).to.equal('ble-gateway.2');
        expect(getBleGatewayAdapterInstance(' ble-gateway.1 ')).to.equal('ble-gateway.1');
        expect(getBleGatewayAdapterInstance('system.adapter.ble-gateway.3')).to.equal('ble-gateway.3');
        expect(getBleGatewayAdapterInstance('')).to.equal('ble-gateway.0');
        expect(getBleGatewayAdapterInstance(undefined)).to.equal('ble-gateway.0');
        expect(getBleGatewayAdapterInstance(null)).to.equal('ble-gateway.0');
        expect(getBleGatewayAdapterInstance(1)).to.equal('ble-gateway.0');
    });

    it('Converts a blePacket message of the gateway (HEX on the wire) via the client', async function () {
        const sent = [];
        const adapter = {
            log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
            sendTo: (instance, command, message, callback) => {
                sent.push({ instance, command, message });
                callback?.({ ok: true });
            },
            subscribeForeignStatesAsync: async () => {},
            unsubscribeForeignStatesAsync: async () => {},
            getForeignStateAsync: async () => ({ val: true }),
        };
        const client = new BleGatewayClient(adapter, 'ble-gateway.0');
        const messages = [];

        await client.subscribe(bleGatewayAdapterSubscriptionId, bleGatewayAdapterFilter, packet =>
            messages.push(convertBleGatewayPacket(packet, 'ble-gateway.0')),
        );
        expect(sent[0]).to.deep.equal({
            instance: 'ble-gateway.0',
            command: 'subscribe',
            message: {
                subscriptionId: bleGatewayAdapterSubscriptionId,
                filter: { serviceUuids: ['fcd2'] },
                minIntervalMs: undefined,
            },
        });

        const consumed = client.handleMessage({
            command: 'blePacket',
            message: {
                subscriptionId: bleGatewayAdapterSubscriptionId,
                address: 'aa:bb:cc:dd:ee:ff',
                addressType: 'public',
                rssi: -71,
                ts: 1717000000000,
                serviceUuids: ['fcd2'],
                serviceData: [{ uuid: 'fcd2', data: BUTTON_PAYLOAD }],
            },
        });
        expect(consumed).to.equal(true);
        expect(messages).to.deep.equal([
            {
                src: 'ble-gateway.0',
                srcAdapter: 'ble-gateway',
                srcBle: { mac: 'aa:bb:cc:dd:ee:ff', rssi: -71 },
                payload: BUTTON_PAYLOAD,
            },
        ]);

        // Other messages are not consumed by the client
        expect(client.handleMessage({ command: 'dm:instanceInfo', message: {} })).to.equal(false);

        await client.destroy();
        expect(sent[sent.length - 1]).to.deep.equal({
            instance: 'ble-gateway.0',
            command: 'unsubscribe',
            message: {},
        });
    });
});
