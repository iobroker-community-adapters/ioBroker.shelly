const assert = require('node:assert');
const crypto = require('node:crypto');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const { BaseClient } = require('../build/lib/protocol/base');

const PASSWORD = 'secret';
const REALM = 'shellytest';

const sha256 = str => crypto.createHash('sha256').update(str).digest('hex');

function parseAuth(header) {
    const result = {};
    header
        .replace(/^Digest\s+/i, '')
        .match(/(\w+)=("[^"]*"|[^,]*)/g)
        .forEach(pair => {
            const eq = pair.indexOf('=');
            result[pair.slice(0, eq)] = pair.slice(eq + 1).replace(/^"|"$/g, '');
        });
    return result;
}

/**
 * Minimal Gen2+ device emulation: digest auth (SHA-256) is verified against the request target
 * which was really received (like the Shelly firmware does it)
 */
function startDevice() {
    const nonce = crypto.randomBytes(8).toString('hex');
    const requests = [];
    const server = http.createServer((req, res) => {
        const auth = req.headers.authorization;
        if (!auth) {
            res.writeHead(401, {
                'WWW-Authenticate': `Digest qop="auth", realm="${REALM}", nonce="${nonce}", algorithm=SHA-256`,
            });
            res.end();
            return;
        }
        const a = parseAuth(auth);
        const ha1 = sha256(`admin:${REALM}:${PASSWORD}`);
        const ha2 = sha256(`${req.method}:${req.url}`);
        const expected = sha256(`${ha1}:${a.nonce}:${a.nc}:${a.cnonce}:auth:${ha2}`);
        requests.push({ url: req.url, uri: a.uri });

        if (a.uri !== req.url || a.response !== expected) {
            res.writeHead(401, {
                'WWW-Authenticate': `Digest qop="auth", realm="${REALM}", nonce="${nonce}", algorithm=SHA-256`,
            });
            res.end();
            return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ value: 6.1, source: 'sys', last_update_ts: 0 }));
    });

    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, requests })));
}

function createClient(port) {
    const adapter = {
        config: { httppassword: PASSWORD, saveHttpResponses: false },
        log: { silly: () => {}, debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    };
    const client = new BaseClient('mqtt', adapter, {}, new EventEmitter());
    client.deviceGen = 3;
    client.httpEndpoint = `127.0.0.1:${port}`;
    return client;
}

describe('Gen2+ HTTP digest auth', function () {
    it('normalizeRequestTarget encodes like the HTTP client', function () {
        assert.strictEqual(
            BaseClient.normalizeRequestTarget('/rpc/Number.GetStatus?owner="service:0"&role="energy_charge"'),
            '/rpc/Number.GetStatus?owner=%22service:0%22&role=%22energy_charge%22',
        );
        assert.strictEqual(
            BaseClient.normalizeRequestTarget('/rpc/Switch.GetStatus?id=0'),
            '/rpc/Switch.GetStatus?id=0',
        );
        assert.strictEqual(BaseClient.normalizeRequestTarget('/rpc/Shelly.GetStatus'), '/rpc/Shelly.GetStatus');
    });

    it('authenticates requests with quoted string parameters (role based components)', async function () {
        const { server, requests } = await startDevice();
        try {
            const client = createClient(server.address().port);
            const body = await client.requestAsync('/rpc/Number.GetStatus?owner="service:0"&role="energy_charge"');
            assert.strictEqual(JSON.parse(body).value, 6.1);
            assert.strictEqual(requests[0].uri, requests[0].url);
        } finally {
            server.close();
        }
    });

    it('authenticates plain requests', async function () {
        const { server } = await startDevice();
        try {
            const client = createClient(server.address().port);
            const body = await client.requestAsync('/rpc/Switch.GetStatus?id=0');
            assert.strictEqual(JSON.parse(body).value, 6.1);
        } finally {
            server.close();
        }
    });
});
