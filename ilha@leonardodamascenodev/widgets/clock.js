// SPDX-License-Identifier: GPL-2.0-or-later
//
// Relógio grande + data + bateria. Usa GnomeDesktop.WallClock, que só emite
// notify::clock quando o minuto muda (sem polling) e respeita o
// formato 12h/24h do sistema. A bateria vem do BatteryWatcher (UPower).

import GObject from 'gi://GObject';
import GnomeDesktop from 'gi://GnomeDesktop';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';

export const ClockWidget = GObject.registerClass(
class IlhaClockWidget extends St.BoxLayout {
    _init(battery) {
        super._init({
            style_class: 'ilha-clock',
            vertical: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._time = new St.Label({style_class: 'ilha-clock-time', x_align: Clutter.ActorAlign.CENTER});
        this._date = new St.Label({style_class: 'ilha-clock-date', x_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._time);
        this.add_child(this._date);

        this._batteryWatcher = battery;
        this._battery = new St.BoxLayout({
            style_class: 'ilha-battery',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._batteryIcon = new St.Icon({style_class: 'ilha-battery-icon', y_align: Clutter.ActorAlign.CENTER});
        this._batteryLabel = new St.Label({style_class: 'ilha-battery-label', y_align: Clutter.ActorAlign.CENTER});
        this._battery.add_child(this._batteryIcon);
        this._battery.add_child(this._batteryLabel);
        this.add_child(this._battery);
        battery?.connectObject('changed', () => this._updateBattery(), this);
        this._updateBattery();

        this._dateFormat = new Intl.DateTimeFormat(undefined, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
        });

        this._wallClock = new GnomeDesktop.WallClock({time_only: true});
        this._clockId = this._wallClock.connect('notify::clock', () => this._update());
        this._update();

        this.connect('destroy', () => this._onDestroy());
    }

    /** Compacto = uma linha pequena (cabeçalho quando há outras seções). */
    setCompact(compact) {
        this.vertical = !compact;
        this.x_align = compact ? Clutter.ActorAlign.FILL : Clutter.ActorAlign.CENTER;
        // Na linha compacta a bateria vai pro canto direito.
        this._battery.x_expand = compact;
        this._battery.x_align = compact ? Clutter.ActorAlign.END : Clutter.ActorAlign.CENTER;
        if (compact)
            this.add_style_class_name('compact');
        else
            this.remove_style_class_name('compact');
    }

    _update() {
        this._time.text = this._wallClock.clock;
        const date = this._dateFormat.format(new Date());
        this._date.text = date.charAt(0).toUpperCase() + date.slice(1);
    }

    _updateBattery() {
        const info = this._batteryWatcher?.info ?? null;
        this._battery.visible = !!info;
        if (!info)
            return;
        this._batteryIcon.gicon = Gio.ThemedIcon.new_with_default_fallbacks(info.iconName);
        this._batteryLabel.text = info.full ? 'Carregada' : `${info.percentage}%`;
        this._battery.remove_style_class_name('low');
        if (!info.charging && !info.full && info.percentage <= 20)
            this._battery.add_style_class_name('low');
    }

    _onDestroy() {
        if (this._clockId) {
            this._wallClock.disconnect(this._clockId);
            this._clockId = 0;
        }
        this._wallClock = null;
    }
});
