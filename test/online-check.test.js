const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const Module = require('node:module');

let reachable = false;

class AdapterStub extends EventEmitter {
    constructor() {
        super();
        this.config = {};
        this.log = { silly() {}, debug() {}, info() {}, warn() {}, error() {} };
    }
    setTimeout() {}
    clearTimeout() {}
    async getObjectAsync() {}
}

// The adapter itself needs a js-controller installation, a minimal stub is enough for these tests
const originalLoad = Module._load;
Module._load = function (request, ...args) {
    if (request === '@iobroker/adapter-core') {
        return { Adapter: AdapterStub, I18n: {} };
    }
    if (request === '@iobroker/dm-utils') {
        return { DeviceManagement: class {} };
    }
    if (request === 'tcp-ping') {
        return { probe: (_host, _port, callback) => callback(undefined, reachable) };
    }
    return originalLoad.call(this, request, ...args);
};
delete require.cache[require.resolve('../build/main.js')];
const createAdapter = require('../build/main.js');
Module._load = originalLoad;

const DEVICE_ID = 'SHSW-25#aabbccddeeff#1';

describe('Online check', function () {
    let adapter;
    let client;
    let disconnects;

    async function check(times) {
        for (let i = 0; i < times; i++) {
            await adapter.onlineCheck();
        }
    }

    async function connect() {
        client = {
            destroy: async () => {
                disconnects++;
                client = undefined;
            },
        };
        await adapter.mqttConnectionUpdate(DEVICE_ID, true);
    }

    beforeEach(function () {
        reachable = false;
        client = undefined;
        disconnects = 0;
        adapter = createAdapter({});
        adapter.getAllDeviceIds = async () => [DEVICE_ID];
        adapter.getStateAsync = async id => (id.endsWith('.hostname') ? { val: '127.0.0.1' } : undefined);
        adapter.deviceStatusUpdate = async () => {};
        adapter.serverMqtt = { getClientByDeviceId: () => client };
    });

    it('disconnects a connected device after 3 failures in a row', async function () {
        await connect();
        await check(2);
        expect(disconnects).to.equal(0);
        await check(1);
        expect(disconnects).to.equal(1);
    });

    it('does not count failures while the device is not connected', async function () {
        await check(10);
        await connect();
        await check(2);
        expect(disconnects).to.equal(0);
        await check(1);
        expect(disconnects).to.equal(1);
    });

    it('does not use old failures while a new connection is initializing', async function () {
        await check(10);
        client = { destroy: async () => disconnects++ }; // visible before mqttConnectionUpdate()
        await check(1);
        expect(disconnects).to.equal(0);
    });

    it('starts from zero after a reconnect between two checks', async function () {
        await connect();
        await check(2);
        await adapter.mqttConnectionUpdate(DEVICE_ID, false);
        await connect();
        await check(1);
        expect(disconnects).to.equal(0);
    });

    it('starts from zero after a successful check', async function () {
        await connect();
        await check(2);
        reachable = true;
        await check(1);
        reachable = false;
        await check(2);
        expect(disconnects).to.equal(0);
    });

    it('never disconnects with threshold 0', async function () {
        adapter.config.pingFailureThreshold = 0;
        await connect();
        await check(10);
        expect(disconnects).to.equal(0);
    });
});
