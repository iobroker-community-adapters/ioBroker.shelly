const assert = require('node:assert');
const { healthFindings, trackMqttLogin, MQTT_REJECTED_FOR } = require('../build/lib/health');

const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const none = { loginRejected: [], unknownCoap: [], mqttRejected: {} };

describe('Findings for the system health of admin', function () {
    it('reports nothing while all is well', function () {
        assert.deepStrictEqual(healthFindings(none, NOW), []);
    });

    it('reports a device that rejects the login, with its object as subject', function () {
        const [finding] = healthFindings(
            {
                ...none,
                loginRejected: [
                    { id: 'shelly.0.SHSW-1#A4CF12F45A3B#1', name: 'shelly1-A4CF12F45A3B', ip: '192.168.1.20' },
                ],
            },
            NOW,
        );
        assert.strictEqual(finding.check, 'deviceAuthFailed');
        assert.strictEqual(finding.severity, 'error');
        assert.strictEqual(finding.lens, 'devices');
        assert.strictEqual(finding.subject, 'shelly.0.SHSW-1#A4CF12F45A3B#1');
        // the settings of the instance, where the user and the password are
        assert.strictEqual(finding.link, undefined);
        assert.strictEqual(
            finding.message.en,
            'The device "shelly1-A4CF12F45A3B" (192.168.1.20) rejects the user or the password of the restricted login set in the adapter',
        );
    });

    it('remembers rejected MQTT clients until they log in or stop trying', function () {
        const rejected = {};
        trackMqttLogin(rejected, 'shellyplus1-a8032ab12345', '192.168.1.21', 'login', NOW);
        trackMqttLogin(rejected, 'my-shelly', '192.168.1.22', 'unknown', NOW);
        trackMqttLogin(rejected, '', '', 'unknown', NOW);

        const findings = healthFindings({ ...none, mqttRejected: rejected }, NOW + 60_000);
        assert.deepStrictEqual(
            findings.map(f => [f.check, f.severity, f.subject]),
            [
                ['mqttLoginRejected', 'error', 'shellyplus1-a8032ab12345'],
                ['unknownDevice', 'warning', 'my-shelly'],
            ],
        );
        assert.ok(findings[1].link.startsWith('https://'));
        assert.ok(findings[1].message.de.includes('"my-shelly" (192.168.1.22)'), findings[1].message.de);

        // a device that logs in correctly is no longer reported
        trackMqttLogin(rejected, 'shellyplus1-a8032ab12345', '192.168.1.21', 'ok', NOW + 60_000);
        assert.deepStrictEqual(Object.keys(rejected), ['my-shelly']);

        // a client that stopped trying is no longer reported, and forgotten with the next login
        assert.deepStrictEqual(healthFindings({ ...none, mqttRejected: rejected }, NOW + MQTT_REJECTED_FOR + 1), []);
        trackMqttLogin(rejected, 'shellyplus2pm-aabbcc', '192.168.1.23', 'ok', NOW + MQTT_REJECTED_FOR + 1);
        assert.deepStrictEqual(rejected, {});
    });

    it('reports CoAP devices that the adapter does not know, with all texts in all languages', function () {
        const findings = healthFindings(
            {
                ...none,
                unknownCoap: [{ id: 'SHNEW-1#AABBCC#1', name: 'SHNEW-1#AABBCC#1', ip: '192.168.1.30' }],
                loginRejected: [{ id: 'shelly.0.SHPLG-S#123456#1', name: 'shellyplug-s-123456', ip: '192.168.1.31' }],
            },
            NOW,
        );
        assert.deepStrictEqual(
            findings.map(f => [f.check, f.subject]),
            [
                ['deviceAuthFailed', 'shelly.0.SHPLG-S#123456#1'],
                ['unknownDevice', 'SHNEW-1#AABBCC#1'],
            ],
        );
        for (const finding of findings) {
            for (const texts of [finding.title, finding.message]) {
                assert.strictEqual(Object.keys(texts).length, 11);
                assert.ok(Object.values(texts).every(text => text && !text.includes('%s')));
            }
        }
    });
});
