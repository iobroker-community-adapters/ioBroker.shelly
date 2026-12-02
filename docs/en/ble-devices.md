![Logo](../../admin/shelly.png)

# ioBroker.shelly

This is the English documentation - [🇩🇪 German version](../de/ble-devices.md)

You have to create a new script (see below) on a Plus or Pro device (Gen 2+) to get Events in this state as JSON: `shelly.0.<device>.BLE.Event`.

Alternatively (or additionally) the Bluetooth controller of the ioBroker host can receive the BLE devices through the [ble-gateway adapter](#receiving-through-the-ble-gateway-adapter).

Devices status of all known BLE-Devices will be collected in `shelly.0.ble.<macAddress>`. *Feel free to change the name of the device object to identify the device.*

Since adapter version 7.1.0 you will get a list of all devices (JSON object) which received the Bluetooth message in `shelly.0.ble.<macAddress>.receivedBy`. Example format:

```json
{
  "shelly1pmminig3-3030f9e512ac": {
    "rssi": -49,
    "ts": 1714383830316
  },
  "shellypmminig3-84fce63c5d7c": {
    "rssi": -39,
    "ts": 1714383830416
  }
}
```

If a BLE device restarts (it begins again with a low packet id and sends its device information), the time is stored in `shelly.0.ble.<macAddress>.lastRestart` and a warning is logged. Frequent restarts, e.g. on every button press, usually indicate a weak battery.

### Video tutorials for shelly BLE on Youtube (german)

- https://www.youtube.com/watch?v=qOjEFsCjhLg 
- https://www.youtube.com/watch?v=FubPHOsktbU

### Requirements

- A custom script on the Shelly Gen2+ Device (see below, just copy/paste) - or the [ble-gateway adapter](#receiving-through-the-ble-gateway-adapter)
- Shelly BLU device
- The correct script version for the used adapter version

| Adapter version                                                                                                 | Script version |
|-----------------------------------------------------------------------------------------------------------------|----------------|
| [>= 12.0.0](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v12.0.0/docs/en/ble-devices.md) | v1.4           |
| [>= 11.0.0](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v11.0.0/docs/en/ble-devices.md) | v1.3           |
| [>= 10.3.0](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v10.3.0/docs/en/ble-devices.md) | v1.2           |
| [>= 10.2.0](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v10.2.0/docs/en/ble-devices.md) | v1.1           |
| [>= 10.0.0](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v10.1.0/docs/en/ble-devices.md) | v1.0           |
| [>= 9.1.0](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v9.1.0/docs/en/ble-devices.md)   | v0.5           |
| [>= 8.2.1](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v8.2.1/docs/en/ble-devices.md)   | v0.4           |
| [>= 8.0.0](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v8.0.0/docs/en/ble-devices.md)   | v0.3           |
| [>= 6.8.0](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v6.8.0/docs/en/ble-devices.md)   | v0.2           |
| [>= 6.6.0](https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/v6.6.0/docs/en/ble-devices.md)   | v0.1           |

*Since script version v1.0 the processing of the ble message has been migrated to ioBroker. Older versions may not run on Gen3 devices, since they need more resources to unpack the Bluetooth messages.*

**NOTE:** Bluetooth scanning is not supported on Gen4 devices running the Zigbee firmware (Zigbee mode), see https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/BLE/#bluetooth-scan. The BLE gateway script will fail with `Cannot read property 'Start' of undefined`. Use the standard (WiFi) firmware on devices which should act as BLE gateway.

## Encryption

Encryption is supported since adapter version >10.0.0

- Use the Shelly Debug App (e.g. on an Android smart phone) to encrypt the device
- Copy the encryption key
- Raise a new BLE event to generate the required states
- Save the encryption key in `shelly.0.ble.<macAddress>.encryptionKey` (with `ack: false`)

After that, the next BLE event can be decrypted.

## Enable Bluetooth

**IMPORTANT**
Do not forget to enable the Bluetooth functionality at the Shelly device to be used as a gateway.

## Installation from the adapter

The script does not have to be copied by hand. In the device manager of the adapter every online Gen2+ device offers the action **Install or update the BLE gateway script**: it enables Bluetooth on the device if required, uploads the script and starts it. An already installed script with the current version is left untouched.

Above the device list the instance action **Update BLE scripts** updates the script on all devices which already have it installed - useful after an adapter update which needs a newer script version.

The version of the script running on a device is shown in the device details and in the state `shelly.0.<device>.BLE.scriptVersion`, as soon as the device has forwarded a BLE message.

## JavaScript (Shelly Scripting)

Add this script in the Shelly Scripting section of a Shelly Plus or Pro device (Gen 2+) and start it (or use the device manager, see above):

```javascript
// v1.4.0
const SCRIPT_VERSION = '1.4.0';
const BTHOME_SVC_ID_STR = 'fcd2';

let SHELLY_ID = undefined;

function convertToHex(str) {
    let hex = '';
    for (let i = 0; i < str.length; i++) {
        h = str.charCodeAt(i).toString(16);
        hex += ('00' + h).slice(-2);
    }
    return hex;
}

// Callback for the BLE scanner object
function bleScanCallback(event, result) {
    // exit if not a result of a scan
    if (event !== BLE.Scanner.SCAN_RESULT) {
        return;
    }

    // exit if service_data member is missing
    if (
        typeof result.service_data === 'undefined' ||
        typeof result.service_data[BTHOME_SVC_ID_STR] === 'undefined'
    ) {
        return;
    }

    if (MQTT.isConnected()) {
        let message = {
            scriptVersion: SCRIPT_VERSION,
            src: SHELLY_ID,
            srcScript: {
                id: Script.id
            },
            srcBle: {
                mac: result.addr,
                rssi: result.rssi
            },
            payload: convertToHex(result.service_data[BTHOME_SVC_ID_STR])
        };

        MQTT.publish(SHELLY_ID + '/events/ble', JSON.stringify(message));
    }
}

// Initializes the script and performs the necessary checks and configurations
function init() {
    // get the config of ble component
    let bleConfig = Shelly.getComponentConfig('ble');

    // exit if Bluetooth isn't enabled
    if (typeof bleConfig.enable !== 'undefined' && bleConfig.enable === false) {
        console.log('Error: Bluetooth is not enabled, please enable it in the settings');
        return;
    }

    BLE.Scanner.Start(
        {
            duration_ms: BLE.Scanner.INFINITE_SCAN,
            active: false,
            interval_ms: 240,
            window_ms: 80
        },
        bleScanCallback
    );
}

Shelly.call('Mqtt.GetConfig', '', function (res, err_code, err_msg, ud) {
    SHELLY_ID = res['topic_prefix'];

    init();
});
```

## Receiving through the ble-gateway adapter

Instead of a Shelly with the script above - or in addition to it - the Bluetooth controller of the ioBroker host can receive the BLE devices. The controller is owned by the [ble-gateway adapter](https://github.com/ioBroker/ioBroker.ble-gateway), which shares the received advertisements with other adapters.

1. Install an instance of the ble-gateway adapter and select the Bluetooth controller in its settings (see its documentation for the requirements, e.g. Linux with BlueZ).
2. In the settings of the shelly instance, tab **Bluetooth map**, enable **Receive BLE devices through the ble-gateway adapter** and select the ble-gateway instance (default `ble-gateway.0`).

The shelly adapter subscribes at the ble-gateway adapter to all advertisements with BTHome service data (service UUID `fcd2`) - the same data the script forwards. They are processed exactly like the messages of the script: the devices appear in `shelly.0.ble.<macAddress>`, encryption keys, the packet id and the restart detection work the same way.

- The instance of the ble-gateway adapter is used where the ID of the receiving Shelly is used otherwise: it is listed in `shelly.0.ble.<macAddress>.receivedBy` (without a script version), shown in the Bluetooth map, and it is the source (`c`) of the states written from its packets.
- If the ble-gateway adapter and one or more Shellys receive the same advertisement, it is processed only once (same packet id), so a button press is not reported twice. All receivers are listed in `receivedBy`, e.g.:

```json
{
  "shelly1pmminig3-3030f9e512ac": {
    "rssi": -49,
    "scriptVersion": "1.4.0",
    "ts": 1714383830316
  },
  "ble-gateway.0": {
    "rssi": -62,
    "ts": 1714383830420
  }
}
```

- The state `shelly.0.<device>.BLE.Event` exists only for Shellys running the script.
- If the ble-gateway instance is not running yet or restarts, the shelly adapter subscribes again as soon as it is back.

## Tested devices

**Shelly BLU Button (and Tough 1)**

- Docs: https://shelly-api-docs.shelly.cloud/docs-ble/Devices/BLU/button
- Knowledge Base: https://kb.shelly.cloud/knowledge-base/shellyblu-button1
- Tested with firmware: `20250818-045355/v1.0.23`

**Shelly BLU H&T**

- Docs: https://shelly-api-docs.shelly.cloud/docs-ble/Devices/BLU/ht
- Knowledge Base: 
- Tested with firmware: `20250314-080647/v1.0.22`

**Shelly BLU Door/Window**

- Docs: https://shelly-api-docs.shelly.cloud/docs-ble/Devices/BLU/dw
- Knowledge Base: https://kb.shelly.cloud/knowledge-base/shellyblu-door-window
- Tested with firmware: `20250314-080641/v1.0.22`

**Shelly BLU Motion**

- Docs: https://shelly-api-docs.shelly.cloud/docs-ble/Devices/BLU/motion
- Knowledge Base: https://kb.shelly.cloud/knowledge-base/shellyblu-motion
- Tested with firmware: `20250314-080656/v1.0.22`

**Shelly BLU Wall Switch 4**

- Docs: https://shelly-api-docs.shelly.cloud/docs-ble/Devices/BLU/wall_eu
- Knowledge Base: https://kb.shelly.cloud/knowledge-base/shelly-blu-wall-switch-4
- Tested with firmware: `20250824-135711/v1.0.23`
