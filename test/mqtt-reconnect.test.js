const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const net = require('node:net');
const Module = require('node:module');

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

const ID = 'shellyplus2pm-aabbccddeeff';
const DEVICE_ID = 'shellyplus2pm#aabbccddeeff#1';

let updates = [];

function createAdapter() {
    updates = [];
    return {
        log: { debug: noop, silly: noop, info: noop, warn: noop, error: noop },
        namespace: 'shelly.0',
        isUnloaded: false,
        config: { mqttusername: 'user', mqttpassword: 'secret', port: 0, bind: '127.0.0.1', qos: 1, polltime: 30 },
        deviceStatusUpdate: async (id, status) => updates.push(`status ${id} ${status}`),
        mqttConnectionUpdate: async (id, connected) => updates.push(`mqtt ${id} ${connected}`),
        isOnline: () => false,
        delay: ms => new Promise(resolve => setTimeout(resolve, ms)),
    };
}

describe('MQTT reconnect', function () {
    this.timeout(10000);
    let server;
    const sockets = [];

    beforeEach(async function () {
        server = new MQTTServer(createAdapter(), {}, new EventEmitter());
        server.listen();
        await new Promise((resolve, reject) => {
            server.server.once('listening', resolve);
            server.server.once('error', reject);
        });
    });

    afterEach(function () {
        sockets.splice(0).forEach(socket => socket.destroy());
        server?.destroy();
    });

    /** @returns all MQTTClients of the server (object or Map, see #1743) */
    function allClients() {
        return server.clients instanceof Map ? [...server.clients.values()] : Object.values(server.clients);
    }

    /** Opens a connection and returns the MQTTClient of the server for it, already identified as the device */
    async function connectDevice() {
        const before = new Set(allClients());
        const socket = net.connect(server.server.address().port, '127.0.0.1');
        sockets.push(socket);
        await new Promise(resolve => socket.once('connect', resolve));
        await wait(100);
        const client = allClients().find(c => !before.has(c));
        assert.ok(client, 'the connection must have reached the MQTT server');
        client.id = ID;
        client.deviceId = DEVICE_ID;
        // like a successful CONNECT with valid credentials
        client.authenticated = true;
        client.constructor._registerRun(client);
        return { socket, client };
    }

    it('an old connection which closes after the new one does not set the device offline', async function () {
        const oldConnection = await connectDevice();
        const newConnection = await connectDevice(); // replaces (and destroys) the old client
        oldConnection.socket.destroy(); // the old connection closes after the new one
        await wait(300);

        assert.deepStrictEqual(updates, []);
        assert.strictEqual(newConnection.client.isCurrentClient(), true);
    });

    it('the current connection still sets the device offline when it closes', async function () {
        const connection = await connectDevice();
        connection.socket.destroy();
        await wait(300);

        assert.ok(updates.includes(`mqtt ${DEVICE_ID} false`), JSON.stringify(updates));
        assert.ok(updates.includes(`status ${DEVICE_ID} false`), JSON.stringify(updates));
    });
});
