const { expect } = require('chai');
const { EventEmitter } = require('node:events');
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
const { BaseClient } = require('../build/lib/protocol/base.js');
const datapoints = require('../build/lib/datapoints.js');
Module._load = originalLoad;

const DEVICE_ID = 'shellyplus2pm#abc#1';

/** Creates the objects of a device and returns them by ID, in the order they were created. */
async function createObjects(deviceClass, mode) {
    const objects = new Map();
    const objectHelper = {
        setOrUpdateObject: (id, obj) => objects.set(id, objects.get(id) ?? obj),
        processObjectQueue: callback => callback?.(),
    };
    const log = { silly() {}, debug() {}, info() {}, warn() {}, error() {} };
    const adapter = { namespace: 'shelly.0', config: {}, log, isOnline: () => false };
    const client = new BaseClient('mqtt', adapter, objectHelper, new EventEmitter());
    client.getDeviceId = () => DEVICE_ID;
    client.getDeviceClass = () => deviceClass;
    client.getDeviceType = () => datapoints.getDeviceTypeByClass(deviceClass);
    client.getDeviceMode = () => mode;
    client.getDeviceGen = () => 2;
    await client.createObjects();
    return objects;
}

describe('createObjects', function () {
    it('creates a channel for each favorite position of a cover', async function () {
        const objects = await createObjects('shellyplus2pm', 'cover');

        for (const position of [1, 2, 3]) {
            const id = `Cover0.FavoritePos${position}`;
            expect(objects.get(`${DEVICE_ID}.${id}.GoTo`)?.type).to.equal('state');
            expect(objects.get(`${DEVICE_ID}.${id}`)).to.deep.equal({
                type: 'channel',
                common: { name: `Channel ${id}` },
            });
        }
        expect(objects.get(`${DEVICE_ID}.Cover0`)?.type).to.equal('channel');
    });

    it('creates every parent before its children, for all device classes', async function () {
        for (const deviceClass of Object.keys(datapoints.getAllDeviceDefinitions())) {
            for (const mode of [undefined, 'switch', 'cover']) {
                const ids = [...(await createObjects(deviceClass, mode)).keys()];
                ids.forEach((id, index) => {
                    const parent = id.split('.').slice(0, -1).join('.');
                    if (parent) {
                        expect(ids.indexOf(parent), `${parent} above ${id}`).to.be.within(0, index - 1);
                    }
                });
            }
        }
    });
});
