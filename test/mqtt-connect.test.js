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

let statusUpdates = [];

function createAdapter() {
    statusUpdates = [];
    return {
        log: { debug: noop, silly: noop, info: noop, warn: noop, error: noop },
        namespace: 'shelly.0',
        isUnloaded: false,
        config: { mqttusername: 'user', mqttpassword: 'secret', port: 0, bind: '127.0.0.1', qos: 1, polltime: 30 },
        deviceStatusUpdate: async (id, status) => statusUpdates.push(`status ${id} ${status}`),
        mqttConnectionUpdate: async (id, connected) => statusUpdates.push(`mqtt ${id} ${connected}`),
        isOnline: () => false,
        delay: ms => new Promise(resolve => setTimeout(resolve, ms)),
    };
}

describe('MQTT connect', function () {
    this.timeout(10000);
    let server;
    let socket;

    beforeEach(async function () {
        server = new MQTTServer(createAdapter(), {}, new EventEmitter());
        server.listen();
        await new Promise((resolve, reject) => {
            server.server.once('listening', resolve);
            server.server.once('error', reject);
        });
        socket = net.connect(server.server.address().port, '127.0.0.1');
        await new Promise(resolve => socket.once('connect', resolve));
    });

    afterEach(function () {
        socket?.destroy();
        server?.destroy();
    });

    /** @returns the MQTTClient object of the server for the test connection */
    function serverClient() {
        const clients = server.clients instanceof Map ? [...server.clients.values()] : Object.values(server.clients);
        return clients[0];
    }

    it('a refused connection gets CONNACK 4 and is closed', async function () {
        const client = mqttConnection(socket);
        const connack = new Promise(resolve => client.once('connack', resolve));
        const closed = new Promise(resolve => socket.once('close', resolve));

        client.connect({
            protocolId: 'MQTT',
            protocolVersion: 4,
            clientId: 'shellyplus1pm-aabbccddeeff',
            username: 'user',
            password: 'wrong',
            keepalive: 60,
        });

        // packets right after the refused CONNECT are not answered either
        const answers = [];
        for (const type of ['suback', 'unsuback', 'pingresp']) {
            client.on(type, () => answers.push(type));
        }
        client.subscribe({ messageId: 1, subscriptions: [{ topic: '#', qos: 0 }] });
        client.unsubscribe({ messageId: 2, unsubscriptions: ['#'] });
        client.pingreq();

        assert.strictEqual((await connack).returnCode, 4);
        await Promise.race([closed, wait(2000).then(() => assert.fail('connection was not closed'))]);
        assert.deepStrictEqual(answers, []);
    });

    it('packets before a successful connect are ignored', async function () {
        const client = mqttConnection(socket);
        await wait(100);
        const mqttClient = serverClient();
        assert.ok(mqttClient, 'the connection must have reached the MQTT server');
        mqttClient.processPublishQueue = async () => {};

        const answers = [];
        for (const type of ['suback', 'unsuback', 'pingresp', 'pubrel', 'pubcomp']) {
            client.on(type, () => answers.push(type));
        }
        client.publish({ topic: 'shellyplus1pm-aabbccddeeff/events/rpc', payload: '{}', qos: 0 });
        client.subscribe({ messageId: 1, subscriptions: [{ topic: '#', qos: 0 }] });
        client.unsubscribe({ messageId: 2, unsubscriptions: ['#'] });
        client.pingreq();
        await wait(200);

        assert.strictEqual(mqttClient.publishQueue.length, 0);
        assert.deepStrictEqual(answers, []);
    });

    it('a refused connection does not change the states of the device', async function () {
        const client = mqttConnection(socket);
        const closed = new Promise(resolve => socket.once('close', resolve));
        client.connect({
            protocolId: 'MQTT',
            protocolVersion: 4,
            clientId: 'shellyplus1pm-aabbccddeeff',
            username: 'user',
            password: 'wrong',
            keepalive: 60,
        });
        await closed;
        await wait(200);

        assert.deepStrictEqual(statusUpdates, []);
    });

    it('a refused peer which keeps its side open is closed as well', async function () {
        socket.destroy();
        await wait(100);
        const serverSide = new Promise(resolve => server.server.once('connection', resolve));
        socket = net.connect({ port: server.server.address().port, host: '127.0.0.1', allowHalfOpen: true });
        await new Promise(resolve => socket.once('connect', resolve));
        socket.on('end', () => {}); // do not end the own side when the server ends
        const serverSocket = await serverSide;
        const client = mqttConnection(socket);
        client.connect({
            protocolId: 'MQTT',
            protocolVersion: 4,
            clientId: 'shellyplus1pm-aabbccddeeff',
            username: 'user',
            password: 'wrong',
            keepalive: 60,
        });
        await wait(500);

        assert.strictEqual(serverSocket.destroyed, true, 'the server side must be closed completely');
    });
});
