// SPDX-License-Identifier: GPL-2.0-or-later
//
// UI do Claude Code:
//   ClaudeIndicator → ✳ girando (trabalhando), ✳ pulsando (precisa de você), ✓ (terminou)
//   ClaudeWidget    → lista de sessões na Ilha expandida (clique foca o terminal)
//   ClaudeCompact   → conteúdo da pílula compacta
//
// As animações em loop usam Clutter.PropertyTransition direto (ver waveform.js)
// e só rodam enquanto o indicador está mapeado.

import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

import {ClaudeState} from '../services/claude.js';

const LOOP = 'ilha-claude-loop';
const MAX_ROWS = 3;

const STATUS_TEXT = {
    [ClaudeState.WORKING]: 'Trabalhando…',
    [ClaudeState.ATTENTION]: 'Precisa de você',
    [ClaudeState.DONE]: 'Terminou',
};

const timeFormat = new Intl.DateTimeFormat(undefined, {hour: '2-digit', minute: '2-digit'});

function ellipsized(label) {
    label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return label;
}

export const ClaudeIndicator = GObject.registerClass(
class IlhaClaudeIndicator extends St.Label {
    _init() {
        super._init({
            style_class: 'ilha-claude-indicator',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._state = null;
        this.clutter_text.x_align = Clutter.ActorAlign.CENTER;
        this.set_pivot_point(0.5, 0.5); // gira em torno do próprio centro
        this.connect('notify::mapped', () => this._syncAnimation());
    }

    setState(state) {
        if (state === this._state)
            return;
        if (this._state)
            this.remove_style_class_name(this._state);
        this._state = state;
        if (state)
            this.add_style_class_name(state);
        this.text = state === ClaudeState.DONE ? '✓' : '✳';
        this._syncAnimation(true);
    }

    _syncAnimation(restart = false) {
        const loop = this.mapped &&
            (this._state === ClaudeState.WORKING || this._state === ClaudeState.ATTENTION);
        if (!loop || restart) {
            this.remove_transition(LOOP);
            this.rotation_angle_z = 0;
            this.opacity = 255;
        }
        if (!loop || this.get_transition(LOOP))
            return;

        const working = this._state === ClaudeState.WORKING;
        const t = new Clutter.PropertyTransition({
            property_name: working ? 'rotation-angle-z' : 'opacity',
            duration: working ? 2400 : 650,
            repeat_count: -1,
            auto_reverse: !working,
            progress_mode: working
                ? Clutter.AnimationMode.LINEAR
                : Clutter.AnimationMode.EASE_IN_OUT_SINE,
        });
        t.set_from(working ? 0 : 255);
        t.set_to(working ? 360 : 70);
        this.add_transition(LOOP, t);
    }
});

const ClaudeRow = GObject.registerClass(
class IlhaClaudeRow extends St.Button {
    _init(watcher) {
        super._init({
            style_class: 'ilha-claude-row',
            x_expand: true,
            can_focus: true,
        });
        this._watcher = watcher;
        this._session = null;

        const box = new St.BoxLayout({style_class: 'ilha-claude-row-box', x_expand: true});
        this.set_child(box);

        this._indicator = new ClaudeIndicator();
        box.add_child(this._indicator);

        const text = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._project = ellipsized(new St.Label({style_class: 'ilha-claude-project'}));
        this._detail = ellipsized(new St.Label({style_class: 'ilha-claude-detail'}));
        text.add_child(this._project);
        text.add_child(this._detail);
        box.add_child(text);

        this._time = new St.Label({style_class: 'ilha-claude-time', y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this._time);

        this.connect('clicked', () => {
            if (this._session)
                this._watcher.focusSession(this._session);
        });
    }

    update(session) {
        this._session = session;
        this._indicator.setState(session.state);
        this._project.text = session.project;
        this._detail.text = session.state === ClaudeState.ATTENTION && session.message
            ? session.message
            : STATUS_TEXT[session.state];
        this._time.text = timeFormat.format(new Date(session.ts * 1000));

        for (const s of Object.values(ClaudeState))
            this.remove_style_pseudo_class(s);
        this.add_style_pseudo_class(session.state);
    }
});

export const ClaudeWidget = GObject.registerClass(
class IlhaClaudeWidget extends St.BoxLayout {
    _init(watcher) {
        super._init({
            style_class: 'ilha-claude',
            vertical: true,
            visible: false,
        });
        this._watcher = watcher;
        this._rows = new Map(); // session id → ClaudeRow

        watcher.connectObject('changed', () => this._sync(), this);
        this._sync();
    }

    _sync() {
        const sessions = this._watcher.sessions.slice(0, MAX_ROWS);
        const ids = new Set(sessions.map(s => s.id));

        for (const [id, row] of this._rows) {
            if (!ids.has(id)) {
                row.destroy();
                this._rows.delete(id);
            }
        }

        sessions.forEach((session, index) => {
            let row = this._rows.get(session.id);
            if (!row) {
                row = new ClaudeRow(this._watcher);
                this._rows.set(session.id, row);
                this.add_child(row);
            }
            row.update(session);
            this.set_child_at_index(row, index);
        });

        this.visible = sessions.length > 0;
    }
});

export const ClaudeCompact = GObject.registerClass(
class IlhaClaudeCompact extends St.BoxLayout {
    _init() {
        super._init({style_class: 'ilha-compact-claude', x_expand: true});

        this._indicator = new ClaudeIndicator();
        this._project = ellipsized(new St.Label({
            style_class: 'ilha-compact-claude-project',
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        }));
        this._status = new St.Label({
            style_class: 'ilha-compact-claude-status',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._indicator);
        this.add_child(this._project);
        this.add_child(this._status);
    }

    /** summary = {state, project, count} do ClaudeWatcher. */
    update(summary) {
        this._indicator.setState(summary.state);
        this._project.text = summary.count > 1 ? `${summary.count} sessões` : summary.project;
        this._status.text = summary.state === ClaudeState.DONE ? 'Pronto' : STATUS_TEXT[summary.state];
        for (const s of Object.values(ClaudeState))
            this.remove_style_pseudo_class(s);
        this.add_style_pseudo_class(summary.state);
    }
});
