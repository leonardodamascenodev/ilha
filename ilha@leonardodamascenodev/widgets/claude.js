// SPDX-License-Identifier: GPL-2.0-or-later
//
// UI do Claude Code:
//   ClaudeIndicator → ✳ girando (trabalhando), ✳ pulsando (precisa de você), ✓ (terminou)
//   ClaudeWidget    → na Ilha expandida: cartão de permissão, lista de sessões
//                     (atividade, prompt, cronômetro; clique foca o terminal)
//                     e os limites do plano
//   ClaudeCompact   → conteúdo da pílula compacta
//
// O cronômetro do turno usa um timer de 1 s que só roda com o widget
// mapeado (Ilha expandida) e alguma sessão trabalhando.
// As animações em loop usam Clutter.PropertyTransition direto (ver waveform.js)
// e só rodam enquanto o indicador está mapeado.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

import {ClaudeState} from '../services/claude.js';
import {describeActivity, formatElapsed, toolLabel} from './activity.js';
import {PermissionCard} from './permission.js';

const LOOP = 'ilha-claude-loop';
const MAX_ROWS = 3;

const STATUS_TEXT = {
    [ClaudeState.WORKING]: 'Trabalhando…',
    [ClaudeState.ATTENTION]: 'Precisa de você',
    [ClaudeState.DONE]: 'Terminou',
};

const timeFormat = new Intl.DateTimeFormat(undefined, {hour: '2-digit', minute: '2-digit'});
const weekdayFormat = new Intl.DateTimeFormat(undefined, {weekday: 'short'});

const LIMIT_TRACK_WIDTH = 130;

/** Texto curto do estado de uma sessão (linha e pílula compacta). */
function statusText(session) {
    switch (session.state) {
    case ClaudeState.WORKING:
        return describeActivity(session.activity);
    case ClaudeState.ATTENTION:
        if (session.event === 'PermissionRequest')
            return session.activity ? `Permissão: ${toolLabel(session.activity.tool)}` : 'Permissão';
        return session.message || STATUS_TEXT[ClaudeState.ATTENTION];
    default:
        return STATUS_TEXT[session.state] ?? '';
    }
}

/** Cronômetro do turno: correndo (working) ou a duração final (done). */
function turnTime(session, now) {
    if (session.state === ClaudeState.WORKING && session.turnStart)
        return formatElapsed(now - session.turnStart);
    if (session.state === ClaudeState.DONE && session.turnStart && session.turnEnd)
        return formatElapsed(session.turnEnd - session.turnStart);
    return timeFormat.format(new Date(session.ts * 1000));
}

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
        this._prompt = ellipsized(new St.Label({style_class: 'ilha-claude-prompt'}));
        text.add_child(this._project);
        text.add_child(this._detail);
        text.add_child(this._prompt);
        box.add_child(text);

        this._time = new St.Label({style_class: 'ilha-claude-time', y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this._time);

        this.connect('clicked', () => {
            if (this._session)
                this._watcher.focusSession(this._session);
        });
    }

    get session() {
        return this._session;
    }

    update(session) {
        this._session = session;
        this._indicator.setState(session.state);
        this._project.text = session.project;
        this._detail.text = statusText(session);
        this._prompt.text = session.prompt ? `“${session.prompt}”` : '';
        this._prompt.visible = !!session.prompt;
        this.tick(Date.now());

        for (const s of Object.values(ClaudeState))
            this.remove_style_pseudo_class(s);
        this.add_style_pseudo_class(session.state);
    }

    tick(now) {
        if (this._session)
            this._time.text = turnTime(this._session, now);
    }
});

const LimitRow = GObject.registerClass(
class IlhaLimitRow extends St.BoxLayout {
    _init(title) {
        super._init({style_class: 'ilha-limit-row', visible: false});
        this.add_child(new St.Label({
            style_class: 'ilha-limit-title',
            text: title,
            y_align: Clutter.ActorAlign.CENTER,
        }));
        // Mesmo esquema da barra da música: fill em (0,0) com largura calculada.
        this._track = new St.Widget({
            style_class: 'ilha-limit-track',
            width: LIMIT_TRACK_WIDTH,
            y_align: Clutter.ActorAlign.CENTER,
            layout_manager: new Clutter.FixedLayout(),
        });
        this._fill = new St.Widget({style_class: 'ilha-limit-fill'});
        this._track.add_child(this._fill);
        this.add_child(this._track);
        this._pct = new St.Label({style_class: 'ilha-limit-pct', y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._pct);
        this._reset = ellipsized(new St.Label({
            style_class: 'ilha-limit-reset',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this.add_child(this._reset);
        this._track.connect('notify::height', () => {
            this._fill.height = this._track.height;
        });
    }

    /** win = {used (0–100), resetsAt (s)} ou null. */
    update(win) {
        this.visible = !!win;
        if (!win)
            return;
        this._fill.width = Math.round(LIMIT_TRACK_WIDTH * win.used / 100);
        this._fill.height = this._track.height;
        this._pct.text = `${Math.round(win.used)}%`;
        for (const c of ['warn', 'crit'])
            this.remove_style_class_name(c);
        if (win.used >= 95)
            this.add_style_class_name('crit');
        else if (win.used >= 80)
            this.add_style_class_name('warn');

        if (win.resetsAt) {
            const date = new Date(win.resetsAt * 1000);
            const soon = win.resetsAt * 1000 - Date.now() < 20 * 3600 * 1000;
            const time = timeFormat.format(date);
            // "renova 17:30" (hoje/amanhã cedo) ou "renova sáb 09:00"
            this._reset.text = soon ? `renova ${time}`
                : `renova ${weekdayFormat.format(date).replace(/\.$/, '')} ${time}`;
        } else {
            this._reset.text = '';
        }
    }
});

const LimitsView = GObject.registerClass(
class IlhaLimitsView extends St.BoxLayout {
    _init() {
        super._init({style_class: 'ilha-claude-limits', vertical: true, visible: false});
        this._fiveHour = new LimitRow('5 h');
        this._sevenDay = new LimitRow('Semana');
        this.add_child(this._fiveHour);
        this.add_child(this._sevenDay);
    }

    update(limits) {
        this.visible = !!limits;
        this._fiveHour.update(limits?.fiveHour ?? null);
        this._sevenDay.update(limits?.sevenDay ?? null);
    }
});

export const ClaudeWidget = GObject.registerClass(
class IlhaClaudeWidget extends St.BoxLayout {
    _init(watcher, broker) {
        super._init({
            style_class: 'ilha-claude',
            vertical: true,
            visible: false,
        });
        this._watcher = watcher;
        this._broker = broker;
        this._rows = new Map(); // session id → ClaudeRow
        this._tickId = 0;

        this._card = new PermissionCard(broker);
        this.add_child(this._card);
        this._list = new St.BoxLayout({vertical: true, style_class: 'ilha-claude-list'});
        this.add_child(this._list);
        this._limits = new LimitsView();
        this.add_child(this._limits);

        watcher.connectObject('changed', () => this._sync(), this);
        broker.connectObject('changed', () => this._sync(), this);
        this.connect('notify::mapped', () => this._syncTicker());
        this.connect('destroy', () => this._stopTicker());
        this._sync();
    }

    _syncTicker() {
        const need = this.mapped && [...this._rows.values()]
            .some(r => r.session?.state === ClaudeState.WORKING && r.session.turnStart);
        if (!need) {
            this._stopTicker();
            return;
        }
        if (this._tickId)
            return;
        this._tickId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            const now = Date.now();
            this._rows.forEach(r => r.tick(now));
            return GLib.SOURCE_CONTINUE;
        });
    }

    _stopTicker() {
        if (this._tickId) {
            GLib.source_remove(this._tickId);
            this._tickId = 0;
        }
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
                this._list.add_child(row);
            }
            row.update(session);
            this._list.set_child_at_index(row, index);
        });

        const hasPending = this._broker.pending.length > 0;
        this._list.visible = sessions.length > 0;
        // Limites só junto das sessões (senão toda expansão ficaria mais alta).
        this._limits.update(sessions.length ? this._watcher.limits : null);
        this.visible = sessions.length > 0 || hasPending;
        this._syncTicker();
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
        this._status = ellipsized(new St.Label({
            style_class: 'ilha-compact-claude-status',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this.add_child(this._indicator);
        this.add_child(this._project);
        this.add_child(this._status);
    }

    /** summary = {state, event, project, activity, count} do ClaudeWatcher. */
    update(summary) {
        this._indicator.setState(summary.state);
        this._project.text = summary.count > 1 ? `${summary.count} sessões` : summary.project;
        if (summary.state === ClaudeState.DONE)
            this._status.text = 'Pronto';
        else if (summary.state === ClaudeState.ATTENTION && summary.event !== 'PermissionRequest')
            this._status.text = STATUS_TEXT[ClaudeState.ATTENTION];
        else
            this._status.text = statusText(summary);
        for (const s of Object.values(ClaudeState))
            this.remove_style_pseudo_class(s);
        this.add_style_pseudo_class(summary.state);
    }
});
