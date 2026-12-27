const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const { BaseClient } = require('../build/lib/protocol/base.js');

describe('HTTP polling of states which are read on change only', function () {
    let client;
    let requests;

    beforeEach(function () {
        requests = [];
        const log = { silly() {}, debug() {}, info() {}, warn() {}, error() {} };
        const objectHelper = { processObjectQueue() {}, setOrUpdateObject() {} };
        client = new BaseClient('mqtt', { config: { polltime: 0 }, log }, objectHelper, new EventEmitter());
        client.isOnline = () => true;
        client.getHttpEndpoint = () => '127.0.0.1:80';
        client.getDeviceId = () => 'shellyirctrlg4#abc#1';
        client.getDeviceClass = () => 'shellyirctrlg4';
        client.requestAsync = async url => {
            requests.push(url);
            return '{}';
        };
        client.device = {
            config: { mqtt: { http_publish_on_change: true }, common: {} },
            status: { mqtt: {}, common: {} },
        };
        client.http = { '/config': ['config'], '/status': ['status'] };
    });

    it('reads configuration only once until it is invalidated', async function () {
        await client.httpIoBrokerState();
        await client.httpIoBrokerState();
        expect(requests).to.deep.equal(['/config', '/status', '/status']);

        client.invalidateHttpStates('/config');
        await client.httpIoBrokerState();
        expect(requests.slice(3)).to.deep.equal(['/config', '/status']);
    });

    it('repeats a running cycle instead of starting a second one', async function () {
        const first = client.httpIoBrokerState();
        const second = client.httpIoBrokerState();
        await Promise.all([first, second]);
        expect(requests).to.deep.equal(['/config', '/status', '/status']);
    });

    it('stops the running cycle if the client is destroyed meanwhile', async function () {
        client.requestAsync = async url => {
            requests.push(url);
            client.destroy(false);
            return '{}';
        };
        await client.httpIoBrokerState();
        expect(requests).to.deep.equal(['/config']);
    });

    it('restarts the running cycle if the objects are created again meanwhile', async function () {
        client.requestAsync = async url => {
            requests.push(url);
            if (url === '/config') {
                client.http = { '/other': ['status'] };
            }
            return '{}';
        };
        await client.httpIoBrokerState();
        expect(requests).to.deep.equal(['/config', '/other']);
    });

    it('reads components and configuration again on refresh', async function () {
        await client.httpIoBrokerState();
        client.refreshDynamicComponents = async () => requests.push('components');
        requests.length = 0;

        await client.refreshConfiguration();
        await new Promise(resolve => setImmediate(resolve));

        expect(requests).to.deep.equal(['components', '/config', '/status']);
    });

    it('detects configuration changes', function () {
        const is = message => client.isConfigChange(JSON.stringify(message));
        expect(is({ method: 'NotifyStatus', params: { sys: { cfg_rev: 3 } } })).to.be.true;
        expect(is({ method: 'NotifyEvent', params: { events: [{ event: 'code_learned' }] } })).to.be.true;
        expect(is({ method: 'NotifyStatus', params: { sys: { uptime: 3 } } })).to.be.false;
    });
});
