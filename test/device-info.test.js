const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const net = require('node:net');
const Module = require('node:module');
const mqttConnection = require('mqtt-connection');

// The protocol modules import @iobroker/adapter-core, which needs a js-controller installation.
// Only I18n is used by them, so a minimal stub is enough for these unit tests.
const originalLoad = Module._load;
Module._load = function (request, ...args) {
    if (request === '@iobroker/adapter-core') {
        return { I18n: { getTranslatedObject: text => ({ en: text }), translate: text => text } };
    }
    return originalLoad.call(this, request, ...args);
};
const { MQTTServer } = require('../build/lib/protocol/mqtt');
Module._load = originalLoad;

const noop = () => {};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

describe('Device information of battery powered devices', function () {
    this.timeout(10000);
    let server;
    let socket;
    let values;
    let errors;

    afterEach(function () {
        socket?.destroy();
        server?.destroy();
    });

    /** Opens a connection and returns the MQTTClient of the server for it - HTTP requests to the device fail */
    async function openConnection() {
        values = {};
        errors = [];
        const adapter = {
            log: { debug: noop, silly: noop, info: noop, warn: noop, error: text => errors.push(text) },
            namespace: 'shelly.0',
            isUnloaded: false,
            config: { mqttusername: 'user', mqttpassword: 'secret', port: 0, bind: '127.0.0.1', qos: 0, polltime: 30 },
            isOnline: () => true,
            deviceStatusUpdate: async () => {},
            getObjectAsync: async () => null,
            getStateAsync: async () => null,
            setState: async () => {},
            mqttConnectionUpdate: async () => {},
            getStatesAsync: async () => ({}),
            getAdapterObjectsAsync: async () => ({}),
            delay: wait,
        };
        const objectHelper = {
            setOrUpdateObject: (id, _obj, _preserve, value) => {
                if (value !== undefined) {
                    values[id] = value;
                }
            },
            processObjectQueue: callback => callback(),
        };
        server = new MQTTServer(adapter, objectHelper, new EventEmitter());
        server.listen();
        await new Promise((resolve, reject) => {
            server.server.once('listening', resolve);
            server.server.once('error', reject);
        });
        socket = net.connect(server.server.address().port, '127.0.0.1');
        await new Promise(resolve => socket.once('connect', resolve));
        await wait(100);
        const client = (server.clients instanceof Map ? [...server.clients.values()] : Object.values(server.clients))[0];
        assert.ok(client, 'the connection must have reached the MQTT server');
        client.requestAsync = async () => {
            throw new Error('timeout');
        };
        return client;
    }

    /** Creates a client whose objects exist, without the CONNECT of the device */
    async function createClient(clientId, type = 'mqtt') {
        const client = await openConnection();
        client.id = clientId;
        client.type = type;
        client.mqttprefix = clientId;
        await client.createObjects();
        return client;
    }

    const publish = (client, topic, payload) =>
        client.processPublishPacket({ topic, payload: Buffer.from(JSON.stringify(payload)) });

    it('Gen 2+: a device which sleeps again after the answer via MQTT is known completely', async function () {
        const prefix = 'shellyhtg3-innertemp';
        const id = 'shellyhtg3#innertemp#1';
        const answers = {
            'Shelly.GetDeviceInfo': {
                name: null,
                id: 'shellyhtg3-aabbccddeeff',
                mac: 'AABBCCDDEEFF',
                model: 'S3SN-0U12A',
                gen: 3,
                fw_id: '20250924-062722/1.7.1-gd336f31',
                ver: '1.7.1',
                app: 'HTG3',
                auth_en: true,
                auth_domain: 'shellyhtg3-aabbccddeeff',
            },
            'Shelly.GetStatus': {
                sys: { mac: 'AABBCCDDEEFF', uptime: 2, available_updates: { stable: { version: '1.8.0' } } },
                wifi: { sta_ip: '192.0.2.10', status: 'got ip', rssi: -56 },
            },
        };
        await openConnection();
        const device = mqttConnection(socket);
        device.on('publish', packet => {
            if (packet.topic !== `${prefix}/rpc`) {
                return;
            }
            const { id: requestId, src, method } = JSON.parse(packet.payload.toString());
            const payload = JSON.stringify({ id: requestId, src: prefix, dst: src, result: answers[method] });
            device.publish({ topic: `${src}/rpc`, payload, qos: 0 });
            if (method === 'Shelly.GetStatus') {
                socket.end();
            }
        });
        device.connect({
            protocolId: 'MQTT',
            protocolVersion: 4,
            clientId: prefix,
            username: 'user',
            password: 'secret',
            keepalive: 60,
            will: { topic: `${prefix}/online`, payload: 'false', qos: 0, retain: false },
        });
        for (let i = 0; i < 80 && values[`${id}.rssi`] === undefined; i++) {
            await wait(100);
        }

        assert.strictEqual(values[`${id}.mac`], 'AABBCCDDEEFF');
        assert.strictEqual(values[`${id}.model`], 'S3SN-0U12A');
        assert.strictEqual(values[`${id}.app`], 'HTG3');
        assert.strictEqual(values[`${id}.originalId`], 'shellyhtg3-aabbccddeeff');
        assert.strictEqual(values[`${id}.versionShort`], '1.7.1');
        assert.strictEqual(values[`${id}.uptime`], 2);
        assert.strictEqual(values[`${id}.rssi`], -56);
        assert.strictEqual(values[`${id}.firmware`], true);
        assert.deepStrictEqual(errors, []);
    });

    it('Gen 2+: an error as answer changes nothing', async function () {
        const client = await createClient('shellyhtg3-innertemp');
        const before = { ...values };

        await publish(client, 'iobroker-init/rpc', { id: 1, error: { code: 404, message: 'No handler' } });

        assert.deepStrictEqual(values, before);
        assert.deepStrictEqual(errors, []);
    });

    it('Gen 1: the MAC address is taken from the announcement', async function () {
        const client = await createClient('shellyflood-AABBCCDDEEFF');

        await publish(client, 'shellies/announce', {
            id: 'shellyflood-AABBCCDDEEFF',
            model: 'SHWT-1',
            mac: 'AABBCCDDEEFF',
            ip: '192.0.2.11',
            new_fw: false,
            fw_ver: '20211022-124538/v1.11.6',
        });

        assert.strictEqual(values['SHWT-1#AABBCCDDEEFF#1.mac'], 'AABBCCDDEEFF');
        assert.deepStrictEqual(errors, []);
    });

    for (const type of ['mqtt', 'coap']) {
        it(`Gen 1: the MAC address is taken from the settings (${type})`, async function () {
            const client = await createClient('shellyrgbw2-DDEEFF', type);

            await client.updateHttpStates(
                '/settings',
                JSON.stringify({
                    device: { type: 'SHRGBW2', mac: 'AABBCCDDEEFF', hostname: 'shellyrgbw2-DDEEFF' },
                    mqtt: { id: 'shellyrgbw2-DDEEFF' },
                    login: { enabled: true },
                    fw: '20230913-113259/v1.14.0',
                }),
            );

            assert.strictEqual(values['SHRGBW2#DDEEFF#1.mac'], 'AABBCCDDEEFF');
        });
    }
});
