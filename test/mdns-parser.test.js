const { expect } = require('chai');
const Module = require('node:module');

// The device manager needs a js-controller installation, a minimal stub is enough for these tests
const originalLoad = Module._load;
Module._load = function (request, ...args) {
    if (request === '@iobroker/adapter-core') {
        return { I18n: {} };
    }
    if (request === '@iobroker/dm-utils') {
        return { DeviceManagement: class {} };
    }
    return originalLoad.call(this, request, ...args);
};
const { default: DeviceManagement } = require('../build/lib/deviceManager.js');
Module._load = originalLoad;

const parse = (bytes, offset) => DeviceManagement.prototype.parseDnsName(Buffer.from(bytes), offset);
const label = text => [text.length, ...Buffer.from(text)];

describe('mDNS name parser', function () {
    it('reads a plain name', function () {
        const bytes = [...label('shelly1'), ...label('local'), 0, 0xff];
        expect(parse(bytes, 0)).to.deep.equal({ name: 'shelly1.local', nextOffset: 15 });
    });

    it('follows pointers to prior names', function () {
        // 0: "local", 7: "http" + pointer to 0, 14: "shelly1" + pointer to 7
        const bytes = [...label('local'), 0, ...label('http'), 0xc0, 0, ...label('shelly1'), 0xc0, 7, 0xff];
        expect(parse(bytes, 14)).to.deep.equal({ name: 'shelly1.http.local', nextOffset: 24 });
    });

    // Synchronous code, a test timeout could not stop it - so only the number of read accesses is limited
    const limited = bytes => {
        let reads = 0;
        return new Proxy(Buffer.from(bytes), {
            get(target, key) {
                if (typeof key === 'string' && /^\d+$/.test(key) && ++reads > 1000) {
                    throw new Error('endless loop');
                }
                const value = target[key];
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
    };

    it('ends for a pointer to itself', function () {
        const result = DeviceManagement.prototype.parseDnsName(limited([0xc0, 0]), 0);
        expect(result).to.deep.equal({ name: '', nextOffset: 2 });
    });

    it('ends for a pointer to the start of the same name', function () {
        const result = DeviceManagement.prototype.parseDnsName(limited([...label('a'), 0xc0, 0]), 0);
        expect(result.nextOffset).to.equal(4);
    });

    it('ends for pointers to each other', function () {
        const result = DeviceManagement.prototype.parseDnsName(limited([0xc0, 2, 0xc0, 0]), 2);
        expect(result.nextOffset).to.equal(4);
    });
});
