const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const net = require('node:net');
const Module = require('node:module');
const mqttConnection = require('mqtt-connection');

// The protocol modules import @iobroker/adapter-core, which needs a js-controller installation.
// The CoAP listener would open a UDP port, so it is replaced as well.
const originalLoad = Module._load;
Module._load = function (request, ...args) {
    if (request === '@iobroker/adapter-core') {
        return { I18n: { getTranslatedObject: text => ({ en: text }), translate: text => text } };
    }
    if (request === 'shelly-iot') {
        return class extends EventEmitter {
            listen() {}
        };
    }
    return originalLoad.call(this, request, ...args);
};
for (const file of ['coap', 'mqtt']) {
    delete require.cache[require.resolve(`../build/lib/protocol/${file}`)];
}
const { CoAPServer } = require('../build/lib/protocol/coap');
const { MQTTServer } = require('../build/lib/protocol/mqtt');
Module._load = originalLoad;

const PASSWORD = 'top-secret';

describe('Passwords in the log', function () {
    let server;
    let socket;
    let messages;
    let adapter;

    beforeEach(function () {
        messages = [];
        const log = message => messages.push(message);
        adapter = {
            log: { silly: log, debug: log, info: log, warn: log, error: log },
            config: {
                httpusername: 'admin',
                httppassword: PASSWORD,
                mqttusername: 'user',
                mqttpassword: 'other',
                port: 0,
                bind: '127.0.0.1',
            },
            deviceStatusUpdate: async () => {},
            mqttConnectionUpdate: async () => {},
        };
    });

    afterEach(function () {
        socket?.destroy();
        server?.destroy();
        server = socket = undefined;
    });

    it('are masked in the options of the CoAP listener', function () {
        new CoAPServer(adapter, {}, new EventEmitter()).listen();
        expect(messages.join('\n')).to.include('"password":"***"');
        expect(messages.join('\n')).not.to.include(PASSWORD);
    });

    it('are masked in the CONNECT packet of an MQTT client', async function () {
        server = new MQTTServer(adapter, {}, new EventEmitter());
        server.listen();
        await new Promise(resolve => server.server.once('listening', resolve));
        socket = net.connect(server.server.address().port, '127.0.0.1');
        await new Promise(resolve => socket.once('connect', resolve));

        const client = mqttConnection(socket);
        client.connect({
            protocolId: 'MQTT',
            protocolVersion: 4,
            clientId: 'shellyplus1pm-aabbccddeeff',
            username: 'user',
            password: PASSWORD,
            keepalive: 60,
        });
        await new Promise(resolve => client.once('connack', resolve));

        const log = messages.join('\n');
        expect(log).to.include('"password":"***"');
        expect(log).not.to.include(PASSWORD);
        expect(log).not.to.include([...Buffer.from(PASSWORD)].join(',')); // a Buffer is logged as byte list
    });
});
