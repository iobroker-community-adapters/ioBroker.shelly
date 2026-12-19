const assert = require('assert');
const { updateWifiApClients, forgetApClients } = require('../build/lib/shelly-helper');

function createClient(deviceId, existingMacs = []) {
    const calls = { view: 0, allObjects: 0, setObject: [], setState: [] };
    const adapter = {
        namespace: 'shelly.0',
        getObjectViewAsync: async (design, search, params) => {
            calls.view++;
            assert.strictEqual(search, 'channel');
            return {
                rows: existingMacs
                    .map(mac => ({ id: `shelly.0.${deviceId}.apClients.${mac}` }))
                    .filter(row => row.id >= params.startkey && row.id <= params.endkey),
            };
        },
        getAdapterObjectsAsync: async () => {
            calls.allObjects++;
            return {};
        },
        setObjectNotExistsAsync: async id => {
            calls.setObject.push(id);
        },
        setStateChangedAsync: async (id, state) => {
            calls.setState.push(`${id}=${state.val}`);
        },
        setState: async (id, state) => {
            calls.setState.push(`${id}=${state.val}`);
        },
    };
    return { calls, client: { adapter, getDeviceId: () => deviceId } };
}

const client = (mac, ip) => ({ mac, ip, ip_static: false, mport: 0, since: 1 });

describe('WiFi AP clients', function () {
    it('reads the existing objects only once and writes nothing while there are no clients', async function () {
        const { calls, client: self } = createClient('shellyplus1#aaaaaaaaaaaa#1');
        for (let i = 0; i < 5; i++) {
            assert.strictEqual(await updateWifiApClients(self, '{"ap_clients":[]}'), 0);
        }
        assert.strictEqual(calls.view, 1);
        assert.strictEqual(calls.allObjects, 0);
        assert.deepStrictEqual(calls.setObject, ['shellyplus1#aaaaaaaaaaaa#1.apClients']);
        assert.deepStrictEqual(calls.setState, []);
    });

    it('creates the objects of a new client once and marks it disconnected once when it is gone', async function () {
        const id = 'shellyplus1#bbbbbbbbbbbb#1';
        const { calls, client: self } = createClient(id);
        const body = JSON.stringify({ ap_clients: [client('AA:BB:CC:DD:EE:FF', '192.168.33.10')] });

        assert.strictEqual(await updateWifiApClients(self, body), 1);
        const created = calls.setObject.length;
        assert.ok(calls.setObject.includes(`${id}.apClients.aabbccddeeff.connected`));
        await updateWifiApClients(self, body);
        assert.strictEqual(calls.setObject.length, created, 'no object calls for a known client');

        calls.setState = [];
        await updateWifiApClients(self, '{"ap_clients":[]}');
        await updateWifiApClients(self, '{"ap_clients":[]}');
        assert.deepStrictEqual(calls.setState, [`${id}.apClients.aabbccddeeff.connected=false`]);
    });

    it('marks clients from before the restart as disconnected and reads them again after forgetApClients()', async function () {
        const id = 'shellyplus1#cccccccccccc#1';
        const { calls, client: self } = createClient(id, ['112233445566']);
        await updateWifiApClients(self, '{"ap_clients":[]}');
        assert.deepStrictEqual(calls.setState, [`${id}.apClients.112233445566.connected=false`]);

        forgetApClients(id);
        await updateWifiApClients(self, '{"ap_clients":[]}');
        assert.strictEqual(calls.view, 2);
    });
});
