// SPDX-License-Identifier: GPL-2.0-or-later
//
// Status das sessões do Claude Code.
//
// O hook (hooks/ilha-hook.sh) grava um JSON por sessão em
// ~/.cache/ilha/claude/<session_id>.json (escrita atômica: tmp + mv).
// Aqui observamos a pasta com Gio.FileMonitor e lemos os arquivos com IO
// assíncrono. Estados que "vencem" com o tempo (trabalhando sem sinal há
// muito tempo, "terminou" recente) são reavaliados por UM timer agendado
// para o próximo vencimento — nada de polling.
//
// Na mesma pasta, limits.json (escrito por hooks/ilha-statusline.sh) traz o
// uso das janelas de 5 h e semanal do plano.
//
// Sinais:
//   changed(transitionTo)  → algo mudou (transitionTo = novo estado, se mudou)
//   session-event(session) → um evento novo do hook chegou (usado pelas permissões)
//   session-removed(id)    → a sessão acabou (SessionEnd)

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'make_directory_async');
Gio._promisify(Gio.File.prototype, 'enumerate_children_async');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async');

/** Estados que a UI entende, do mais para o menos urgente. */
export const ClaudeState = Object.freeze({
    ATTENTION: 'attention',
    WORKING: 'working',
    DONE: 'done',
    IDLE: 'idle',
});

const PRIORITY = {attention: 0, working: 1, done: 2, idle: 3};

const STALE_WORKING_S = 20 * 60; // "trabalhando" sem nenhum evento → considera travado
const RECENT_DONE_S = 10;        // "terminou" aparece na pílula compacta por esse tempo
const HIDE_AFTER_S = 60 * 60;    // sessão sem eventos há 1 h some da lista

const LIMITS_FILE = 'limits.json';

function nowS() {
    return GLib.get_real_time() / 1_000_000;
}

function isCancelled(e) {
    return e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED);
}

function isSessionFile(name) {
    return !!name?.endsWith('.json') && !name.startsWith('.') && name !== LIMITS_FILE;
}

function str(v) {
    return typeof v === 'string' ? v : '';
}

function msOrNull(v) {
    const n = Number(v);
    return v !== null && Number.isFinite(n) && n > 0 ? n : null;
}

function parseActivity(a) {
    if (!a || typeof a !== 'object' || !str(a.tool))
        return null;
    return {tool: str(a.tool), arg: str(a.arg)};
}

function parseWindow(w) {
    const used = Number(w?.used);
    if (!w || !Number.isFinite(used))
        return null;
    return {used: Math.max(0, Math.min(100, used)), resetsAt: msOrNull(w.resets_at)};
}

export class ClaudeWatcher extends Signals.EventEmitter {
    constructor() {
        super();
        this._dir = Gio.File.new_for_path(
            GLib.build_filenamev([GLib.get_user_cache_dir(), 'ilha', 'claude']));
        this._sessions = new Map(); // nome do arquivo → sessão
        this._limits = null;        // {fiveHour, sevenDay}, resetsAt em segundos
        this._cancellable = new Gio.Cancellable();
        this._monitor = null;
        this._monitorId = 0;
        this._expiryId = 0;
        this._decoder = new TextDecoder();

        this._start().catch(e => {
            if (!isCancelled(e))
                console.warn(`[Ilha] Claude: ${e.message}`);
        });
    }

    async _start() {
        await this._ensureDir();

        this._monitor = this._dir.monitor_directory(
            Gio.FileMonitorFlags.WATCH_MOVES, this._cancellable);
        this._monitorId = this._monitor.connect('changed', (m, file, other, type) =>
            this._onMonitorEvent(file, other, type));

        // Sessões que já existiam antes do enable.
        const enumerator = await this._dir.enumerate_children_async(
            'standard::name', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, this._cancellable);
        for (;;) {
            // eslint-disable-next-line no-await-in-loop
            const infos = await enumerator.next_files_async(
                50, GLib.PRIORITY_DEFAULT, this._cancellable);
            if (!infos.length)
                break;
            for (const name of infos.map(i => i.get_name())) {
                if (isSessionFile(name))
                    this._load(this._dir.get_child(name));
                else if (name === LIMITS_FILE)
                    this._loadLimits(this._dir.get_child(name));
            }
        }
    }

    /** Cria ~/.cache/ilha/claude (async, um nível por vez). */
    async _ensureDir() {
        for (const dir of [this._dir.get_parent(), this._dir]) {
            try {
                // eslint-disable-next-line no-await-in-loop
                await dir.make_directory_async(GLib.PRIORITY_DEFAULT, this._cancellable);
            } catch (e) {
                if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
                    throw e;
            }
        }
    }

    _onMonitorEvent(file, other, type) {
        const E = Gio.FileMonitorEvent;
        const target = type === E.RENAMED ? other : file;
        if (target?.get_basename() === LIMITS_FILE) {
            if (type !== E.DELETED && type !== E.MOVED_OUT)
                this._loadLimits(target);
            return;
        }
        switch (type) {
        case E.CREATED:
        case E.CHANGES_DONE_HINT:
        case E.MOVED_IN:
            if (isSessionFile(file.get_basename()))
                this._load(file);
            break;
        case E.RENAMED: // mv do arquivo temporário → <sessão>.json
            if (isSessionFile(file.get_basename()))
                this._remove(file.get_basename());
            if (other && isSessionFile(other.get_basename()))
                this._load(other);
            break;
        case E.DELETED:
        case E.MOVED_OUT:
            this._remove(file.get_basename());
            break;
        }
    }

    async _load(file) {
        const name = file.get_basename();
        try {
            const [bytes] = await file.load_contents_async(this._cancellable);
            const data = JSON.parse(this._decoder.decode(bytes));
            if (!(data.state in PRIORITY))
                return;
            const old = this._sessions.get(name);
            const ts = Number(data.ts) || nowS();
            const session = {
                id: String(data.session_id ?? name.slice(0, -5)),
                state: data.state,
                event: str(data.event),
                project: String(data.project || GLib.path_get_basename(data.cwd ?? '') || 'Claude Code'),
                cwd: String(data.cwd ?? ''),
                message: String(data.message ?? ''),
                ts,
                tsMs: msOrNull(data.ts_ms) ?? ts * 1000,
                pids: Array.isArray(data.pids) ? data.pids.map(Number).filter(Boolean) : [],
                prompt: str(data.prompt),
                turnStart: msOrNull(data.turn_start),
                turnEnd: msOrNull(data.turn_end),
                activity: parseActivity(data.activity),
                lastTool: parseActivity(data.last_tool),
            };
            // Leitura atrasada de uma versão antiga do arquivo: ignora.
            if (old && session.tsMs < old.tsMs)
                return;
            this._sessions.set(name, session);
            if (!old || session.tsMs > old.tsMs)
                this.emit('session-event', session);
            const changed = old?.state !== data.state;
            this._update(changed ? data.state : null);
        } catch (e) {
            if (isCancelled(e))
                return;
            // Arquivo sumiu entre o evento e a leitura, ou JSON incompleto: ignora.
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND) && !(e instanceof SyntaxError))
                console.warn(`[Ilha] Claude: erro lendo ${name}: ${e.message}`);
        }
    }

    async _loadLimits(file) {
        try {
            const [bytes] = await file.load_contents_async(this._cancellable);
            const data = JSON.parse(this._decoder.decode(bytes));
            const fiveHour = parseWindow(data.five_hour);
            const sevenDay = parseWindow(data.seven_day);
            this._limits = fiveHour || sevenDay ? {fiveHour, sevenDay} : null;
            this._update(null);
        } catch (e) {
            if (!isCancelled(e) && !e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND) &&
                !(e instanceof SyntaxError))
                console.warn(`[Ilha] Claude: erro lendo ${LIMITS_FILE}: ${e.message}`);
        }
    }

    _remove(name) {
        const session = this._sessions.get(name);
        if (!session)
            return;
        this._sessions.delete(name);
        this.emit('session-removed', session.id);
        this._update(null);
    }

    /** Estado efetivo de uma sessão, aplicando os vencimentos por tempo. */
    _effectiveState(session, now) {
        const age = now - session.ts;
        if (age > HIDE_AFTER_S)
            return null;
        if (session.state === ClaudeState.WORKING && age > STALE_WORKING_S)
            return ClaudeState.IDLE;
        return session.state;
    }

    /** Agenda o timer para o próximo instante em que algo muda de estado. */
    _scheduleExpiry() {
        if (this._expiryId) {
            GLib.source_remove(this._expiryId);
            this._expiryId = 0;
        }
        const now = nowS();
        const deadlines = [];
        for (const s of this._sessions.values()) {
            deadlines.push(s.ts + HIDE_AFTER_S);
            if (s.state === ClaudeState.WORKING)
                deadlines.push(s.ts + STALE_WORKING_S);
            if (s.state === ClaudeState.DONE)
                deadlines.push(s.ts + RECENT_DONE_S);
        }
        // Janela de limite que renova some da Ilha.
        for (const w of [this._limits?.fiveHour, this._limits?.sevenDay]) {
            if (w?.resetsAt)
                deadlines.push(w.resetsAt);
        }
        const next = Math.min(...deadlines.filter(d => d > now));
        if (next === Infinity)
            return;
        const ms = Math.ceil((next - now) * 1000) + 50;
        this._expiryId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._expiryId = 0;
            this._update(null);
            return GLib.SOURCE_REMOVE;
        });
    }

    _update(transitionTo) {
        this._scheduleExpiry();
        this.emit('changed', transitionTo);
    }

    // ── API pública ───────────────────────────────────────────────────────

    /** Sessões visíveis, das mais urgentes para as menos (e mais recentes primeiro). */
    get sessions() {
        const now = nowS();
        return [...this._sessions.values()]
            .map(s => ({...s, state: this._effectiveState(s, now)}))
            .filter(s => s.state && s.state !== ClaudeState.IDLE)
            .sort((a, b) => PRIORITY[a.state] - PRIORITY[b.state] || b.ts - a.ts);
    }

    /**
     * O que mostrar na pílula compacta: attention > working > done recente.
     * null = nada (a Ilha pode recolher).
     */
    get summary() {
        const now = nowS();
        const sessions = this.sessions;
        const top = sessions[0];
        if (!top)
            return null;
        if (top.state === ClaudeState.DONE && now - top.ts > RECENT_DONE_S)
            return null;
        return {
            state: top.state,
            event: top.event,
            project: top.project,
            activity: top.activity,
            count: sessions.filter(s => s.state === top.state).length,
        };
    }

    /** Projeto de uma sessão (para o cartão de permissão). */
    projectOf(sessionId) {
        for (const s of this._sessions.values()) {
            if (s.id === sessionId)
                return s.project;
        }
        return null;
    }

    /**
     * Limites do plano, sem as janelas que já renovaram (o valor antigo não
     * vale mais). null = sem dados (plano sem rate_limits ou statusline off).
     */
    get limits() {
        const now = nowS();
        const valid = w => (w && (!w.resetsAt || w.resetsAt > now) ? w : null);
        const fiveHour = valid(this._limits?.fiveHour);
        const sevenDay = valid(this._limits?.sevenDay);
        return fiveHour || sevenDay ? {fiveHour, sevenDay} : null;
    }

    /** Traz pra frente a janela do terminal/editor onde a sessão roda. */
    focusSession(session) {
        const pids = new Set(session.pids);
        if (!pids.size)
            return false;
        const windows = global.display.list_all_windows()
            .filter(w => pids.has(w.get_pid()) && !w.skip_taskbar)
            .sort((a, b) => b.get_user_time() - a.get_user_time());
        if (windows.length) {
            Main.activateWindow(windows[0]);
            return true;
        }
        // Sem janela com esses PIDs (ex.: terminal com servidor separado):
        // tenta pelo app dono de algum dos PIDs.
        const tracker = Shell.WindowTracker.get_default();
        for (const pid of pids) {
            const app = tracker.get_app_from_pid(pid);
            if (app) {
                app.activate();
                return true;
            }
        }
        return false;
    }

    destroy() {
        this._cancellable.cancel();
        if (this._expiryId) {
            GLib.source_remove(this._expiryId);
            this._expiryId = 0;
        }
        if (this._monitor) {
            this._monitor.disconnect(this._monitorId);
            this._monitor.cancel();
        }
        this._monitor = null;
        this._monitorId = 0;
        this._sessions.clear();
    }
}
