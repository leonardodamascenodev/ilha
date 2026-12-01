// SPDX-License-Identifier: GPL-2.0-or-later
//
// UI das notificações:
//   NotificationsWidget → as últimas notificações na Ilha expandida. Clicar
//                         faz o mesmo que clicar no banner do GNOME (abre o app
//                         ou a ação padrão); botões de ação aparecem embaixo;
//                         × dispensa.
//   NotificationCompact → o aviso de ~5 s na pílula compacta.
//
// O horário relativo ("há 5 min") é recalculado quando a lista muda e toda vez
// que a Ilha expande (notify::mapped) — sem timer.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

const MAX_ROWS = 3;
const timeFormat = new Intl.DateTimeFormat(undefined, {hour: '2-digit', minute: '2-digit'});

function ellipsized(label) {
    label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return label;
}

/** Texto puro do corpo (alguns apps mandam markup: <b>, &amp;…). */
function plainText(text, markup) {
    let t = String(text ?? '');
    if (markup) {
        t = t.replace(/<[^>]*>/g, '')
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    }
    return t.replace(/\s+/g, ' ').trim();
}

function relativeTime(n) {
    const then = n.datetime?.to_unix();
    if (!then)
        return '';
    const s = Math.floor(GLib.get_real_time() / 1_000_000) - then;
    if (s < 60)
        return 'agora';
    if (s < 3600)
        return `há ${Math.floor(s / 60)} min`;
    if (s < 6 * 3600)
        return `há ${Math.floor(s / 3600)} h`;
    return timeFormat.format(new Date(then * 1000));
}

function iconFor(n, size) {
    const gicon = n.gicon ?? n.source?.icon ?? null;
    const icon = new St.Icon({
        style_class: 'ilha-notification-icon',
        icon_size: size,
        y_align: Clutter.ActorAlign.START,
    });
    if (gicon)
        icon.gicon = gicon;
    else
        icon.icon_name = 'dialog-information-symbolic';
    return icon;
}

const NotificationRow = GObject.registerClass(
class IlhaNotificationRow extends St.Button {
    _init(watcher, notification) {
        super._init({
            style_class: 'ilha-notification-row',
            x_expand: true,
            can_focus: false,
        });
        this._notification = notification;

        const box = new St.BoxLayout({style_class: 'ilha-notification-box', x_expand: true});
        this.set_child(box);
        box.add_child(iconFor(notification, 32));

        const text = new St.BoxLayout({vertical: true, x_expand: true});
        box.add_child(text);

        const header = new St.BoxLayout({style_class: 'ilha-notification-header'});
        this._app = ellipsized(new St.Label({
            style_class: 'ilha-notification-app',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._time = new St.Label({style_class: 'ilha-notification-time', y_align: Clutter.ActorAlign.CENTER});
        const close = new St.Button({
            style_class: 'ilha-notification-close',
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
            can_focus: false,
            y_align: Clutter.ActorAlign.CENTER,
        });
        close.connect('clicked', () => watcher.dismiss(notification));
        this._close = close;
        header.add_child(this._app);
        header.add_child(this._time);
        header.add_child(close);
        text.add_child(header);

        this._title = ellipsized(new St.Label({style_class: 'ilha-notification-title'}));
        this._body = ellipsized(new St.Label({style_class: 'ilha-notification-body'}));
        text.add_child(this._title);
        text.add_child(this._body);

        this._actionButtons = [];
        const actions = notification.actions ?? [];
        if (actions.length) {
            const row = new St.BoxLayout({style_class: 'ilha-notification-actions'});
            for (const action of actions) {
                const b = new St.Button({
                    style_class: 'ilha-notification-action',
                    label: action.label,
                    can_focus: false,
                    x_expand: true,
                });
                b.connect('clicked', () => watcher.runAction(notification, action));
                row.add_child(b);
                this._actionButtons.push(b);
            }
            text.add_child(row);
        }

        this.connect('clicked', () => watcher.activate(notification));
        this.refresh();
    }

    refresh() {
        const n = this._notification;
        this._app.text = n.source?.title ?? '';
        this._time.text = relativeTime(n);
        this._title.text = plainText(n.title);
        const body = plainText(n.body, n.useBodyMarkup);
        this._body.text = body;
        this._body.visible = !!body;
    }
});

export const NotificationsWidget = GObject.registerClass(
class IlhaNotificationsWidget extends St.BoxLayout {
    _init(watcher) {
        super._init({
            style_class: 'ilha-notifications',
            vertical: true,
            visible: false,
        });
        this._watcher = watcher;
        this._rows = [];

        this._list = new St.BoxLayout({vertical: true, style_class: 'ilha-notifications-list'});
        this.add_child(this._list);
        this._more = new St.Label({style_class: 'ilha-notifications-more', visible: false});
        this.add_child(this._more);

        watcher.connectObject('changed', () => this._sync(), this);
        this.connect('notify::mapped', () => {
            if (this.mapped)
                this._rows.forEach(r => r.refresh());
        });
        this._sync();
    }

    _sync() {
        const all = this._watcher.notifications;
        const shown = all.slice(0, MAX_ROWS);
        // Lista pequena: recria (ações e ícones podem ter mudado).
        this._rows.forEach(r => r.destroy());
        this._rows = shown.map(n => new NotificationRow(this._watcher, n));
        this._rows.forEach(r => this._list.add_child(r));

        const extra = all.length - shown.length;
        this._more.visible = extra > 0;
        this._more.text = extra === 1 ? '+1 notificação no calendário' : `+${extra} notificações no calendário`;
        this.visible = shown.length > 0;
    }
});

export const NotificationCompact = GObject.registerClass(
class IlhaNotificationCompact extends St.BoxLayout {
    _init() {
        super._init({style_class: 'ilha-compact-notification', x_expand: true});
        this._iconBin = new St.Bin({y_align: Clutter.ActorAlign.CENTER});
        this._title = new St.Label({
            style_class: 'ilha-compact-notification-title',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._body = ellipsized(new St.Label({
            style_class: 'ilha-compact-notification-body',
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        }));
        this.add_child(this._iconBin);
        this.add_child(this._title);
        this.add_child(this._body);
    }

    update(n) {
        this._iconBin.child?.destroy();
        const icon = iconFor(n, 18);
        icon.y_align = Clutter.ActorAlign.CENTER;
        this._iconBin.child = icon;
        const title = plainText(n.title) || n.source?.title || '';
        const body = plainText(n.body, n.useBodyMarkup);
        this._title.text = title;
        this._body.text = body;
        this._body.visible = !!body;
    }
});
