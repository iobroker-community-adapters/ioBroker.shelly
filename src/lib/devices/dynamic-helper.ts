import type { DeviceDefinition, DynamicComponentDefinition } from '../deviceTypes';

/**
 * This module contains helpers to add DYNAMIC COMPONENTS
 *
 * see https://shelly-api-docs.shelly.cloud/gen2/DynamicComponents/
 *
 * VIRTUAL COMPONENTS (addVirtual*) can be added automatically by code or explicitly configured for devices.
 * The IR components (addIRDevice, addIRCode) and the BluTrv component (addBluTrv) are added for the instances which exist on the device.
 */

/**
 * Component Boolean
 * https://shelly-api-docs.shelly.cloud/gen2/DynamicComponents/Virtual/Boolean
 *
 * Adds a virtual boolean component definition to Gen 2+ devices
 *
 * @param deviceObj
 * @param id
 * @param access ('crw', 'cr', ...)
 * @param addCommon (optional) - Object with additional properties to add to the .Value common object
 */
function addVirtualBoolean(
    deviceObj: DeviceDefinition,
    id: number,
    access: string,
    addCommon?: Partial<ioBroker.StateCommon>,
): void {
    const isReadable = access.includes('r');
    const isWriteable = access.includes('w');

    deviceObj[`Boolean${id}.Name`] = {
        mqtt: {
            http_publish: `/rpc/Boolean.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).name;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Boolean.SetConfig',
                    params: { id: id, config: { name: value } },
                });
            },
        },
        common: {
            name: 'Name',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`Boolean${id}.Persisted`] = {
        mqtt: {
            http_publish: `/rpc/Boolean.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).persisted;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Boolean.SetConfig',
                    params: { id: id, config: { persisted: value } },
                });
            },
        },
        common: {
            name: 'persistent',
            type: 'boolean',
            role: 'switch',
            read: true,
            write: true,
        },
    };

    deviceObj[`Boolean${id}.Value`] = {
        mqtt: {
            mqtt_publish: `<mqttprefix>/status/boolean:${id}`,
            mqtt_publish_funct: value => JSON.parse(value).value,
        },
        common: {
            name: 'Value',
            type: 'boolean',
            role: isWriteable ? (isReadable ? 'switch' : 'button') : 'indicator',
            read: isReadable,
            write: isWriteable,
            ...(addCommon || {}),
        },
    };

    if (isWriteable) {
        deviceObj[`Boolean${id}.Value`].mqtt!.mqtt_cmd = '<mqttprefix>/rpc';
        deviceObj[`Boolean${id}.Value`].mqtt!.mqtt_cmd_funct = (value, self) => {
            return JSON.stringify({
                id: self.getNextMsgId(),
                src: 'iobroker',
                method: 'Boolean.Set',
                params: { id: id, value: value },
            });
        };
    }
}

/**
 * Component Button
 * https://shelly-api-docs.shelly.cloud/gen2/DynamicComponents/Virtual/Button
 *
 * Adds a virtual button component definition to Gen 2+ devices
 *
 * @param deviceObj
 * @param id
 * @param _access (unused)
 * @param addCommon (optional) - Object with additional properties to add to the .Value common object
 */
function addVirtualButton(
    deviceObj: DeviceDefinition,
    id: number,
    _access: string,
    addCommon?: Partial<ioBroker.StateCommon>,
): void {
    deviceObj[`Button${id}.Name`] = {
        mqtt: {
            http_publish: `/rpc/Button.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).name;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Button.SetConfig',
                    params: { id: id, config: { name: value } },
                });
            },
        },
        common: {
            name: 'Name',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`Button${id}.Value`] = {
        mqtt: {
            // mqtt_publish: `<mqttprefix>/status/button:${id}`,
            // mqtt_publish_funct: value => JSON.parse(value).value,
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (_value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Button.Trigger',
                    params: { id: id, event: 'single_push' },
                });
            },
        },
        common: {
            name: 'Value',
            type: 'boolean',
            role: 'button',
            read: false,
            write: true,
            ...(addCommon || {}),
        },
    };
}

/**
 * Component Number
 * https://shelly-api-docs.shelly.cloud/gen2/DynamicComponents/Virtual/Number
 *
 * Adds a virtual Number component definition to Gen 2+ devices
 *
 * @param deviceObj
 * @param id
 * @param access ('crw', 'cr', ...)
 * @param addCommon (optional) - Object with additional properties to add to the .Value common object
 */
function addVirtualNumber(
    deviceObj: DeviceDefinition,
    id: number,
    access: string,
    addCommon?: Partial<ioBroker.StateCommon>,
): void {
    // const isReadable = access.includes('r');
    const isWriteable = access.includes('w');

    deviceObj[`Number${id}.Name`] = {
        mqtt: {
            http_publish: `/rpc/Number.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).name;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Number.SetConfig',
                    params: { id: id, config: { name: value } },
                });
            },
        },
        common: {
            name: 'Name',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };
    deviceObj[`Number${id}.Persisted`] = {
        mqtt: {
            http_publish: `/rpc/Number.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).persisted;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Number.SetConfig',
                    params: { id: id, config: { persisted: value } },
                });
            },
        },
        common: {
            name: 'persistent',
            type: 'boolean',
            role: 'switch',
            read: true,
            write: true,
        },
    };

    deviceObj[`Number${id}.Value`] = {
        mqtt: {
            mqtt_publish: `<mqttprefix>/status/number:${id}`,
            mqtt_publish_funct: value => JSON.parse(value).value,
        },
        common: {
            name: 'Value',
            type: 'number',
            role: isWriteable ? 'level' : 'value',
            read: true,
            write: isWriteable,
            ...(addCommon || {}),
        },
    };

    if (isWriteable) {
        deviceObj[`Number${id}.Value`].mqtt!.mqtt_cmd = '<mqttprefix>/rpc';
        deviceObj[`Number${id}.Value`].mqtt!.mqtt_cmd_funct = (value, self) => {
            return JSON.stringify({
                id: self.getNextMsgId(),
                src: 'iobroker',
                method: 'Number.Set',
                params: { id: id, value: value },
            });
        };
    }
}

/**
 * Component Enum
 * https://shelly-api-docs.shelly.cloud/gen2/DynamicComponents/Virtual/Enum
 *
 * Adds a virtual Enum component definition to Gen 2+ devices.
 * The values which can be selected are listed in the .Options state. Use `states` of addCommon to name them.
 *
 * @param deviceObj
 * @param id
 * @param access ('crw', 'cr', ...)
 * @param addCommon (optional) - Object with additional properties to add to the .Value common object
 */
function addVirtualEnum(
    deviceObj: DeviceDefinition,
    id: number,
    access: string,
    addCommon?: Partial<ioBroker.StateCommon>,
): void {
    const isWriteable = access.includes('w');

    deviceObj[`Enum${id}.Name`] = {
        mqtt: {
            http_publish: `/rpc/Enum.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).name;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Enum.SetConfig',
                    params: { id: id, config: { name: value } },
                });
            },
        },
        common: {
            name: 'Name',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`Enum${id}.Persisted`] = {
        mqtt: {
            http_publish: `/rpc/Enum.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).persisted;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Enum.SetConfig',
                    params: { id: id, config: { persisted: value } },
                });
            },
        },
        common: {
            name: 'persistent',
            type: 'boolean',
            role: 'switch',
            read: true,
            write: true,
        },
    };

    deviceObj[`Enum${id}.Options`] = {
        mqtt: {
            http_publish: `/rpc/Enum.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.stringify(JSON.parse(value).options);
            },
        },
        common: {
            name: 'Options',
            type: 'string',
            role: 'json',
            read: true,
            write: false,
        },
    };

    deviceObj[`Enum${id}.Value`] = {
        mqtt: {
            mqtt_publish: `<mqttprefix>/status/enum:${id}`,
            mqtt_publish_funct: value => JSON.parse(value).value,
        },
        common: {
            name: 'Value',
            type: 'string',
            role: isWriteable ? 'state' : 'text',
            read: true,
            write: isWriteable,
            ...(addCommon || {}),
        },
    };

    if (isWriteable) {
        deviceObj[`Enum${id}.Value`].mqtt!.mqtt_cmd = '<mqttprefix>/rpc';
        deviceObj[`Enum${id}.Value`].mqtt!.mqtt_cmd_funct = (value, self) => {
            return JSON.stringify({
                id: self.getNextMsgId(),
                src: 'iobroker',
                method: 'Enum.Set',
                params: { id: id, value: value },
            });
        };
    }
}

/**
 * Component Group
 * https://shelly-api-docs.shelly.cloud/gen2/DynamicComponents/Virtual/Group
 *
 * Adds a virtual Group component definition to Gen 2+ devices.
 * The value is a JSON array with the keys of the member components, e.g. ["boolean:200","enum:200"].
 *
 * @param deviceObj
 * @param id
 * @param access ('crw', 'cr', ...)
 * @param addCommon (optional) - Object with additional properties to add to the .Value common object
 */
function addVirtualGroup(
    deviceObj: DeviceDefinition,
    id: number,
    access: string,
    addCommon?: Partial<ioBroker.StateCommon>,
): void {
    const isWriteable = access.includes('w');

    deviceObj[`Group${id}.Name`] = {
        mqtt: {
            http_publish: `/rpc/Group.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).name;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Group.SetConfig',
                    params: { id: id, config: { name: value } },
                });
            },
        },
        common: {
            name: 'Name',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`Group${id}.Value`] = {
        mqtt: {
            mqtt_publish: `<mqttprefix>/status/group:${id}`,
            mqtt_publish_funct: value => JSON.stringify(JSON.parse(value).value),
        },
        common: {
            name: 'Value',
            type: 'string',
            role: 'json',
            read: true,
            write: isWriteable,
            ...(addCommon || {}),
        },
    };

    if (isWriteable) {
        deviceObj[`Group${id}.Value`].mqtt!.mqtt_cmd = '<mqttprefix>/rpc';
        deviceObj[`Group${id}.Value`].mqtt!.mqtt_cmd_funct = (value, self) => {
            return JSON.stringify({
                id: self.getNextMsgId(),
                src: 'iobroker',
                method: 'Group.Set',
                params: { id: id, value: Array.isArray(value) ? value : JSON.parse(value) },
            });
        };
    }
}

/**
 * Component Text
 * https://shelly-api-docs.shelly.cloud/gen2/DynamicComponents/Virtual/Text
 *
 * Adds a virtual Text component definition to Gen 2+ devices
 *
 * @param deviceObj
 * @param id
 * @param access ('crw', 'cr', ...)
 * @param addCommon (optional) - Object with additional properties to add to the .Value common object
 */
function addVirtualText(
    deviceObj: DeviceDefinition,
    id: number,
    access: string,
    addCommon?: Partial<ioBroker.StateCommon>,
): void {
    const isWriteable = access.includes('w');

    deviceObj[`Text${id}.Name`] = {
        mqtt: {
            http_publish: `/rpc/Text.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).name;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Text.SetConfig',
                    params: { id: id, config: { name: value } },
                });
            },
        },
        common: {
            name: 'Name',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`Text${id}.Persisted`] = {
        mqtt: {
            http_publish: `/rpc/Text.GetConfig?id=${id}`,
            http_publish_funct: (value, _self) => {
                return JSON.parse(value).persisted;
            },
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'Text.SetConfig',
                    params: { id: id, config: { persisted: value } },
                });
            },
        },
        common: {
            name: 'persistent',
            type: 'boolean',
            role: 'switch',
            read: true,
            write: true,
        },
    };

    deviceObj[`Text${id}.Value`] = {
        mqtt: {
            mqtt_publish: `<mqttprefix>/status/text:${id}`,
            mqtt_publish_funct: value => JSON.parse(value).value,
        },
        common: {
            name: 'Value',
            type: 'string',
            role: 'text',
            read: true,
            write: isWriteable,
            ...(addCommon || {}),
        },
    };

    if (isWriteable) {
        deviceObj[`Text${id}.Value`].mqtt!.mqtt_cmd = '<mqttprefix>/rpc';
        deviceObj[`Text${id}.Value`].mqtt!.mqtt_cmd_funct = (value, self) => {
            return JSON.stringify({
                id: self.getNextMsgId(),
                src: 'iobroker',
                method: 'Text.Set',
                params: { id: id, value: value },
            });
        };
    }
}

/**
 * Virtual component types which are added automatically for the instances found on a device.
 * The states are created below VIRTUAL, e.g. VIRTUAL.boolean200.Value
 */
const virtualComponentTypes: Record<
    string,
    {
        add: (deviceObj: DeviceDefinition, id: number, access: string) => void;
        access: string;
    }
> = {
    boolean: { add: addVirtualBoolean, access: 'crw' },
    button: { add: addVirtualButton, access: 'cw' },
    enum: { add: addVirtualEnum, access: 'crw' },
    group: { add: addVirtualGroup, access: 'crw' },
    number: { add: addVirtualNumber, access: 'crw' },
    text: { add: addVirtualText, access: 'crw' },
};

/**
 * Adds the states of one virtual component instance found on the device
 *
 * @param deviceObj
 * @param type component type as used in the component key, e.g. boolean
 * @param id
 */
function addVirtualComponent(deviceObj: DeviceDefinition, type: string, id: number): void {
    const component = virtualComponentTypes[type];
    if (!component) {
        return;
    }

    const states: DeviceDefinition = {};
    component.add(states, id, component.access);

    // Boolean200.Value -> VIRTUAL.boolean200.Value
    for (const [stateId, state] of Object.entries(states)) {
        deviceObj[`VIRTUAL.${type}${id}.${stateId.split('.').slice(1).join('.')}`] = state;
    }
}

/** Dynamic component definitions of all virtual component types */
const virtualDynamicComponents: DynamicComponentDefinition[] = Object.keys(virtualComponentTypes).map(type => ({
    type,
    add: (deviceObj, id) => addVirtualComponent(deviceObj, type, id),
}));

function addIRDevice(deviceObj: DeviceDefinition, deviceId: number): void {
    deviceObj[`IRDevice${deviceId}.Name`] = {
        mqtt: {
            http_publish: `/rpc/IRDevice.GetConfig?id=${deviceId}`,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).name : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'IRDevice.SetConfig',
                    params: { id: deviceId, config: { name: value } },
                });
            },
        },
        common: {
            name: 'Device name',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`IRDevice${deviceId}.Type`] = {
        mqtt: {
            http_publish: `/rpc/IRDevice.GetConfig?id=${deviceId}`,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).type : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'IRDevice.SetConfig',
                    params: { id: deviceId, config: { type: value } },
                });
            },
        },
        common: {
            name: 'Device type',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`IRDevice${deviceId}.Model`] = {
        mqtt: {
            http_publish: `/rpc/IRDevice.GetConfig?id=${deviceId}`,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).model : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'IRDevice.SetConfig',
                    params: { id: deviceId, config: { model: value } },
                });
            },
        },
        common: {
            name: 'Device model',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`IRDevice${deviceId}.Learning`] = {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const valueObj = JSON.parse(value);
                if (valueObj?.method === 'NotifyStatus') {
                    const status = valueObj?.params?.[`irdevice:${deviceId}`];
                    if (status && 'learning' in status) {
                        return status.learning !== null;
                    }
                }
                return undefined;
            },
            http_publish: `/rpc/IRDevice.GetStatus?id=${deviceId}`,
            http_publish_funct: value =>
                value ? JSON.parse(value).learning !== null && JSON.parse(value).learning !== undefined : undefined,
        },
        common: {
            name: 'Learning active',
            type: 'boolean',
            role: 'indicator',
            read: true,
            write: false,
        },
    };

    deviceObj[`IRDevice${deviceId}.LearnCode`] = {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                const params = typeof value === 'string' ? JSON.parse(value) : { name: String(value) };
                params.id = deviceId;
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'IRDevice.LearnCode',
                    params,
                });
            },
        },
        common: {
            name: {
                en: 'Learn IR code',
                de: 'IR-Code lernen',
                ru: 'Изучить ИК-код',
                pt: 'Aprender código IR',
                nl: 'IR-code leren',
                fr: 'Apprendre le code IR',
                it: 'Impara codice IR',
                es: 'Aprender código IR',
                pl: 'Naucz się kodu IR',
                uk: 'Вивчити ІЧ-код',
                'zh-cn': '学习红外代码',
            },
            type: 'string',
            role: 'text',
            read: false,
            write: true,
        },
    };

    deviceObj[`IRDevice${deviceId}.StopLearnCode`] = {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (_value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'IRDevice.StopLearnCode',
                    params: { id: deviceId },
                });
            },
        },
        common: {
            name: {
                en: 'Stop learning IR code',
                de: 'IR-Code-Lernen stoppen',
                ru: 'Остановить изучение ИК-кода',
                pt: 'Parar de aprender código IR',
                nl: 'Stoppen met IR-code leren',
                fr: "Arrêter l'apprentissage du code IR",
                it: "Interrompi l'apprendimento del codice IR",
                es: 'Detener el aprendizaje del código IR',
                pl: 'Zatrzymaj uczenie się kodu IR',
                uk: 'Зупинити вивчення ІЧ-коду',
                'zh-cn': '停止学习红外代码',
            },
            type: 'boolean',
            role: 'button',
            read: false,
            write: true,
        },
    };

    deviceObj[`IRDevice${deviceId}.CodeLearned`] = {
        mqtt: {
            mqtt_publish: '<mqttprefix>/events/rpc',
            mqtt_publish_funct: value => {
                const valueObj = JSON.parse(value);
                if (valueObj?.method === 'NotifyEvent' && valueObj?.params?.events) {
                    for (const e in valueObj.params.events) {
                        const event = valueObj.params.events[e];
                        if (
                            typeof event === 'object' &&
                            event.component === `irdevice:${deviceId}` &&
                            event.event === 'code_learned'
                        ) {
                            return JSON.stringify(event.data);
                        }
                    }
                }
                return undefined;
            },
        },
        common: {
            name: 'Code learned event',
            type: 'string',
            role: 'json',
            read: true,
            write: false,
        },
    };
}

function addIRCode(deviceObj: DeviceDefinition, codeId: number): void {
    deviceObj[`IRCode${codeId}.Name`] = {
        mqtt: {
            http_publish: `/rpc/IRCode.GetConfig?id=${codeId}`,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).name : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'IRCode.SetConfig',
                    params: { id: codeId, config: { name: value } },
                });
            },
        },
        common: {
            name: 'Code name',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`IRCode${codeId}.Function`] = {
        mqtt: {
            http_publish: `/rpc/IRCode.GetConfig?id=${codeId}`,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).function : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'IRCode.SetConfig',
                    params: { id: codeId, config: { function: value } },
                });
            },
        },
        common: {
            name: 'Code function',
            type: 'string',
            role: 'text',
            read: true,
            write: true,
        },
    };

    deviceObj[`IRCode${codeId}.DeviceId`] = {
        mqtt: {
            http_publish: `/rpc/IRCode.GetConfig?id=${codeId}`,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).device_id : undefined),
        },
        common: {
            name: 'Parent device ID',
            type: 'number',
            role: 'value',
            read: true,
            write: false,
        },
    };

    deviceObj[`IRCode${codeId}.Symbols`] = {
        mqtt: {
            http_publish: `/rpc/IRCode.GetStatus?id=${codeId}`,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).symbols : undefined),
        },
        common: {
            name: 'Symbol count',
            type: 'number',
            role: 'value',
            read: true,
            write: false,
        },
    };

    deviceObj[`IRCode${codeId}.Emit`] = {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                const params: Record<string, unknown> = { id: codeId };
                if (typeof value === 'number' && value > 1) {
                    params.sends = value;
                }
                return JSON.stringify({
                    id: self.getNextMsgId(),
                    src: 'iobroker',
                    method: 'IRCode.Emit',
                    params,
                });
            },
        },
        common: {
            name: {
                en: 'Emit IR code',
                de: 'IR-Code senden',
                ru: 'Отправить ИК-код',
                pt: 'Emitir código IR',
                nl: 'IR-code verzenden',
                fr: 'Émettre le code IR',
                it: 'Emetti codice IR',
                es: 'Emitir código IR',
                pl: 'Wyślij kod IR',
                uk: 'Надіслати ІЧ-код',
                'zh-cn': '发送红外代码',
            },
            type: 'number',
            role: 'value',
            read: false,
            write: true,
            def: 1,
            min: 1,
            max: 10,
        },
    };
}

/**
 * Component BluTrv
 * https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen3/ShellyBluGwG3/#blutrv
 *
 * Adds the states of a Shelly BLU TRV connected to the BLU Gateway Gen3.
 * - Config: BluTrv.GetConfig / BluTrv.SetConfig
 * - Status: BluTrv.GetStatus
 * - Remote data of the TRV: BluTrv.GetRemoteStatus / BluTrv.GetRemoteConfig / BluTrv.GetRemoteDeviceInfo
 * - Methods: BluTrv.Call, BluTrv.Delete, BluTrv.UpdateFirmware, BluTrv.CheckForUpdates
 *
 * @param deviceObj
 * @param blutrvId
 */
function addBluTrv(deviceObj: DeviceDefinition, blutrvId: number): void {
    const prefix = `BluTrv${blutrvId}`;
    const configUrl = `/rpc/BluTrv.GetConfig?id=${blutrvId}`;
    const statusUrl = `/rpc/BluTrv.GetStatus?id=${blutrvId}`;
    const rpc = (self: { getNextMsgId: () => number }, method: string, params: Record<string, unknown>): string =>
        JSON.stringify({ id: self.getNextMsgId(), src: 'iobroker', method, params });

    // Config
    deviceObj[`${prefix}.Name`] = {
        mqtt: {
            http_publish: configUrl,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).name : undefined),
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => rpc(self, 'BluTrv.SetConfig', { id: blutrvId, config: { name: value } }),
        },
        common: { name: 'Name', type: 'string', role: 'text', read: true, write: true },
    };

    deviceObj[`${prefix}.Address`] = {
        mqtt: {
            http_publish: configUrl,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).addr : undefined),
        },
        common: { name: 'Bluetooth address', type: 'string', role: 'text', read: true, write: false },
    };

    deviceObj[`${prefix}.EncryptionKey`] = {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => rpc(self, 'BluTrv.SetConfig', { id: blutrvId, config: { key: value } }),
        },
        common: { name: 'Encryption key', type: 'string', role: 'text', read: false, write: true },
    };

    deviceObj[`${prefix}.TemperatureSensors`] = {
        mqtt: {
            http_publish: configUrl,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.stringify(JSON.parse(value).temp_sensors) : undefined),
        },
        common: { name: 'Temperature sensors', type: 'string', role: 'json', read: true, write: false },
    };

    deviceObj[`${prefix}.WindowSensors`] = {
        mqtt: {
            http_publish: configUrl,
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.stringify(JSON.parse(value).dw_sensors) : undefined),
        },
        common: { name: 'Window sensors', type: 'string', role: 'json', read: true, write: false },
    };

    // Status
    const status = (key: string, funct: (status: any) => any, common: ioBroker.StateCommon): void => {
        deviceObj[`${prefix}.${key}`] = {
            mqtt: {
                mqtt_publish: `<mqttprefix>/status/blutrv:${blutrvId}`,
                mqtt_publish_funct: value => funct(JSON.parse(value)),
                http_publish: statusUrl,
                http_publish_funct: value => (value ? funct(JSON.parse(value)) : undefined),
            },
            common,
        };
    };

    status('TargetTemperature', s => s.target_C, {
        name: 'Target temperature',
        type: 'number',
        role: 'level.temperature',
        read: true,
        write: true,
        unit: '°C',
    });
    deviceObj[`${prefix}.TargetTemperature`].mqtt!.mqtt_cmd = '<mqttprefix>/rpc';
    deviceObj[`${prefix}.TargetTemperature`].mqtt!.mqtt_cmd_funct = (value, self) =>
        rpc(self, 'BluTrv.Call', { id: blutrvId, method: 'TRV.SetTarget', params: { id: 0, target_C: value } });

    status('CurrentTemperature', s => s.current_C, {
        name: 'Current temperature',
        type: 'number',
        role: 'value.temperature',
        read: true,
        write: false,
        unit: '°C',
    });
    status('ValvePosition', s => s.pos, {
        name: 'Valve position',
        type: 'number',
        role: 'value.valve',
        read: true,
        write: false,
        unit: '%',
    });
    status('Errors', s => JSON.stringify(s.errors), {
        name: 'Device errors',
        type: 'string',
        role: 'json',
        read: true,
        write: false,
    });
    status('RSSI', s => s.rssi, {
        name: 'RSSI',
        type: 'number',
        role: 'value',
        read: true,
        write: false,
        unit: 'dBm',
    });
    status('Battery', s => s.battery, {
        name: 'Battery charge level',
        type: 'number',
        role: 'value.battery',
        read: true,
        write: false,
        unit: '%',
    });
    status('PacketId', s => s.packet_id, {
        name: 'Packet ID',
        type: 'number',
        role: 'value',
        read: true,
        write: false,
    });
    status('LastUpdated', s => s.last_updated_ts, {
        name: 'Last update timestamp',
        type: 'number',
        role: 'value.time',
        read: true,
        write: false,
    });
    status('Encrypted', s => s.key, {
        name: 'Encrypted',
        type: 'boolean',
        role: 'indicator',
        read: true,
        write: false,
    });
    status('Paired', s => s.paired, {
        name: 'Paired',
        type: 'boolean',
        role: 'indicator',
        read: true,
        write: false,
    });
    status('RpcCapable', s => s.rpc, {
        name: 'RPC capable',
        type: 'boolean',
        role: 'indicator',
        read: true,
        write: false,
    });
    status('StateCounter', s => s.rsv, {
        name: 'State counter',
        type: 'number',
        role: 'value',
        read: true,
        write: false,
    });
    status('FirmwareVersion', s => s.fw_ver, {
        name: 'Firmware version',
        type: 'string',
        role: 'text',
        read: true,
        write: false,
    });

    // Remote data of the TRV (read from the TRV via bluetooth, read once and after a reconnect)
    const remote = (key: string, method: string, field: string, name: string): void => {
        deviceObj[`${prefix}.${key}`] = {
            mqtt: {
                http_publish: `/rpc/${method}?id=${blutrvId}`,
                http_publish_on_change: true,
                http_publish_funct: value => (value ? JSON.stringify(JSON.parse(value)[field]) : undefined),
            },
            common: { name, type: 'string', role: 'json', read: true, write: false },
        };
    };
    remote('RemoteStatus', 'BluTrv.GetRemoteStatus', 'status', 'Remote status');
    remote('RemoteConfig', 'BluTrv.GetRemoteConfig', 'config', 'Remote config');
    remote('RemoteDeviceInfo', 'BluTrv.GetRemoteDeviceInfo', 'device_info', 'Remote device info');

    deviceObj[`${prefix}.LatestFirmware`] = {
        mqtt: {
            http_publish: '/rpc/BluTrv.CheckForUpdates',
            http_publish_on_change: true,
            http_publish_funct: value => (value ? JSON.parse(value).fw_id : undefined),
        },
        common: { name: 'Latest firmware version', type: 'string', role: 'text', read: true, write: false },
    };

    // Methods
    deviceObj[`${prefix}.Call`] = {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (value, self) => {
                const call = typeof value === 'string' ? JSON.parse(value) : value;
                const params: Record<string, unknown> = { id: blutrvId, method: call.method };
                if (call.params !== undefined) {
                    params.params = call.params;
                }
                return rpc(self, 'BluTrv.Call', params);
            },
        },
        common: {
            name: 'Call RPC method of BLU TRV',
            type: 'string',
            role: 'json',
            read: false,
            write: true,
        },
    };

    deviceObj[`${prefix}.UpdateFirmware`] = {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (_value, self) => rpc(self, 'BluTrv.UpdateFirmware', { id: blutrvId }),
        },
        common: { name: 'Update firmware', type: 'boolean', role: 'button', read: false, write: true },
    };

    deviceObj[`${prefix}.UpdateBootloader`] = {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (_value, self) => rpc(self, 'BluTrv.UpdateFirmware', { id: blutrvId, bootloader: true }),
        },
        common: { name: 'Update bootloader', type: 'boolean', role: 'button', read: false, write: true },
    };

    deviceObj[`${prefix}.Delete`] = {
        mqtt: {
            mqtt_cmd: '<mqttprefix>/rpc',
            mqtt_cmd_funct: (_value, self) => rpc(self, 'BluTrv.Delete', { id: blutrvId }),
        },
        common: { name: 'Delete BLU TRV', type: 'boolean', role: 'button', read: false, write: true },
    };
}

export {
    addBluTrv,
    addIRCode,
    addIRDevice,
    addVirtualBoolean,
    addVirtualButton,
    addVirtualComponent,
    addVirtualEnum,
    addVirtualGroup,
    addVirtualNumber,
    addVirtualText,
    virtualDynamicComponents,
};
