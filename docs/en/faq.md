![Logo](../../admin/shelly.png)

# ioBroker.shelly

This is the English documentation - [🇩🇪 German version](../de/faq.md)

## Is it possible to use the Shelly App to configure the devices?

The documentation is based on the settings in the web interface of the devices. Some options may be missing in the app. Therefore, this option is not recommended!

## Can I use CoAP (CoIoT) and MQTT at the same time?

No, but you can create a second instance of the Shelly adapter which is configured with MQTT (and the other one with CoAP/CoIoT).

## I don't know anything about MQTT, is it hard to use?

No, just configure your Shelly devices as documented [here](protocol-mqtt.md) and the Shelly adapter will handle everything else.

## Can I switch between CoAP (CoIoT) and MQTT? What will happen?

You can re-configure your instance at any time. You will not lose any objects or states and everything will stay the same. Just the communication method changes in the background.

## I've configured CoAP (CoIoT) but the Shelly doesn't appear

Most likely multicast `mcast` is configured. This does not work reliably - therefore *unicast* should be configured. How this works is explained [here](protocol-coap.md).

*CoAP/CoIoT is only supported by Generation 1 (Gen1) devices!*

## My device is not recognized by the Shelly adapter

Maybe the device isn't listed in the adapter's supported devices, or the client ID has been changed in the MQTT settings of the Shelly. According to the [documentation](protocol-mqtt.md) this must not be changed because this ID is used to determine the device type!

## Is it possible to connect the Shelly adapter to an existing MQTT broker?

It is not possible to connect the Shelly adapter to an existing MQTT broker in your network. The Shelly adapter starts an own MQTT broker which is running on the (non default) port ``1882`` to avoid conflicts with other MQTT brokers on the same system.

## Can I still use the cloud connection when using the adapter?

If you use **generation 1 (Gen1)** devices, it is not possible to use MQTT and the Shelly cloud at the same time. You have to use CoAP/CoIoT for ioBroker integration if you want to keep the cloud connection.

**Generation 2+ (Gen2+)** devices are able to connect via MQTT and keep the cloud connection running.

## Why is my battery device (e.g. H&T) shown offline most of the time?

The adapter checks every 60 seconds whether the devices are reachable via TCP (port 80). Battery devices which sleep most of the time (H&T, Plus H&T, H&T Gen3, AZ H&T, Door/Window, Flood, Button, Smoke) are excluded from this check, because they cannot answer while they are asleep. The setting `pingFailureThreshold` never disconnects their MQTT connection either.

The online state of these devices is set by the protocol only: the device is online when it connects (MQTT) or sends data (CoAP), and offline when the MQTT connection is closed. A device which only wakes up for a short time is therefore shown offline while it sleeps.

## Which Shelly-Devices can record negative Power / delivered Energy?

Please see listing at Shelly Forum (GERMAN language only):  
https://support.shelly.cloud/de/support/solutions/articles/103000316350-welche-shelly-ger%C3%A4te-k%C3%B6nnen-negative-leistung-f%C3%BCr-zur%C3%BCckgespeiste-energie-messen
