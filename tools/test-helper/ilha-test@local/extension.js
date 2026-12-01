// SPDX-License-Identifier: GPL-2.0-or-later
//
// Ajudante de TESTE da Ilha — só existe na shell aninhada isolada de
// tools/nested-permission-test.sh (XDG_DATA_HOME/XDG_CONFIG_HOME temporários).
// Nunca é instalado na sessão real nem vai no zip.
//
// Expõe no barramento ISOLADO da aninhada:
//   Expand()          → abre a Ilha
//   Click(s kind)     → emite 'clicked' no botão allow|always|deny do cartão;
//                       devolve false se o botão não estava ativo (trava anti-clique)
//   State() → s       → JSON com o que o cartão mostra e quantos pedidos há

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const XML = `<node><interface name="local.IlhaTest">
  <method name="Expand"/>
  <method name="Click"><arg type="s" direction="in"/><arg type="b" direction="out"/></method>
  <method name="State"><arg type="s" direction="out"/></method>
</interface></node>`;

export default class IlhaTest extends Extension {
    enable() {
        const ilha = () => Main.extensionManager.lookup('ilha@leonardodamascenodev')?.stateObj;
        const card = () => ilha()?._island?._claudeWidget?._card;
        this._dbus = Gio.DBusExportedObject.wrapJSObject(XML, {
            Expand: () => ilha()._island._setState('expanded'),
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
