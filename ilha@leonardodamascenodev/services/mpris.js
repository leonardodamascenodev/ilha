// SPDX-License-Identifier: GPL-2.0-or-later
//
// Observa os players MPRIS da sessão (Spotify, Brave/Chromium, Firefox, VLC…)
// e expõe o "player ativo". Tudo assíncrono e orientado a sinais:
//   - NameOwnerChanged  → players que surgem/somem
//   - PropertiesChanged → status, metadados, capacidades
//   - Seeked            → saltos na posição
// A posição (que o MPRIS NÃO notifica) é estimada localmente a partir da
// última leitura + tempo decorrido × Rate; só lemos Position via D-Bus quando
// algo muda (play/pause, troca de faixa, seek) — nada de polling no barramento.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';

const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
const MPRIS_PATH = '/org/mpris/MediaPlayer2';

const DBusIface = `
<node>
  <interface name="org.freedesktop.DBus">
    <method name="ListNames">
      <arg type="as" direction="out" name="names"/>
    </method>
    <signal name="NameOwnerChanged">
      <arg type="s" name="name"/>
      <arg type="s" name="oldOwner"/>
      <arg type="s" name="newOwner"/>
    </signal>
  </interface>
</node>`;

const MprisIface = `
<node>
  <interface name="org.mpris.MediaPlayer2">
    <method name="Raise"/>
    <property name="CanRaise" type="b" access="read"/>
    <property name="Identity" type="s" access="read"/>
    <property name="DesktopEntry" type="s" access="read"/>
  </interface>
</node>`;

const PlayerIface = `
<node>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="PlayPause"/>
    <method name="Next"/>
    <method name="Previous"/>
    <method name="SetPosition">
      <arg type="o" direction="in" name="TrackId"/>
      <arg type="x" direction="in" name="Position"/>
    </method>
    <signal name="Seeked">
      <arg type="x" name="Position"/>
    </signal>
    <property name="PlaybackStatus" type="s" access="read"/>
    <property name="Metadata" type="a{sv}" access="read"/>
    <property name="Rate" type="d" access="read"/>
    <property name="CanGoNext" type="b" access="read"/>
    <property name="CanGoPrevious" type="b" access="read"/>
    <property name="CanPlay" type="b" access="read"/>
    <property name="CanPause" type="b" access="read"/>
    <property name="CanSeek" type="b" access="read"/>
  </interface>
</node>`;

const DBusProxy = Gio.DBusProxy.makeProxyWrapper(DBusIface);
const MprisProxy = Gio.DBusProxy.makeProxyWrapper(MprisIface);
const PlayerProxy = Gio.DBusProxy.makeProxyWrapper(PlayerIface);

function isCancelled(error) {
    return error?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED);
}

/**
 * Um player MPRIS. Emite 'changed' quando qualquer coisa visível muda e
 * 'closed' quando o player some do barramento.
 */
export class MprisPlayer extends Signals.EventEmitter {
    constructor(busName) {
        super();
        this.busName = busName;
        this.lastActive = 0; // GLib.get_monotonic_time() da última vez que tocou

        this._cancellable = new Gio.Cancellable();
        this._seekedId = 0;
        this._ready = 0;

        this._title = '';
        this._artists = '';
        this._artUrl = '';
        this._trackId = null;
        this._length = 0; // µs

        // Estimativa de posição
        this._basePosition = 0; // µs
        this._baseTime = GLib.get_monotonic_time();

        this._mpris = new MprisProxy(Gio.DBus.session, busName, MPRIS_PATH,
            (proxy, error) => this._onProxyReady(error), this._cancellable);
        this._player = new PlayerProxy(Gio.DBus.session, busName, MPRIS_PATH,
            (proxy, error) => this._onProxyReady(error), this._cancellable);
    }

    _onProxyReady(error) {
        if (isCancelled(error))
            return;
        if (error) {
            console.warn(`[Ilha] proxy MPRIS de ${this.busName} falhou: ${error.message}`);
            this.destroy();
            this.emit('closed');
            return;
        }
        if (++this._ready < 2)
            return;

        this._mpris.connectObject('notify::g-name-owner', () => {
            if (!this._mpris.g_name_owner)
                this._close();
        }, this);
        if (!this._mpris.g_name_owner) {
            this._close();
            return;
        }

        this._player.connectObject('g-properties-changed',
            (proxy, changed) => this._onPropertiesChanged(changed.deepUnpack()), this);
        this._seekedId = this._player.connectSignal('Seeked',
            (proxy, sender, [position]) => this._setPosition(position));

        if (this.isPlaying)
            this.lastActive = GLib.get_monotonic_time();
        this._readMetadata();
        this._syncPosition();
        this.emit('changed');
    }

    _onPropertiesChanged(changed) {
        if ('PlaybackStatus' in changed) {
            if (this.isPlaying)
                this.lastActive = GLib.get_monotonic_time();
            this._syncPosition();
        }
        if ('Metadata' in changed) {
            const oldTrack = this._trackId;
            this._readMetadata();
            if (this._trackId !== oldTrack)
                this._syncPosition();
        }
        this.emit('changed');
    }

    _readMetadata() {
        const raw = this._player.Metadata ?? {};
        const meta = {};
        for (const key in raw)
            meta[key] = raw[key].deepUnpack();

        // Players mandam metadados tortos com frequência; valida tudo.
        this._title = typeof meta['xesam:title'] === 'string' ? meta['xesam:title'] : '';
        const artists = meta['xesam:artist'];
        this._artists = Array.isArray(artists)
            ? artists.filter(a => typeof a === 'string').join(', ')
            : typeof artists === 'string' ? artists : '';
        this._artUrl = typeof meta['mpris:artUrl'] === 'string' ? meta['mpris:artUrl'] : '';
        this._trackId = typeof meta['mpris:trackid'] === 'string' ? meta['mpris:trackid'] : null;
        const length = Number(meta['mpris:length'] ?? 0);
        this._length = Number.isFinite(length) && length > 0 ? length : 0;
    }

    /** Lê Position de verdade (Properties.Get), sem bloquear. */
    async _syncPosition() {
        try {
            // DBusConnection.call já vem "promisificado" pela shell.
            const reply = await Gio.DBus.session.call(
                this.busName, MPRIS_PATH, 'org.freedesktop.DBus.Properties', 'Get',
                new GLib.Variant('(ss)', ['org.mpris.MediaPlayer2.Player', 'Position']),
                new GLib.VariantType('(v)'), Gio.DBusCallFlags.NONE, 1000, this._cancellable);
            const [value] = reply.deepUnpack();
            this._setPosition(Number(value.deepUnpack()));
        } catch (e) {
            // Vários players (ex.: alguns sites no Brave) não expõem Position.
            if (!isCancelled(e))
                this._setPosition(0);
        }
    }

    _setPosition(position) {
        if (!this._player)
            return;
        this._basePosition = Math.max(0, position);
        this._baseTime = GLib.get_monotonic_time();
        this.emit('changed');
    }

    _close() {
        this.destroy();
        this.emit('closed');
    }

    // ── API pública ───────────────────────────────────────────────────────

    get ready() {
        return this._ready >= 2 && this._player !== null;
    }

    get title() {
        return this._title;
    }

    get artists() {
        return this._artists;
    }

    get artUrl() {
        return this._artUrl;
    }

    /** Duração da faixa em µs (0 = desconhecida, ex.: live). */
    get length() {
        return this._length;
    }

    get status() {
        return this._player?.PlaybackStatus ?? 'Stopped';
    }

    get isPlaying() {
        return this.status === 'Playing';
    }

    get canGoNext() {
        return !!this._player?.CanGoNext;
    }

    get canGoPrevious() {
        return !!this._player?.CanGoPrevious;
    }

    get canSeek() {
        return !!this._player?.CanSeek && this._trackId !== null && this._length > 0;
    }

    /** O player tem algo que valha a pena mostrar? */
    get hasTrack() {
        return this.ready && this._title !== '';
    }

    get identity() {
        return this._mpris?.Identity ?? '';
    }

    get app() {
        const entry = this._mpris?.DesktopEntry;
        if (!entry)
            return null;
        return Shell.AppSystem.get_default().lookup_app(`${entry}.desktop`);
    }

    /** Posição estimada em µs. */
    get position() {
        let position = this._basePosition;
        if (this.isPlaying) {
            const rate = this._player?.Rate ?? 1;
            position += (GLib.get_monotonic_time() - this._baseTime) * (rate > 0 ? rate : 1);
        }
        return this._length > 0 ? Math.min(position, this._length) : position;
    }

    playPause() {
        this._player?.PlayPauseAsync().catch(e => this._logError(e));
    }

    next() {
        this._player?.NextAsync().catch(e => this._logError(e));
    }

    previous() {
        this._player?.PreviousAsync().catch(e => this._logError(e));
    }

    /** Pula para uma posição absoluta (µs). */
    seekTo(position) {
        if (!this.canSeek)
            return;
        this._player.SetPositionAsync(this._trackId, Math.round(position))
            .catch(e => this._logError(e));
    }

    /** Traz a janela do player pra frente (ou abre o app). */
    raise() {
        const app = this.app;
        if (app)
            app.activate();
        else if (this._mpris?.CanRaise)
            this._mpris.RaiseAsync().catch(e => this._logError(e));
    }

    _logError(e) {
        if (!isCancelled(e))
            console.warn(`[Ilha] ${this.busName}: ${e.message}`);
    }

    destroy() {
        this._cancellable.cancel();
        if (this._player) {
            if (this._seekedId)
                this._player.disconnectSignal(this._seekedId);
            this._player.disconnectObject(this);
        }
        this._mpris?.disconnectObject(this);
        this._seekedId = 0;
        this._player = null;
        this._mpris = null;
    }
}

/**
 * Mantém a lista de players e escolhe o ativo:
 *   1. o que está tocando (o que começou a tocar por último, se houver vários);
 *   2. senão, o último que tocou e ainda tem uma faixa carregada.
 * Emite 'changed' sempre que o player ativo ou o estado dele mudar.
 */
export class MprisWatcher extends Signals.EventEmitter {
    constructor() {
        super();
        this._players = new Map();
        this._active = null;
        this._cancellable = new Gio.Cancellable();
        this._nameOwnerId = 0;

        this._dbus = new DBusProxy(Gio.DBus.session, 'org.freedesktop.DBus',
            '/org/freedesktop/DBus', (proxy, error) => this._onDBusReady(error),
            this._cancellable);
    }

    async _onDBusReady(error) {
        if (error) {
            if (!isCancelled(error))
                console.warn(`[Ilha] não consegui falar com o D-Bus: ${error.message}`);
            return;
        }

        this._nameOwnerId = this._dbus.connectSignal('NameOwnerChanged',
            (proxy, sender, [name, oldOwner, newOwner]) => {
                if (!name.startsWith(MPRIS_PREFIX))
                    return;
                if (newOwner && !oldOwner)
                    this._addPlayer(name);
            });

        try {
            const [names] = await this._dbus.ListNamesAsync();
            names.filter(n => n.startsWith(MPRIS_PREFIX)).forEach(n => this._addPlayer(n));
        } catch (e) {
            if (!isCancelled(e))
                console.warn(`[Ilha] ListNames falhou: ${e.message}`);
        }
    }

    _addPlayer(busName) {
        if (!this._dbus || this._players.has(busName))
            return;

        const player = new MprisPlayer(busName);
        player.connectObject(
            'changed', () => this._update(),
            'closed', () => {
                player.disconnectObject(this);
                this._players.delete(busName);
                this._update();
            }, this);
        this._players.set(busName, player);
    }

    _pickActive() {
        const candidates = [...this._players.values()].filter(p => p.hasTrack);
        const byRecency = (a, b) => b.lastActive - a.lastActive;

        const playing = candidates.filter(p => p.isPlaying).sort(byRecency);
        if (playing.length)
            return playing[0];

        // Mantém o atual se ele ainda for válido (evita "pular" entre pausados).
        if (this._active && candidates.includes(this._active))
            return this._active;

        return candidates.filter(p => p.status !== 'Stopped').sort(byRecency)[0] ?? null;
    }

    _update() {
        this._active = this._pickActive();
        this.emit('changed');
    }

    /** O player a mostrar, ou null. */
    get player() {
        return this._active;
    }

    destroy() {
        this._cancellable.cancel();
        if (this._dbus && this._nameOwnerId)
            this._dbus.disconnectSignal(this._nameOwnerId);
        this._nameOwnerId = 0;
        this._dbus = null;

        for (const player of this._players.values()) {
            player.disconnectObject(this);
            player.destroy();
        }
        this._players.clear();
        this._active = null;
    }
}
