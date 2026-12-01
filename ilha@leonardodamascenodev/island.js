// SPDX-License-Identifier: GPL-2.0-or-later
//
// O ator principal da Ilha: uma "notch" preta presa na borda superior do
// monitor principal. Estados:
//   collapsed → pílula mínima no centro da barra
//   compact   → pílula um pouco mais larga com indicadores (ex.: música tocando)
//   expanded  → desce e cresce com animação de mola, mostrando o conteúdo
//
// A própria Ilha é a zona de hover: como ela encosta em y = 0, basta
// jogar o mouse para o topo central da tela. Ao sair, ela volta para o
// "estado base" (compact se houver algo acontecendo, senão collapsed).

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClockWidget} from './widgets/clock.js';
import {MediaWidget, MediaCompact} from './widgets/media.js';

const State = Object.freeze({
    COLLAPSED: 'collapsed',
    COMPACT: 'compact',
    EXPANDED: 'expanded',
});

const COLLAPSED_WIDTH = 160;
const COMPACT_WIDTH = 240;
const EXPANDED_WIDTH = 400;
const MIN_EXPANDED_HEIGHT = 120;
const MAX_RADIUS = 32;

const EXPAND_DURATION = 420;
const COLLAPSE_DURATION = 260;
const RESIZE_DURATION = 220;
const LAYER_FADE_IN = 220;
const LAYER_FADE_OUT = 90;

const HOVER_IN_DELAY = 0;    // ms (vai virar preferência na etapa 5)
const HOVER_OUT_DELAY = 400; // ms

export const Island = GObject.registerClass(
class IlhaIsland extends St.Widget {
    _init({mpris}) {
        super._init({
            name: 'ilha',
            style_class: 'ilha',
            reactive: true,
            track_hover: true,
            layout_manager: new Clutter.BinLayout(),
        });

        this._mpris = mpris;
        this._state = State.COLLAPSED;
        this._hoverTimeoutId = 0;
        this._debugTimeoutId = 0;
        this._targetHeight = 0;

        // O viewport recorta o conteúdo durante a animação; a sombra fica
        // na Ilha (que não recorta), senão ela seria cortada também.
        this._viewport = new St.Widget({
            x_expand: true,
            y_expand: true,
            clip_to_allocation: true,
        });
        this.add_child(this._viewport);

        // Camada expandida
        this._content = new St.BoxLayout({
            style_class: 'ilha-content',
            vertical: true,
            width: EXPANDED_WIDTH,
            opacity: 0,
            visible: false,
        });
        this._clock = new ClockWidget();
        this._media = new MediaWidget(mpris);
        this._content.add_child(this._clock);
        this._content.add_child(this._media);
        this._viewport.add_child(this._content);

        // Camada compacta
        this._compact = new St.BoxLayout({
            style_class: 'ilha-compact',
            width: COMPACT_WIDTH,
            opacity: 0,
            visible: false,
        });
        this._compact.add_child(new MediaCompact(mpris));
        this._viewport.add_child(this._compact);

        this.connect('notify::hover', () => this._onHoverChanged());
        this.connect('notify::width', () => this._onSizeChanged());
        this.connect('notify::height', () => this._onSizeChanged());

        // connectObject desconecta sozinho quando a Ilha (ou o alvo) é destruído.
        Main.layoutManager.connectObject('monitors-changed', () => this.snapToState(), this);
        Main.panel.connectObject('notify::height', () => this.snapToState(), this);
        mpris.connectObject('changed', () => this._onActivityChanged(), this);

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

    _expandedHeight() {
        const [, natural] = this._content.get_preferred_height(EXPANDED_WIDTH);
        return Math.max(Math.ceil(natural), MIN_EXPANDED_HEIGHT);
    }

    _targetFor(state) {
        const monitor = this._monitor;
        let width, height;
        switch (state) {
        case State.EXPANDED:
            [width, height] = [EXPANDED_WIDTH, this._expandedHeight()];
            break;
        case State.COMPACT:
            [width, height] = [COMPACT_WIDTH, this._collapsedHeight()];
            break;
        default:
            [width, height] = [COLLAPSED_WIDTH, this._collapsedHeight()];
        }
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
        this._compact.height = this._collapsedHeight();
        if (this._state !== State.EXPANDED)
            this._state = this._baseState();
        const t = this._targetFor(this._state);
        this._targetHeight = t.height;
        this.set_position(t.x, t.y);
        this.set_size(t.width, t.height);
        this._showLayer(this._compact, this._state === State.COMPACT, false);
    }

    _onSizeChanged() {
        if (!this.get_stage())
            return;

        // Cantos inferiores bem arredondados, topo reto (presa na borda).
        const radius = Math.round(Math.min(this.height / 2, MAX_RADIUS));
        this.set_style(`border-radius: 0 0 ${radius}px ${radius}px;`);

        // As camadas têm largura fixa e ficam centralizadas enquanto a Ilha muda.
        this._content.set_position(Math.round((this.width - EXPANDED_WIDTH) / 2), 0);
        this._compact.set_position(Math.round((this.width - COMPACT_WIDTH) / 2), 0);
    }

    // ── Atividade (música, e depois Claude Code) ──────────────────────────

    /** Estado de repouso: compacto se tiver algo acontecendo. */
    _baseState() {
        return this._mpris.player?.isPlaying ? State.COMPACT : State.COLLAPSED;
    }

    _onActivityChanged() {
        this._clock.setCompact(this._media.visible);

        if (this._state === State.EXPANDED) {
            // Conteúdo pode ter mudado de altura (música apareceu/sumiu).
            this._resizeExpanded();
        } else if (!this.hover && !this._hoverTimeoutId) {
            this._setState(this._baseState());
        }
    }

    _resizeExpanded() {
        // Compara com o alvo (não com a altura atual), pra não atropelar a
        // animação de mola a cada 'changed' do MPRIS.
        const t = this._targetFor(State.EXPANDED);
        if (t.height === this._targetHeight)
            return;
        this._targetHeight = t.height;
        this.ease({
            ...t,
            duration: RESIZE_DURATION,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    // ── Hover ──────────────────────────────────────────────────────────────

    _onHoverChanged() {
        if (this.hover)
            this._scheduleState(State.EXPANDED, HOVER_IN_DELAY);
        else
            this._scheduleState(this._baseState(), HOVER_OUT_DELAY);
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
            // Reavalia: a música pode ter parado enquanto esperávamos.
            this._setState(target === State.EXPANDED ? target : this._baseState());
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Só para capturas automáticas (tools/nested-screenshot.sh). */
    debugExpand(delay) {
        // Timer próprio: não pode ocupar o do hover (que bloqueia _onActivityChanged).
        this._debugTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._debugTimeoutId = 0;
            this._setState(State.EXPANDED);
            return GLib.SOURCE_REMOVE;
        });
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
        const expanding = state === State.EXPANDED;
        const wasExpanded = this._state === State.EXPANDED;
        this._state = state;

        if (expanding)
            this.add_style_pseudo_class('expanded');
        else
            this.remove_style_pseudo_class('expanded');

        this._media.setActive(expanding);
        this._showLayer(this._content, expanding);
        this._showLayer(this._compact, state === State.COMPACT);

        let duration, mode;
        if (expanding)
            [duration, mode] = [EXPAND_DURATION, Clutter.AnimationMode.EASE_OUT_BACK];
        else if (wasExpanded)
            [duration, mode] = [COLLAPSE_DURATION, Clutter.AnimationMode.EASE_IN_OUT_CUBIC];
        else // collapsed ↔ compact: pequeno "respiro" lateral
            [duration, mode] = [EXPAND_DURATION, Clutter.AnimationMode.EASE_OUT_BACK];

        const target = this._targetFor(state);
        this._targetHeight = target.height;
        this.ease({...target, duration, mode});
    }

    /** Fade + leve descida de uma camada (conteúdo expandido ou compacto). */
    _showLayer(layer, show, animate = true) {
        layer.remove_all_transitions();
        if (!animate) {
            layer.visible = show;
            layer.opacity = show ? 255 : 0;
            layer.translation_y = 0;
            return;
        }

        if (show) {
            layer.show();
            layer.translation_y = -8;
            layer.ease({
                opacity: 255,
                translation_y: 0,
                delay: 90,
                duration: LAYER_FADE_IN,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        } else if (layer.visible) {
            layer.ease({
                opacity: 0,
                translation_y: -6,
                duration: LAYER_FADE_OUT,
                mode: Clutter.AnimationMode.EASE_IN_QUAD,
                onStopped: isFinished => {
                    if (isFinished)
                        layer.hide();
                },
            });
        }
    }

    // ── Limpeza ────────────────────────────────────────────────────────────

    _onDestroy() {
        this._clearHoverTimeout();
        if (this._debugTimeoutId) {
            GLib.source_remove(this._debugTimeoutId);
            this._debugTimeoutId = 0;
        }
    }
});
