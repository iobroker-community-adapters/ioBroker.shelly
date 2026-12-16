/**
 * What the adapter reports to the system health of admin 8.4 (message `getHealth`,
 * `common.supportedMessages.health`): only what the adapter knows itself. A finding is a condition, not an
 * event: it is reported as long as it is true, and admin drops it when it is no longer reported.
 */

type Languages = 'en' | 'de' | 'ru' | 'pt' | 'nl' | 'fr' | 'it' | 'es' | 'pl' | 'uk' | 'zh-cn';
type Texts = Record<Languages, string>;

/** One finding, as admin wants it */
export interface HealthFinding {
    check: string;
    severity: 'error' | 'warning' | 'info';
    lens?: 'running' | 'config' | 'devices' | 'security' | 'recovery' | 'tidy';
    subject?: string;
    title: Texts;
    message: Texts;
    link?: string;
}

/** A device the adapter talks to */
export interface HealthDevice {
    /** ID of the device object, e.g. `shelly.0.SHSW-1#A4CF12F45A3B#1`, or the id of an unknown device */
    id: string;
    /** What the device calls itself, e.g. `shellyplus1pm-a8032ab12345` */
    name: string;
    ip: string;
}

/** Why the adapter turned an MQTT client away, and when the last time */
export interface MqttRejection {
    reason: 'unknown' | 'login';
    ip: string;
    time: number;
}

/** What the adapter knows, see {@link healthFindings} */
export interface HealthInput {
    /** Connected devices whose HTTP API rejects the user or the password of the restricted login */
    loginRejected: HealthDevice[];
    /** CoAP devices that this version of the adapter does not know */
    unknownCoap: HealthDevice[];
    /** MQTT clients that were turned away, by client id */
    mqttRejected: Record<string, MqttRejection>;
}

/**
 * An MQTT client turned away within this time still tries: Shelly devices connect again at least every minute.
 * A client that stopped trying is no longer reported.
 */
export const MQTT_REJECTED_FOR = 10 * 60_000;

const MQTT_DOCS = 'https://github.com/iobroker-community-adapters/ioBroker.shelly/blob/master/docs/en/protocol-mqtt.md';

const LANGUAGES: Languages[] = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

const TEXTS: Record<string, Texts> = {
    deviceAuthFailedTitle: {
        en: 'Devices that reject the login of the adapter',
        de: 'Geräte, die die Anmeldung des Adapters ablehnen',
        ru: 'Устройства, которые отклоняют вход адаптера',
        pt: 'Dispositivos que rejeitam o login do adaptador',
        nl: 'Apparaten die de aanmelding van de adapter weigeren',
        fr: "Appareils qui refusent la connexion de l'adaptateur",
        it: "Dispositivi che rifiutano l'accesso dell'adattatore",
        es: 'Dispositivos que rechazan el inicio de sesión del adaptador',
        pl: 'Urządzenia, które odrzucają logowanie adaptera',
        uk: 'Пристрої, які відхиляють вхід адаптера',
        'zh-cn': '拒绝适配器登录的设备',
    },
    deviceAuthFailed: {
        en: 'The device "%s" (%s) rejects the user or the password of the restricted login set in the adapter',
        de: 'Das Gerät "%s" (%s) lehnt Benutzer oder Passwort des geschützten Logins ab, die im Adapter eingestellt sind',
        ru: 'Устройство "%s" (%s) отклоняет пользователя или пароль защищённого входа, заданные в адаптере',
        pt: 'O dispositivo "%s" (%s) rejeita o utilizador ou a palavra-passe do login restrito definidos no adaptador',
        nl: 'Het apparaat "%s" (%s) weigert de gebruiker of het wachtwoord van de beveiligde aanmelding uit de adapter',
        fr: "L'appareil \"%s\" (%s) refuse l'utilisateur ou le mot de passe de la connexion protégée définis dans l'adaptateur",
        it: "Il dispositivo \"%s\" (%s) rifiuta l'utente o la password dell'accesso protetto impostati nell'adattatore",
        es: 'El dispositivo "%s" (%s) rechaza el usuario o la contraseña del inicio de sesión protegido configurados en el adaptador',
        pl: 'Urządzenie "%s" (%s) odrzuca użytkownika lub hasło chronionego logowania ustawione w adapterze',
        uk: 'Пристрій "%s" (%s) відхиляє користувача або пароль захищеного входу, задані в адаптері',
        'zh-cn': '设备 "%s" (%s) 拒绝了适配器中设置的受保护登录的用户名或密码',
    },
    unknownDeviceTitle: {
        en: 'Devices that the adapter does not know',
        de: 'Geräte, die der Adapter nicht kennt',
        ru: 'Устройства, которые адаптер не знает',
        pt: 'Dispositivos que o adaptador não conhece',
        nl: 'Apparaten die de adapter niet kent',
        fr: "Appareils que l'adaptateur ne connaît pas",
        it: "Dispositivi che l'adattatore non conosce",
        es: 'Dispositivos que el adaptador no conoce',
        pl: 'Urządzenia, których adapter nie zna',
        uk: 'Пристрої, яких адаптер не знає',
        'zh-cn': '适配器无法识别的设备',
    },
    unknownMqttDevice: {
        en: 'The adapter does not recognize the MQTT client "%s" (%s): its client ID was changed, or this version of the adapter does not support the device',
        de: 'Der Adapter erkennt den MQTT-Client "%s" (%s) nicht: seine Client-ID wurde geändert oder diese Adapterversion unterstützt das Gerät nicht',
        ru: 'Адаптер не распознаёт MQTT-клиент "%s" (%s): его Client ID изменён, или эта версия адаптера не поддерживает устройство',
        pt: 'O adaptador não reconhece o cliente MQTT "%s" (%s): o seu Client ID foi alterado ou esta versão do adaptador não suporta o dispositivo',
        nl: 'De adapter herkent de MQTT-client "%s" (%s) niet: de client-ID is gewijzigd of deze versie van de adapter ondersteunt het apparaat niet',
        fr: "L'adaptateur ne reconnaît pas le client MQTT \"%s\" (%s) : son Client ID a été modifié ou cette version de l'adaptateur ne prend pas en charge l'appareil",
        it: 'L\'adattatore non riconosce il client MQTT "%s" (%s): il suo Client ID è stato modificato oppure questa versione dell\'adattatore non supporta il dispositivo',
        es: 'El adaptador no reconoce el cliente MQTT "%s" (%s): se cambió su Client ID o esta versión del adaptador no admite el dispositivo',
        pl: 'Adapter nie rozpoznaje klienta MQTT "%s" (%s): zmieniono jego Client ID albo ta wersja adaptera nie obsługuje urządzenia',
        uk: 'Адаптер не розпізнає MQTT-клієнт "%s" (%s): його Client ID змінено, або ця версія адаптера не підтримує пристрій',
        'zh-cn': '适配器无法识别 MQTT 客户端 "%s" (%s)：其 Client ID 已被更改，或此版本的适配器不支持该设备',
    },
    unknownCoapDevice: {
        en: 'This version of the adapter does not support the CoAP device "%s" (%s)',
        de: 'Diese Adapterversion unterstützt das CoAP-Gerät "%s" (%s) nicht',
        ru: 'Эта версия адаптера не поддерживает CoAP-устройство "%s" (%s)',
        pt: 'Esta versão do adaptador não suporta o dispositivo CoAP "%s" (%s)',
        nl: 'Deze versie van de adapter ondersteunt het CoAP-apparaat "%s" (%s) niet',
        fr: 'Cette version de l\'adaptateur ne prend pas en charge l\'appareil CoAP "%s" (%s)',
        it: 'Questa versione dell\'adattatore non supporta il dispositivo CoAP "%s" (%s)',
        es: 'Esta versión del adaptador no admite el dispositivo CoAP "%s" (%s)',
        pl: 'Ta wersja adaptera nie obsługuje urządzenia CoAP "%s" (%s)',
        uk: 'Ця версія адаптера не підтримує CoAP-пристрій "%s" (%s)',
        'zh-cn': '此版本的适配器不支持 CoAP 设备 "%s" (%s)',
    },
    mqttLoginRejectedTitle: {
        en: 'Devices with a wrong MQTT login',
        de: 'Geräte mit falscher MQTT-Anmeldung',
        ru: 'Устройства с неверным входом MQTT',
        pt: 'Dispositivos com login MQTT incorreto',
        nl: 'Apparaten met een verkeerde MQTT-aanmelding',
        fr: 'Appareils avec une connexion MQTT incorrecte',
        it: 'Dispositivi con accesso MQTT errato',
        es: 'Dispositivos con un inicio de sesión MQTT incorrecto',
        pl: 'Urządzenia z błędnym logowaniem MQTT',
        uk: 'Пристрої з неправильним входом MQTT',
        'zh-cn': 'MQTT 登录信息错误的设备',
    },
    mqttLoginRejected: {
        en: 'The device "%s" (%s) connects with an MQTT user or password other than in the settings of the adapter',
        de: 'Das Gerät "%s" (%s) verbindet sich mit einem anderen MQTT-Benutzer oder -Passwort als in den Einstellungen des Adapters',
        ru: 'Устройство "%s" (%s) подключается с другим пользователем или паролем MQTT, чем указано в настройках адаптера',
        pt: 'O dispositivo "%s" (%s) liga-se com um utilizador ou palavra-passe MQTT diferente das definições do adaptador',
        nl: 'Het apparaat "%s" (%s) maakt verbinding met een andere MQTT-gebruiker of ander wachtwoord dan in de instellingen van de adapter',
        fr: 'L\'appareil "%s" (%s) se connecte avec un utilisateur ou un mot de passe MQTT différent de celui des paramètres de l\'adaptateur',
        it: 'Il dispositivo "%s" (%s) si connette con un utente o una password MQTT diversi da quelli delle impostazioni dell\'adattatore',
        es: 'El dispositivo "%s" (%s) se conecta con un usuario o una contraseña MQTT distintos de los de la configuración del adaptador',
        pl: 'Urządzenie "%s" (%s) łączy się z innym użytkownikiem lub hasłem MQTT niż w ustawieniach adaptera',
        uk: 'Пристрій "%s" (%s) підключається з іншим користувачем або паролем MQTT, ніж у налаштуваннях адаптера',
        'zh-cn': '设备 "%s" (%s) 使用的 MQTT 用户名或密码与适配器设置中的不同',
    },
};

/**
 * A text in all languages, with `%s` replaced by the values in their order
 *
 * @param texts the text in all languages
 * @param values what replaces `%s`
 */
function fill(texts: Texts, ...values: string[]): Texts {
    const result = {} as Texts;
    for (const lang of LANGUAGES) {
        let i = 0;
        result[lang] = texts[lang].replace(/%s/g, () => values[i++] ?? '');
    }
    return result;
}

/**
 * Remembers how a login of an MQTT client ended: a rejected client is reported for a while, a client that is
 * accepted is no longer reported
 *
 * @param rejected the clients turned away, by client id; changed here
 * @param clientId the client id, or the address of the client if it sent none
 * @param ip the address of the client
 * @param result `ok` - accepted, `unknown` - not a known device, `login` - wrong user or password
 * @param now the current time, in ms
 */
export function trackMqttLogin(
    rejected: Record<string, MqttRejection>,
    clientId: string,
    ip: string,
    result: 'ok' | MqttRejection['reason'],
    now: number = Date.now(),
): void {
    for (const id of Object.keys(rejected)) {
        if (now - rejected[id].time > MQTT_REJECTED_FOR) {
            delete rejected[id];
        }
    }
    if (!clientId) {
        return;
    }
    if (result === 'ok') {
        delete rejected[clientId];
    } else {
        rejected[clientId] = { reason: result, ip, time: now };
    }
}

/**
 * The findings of the adapter now
 *
 * @param input what the adapter knows
 * @param now the current time, in ms
 */
export function healthFindings(input: HealthInput, now: number = Date.now()): HealthFinding[] {
    const findings: HealthFinding[] = [];
    for (const device of input.loginRejected) {
        // the user and the password are set in the settings of the instance: admin links there without a link
        findings.push({
            check: 'deviceAuthFailed',
            severity: 'error',
            lens: 'devices',
            subject: device.id,
            title: TEXTS.deviceAuthFailedTitle,
            message: fill(TEXTS.deviceAuthFailed, device.name, device.ip),
        });
    }
    for (const [clientId, rejection] of Object.entries(input.mqttRejected)) {
        if (now - rejection.time > MQTT_REJECTED_FOR) {
            continue;
        }
        if (rejection.reason === 'login') {
            findings.push({
                check: 'mqttLoginRejected',
                severity: 'error',
                lens: 'devices',
                subject: clientId,
                title: TEXTS.mqttLoginRejectedTitle,
                message: fill(TEXTS.mqttLoginRejected, clientId, rejection.ip),
            });
        } else {
            findings.push({
                check: 'unknownDevice',
                severity: 'warning',
                lens: 'devices',
                subject: clientId,
                title: TEXTS.unknownDeviceTitle,
                message: fill(TEXTS.unknownMqttDevice, clientId, rejection.ip),
                link: MQTT_DOCS,
            });
        }
    }
    for (const device of input.unknownCoap) {
        findings.push({
            check: 'unknownDevice',
            severity: 'warning',
            lens: 'devices',
            subject: device.id,
            title: TEXTS.unknownDeviceTitle,
            message: fill(TEXTS.unknownCoapDevice, device.name, device.ip),
        });
    }
    return findings;
}
