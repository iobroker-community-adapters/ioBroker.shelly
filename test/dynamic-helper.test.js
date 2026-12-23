const { expect } = require('chai');
const i18n = require('../src/i18n/en.json');
const dynamicHelper = require('../build/lib/devices/dynamic-helper.js');

describe('dynamic-helper', function () {
    const self = { getNextMsgId: () => 1 };
    const command = (device, stateId, value) => JSON.parse(device[stateId].mqtt.mqtt_cmd_funct(value, self));

    it('BluTrv: states have translated names and commands address the component', function () {
        const device = {};
        dynamicHelper.addBluTrv(device, 200);
        for (const [id, state] of Object.entries(device)) {
            expect(i18n, id).to.have.property(state.common.name);
        }
        expect(command(device, 'BluTrv200.Name', 'trv')).to.deep.include({
            method: 'BluTrv.SetConfig',
            params: { id: 200, config: { name: 'trv' } },
        });
        expect(command(device, 'BluTrv200.TargetTemperature', 22).params).to.deep.equal({
            id: 200,
            method: 'TRV.SetTarget',
            params: { id: 0, target_C: 22 },
        });
        expect(command(device, 'BluTrv200.Call', '{"method":"X","params":{"a":1}}').params).to.deep.equal({
            id: 200,
            method: 'X',
            params: { a: 1 },
        });
        expect(device['BluTrv200.Battery'].mqtt.mqtt_publish_funct('{"battery":80}')).to.equal(80);
    });

    for (const [type, add] of [
        ['Boolean', dynamicHelper.addVirtualBoolean],
        ['Button', dynamicHelper.addVirtualButton],
        ['Enum', dynamicHelper.addVirtualEnum],
        ['Group', dynamicHelper.addVirtualGroup],
        ['Number', dynamicHelper.addVirtualNumber],
        ['Text', dynamicHelper.addVirtualText],
    ]) {
        it(`${type}: states have translated names and a status topic`, function () {
            const device = {};
            add(device, 201, 'crw', {});

            expect(device).to.include.keys(`${type}201.Name`, `${type}201.Value`);
            for (const [id, state] of Object.entries(device)) {
                expect(i18n, id).to.have.property(state.common.name);
            }
            if (type !== 'Button') {
                expect(device[`${type}201.Value`].mqtt.mqtt_publish).to.equal(
                    `<mqttprefix>/status/${type.toLowerCase()}:201`,
                );
            }
        });
    }

    it('Enum: reads value and options, writes the value', function () {
        const device = {};
        dynamicHelper.addVirtualEnum(device, 200, 'crw', { states: { a: 'A' } });

        expect(device['Enum200.Value'].common.states).to.deep.equal({ a: 'A' });
        expect(device['Enum200.Value'].mqtt.mqtt_publish_funct('{"value":"a"}')).to.equal('a');
        expect(device['Enum200.Options'].mqtt.http_publish_funct('{"options":["a","b"]}')).to.equal('["a","b"]');
        expect(command(device, 'Enum200.Value', 'b')).to.deep.include({
            method: 'Enum.Set',
            params: { id: 200, value: 'b' },
        });
    });

    it('Text: reads value and writes the value', function () {
        const device = {};
        dynamicHelper.addVirtualText(device, 200, 'crw');

        expect(device['Text200.Value'].mqtt.mqtt_publish_funct('{"value":"Miami"}')).to.equal('Miami');
        expect(command(device, 'Text200.Value', 'Sofia')).to.deep.include({
            method: 'Text.Set',
            params: { id: 200, value: 'Sofia' },
        });
    });

    it('Group: value is a JSON list of component keys', function () {
        const device = {};
        dynamicHelper.addVirtualGroup(device, 200, 'crw');

        expect(device['Group200.Value'].mqtt.mqtt_publish_funct('{"value":["boolean:200","enum:200"]}')).to.equal(
            '["boolean:200","enum:200"]',
        );
        expect(command(device, 'Group200.Value', '["boolean:200"]').params).to.deep.equal({
            id: 200,
            value: ['boolean:200'],
        });
        expect(command(device, 'Group200.Value', ['enum:200']).params.value).to.deep.equal(['enum:200']);
    });

    it('read only components have no command', function () {
        for (const add of [dynamicHelper.addVirtualEnum, dynamicHelper.addVirtualText, dynamicHelper.addVirtualGroup]) {
            const device = {};
            add(device, 200, 'cr');
            const value = Object.entries(device).find(([id]) => id.endsWith('.Value'))[1];
            expect(value.common.write).to.be.false;
            expect(value.mqtt.mqtt_cmd).to.be.undefined;
        }
    });
});

describe('dynamic-helper virtual components', function () {
    const datapoints = require('../build/lib/datapoints.js');

    it('adds the states below VIRTUAL.<type><id>', function () {
        const device = {};
        for (const component of dynamicHelper.virtualDynamicComponents) {
            component.add(device, 200);
        }
        expect(device).to.include.keys('VIRTUAL.boolean200.Value', 'VIRTUAL.number200.Name', 'VIRTUAL.button200.Value');
        expect(Object.keys(device).every(id => id.startsWith('VIRTUAL.'))).to.equal(true);
    });

    it('virtual components are supported by Gen2+ devices only', function () {
        expect(datapoints.getDynamicComponents('shellyplus1')?.components.map(c => c.type)).to.include('boolean');
        expect(datapoints.getDynamicComponents('shelly1')).to.equal(undefined);
    });

    it('devices with explicitly defined virtual components keep them', function () {
        expect(datapoints.getDynamicComponents('st1820')).to.equal(undefined);
    });
});
