// SPDX-License-Identifier: GPL-2.0-or-later
//
// Cartão de permissão do Claude Code na Ilha expandida:
//
//   ✳ api · quer rodar                         1 de 2
//   ┌──────────────────────────────────────────────┐
//   │ npm test -- --watch=false                    │
//   └──────────────────────────────────────────────┘
//   Sempre: Bash(npm test) neste projeto (só você)
//   Negar                         Sempre   Permitir
//
// Anti-clique acidental: sempre que o cartão aparece (a Ilha expandiu com
// ele, ou chegou outro pedido), os botões ficam desativados por ARM_MS,
// esmaecidos e voltando aos poucos. "Sempre" grava uma regra permanente,
// então é visualmente mais discreto que "Permitir".
//
// Os botões chamam broker.decide(): é o ÚNICO caminho que responde um
// pedido (ver services/permissions.js).

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

import {Decision} from '../services/permissions.js';
import {permissionVerb} from './activity.js';

const ARM_MS = 600;
const DISARMED_OPACITY = 90;

function wrapped(label) {
    const t = label.clutter_text;
    t.line_wrap = true;
    t.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    t.ellipsize = Pango.EllipsizeMode.NONE;
    return label;
}

export const PermissionCard = GObject.registerClass(
class IlhaPermissionCard extends St.BoxLayout {
    _init(broker) {
        super._init({
            style_class: 'ilha-permission',
            vertical: true,
            x_expand: true,
            visible: false,
        });
        this._broker = broker;
        this._current = null; // id do pedido mostrado
        this._armId = 0;

        const header = new St.BoxLayout({style_class: 'ilha-permission-header'});
        header.add_child(new St.Label({
            style_class: 'ilha-permission-icon',
            text: '✳',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._title = new St.Label({
            style_class: 'ilha-permission-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        header.add_child(this._title);
        this._counter = new St.Label({
            style_class: 'ilha-permission-counter',
            y_align: Clutter.ActorAlign.CENTER,
        });
        header.add_child(this._counter);
        this.add_child(header);

        this._detail = wrapped(new St.Label({style_class: 'ilha-permission-detail'}));
        this.add_child(this._detail);

        this._always = wrapped(new St.Label({style_class: 'ilha-permission-always'}));
        this.add_child(this._always);

        this._buttons = new St.BoxLayout({style_class: 'ilha-permission-buttons'});
        this._deny = this._button('Negar', 'deny', Decision.DENY);
        this._alwaysButton = this._button('Sempre', 'always', Decision.ALWAYS);
        this._allow = this._button('Permitir', 'allow', Decision.ALLOW);
        this._buttons.add_child(this._deny);
        this._buttons.add_child(new St.Widget({x_expand: true}));
        this._buttons.add_child(this._alwaysButton);
        this._buttons.add_child(this._allow);
        this.add_child(this._buttons);

        this._setReactive(false);
        broker.connectObject('changed', () => this._sync(), this);
        // Escuta os botões, não o cartão: no notify::mapped do pai os filhos
        // ainda não foram mapeados, e o Clutter pula a transição de opacidade.
        this._buttons.connect('notify::mapped', () => {
            if (this._buttons.mapped)
                this._arm();
            else
                this._disarm();
        });
        this.connect('destroy', () => this._clearArm());
        this._sync();
    }

    _button(label, kind, decision) {
        const button = new St.Button({
            style_class: `ilha-permission-button ${kind}`,
            label,
            can_focus: false, // nada de Enter/Espaço por acidente
        });
        button.connect('clicked', () => {
            if (!this._current || !button.reactive)
                return;
            this._setReactive(false); // um clique só
            this._broker.decide(this._current, decision);
        });
        return button;
    }

    _sync() {
        const pending = this._broker.pending;
        const p = pending[0];
        this.visible = !!p;
        if (!p) {
            this._current = null;
            this._disarm();
            return;
        }

        this._title.text = `${p.project} · ${permissionVerb(p.tool)}`;
        this._counter.text = pending.length > 1 ? `1 de ${pending.length}` : '';
        this._detail.text = p.detail ?? p.tool;
        this._always.text = p.always ? `Sempre: ${p.always}` : '';
        this._always.visible = !!p.always;
        this._alwaysButton.visible = !!p.always;

        if (p.id !== this._current) {
            this._current = p.id;
            // Outro pedido no lugar: trava de novo antes de aceitar clique.
            if (this._buttons.mapped)
                this._arm();
        }
    }

    _setReactive(reactive) {
        for (const b of [this._deny, this._alwaysButton, this._allow])
            b.reactive = reactive;
    }

    /** Desativa os botões por ARM_MS, esmaecidos, e libera. */
    _arm() {
        this._clearArm();
        this._setReactive(false);
        this._buttons.remove_transition('opacity');
        this._buttons.opacity = DISARMED_OPACITY;
        this._buttons.ease({
            opacity: 255,
            duration: ARM_MS,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
        });
        this._armId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ARM_MS, () => {
            this._armId = 0;
            if (this._current)
                this._setReactive(true);
            return GLib.SOURCE_REMOVE;
        });
    }

    _disarm() {
        this._clearArm();
        this._setReactive(false);
        this._buttons.remove_transition('opacity');
        this._buttons.opacity = DISARMED_OPACITY;
    }

    _clearArm() {
        if (this._armId) {
            GLib.source_remove(this._armId);
            this._armId = 0;
        }
    }
});
