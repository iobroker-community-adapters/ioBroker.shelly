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

function createAdapter(port) {
    return {
        log: { debug: noop, silly: noop, info: noop, warn: noop, error: noop },
        namespace: 'shelly.0',
        isUnloaded: false,
        config: { mqttusername: 'user', mqttpassword: 'secret', port, bind: '127.0.0.1', qos: 1, polltime: 30 },
        deviceStatusUpdate: async () => {},
        mqttConnectionUpdate: async () => {},
        isOnline: () => false,
        delay: ms => new Promise(resolve => setTimeout(resolve, ms)),
    };
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const { BaseClient } = (() => {
    const load = Module._load;
    Module._load = function (request, ...args) {
        if (request === '@iobroker/adapter-core') {
            return { I18n: { getTranslatedObject: text => ({ en: text }), translate: text => text } };
        }
        return load.call(this, request, ...args);
    };
    const mod = require('../build/lib/protocol/base');
    Module._load = load;
    return mod;
})();

/** Client which is offline - httpIoBrokerState() only schedules the next run */
class OfflineClient extends BaseClient {
    constructor(polltime) {
        super(
            'mqtt',
            {
                log: { debug: noop, silly: noop, info: noop, warn: noop, error: noop },
                config: { polltime },
                isOnline: () => false,
                isUnloaded: false,
                deviceStatusUpdate: async () => {},
            },
            {},
            new EventEmitter(),
        );
    }
    getDeviceClass() {
        return 'test';
    }
    getId() {
        return 'test-1';
    }
}

describe('HTTP poll loop', function () {
    it('does not run a busy loop while offline with an invalid poll time', async function () {
        const client = new OfflineClient('');
        let runs = 0;
        const original = client.httpIoBrokerState.bind(client);
        client.httpIoBrokerState = async () => {
            runs++;
            return original();
        };
        await client.httpIoBrokerState();
        await wait(100);
        client.destroy();
        assert.strictEqual(runs, 1);
    });

    it('stops after destroy() and keeps only one scheduled run', async function () {
        const client = new OfflineClient(30);
        await client.httpIoBrokerState();
        const first = client.httpIoBrokerStateTimeout;
        await client.httpIoBrokerState();
        assert.notStrictEqual(client.httpIoBrokerStateTimeout, first);
        client.destroy();
        assert.strictEqual(client.httpIoBrokerStateTimeout, null);
        await client.httpIoBrokerState();
        assert.strictEqual(client.httpIoBrokerStateTimeout, null);
    });

    it('an MQTT connection stops polling at once, even if its teardown has to wait', async function () {
        const server = new MQTTServer(createAdapter(0), {}, new EventEmitter());
        server.listen();
        await new Promise((resolve, reject) => {
            server.server.once('listening', resolve);
            server.server.once('error', reject);
        });
        const socket = net.connect(server.server.address().port, '127.0.0.1');
        try {
            await wait(200);
            // clients is an object today and a Map after #1743
            const client = [
                ...(server.clients instanceof Map ? server.clients.values() : Object.values(server.clients)),
            ][0];
            assert.ok(client, 'the connection must have reached the MQTT server');

            await client.httpIoBrokerState(); // offline: schedules the next run
            assert.ok(client.httpIoBrokerStateTimeout);

            client.initializing = true; // teardown has to wait for the initialization
            const destroying = client.destroy();
            assert.strictEqual(client.httpIoBrokerStateTimeout, null);
            await client.httpIoBrokerState();
            assert.strictEqual(client.httpIoBrokerStateTimeout, null);

            client.initializing = false;
            await destroying;
        } finally {
            socket.destroy();
            server.destroy();
        }
    });

    it('a running poll is neither repeated nor scheduled again after polling was stopped', async function () {
        const client = new OfflineClient(30);
        client.adapter.isOnline = () => true;
        client.httpEndpoint = '127.0.0.1:80';
        client.deviceId = 'TEST#1#1';
        client.http = { '/status': ['s0'], '/settings': ['s1'] };
        client.device = {};
        client.objectHelper = { processObjectQueue: noop };
        let requests = 0;
        let answer;
        client.requestAsync = () => {
            requests++;
            return new Promise(resolve => (answer = resolve));
        };

        const running = client.httpIoBrokerState();
        await wait(10);
        await client.httpIoBrokerState(); // requests a repetition of the running cycle
        client.stopPolling();
        answer('{}');
        await running;

        assert.strictEqual(requests, 1);
        assert.strictEqual(client.httpIoBrokerStateTimeout, null);
        client.destroy();
    });

    it('battery devices do not wait their long poll time until they are online', async function () {
        const client = new OfflineClient(30);
        client.getPollTime = () => 3600;
        await client.httpIoBrokerState();
        assert.strictEqual(client.httpIoBrokerStateTimeout._idleTimeout, 30 * 1000);
        client.destroy();
    });
});
