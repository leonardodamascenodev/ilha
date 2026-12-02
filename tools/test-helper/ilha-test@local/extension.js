// SPDX-License-Identifier: GPL-2.0-or-later
//
// Ajudante de TESTE da Ilha — só existe na shell aninhada isolada de
// tools/nested-permission-test.sh (XDG_DATA_HOME/XDG_CONFIG_HOME temporários).
// Nunca é instalado na sessão real nem vai no zip.
//
// Expõe no barramento ISOLADO da aninhada:
//   Expand()          → abre a Ilha
//   Collapse()        → volta ao estado base (compacta/recolhida)
//   Click(s kind)     → emite 'clicked' no botão allow|always|deny do cartão;
//                       devolve false se o botão não estava ativo (trava anti-clique)
//   State() → s       → JSON com o que o cartão mostra e quantos pedidos há
//   Notif() → s       → JSON: lista de notificações da Ilha, aviso da pílula,
//                       banner do GNOME na tela, override instalado, bateria
//   Layout() → s      → JSON com a árvore da Ilha expandida (visível, opacidade, caixa)
//   Islands() → i     → quantas Ilhas há no stage (vazamento na remontagem)
//   Clock() → s       → onde está o relógio: center | right | other
//   NotifClick(s what, i, j) → clica na linha i ('row'), na ação j ('action')
//                       ou no × ('close'); false se não estava visível

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

const XML = `<node><interface name="local.IlhaTest">
  <method name="Expand"/>
  <method name="Collapse"/>
  <method name="Click"><arg type="s" direction="in"/><arg type="b" direction="out"/></method>
  <method name="State"><arg type="s" direction="out"/></method>
  <method name="Notif"><arg type="s" direction="out"/></method>
  <method name="Islands"><arg type="i" direction="out"/></method>
  <method name="Layout"><arg type="s" direction="out"/></method>
  <method name="Clock"><arg type="s" direction="out"/></method>
  <method name="NotifClick">
    <arg type="s" direction="in"/><arg type="i" direction="in"/><arg type="i" direction="in"/>
    <arg type="b" direction="out"/>
  </method>
</interface></node>`;

export default class IlhaTest extends Extension {
    enable() {
        const ilha = () => Main.extensionManager.lookup('ilha@leonardodamascenodev')?.stateObj;
        const card = () => ilha()?._island?._claudeWidget?._card;
        const tray = Main.messageTray;
        this._dbus = Gio.DBusExportedObject.wrapJSObject(XML, {
            Notif: () => {
                const island = ilha()?._island;
                const rows = island?._notificationsWidget?._rows ?? [];
                const toast = island?._compactView?._toast;
                return JSON.stringify({
                    list: (ilha()?._notifications?.notifications ?? []).map(n => ({
                        title: n.title, app: n.source?.title, urgency: n.urgency,
                        actions: n.actions.map(a => a.label),
                    })),
                    rows: rows.map(r => ({title: r._title.text, body: r._body.text,
                        actions: r._actionButtons.map(b => b.label)})),
                    more: island?._notificationsWidget?._more.visible
                        ? island._notificationsWidget._more.text : null,
                    toast: ilha()?._notifications?.toast?.title ?? null,
                    compactToast: toast?.visible ? toast._title.text : null,
                    banner: tray._notification?.title ?? null,
                    injected: tray._updateState !== MessageTray.MessageTray.prototype._updateState,
                    battery: island?._clock?._battery.visible ? island._clock._batteryLabel.text : null,
                });
            },
            NotifClick: (what, i, j) => {
                // O mouse real passando pela janela da aninhada pode recolher a
                // Ilha: garante expandida (mapeia as linhas na hora).
                ilha()?._island?._setState('expanded');
                const row = ilha()?._island?._notificationsWidget?._rows[i];
                const target = {row, close: row?._close, action: row?._actionButtons[j]}[what];
                if (!target?.mapped || !target.reactive)
                    return false;
                target.emit('clicked', 1);
                return true;
            },
            Layout: () => {
                const dump = (a, depth) => {
                    const box = a.get_allocation_box();
                    const node = {
                        cls: a.style_class ?? a.constructor.name, vis: a.visible, map: a.mapped,
                        op: a.opacity, y: Math.round(box.y1), h: Math.round(box.y2 - box.y1),
                    };
                    if (depth > 0 && a.get_n_children())
                        node.kids = a.get_children().map(c => dump(c, depth - 1));
                    return node;
                };
                const island = ilha()?._island;
                return JSON.stringify(island ? {h: island.height, content: dump(island._content, 3)} : null);
            },
            Islands: () => Main.layoutManager.uiGroup.get_children()
                .filter(a => a.name === 'ilha').length,
            Clock: () => {
                const parent = Main.panel.statusArea.dateMenu?.container.get_parent();
                return parent === Main.panel._centerBox ? 'center'
                    : parent === Main.panel._rightBox ? 'right'
                        : `other:${parent?.name ?? parent?.style_class ?? parent?.constructor.name}`;
            },
            Expand: () => ilha()._island._setState('expanded'),
            Collapse: () => ilha()._island._setState(ilha()._island._baseState()),
            Click: kind => {
                const button = card()?.[{allow: '_allow', always: '_alwaysButton', deny: '_deny'}[kind]];
                if (!button?.reactive || !button.visible || !button.mapped)
                    return false;
                button.emit('clicked', 1);
                return true;
            },
            State: () => {
                const c = card();
                return JSON.stringify({
                    pending: ilha()?._permissions?.pending.length ?? -1,
                    visible: !!c?.visible,
                    title: c?._title.text,
                    detail: c?._detail.text,
                    always: c?._always.visible ? c._always.text : null,
                    counter: c?._counter.text,
                    buttonsOpacity: c?._buttons.opacity,
                    // Transição implícita: o getter devolve o valor FINAL; o atual
                    // sai do interval no progresso da transição.
                    buttonsFading: (() => {
                        const t = c?._buttons.get_transition('opacity');
                        return t ? Math.round(t.interval.compute(t.get_progress())) : null;
                    })(),
                    compact: ilha()?._island?._compactView?._claudeView?._status?.text,
                });
            },
        });
        this._dbus.export(Gio.DBus.session, '/local/IlhaTest');
    }

    disable() {
        this._dbus.unexport();
        this._dbus = null;
    }
}
