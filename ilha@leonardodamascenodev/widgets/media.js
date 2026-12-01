// SPDX-License-Identifier: GPL-2.0-or-later
//
// UI de música da Ilha:
//   MediaWidget  → cartão completo (capa, título, artista, controles, progresso)
//   MediaCompact → pílula compacta (capinha + ondinha) quando está tocando
// Os dois só "assistem" o MprisWatcher; quem decide estado é a Ilha.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

import {Waveform} from './waveform.js';
import {ClaudeIndicator} from './claude.js';

const COVER_SIZE = 56;
const COMPACT_COVER_SIZE = 20;
const FALLBACK_ICON = 'audio-x-generic-symbolic';

/** Ícone da capa: artUrl (arquivo ou http, carregado async pelo St) → ícone do app → genérico. */
function coverGIcon(player) {
    if (player.artUrl)
        return new Gio.FileIcon({file: Gio.File.new_for_uri(player.artUrl)});
    return player.app?.get_icon() ?? new Gio.ThemedIcon({name: FALLBACK_ICON});
}

function coverKey(player) {
    return player.artUrl || player.app?.get_id() || FALLBACK_ICON;
}

/** µs → "m:ss" (ou "h:mm:ss"). */
function formatTime(us) {
    const total = Math.max(0, Math.floor(us / 1_000_000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function label(styleClass, props = {}) {
    const l = new St.Label({style_class: styleClass, ...props});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return l;
}

function controlButton(iconName, styleClass = '') {
    return new St.Button({
        style_class: `ilha-media-button ${styleClass}`,
        can_focus: true,
        child: new St.Icon({icon_name: iconName}),
    });
}

export const MediaWidget = GObject.registerClass(
class IlhaMediaWidget extends St.BoxLayout {
    _init(watcher) {
        super._init({
            style_class: 'ilha-media',
            vertical: true,
            visible: false,
        });

        this._watcher = watcher;
        this._player = null;
        this._coverKey = null;
        this._active = false; // Ilha expandida?
        this._tickId = 0;

        // ── Linha principal: capa | título/artista | controles
        const row = new St.BoxLayout({style_class: 'ilha-media-row'});
        this.add_child(row);

        this._cover = new St.Icon({
            style_class: 'ilha-media-cover',
            icon_size: COVER_SIZE,
        });
        const coverButton = new St.Button({
            style_class: 'ilha-media-cover-button',
            child: this._cover,
            y_align: Clutter.ActorAlign.CENTER,
        });
        coverButton.connect('clicked', () => this._player?.raise());
        row.add_child(coverButton);

        const info = new St.BoxLayout({
            style_class: 'ilha-media-info',
            vertical: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._title = label('ilha-media-title');
        this._artist = label('ilha-media-artist');
        info.add_child(this._title);
        info.add_child(this._artist);
        row.add_child(info);

        const controls = new St.BoxLayout({
            style_class: 'ilha-media-controls',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._prev = controlButton('media-skip-backward-symbolic');
        this._playPause = controlButton('media-playback-start-symbolic', 'ilha-media-playpause');
        this._next = controlButton('media-skip-forward-symbolic');
        this._prev.connect('clicked', () => this._player?.previous());
        this._playPause.connect('clicked', () => this._player?.playPause());
        this._next.connect('clicked', () => this._player?.next());
        controls.add_child(this._prev);
        controls.add_child(this._playPause);
        controls.add_child(this._next);
        row.add_child(controls);

        // ── Progresso: 1:02 ━━━━━○──── 3:45
        this._progress = new St.BoxLayout({style_class: 'ilha-media-progress'});
        this._elapsed = new St.Label({style_class: 'ilha-media-time', y_align: Clutter.ActorAlign.CENTER});
        this._total = new St.Label({style_class: 'ilha-media-time', y_align: Clutter.ActorAlign.CENTER});
        // Layout fixo: o preenchimento fica em (0, 0) e só muda de largura.
        this._track = new St.Widget({
            style_class: 'ilha-progress-track',
            reactive: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._fill = new St.Widget({style_class: 'ilha-progress-fill'});
        this._track.add_child(this._fill);
        this._track.connect('button-press-event', (actor, event) => this._onSeek(event));
        this._track.connect('notify::width', () => this._updateProgress());
        this._progress.add_child(this._elapsed);
        this._progress.add_child(this._track);
        this._progress.add_child(this._total);
        this.add_child(this._progress);

        watcher.connectObject('changed', () => this._sync(), this);
        this.connect('notify::mapped', () => this._syncTimer());
        this.connect('destroy', () => this._stopTimer());
        this._sync();
    }

    /** A Ilha avisa quando está expandida; só aí o progresso anda. */
    setActive(active) {
        this._active = active;
        if (active)
            this._updateProgress();
        this._syncTimer();
    }

    _sync() {
        const player = this._watcher.player;
        this._player = player;
        this.visible = player !== null;
        if (!player) {
            this._syncTimer();
            return;
        }

        this._title.text = player.title;
        this._artist.text = player.artists || player.identity;

        const key = coverKey(player);
        if (key !== this._coverKey) {
            this._coverKey = key;
            this._cover.gicon = coverGIcon(player);
        }

        this._playPause.child.icon_name = player.isPlaying
            ? 'media-playback-pause-symbolic'
            : 'media-playback-start-symbolic';
        this._prev.reactive = player.canGoPrevious;
        this._next.reactive = player.canGoNext;
        this._prev.opacity = player.canGoPrevious ? 255 : 90;
        this._next.opacity = player.canGoNext ? 255 : 90;

        this._progress.visible = player.length > 0;
        this._track.reactive = player.canSeek;
        this._updateProgress();
        this._syncTimer();
    }

    _updateProgress() {
        const player = this._player;
        if (!player || player.length <= 0)
            return;
        const position = player.position;
        const fraction = Math.min(1, position / player.length);
        this._elapsed.text = formatTime(position);
        this._total.text = formatTime(player.length);
        if (this._track.has_allocation()) {
            this._fill.set_size(Math.round(this._track.width * fraction), this._track.height);
            this._fill.set_position(0, 0);
        }
    }

    _onSeek(event) {
        const player = this._player;
        if (!player?.canSeek || this._track.width <= 0)
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = event.get_coords();
        const [ok, localX] = this._track.transform_stage_point(x, y);
        if (!ok)
            return Clutter.EVENT_PROPAGATE;
        const fraction = Math.max(0, Math.min(1, localX / this._track.width));
        player.seekTo(fraction * player.length);
        return Clutter.EVENT_STOP;
    }

    // Timer de 1 s só enquanto: Ilha expandida + visível + tocando + duração conhecida.
    _syncTimer() {
        const needed = this._active && this.mapped && this._player?.isPlaying &&
            this._player.length > 0;
        if (needed && !this._tickId) {
            this._tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
                this._updateProgress();
                return GLib.SOURCE_CONTINUE;
            });
        } else if (!needed) {
            this._stopTimer();
        }
    }

    _stopTimer() {
        if (this._tickId) {
            GLib.source_remove(this._tickId);
            this._tickId = 0;
        }
    }
});

export const MediaCompact = GObject.registerClass(
class IlhaMediaCompact extends St.BoxLayout {
    _init(watcher) {
        super._init({style_class: 'ilha-compact-media', x_expand: true});

        this._watcher = watcher;
        this._coverKey = null;

        this._cover = new St.Icon({
            style_class: 'ilha-compact-cover',
            icon_size: COMPACT_COVER_SIZE,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._cover);
        this.add_child(new St.Widget({x_expand: true}));
        // ✳ do Claude ao lado da ondinha quando os dois estão ativos.
        this._claude = new ClaudeIndicator();
        this._claude.add_style_class_name('small');
        this._claude.visible = false;
        this.add_child(this._claude);
        this._wave = new Waveform();
        this.add_child(this._wave);

        watcher.connectObject('changed', () => this._sync(), this);
        this._sync();
    }

    setClaudeState(state) {
        this._claude.visible = state !== null;
        if (state)
            this._claude.setState(state);
    }

    _sync() {
        const player = this._watcher.player;
        this._wave.setPlaying(!!player?.isPlaying);
        if (!player)
            return;
        const key = coverKey(player);
        if (key !== this._coverKey) {
            this._coverKey = key;
            this._cover.gicon = coverGIcon(player);
        }
    }
});
