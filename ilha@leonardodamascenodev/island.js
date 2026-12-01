// SPDX-License-Identifier: GPL-2.0-or-later
//
// O ator principal da Ilha: uma "notch" preta presa na borda superior do
// monitor principal. Estados:
//   collapsed → pílula mínima no centro da barra
//   expanded  → desce e cresce com animação de mola, mostrando o conteúdo
//
// A própria Ilha é a zona de hover: como ela encosta em y = 0, basta
// jogar o mouse para o topo central da tela.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClockWidget} from './widgets/clock.js';

const State = Object.freeze({
    COLLAPSED: 'collapsed',
    EXPANDED: 'expanded',
});

const COLLAPSED_WIDTH = 160;
const EXPANDED_WIDTH = 400;
const EXPANDED_HEIGHT = 140;
const MAX_RADIUS = 32;

const EXPAND_DURATION = 420;
const COLLAPSE_DURATION = 260;
const CONTENT_FADE_IN = 220;
const CONTENT_FADE_OUT = 90;

const HOVER_IN_DELAY = 0;    // ms (vai virar preferência na etapa 5)
const HOVER_OUT_DELAY = 400; // ms

export const Island = GObject.registerClass(
class IlhaIsland extends St.Widget {
    _init() {
        super._init({
            name: 'ilha',
            style_class: 'ilha',
            reactive: true,
            track_hover: true,
            layout_manager: new Clutter.BinLayout(),
        });

        this._state = State.COLLAPSED;
        this._hoverTimeoutId = 0;

        // O viewport recorta o conteúdo durante a animação; a sombra fica
        // na Ilha (que não recorta), senão ela seria cortada também.
        this._viewport = new St.Widget({
            x_expand: true,
            y_expand: true,
            clip_to_allocation: true,
        });
        this.add_child(this._viewport);

        this._content = new St.BoxLayout({
            style_class: 'ilha-content',
            vertical: true,
            width: EXPANDED_WIDTH,
            height: EXPANDED_HEIGHT,
            opacity: 0,
            visible: false,
        });
        this._content.add_child(new ClockWidget());
        this._viewport.add_child(this._content);

        this.connect('notify::hover', () => this._onHoverChanged());
        this.connect('notify::width', () => this._onSizeChanged());
        this.connect('notify::height', () => this._onSizeChanged());

        // connectObject desconecta sozinho quando a Ilha (ou o alvo) é destruído.
        Main.layoutManager.connectObject('monitors-changed', () => this.snapToState(), this);
        Main.panel.connectObject('notify::height', () => this.snapToState(), this);

        this.connect('destroy', () => this._onDestroy());
        // O posicionamento inicial só acontece depois que a Ilha entra no
        // stage (ver extension.js), senão o St reclama de theme node.
    }

    // ── Geometria ──────────────────────────────────────────────────────────

    get _monitor() {
        return Main.layoutManager.primaryMonitor;
    }

    _collapsedHeight() {
        // Mesma altura da barra superior, como uma notch.
        return Math.max(Main.panel.height, 24);
    }

    _targetFor(state) {
        const monitor = this._monitor;
        const [width, height] = state === State.EXPANDED
            ? [EXPANDED_WIDTH, EXPANDED_HEIGHT]
            : [COLLAPSED_WIDTH, this._collapsedHeight()];
        return {
            x: Math.round(monitor.x + (monitor.width - width) / 2),
            y: monitor.y,
            width,
            height,
        };
    }

    /** Posiciona sem animação (início, troca de monitor, etc.). */
    snapToState() {
        if (!this._monitor || !this.get_stage())
            return;
        this.remove_all_transitions();
        const t = this._targetFor(this._state);
        this.set_position(t.x, t.y);
        this.set_size(t.width, t.height);
    }

    _onSizeChanged() {
        if (!this.get_stage())
            return;

        // Cantos inferiores bem arredondados, topo reto (presa na borda).
        const radius = Math.round(Math.min(this.height / 2, MAX_RADIUS));
        this.set_style(`border-radius: 0 0 ${radius}px ${radius}px;`);

        // Conteúdo tem largura fixa e fica centralizado enquanto a Ilha cresce.
        this._content.set_position(Math.round((this.width - EXPANDED_WIDTH) / 2), 0);
    }

    // ── Hover ──────────────────────────────────────────────────────────────

    _onHoverChanged() {
        if (this.hover)
            this._scheduleState(State.EXPANDED, HOVER_IN_DELAY);
        else
            this._scheduleState(State.COLLAPSED, HOVER_OUT_DELAY);
    }

    /** Agenda uma troca de estado; um novo agendamento cancela o anterior. */
    _scheduleState(target, delay) {
        this._clearHoverTimeout();
        if (target === this._state)
            return;

        if (delay <= 0) {
            this._setState(target);
            return;
        }

        this._hoverTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._hoverTimeoutId = 0;
            this._setState(target);
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Só para capturas automáticas (tools/nested-screenshot.sh). */
    debugExpand(delay) {
        this._scheduleState(State.EXPANDED, delay);
    }

    _clearHoverTimeout() {
        if (this._hoverTimeoutId) {
            GLib.source_remove(this._hoverTimeoutId);
            this._hoverTimeoutId = 0;
        }
    }

    // ── Estados / animação ────────────────────────────────────────────────

    _setState(state) {
        if (state === this._state)
            return;
        this._state = state;

        if (state === State.EXPANDED)
            this._expand();
        else
            this._collapse();
    }

    _expand() {
        const t = this._targetFor(State.EXPANDED);
        this.add_style_pseudo_class('expanded');

        this.ease({
            ...t,
            duration: EXPAND_DURATION,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });

        this._content.remove_all_transitions();
        this._content.show();
        this._content.translation_y = -12;
        this._content.ease({
            opacity: 255,
            translation_y: 0,
            delay: 90,
            duration: CONTENT_FADE_IN,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    _collapse() {
        const t = this._targetFor(State.COLLAPSED);
        this.remove_style_pseudo_class('expanded');

        this._content.remove_all_transitions();
        this._content.ease({
            opacity: 0,
            translation_y: -8,
            duration: CONTENT_FADE_OUT,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: isFinished => {
                if (isFinished)
                    this._content.hide();
            },
        });

        this.ease({
            ...t,
            duration: COLLAPSE_DURATION,
            mode: Clutter.AnimationMode.EASE_IN_OUT_CUBIC,
        });
    }

    // ── Limpeza ────────────────────────────────────────────────────────────

    _onDestroy() {
        this._clearHoverTimeout();
    }
});
