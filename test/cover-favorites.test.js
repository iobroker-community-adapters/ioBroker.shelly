const { expect } = require('chai');
const datapoints = require('../build/lib/datapoints.js');

describe('cover favorite positions', function () {
    it('sends the stored position of the pressed favorite button', async function () {
        const device = datapoints.getAllDeviceDefinitions().shellyplus2pm;
        const stored = { 1: 10, 2: 50, 3: 90 };
        const self = {
            getDeviceId: () => 'device',
            getNextMsgId: () => 1,
            adapter: {
                getStateAsync: async id => ({ val: stored[/FavoritePos(\d)\.Pos$/.exec(id)[1]] }),
            },
        };

        for (const [position, pos] of Object.entries(stored)) {
            const command = await device[`Cover0.FavoritePos${position}.GoTo`].mqtt.mqtt_cmd_funct(true, self);
            expect(JSON.parse(command).params, `favorite ${position}`).to.deep.equal({ id: 0, pos });
        }
    });
});
