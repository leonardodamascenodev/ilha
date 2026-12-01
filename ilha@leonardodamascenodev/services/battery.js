// SPDX-License-Identifier: GPL-2.0-or-later
//
// Bateria pelo UPower: o DisplayDevice (a "bateria combinada" que o painel do
// GNOME também usa), com proxy D-Bus assíncrono e PropertiesChanged — sem
// polling. Em desktop sem bateria, `info` é null e a Ilha não mostra nada.

import Gio from 'gi://Gio';

import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';

const DEVICE_XML = `
<node>
  <interface name="org.freedesktop.UPower.Device">
    <property name="Type" type="u" access="read"/>
    <property name="State" type="u" access="read"/>
    <property name="Percentage" type="d" access="read"/>
    <property name="IsPresent" type="b" access="read"/>
    <property name="IconName" type="s" access="read"/>
  </interface>
</node>`;

const DeviceProxy = Gio.DBusProxy.makeProxyWrapper(DEVICE_XML);

const TYPE_BATTERY = 2;
/** UPower Device.State */
export const BatteryState = Object.freeze({
    CHARGING: 1,
    DISCHARGING: 2,
    EMPTY: 3,
    FULLY_CHARGED: 4,
    PENDING_CHARGE: 5,
    PENDING_DISCHARGE: 6,
});

function isCancelled(e) {
    return e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED);
}

export class BatteryWatcher extends Signals.EventEmitter {
    constructor() {
        super();
        this._cancellable = new Gio.Cancellable();
        this._proxy = null;
        this._propsId = 0;

        new DeviceProxy(Gio.DBus.system, 'org.freedesktop.UPower',
            '/org/freedesktop/UPower/devices/DisplayDevice',
            (proxy, error) => {
                if (error) {
                    if (!isCancelled(error))
                        console.warn(`[Ilha] bateria: ${error.message}`);
                    return;
                }
                this._proxy = proxy;
                this._propsId = proxy.connect('g-properties-changed', () => this.emit('changed'));
                this.emit('changed');
            },
            this._cancellable);
    }

    /** {percentage, state, iconName, charging} ou null (sem bateria). */
    get info() {
        const p = this._proxy;
        if (!p || !p.IsPresent || p.Type !== TYPE_BATTERY)
            return null;
        const state = p.State;
        return {
            percentage: Math.round(p.Percentage),
            state,
            iconName: p.IconName || 'battery-symbolic',
            charging: state === BatteryState.CHARGING || state === BatteryState.PENDING_CHARGE,
            full: state === BatteryState.FULLY_CHARGED,
        };
    }

    destroy() {
        this._cancellable.cancel();
        if (this._proxy && this._propsId)
            this._proxy.disconnect(this._propsId);
        this._proxy = null;
        this._propsId = 0;
    }
}
