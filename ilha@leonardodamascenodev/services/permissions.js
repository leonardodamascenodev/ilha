// SPDX-License-Identifier: GPL-2.0-or-later
//
// Pedidos de permissão do Claude Code respondidos na Ilha.
//
// O hook PermissionRequest (hooks/ilha-hook.sh) chama o método D-Bus
// RequestPermission e fica esperando. A chamada só é respondida quando:
//   - você clica Permitir / Sempre / Negar na Ilha  → a decisão;
//   - o pedido é respondido em outro lugar, ou não deve ser segurado → '' (vazio),
//     e aí o diálogo normal do Claude Code decide.
//
// ⚠️ REGRA DE SEGURANÇA: o D-Bus expõe SÓ RequestPermission. Nenhum método
// D-Bus responde, aprova ou lista pedidos. A decisão sai exclusivamente de
// decide(), chamado pelo clique no cartão da Ilha (widgets/permission.js).
//
// Como saber que o pedido foi respondido no terminal (o Claude Code 2.1 não
// manda tool_use_id no PermissionRequest, então casamos por ferramenta +
// argumentos):
//   - PostToolUse/PostToolUseFailure da mesma ferramenta e alvo, ou
//     UserPromptSubmit/Stop/SessionEnd da sessão (via ClaudeWatcher);
//   - o processo do hook sumiu do barramento (o Claude Code o matou);
//   - o transcript ganhou o tool_result daquela chamada (negado no terminal
//     não gera evento nenhum). O transcript só é observado enquanto há
//     pedido pendente, com FileMonitor e leitura assíncrona do fim do arquivo;
//   - passou do limite de espera (MAX_HOLD_S).

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';

Gio._promisify(Gio.File.prototype, 'query_info_async');
Gio._promisify(Gio.File.prototype, 'read_async');
Gio._promisify(Gio.InputStream.prototype, 'skip_async');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');
Gio._promisify(Gio.InputStream.prototype, 'close_async');

const BUS_NAME = 'io.github.leonardodamascenodev.Ilha';
const OBJECT_PATH = '/io/github/leonardodamascenodev/Ilha';
const IFACE_XML = `
<node>
  <interface name="io.github.leonardodamascenodev.Ilha.Claude">
    <method name="RequestPermission">
      <arg type="s" direction="in" name="request"/>
      <arg type="s" direction="out" name="decision"/>
    </method>
  </interface>
</node>`;

const SETTINGS_KEY = 'claude-approve-in-island';
const MAX_HOLD_S = 580;          // antes dos 595 s do busctl e dos 600 s do hook
const MAX_PENDING = 16;
const TRANSCRIPT_TAIL = 512 * 1024;
const DETAIL_CHARS = 400;
const NOT_APPROVABLE = new Set(['AskUserQuestion', 'ExitPlanMode']);
const DENY_MESSAGE = 'O usuário negou este pedido pela Ilha.';

/** Eventos que encerram o turno: nada mais a perguntar. */
const TURN_OVER = new Set(['UserPromptSubmit', 'Stop', 'StopFailure', 'SessionStart']);
const TOOL_DONE = new Set(['PostToolUse', 'PostToolUseFailure']);

export const Decision = Object.freeze({
    ALLOW: 'allow',
    ALWAYS: 'always',
    DENY: 'deny',
});

const DESTINATIONS = {
    session: 'nesta sessão',
    localSettings: 'neste projeto (só você)',
    projectSettings: 'neste projeto (compartilhado)',
    userSettings: 'em todos os projetos',
};

const MODES = {
    acceptEdits: 'aceitar edições automaticamente',
    plan: 'modo plano',
    default: 'modo padrão',
};

function isCancelled(e) {
    return e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED);
}

function isObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function clip(text, max) {
    const chars = [...text.trim()];
    return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
}

function deepEqual(a, b) {
    if (a === b)
        return true;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b ||
        Array.isArray(a) !== Array.isArray(b))
        return false;
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length)
        return false;
    return ka.every(k => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
}

/**
 * Mesmos argumentos, tolerando campos que só um lado tem (valores padrão
 * preenchidos pelo Claude Code, ou strings grandes que o hook não manda).
 */
export function sameInput(a, b) {
    const within = (small, big) => isObject(small) && isObject(big) &&
        Object.keys(small).length > 0 &&
        Object.entries(small).every(([k, v]) => Object.hasOwn(big, k) && deepEqual(v, big[k]));
    return deepEqual(a, b) || within(a, b) || within(b, a);
}

/** O que você está aprovando: comando, arquivo, URL… */
export function detailOf(tool, input) {
    const field = k => (typeof input?.[k] === 'string' && input[k].trim() ? input[k] : null);
    const home = GLib.get_home_dir();
    const path = p => (p && p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);
    let text;
    switch (tool) {
    case 'Bash':
        text = field('command');
        break;
    case 'Read': case 'Edit': case 'MultiEdit': case 'Write':
        text = path(field('file_path'));
        break;
    case 'NotebookEdit':
        text = path(field('notebook_path'));
        break;
    case 'WebFetch':
        text = field('url');
        break;
    case 'WebSearch':
        text = field('query');
        break;
    case 'Grep': case 'Glob':
        text = field('pattern');
        break;
    }
    if (!text && isObject(input) && Object.keys(input).length)
        text = JSON.stringify(input); // MCP e outras: os argumentos, compactos
    return text ? clip(text, DETAIL_CHARS) : null;
}

/**
 * Das sugestões do Claude Code ("não perguntar de novo"), fica só o que
 * PERMITE: adicionar regras de allow, trocar de modo (menos
 * bypassPermissions) e liberar pastas. Devolve o texto do botão Sempre.
 */
export function alwaysOf(suggestions) {
    const updates = [];
    const parts = [];
    for (const u of Array.isArray(suggestions) ? suggestions : []) {
        if (!isObject(u))
            continue;
        let what = null;
        if (u.type === 'addRules' && u.behavior === 'allow' && Array.isArray(u.rules)) {
            const rules = u.rules
                .filter(r => isObject(r) && typeof r.toolName === 'string' && r.toolName)
                .map(r => (typeof r.ruleContent === 'string' && r.ruleContent
                    ? `${r.toolName}(${r.ruleContent})` : r.toolName));
            if (rules.length)
                what = rules.join(', ');
        } else if (u.type === 'setMode' && typeof u.mode === 'string' &&
                   u.mode !== 'bypassPermissions') {
            what = MODES[u.mode] ?? `modo ${u.mode}`;
        } else if (u.type === 'addDirectories' && Array.isArray(u.directories)) {
            const dirs = u.directories.filter(d => typeof d === 'string' && d);
            if (dirs.length)
                what = `acesso a ${dirs.join(', ')}`;
        }
        if (!what)
            continue;
        updates.push(u);
        const where = DESTINATIONS[u.destination];
        parts.push(where ? `${what} ${where}` : what);
    }
    return {label: parts.length ? parts.join('; ') : null, updates};
}

function decisionBody(decision, pending) {
    let d;
    switch (decision) {
    case Decision.ALWAYS:
        d = pending.alwaysUpdates.length
            ? {behavior: 'allow', updatedPermissions: pending.alwaysUpdates}
            : {behavior: 'allow'};
        break;
    case Decision.DENY:
        d = {behavior: 'deny', message: DENY_MESSAGE};
        break;
    default:
        d = {behavior: 'allow'};
    }
    return {hookSpecificOutput: {hookEventName: 'PermissionRequest', decision: d}};
}

function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class PermissionBroker extends Signals.EventEmitter {
    constructor({claude, settings}) {
        super();
        this._claude = claude;
        this._settings = settings;
        this._pending = [];
        this._seq = 0;
        this._decoder = new TextDecoder();

        // Objeto à parte com UM método: é tudo o que o D-Bus enxerga.
        const impl = {
            RequestPermissionAsync: (params, invocation) => this._onRequest(params, invocation),
        };
        this._dbus = Gio.DBusExportedObject.wrapJSObject(IFACE_XML, impl);
        try {
            this._dbus.export(Gio.DBus.session, OBJECT_PATH);
        } catch (e) {
            console.warn(`[Ilha] permissões: não deu pra exportar ${OBJECT_PATH}: ${e.message}`);
        }
        this._nameId = Gio.bus_own_name_on_connection(Gio.DBus.session, BUS_NAME,
            Gio.BusNameOwnerFlags.NONE, null, null);

        claude.connectObject(
            'session-event', (w, session) => this._onSessionEvent(session),
            'session-removed', (w, id) => this._releaseWhere(p => p.sessionId === id),
            this);
        settings.connectObject(`changed::${SETTINGS_KEY}`, () => {
            if (!this.enabled)
                this._releaseWhere(() => true);
        }, this);
    }

    get enabled() {
        return this._settings.get_boolean(SETTINGS_KEY);
    }

    /** Pedidos pendentes, do mais antigo para o mais novo (só leitura, p/ a UI). */
    get pending() {
        return this._pending.map(p => ({
            id: p.id,
            sessionId: p.sessionId,
            project: this._claude.projectOf(p.sessionId) ?? p.project,
            tool: p.tool,
            detail: p.detail,
            always: p.alwaysLabel,
            created: p.created,
        }));
    }

    /**
     * A resposta do clique na Ilha. Único caminho que aprova ou nega algo;
     * NÃO deve ser exposto por D-Bus nem chamado por outro código.
     */
    decide(id, decision) {
        const p = this._pending.find(x => x.id === id);
        if (!p || !Object.values(Decision).includes(decision))
            return false;
        this._finish(p, JSON.stringify(decisionBody(decision, p)));
        return true;
    }

    // ── Chegada de um pedido ───────────────────────────────────────────────

    _onRequest([request], invocation) {
        const reply = s => {
            try {
                invocation.return_value(new GLib.Variant('(s)', [s]));
            } catch (e) {
                console.warn(`[Ilha] permissões: ${e.message}`);
            }
        };

        let v;
        try {
            v = JSON.parse(request);
        } catch {
            reply('');
            return;
        }
        const sessionId = typeof v?.session_id === 'string' ? v.session_id : '';
        const tool = typeof v?.tool_name === 'string' ? v.tool_name : '';
        if (!this.enabled || !/^[A-Za-z0-9_-]+$/.test(sessionId) || !tool ||
            NOT_APPROVABLE.has(tool) || this._pending.length >= MAX_PENDING) {
            reply('');
            return;
        }

        const input = isObject(v.tool_input) ? v.tool_input : {};
        const always = alwaysOf(v.permission_suggestions);
        const cwd = typeof v.cwd === 'string' ? v.cwd : '';
        const p = {
            id: String(++this._seq),
            sessionId,
            tool,
            input,
            key: typeof v.ilha_key === 'string' ? v.ilha_key : '',
            project: GLib.path_get_basename(cwd || 'Claude Code'),
            detail: detailOf(tool, input),
            alwaysLabel: always.label,
            alwaysUpdates: always.updates,
            created: Date.now(),
            reply,
            done: false,
            timeoutId: 0,
            watchId: 0,
            transcript: typeof v.transcript_path === 'string' ? v.transcript_path : '',
            cancellable: new Gio.Cancellable(),
            monitor: null,
            monitorId: 0,
            baseSize: null,
            checking: false,
            dirty: false,
        };

        p.timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, MAX_HOLD_S, () => {
            p.timeoutId = 0;
            this._finish(p, '');
            return GLib.SOURCE_REMOVE;
        });

        // O hook morreu (Claude Code desistiu dele): solta.
        const sender = invocation.get_sender();
        if (sender) {
            p.watchId = Gio.bus_watch_name_on_connection(Gio.DBus.session, sender,
                Gio.BusNameWatcherFlags.NONE, null, () => this._finish(p, ''));
        }

        this._pending.push(p);
        this._watchTranscript(p);
        this.emit('changed');
    }

    // ── Respondido em outro lugar ─────────────────────────────────────────

    _onSessionEvent(session) {
        this._releaseWhere(p => {
            if (p.sessionId !== session.id || session.tsMs <= p.created)
                return false;
            if (TURN_OVER.has(session.event))
                return true;
            return TOOL_DONE.has(session.event) &&
                session.lastTool?.tool === p.tool && session.lastTool.arg === p.key;
        });
    }

    _releaseWhere(match) {
        for (const p of this._pending.filter(match))
            this._finish(p, '');
    }

    _watchTranscript(p) {
        const path = p.transcript;
        if (!path || !GLib.path_is_absolute(path) || !path.endsWith('.jsonl'))
            return;
        const file = Gio.File.new_for_path(path);
        try {
            p.monitor = file.monitor_file(Gio.FileMonitorFlags.NONE, p.cancellable);
        } catch {
            return;
        }
        p.monitorId = p.monitor.connect('changed', (m, f, o, type) => {
            const E = Gio.FileMonitorEvent;
            if (type === E.CHANGED || type === E.CHANGES_DONE_HINT || type === E.CREATED)
                this._checkTranscript(p);
        });
        // Só resultados escritos DEPOIS do pedido contam (o mesmo comando pode
        // ter sido aprovado antes, com outro tool_use_id).
        file.query_info_async('standard::size', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, p.cancellable)
            .then(info => {
                p.baseSize = info.get_size();
            })
            .catch(e => {
                if (!isCancelled(e))
                    p.baseSize = 0;
            });
    }

    async _checkTranscript(p) {
        if (p.done || p.baseSize === null)
            return;
        if (p.checking) {
            p.dirty = true;
            return;
        }
        p.checking = true;
        try {
            do {
                p.dirty = false;
                // eslint-disable-next-line no-await-in-loop
                if (await this._answeredInTranscript(p)) {
                    this._finish(p, '');
                    break;
                }
            } while (p.dirty && !p.done);
        } catch (e) {
            if (!isCancelled(e) && !e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                console.warn(`[Ilha] permissões: erro lendo o transcript: ${e.message}`);
        } finally {
            p.checking = false;
        }
    }

    /** Lê o fim do transcript: a chamada pendente já tem tool_result? */
    async _answeredInTranscript(p) {
        const file = Gio.File.new_for_path(p.transcript);
        const prio = GLib.PRIORITY_DEFAULT;
        const info = await file.query_info_async('standard::size',
            Gio.FileQueryInfoFlags.NONE, prio, p.cancellable);
        const size = info.get_size();
        if (size <= p.baseSize)
            return false;

        const start = Math.max(0, size - TRANSCRIPT_TAIL);
        const stream = await file.read_async(prio, p.cancellable);
        const chunks = [];
        let got = 0;
        try {
            if (start)
                await stream.skip_async(start, prio, p.cancellable);
            while (got < size - start) {
                // eslint-disable-next-line no-await-in-loop
                const bytes = await stream.read_bytes_async(size - start - got, prio, p.cancellable);
                const data = bytes.toArray();
                if (!data.length)
                    break;
                chunks.push(data);
                got += data.length;
            }
        } finally {
            stream.close_async(prio, null).catch(() => {});
        }
        const all = new Uint8Array(got);
        let offset = 0;
        for (const c of chunks) {
            all.set(c, offset);
            offset += c.length;
        }

        // O tool_use mais recente dessa ferramenta com esses argumentos.
        const lines = this._decoder.decode(all).split('\n');
        if (start)
            lines.shift(); // linha cortada no meio
        let toolUseId = null;
        for (let i = lines.length - 1; i >= 0 && !toolUseId; i--) {
            if (!lines[i].includes('"tool_use"'))
                continue;
            let entry;
            try {
                entry = JSON.parse(lines[i]);
            } catch {
                continue;
            }
            const content = entry?.message?.content;
            if (!Array.isArray(content))
                continue;
            const item = content.findLast(c => c?.type === 'tool_use' && c.name === p.tool &&
                typeof c.id === 'string' && sameInput(c.input, p.input));
            toolUseId = item?.id ?? null;
        }
        if (!toolUseId)
            return false;

        const after = this._decoder.decode(all.subarray(Math.max(0, p.baseSize - start)));
        const re = new RegExp(`"tool_use_id"\\s*:\\s*"${escapeRegExp(toolUseId)}"`);
        return after.split('\n').some(l => l.includes('tool_result') && re.test(l));
    }

    // ── Fim de um pedido ──────────────────────────────────────────────────

    _finish(p, answer) {
        if (p.done)
            return;
        p.done = true;
        this._pending = this._pending.filter(x => x !== p);
        if (p.timeoutId)
            GLib.source_remove(p.timeoutId);
        p.timeoutId = 0;
        if (p.watchId)
            Gio.bus_unwatch_name(p.watchId);
        p.watchId = 0;
        p.cancellable.cancel();
        if (p.monitor) {
            p.monitor.disconnect(p.monitorId);
            p.monitor.cancel();
            p.monitor = null;
        }
        p.reply(answer);
        this.emit('changed');
    }

    destroy() {
        this._claude.disconnectObject(this);
        this._settings.disconnectObject(this);
        // Quem estiver esperando recebe '' e cai no diálogo do terminal.
        this._releaseWhere(() => true);
        this._dbus.unexport();
        if (this._nameId) {
            Gio.bus_unown_name(this._nameId);
            this._nameId = 0;
        }
    }
}
