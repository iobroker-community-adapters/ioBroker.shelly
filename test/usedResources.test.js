const assert = require('node:assert');
const { registerTcpPort } = require('../build/lib/usedResources');

/** An adapter with the functions of js-controller 8, which records the registrations and the warnings */
function fakeAdapter({ feature = true, refuse = false, withApi = true } = {}) {
    const adapter = {
        registered: [],
        warnings: [],
        log: { warn: message => adapter.warnings.push(message) },
    };
    if (withApi) {
        adapter.supportsFeature = name => feature && name === 'CONTROLLER_USED_RESOURCES';
        adapter.registerUsedResource = async (type, data) => {
            if (refuse) {
                throw new Error('refused');
            }
            adapter.registered.push({ type, data });
        };
    }
    return adapter;
}

describe('Test used resources', function () {
    it('registers the TCP port with the bind address', async function () {
        const adapter = fakeAdapter();
        assert.strictEqual(await registerTcpPort(adapter, 1882, '0.0.0.0'), true);
        assert.deepStrictEqual(adapter.registered, [{ type: 'tcpPort', data: { port: 1882, bind: '0.0.0.0' } }]);
    });

    it('registers the TCP port without an empty bind address', async function () {
        const adapter = fakeAdapter();
        assert.strictEqual(await registerTcpPort(adapter, 1882, ' '), true);
        assert.deepStrictEqual(adapter.registered, [{ type: 'tcpPort', data: { port: 1882 } }]);
    });

    it('registers nothing with a js-controller older than 8', async function () {
        const adapter = fakeAdapter({ withApi: false });
        assert.strictEqual(await registerTcpPort(adapter, 1882, '0.0.0.0'), false);
        assert.deepStrictEqual(adapter.registered, []);
    });

    it('registers nothing if js-controller keeps no registry', async function () {
        const adapter = fakeAdapter({ feature: false });
        assert.strictEqual(await registerTcpPort(adapter, 1882, '0.0.0.0'), false);
        assert.deepStrictEqual(adapter.registered, []);
    });

    it('only warns if js-controller refuses the port', async function () {
        const adapter = fakeAdapter({ refuse: true });
        assert.strictEqual(await registerTcpPort(adapter, 1882, '0.0.0.0'), false);
        assert.strictEqual(adapter.warnings.length, 1);
    });
});
