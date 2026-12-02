// SPDX-License-Identifier: GPL-2.0-or-later
//
// Ilha — Dynamic Island para o GNOME Shell.

import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClockMover} from './clockMover.js';
import {Island} from './island.js';
import {MprisWatcher} from './services/mpris.js';
import {ClaudeWatcher} from './services/claude.js';
import {PermissionBroker} from './services/permissions.js';
import {NotificationWatcher} from './services/notifications.js';
import {BatteryWatcher} from './services/battery.js';

// Mudar uma destas opções remonta a Ilha (seção desligada = serviço nem criado).
const MOUNT_KEYS = ['show-media', 'show-claude', 'show-notifications', 'show-battery', 'move-clock'];

export default class IlhaExtension extends Extension {
    enable() {
        // A shell 46 não chama disable() quando o enable() lança erro: se algo
        // quebrar no meio, desmontamos o que já subiu (inclusive o override dos
        // banners do GNOME) antes de repassar o erro.
        try {
            this._settings = this.getSettings();
            this._settings.connectObject(
                ...MOUNT_KEYS.flatMap(k => [`changed::${k}`, () => this._queueRemount()]),
                this);
            this._mount();
        } catch (e) {
            this.disable();
            throw e;
        }
    }

    disable() {
        if (this._remountId) {
            GLib.source_remove(this._remountId);
            this._remountId = 0;
        }
        this._settings?.disconnectObject(this);
        this._unmount();
        this._settings = null;
    }

    /** Várias chaves podem mudar juntas (ex.: dconf load): remonta uma vez só. */
    _queueRemount() {
        if (this._remountId)
            return;
        this._remountId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._remountId = 0;
            this._unmount();
            try {
                this._mount();
            } catch (e) {
                console.error(`[Ilha] remontagem falhou: ${e.message}`);
                this._unmount();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _mount() {
        const s = this._settings;

        if (s.get_boolean('move-clock')) {
            this._clockMover = new ClockMover();
            this._clockMover.moveRight();
        }

        if (s.get_boolean('show-media'))
            this._mpris = new MprisWatcher();
        if (s.get_boolean('show-claude')) {
            this._claude = new ClaudeWatcher();
            this._permissions = new PermissionBroker({claude: this._claude, settings: s});
        }
        if (s.get_boolean('show-battery'))
            this._battery = new BatteryWatcher();
        // Por último entre os serviços: passa a interceptar os banners do GNOME.
        if (s.get_boolean('show-notifications'))
            this._notifications = new NotificationWatcher({settings: s});

        this._island = new Island({
            settings: s,
            mpris: this._mpris ?? null,
            claude: this._claude ?? null,
            permissions: this._permissions ?? null,
            notifications: this._notifications ?? null,
            battery: this._battery ?? null,
        });
        Main.layoutManager.addTopChrome(this._island, {
            affectsInputRegion: true,
            trackFullscreen: true, // some quando um app está em tela cheia
        });
        this._island.snapToState();

        // Usado por tools/nested-*.sh para fotografar a Ilha aberta.
        // ILHA_DEBUG_EXPAND=<ms> abre a Ilha sozinha depois desse atraso.
        const debugDelay = Number(GLib.getenv('ILHA_DEBUG_EXPAND'));
        if (debugDelay > 0)
            this._island.debugExpand(debugDelay);
    }

    _unmount() {
        // Primeiro devolve os banners ao GNOME (restaura o MessageTray).
        this._notifications?.destroy();
        this._notifications = null;

        // destroy() já tira a Ilha do LayoutManager (ele escuta 'destroy').
        this._island?.destroy();
        this._island = null;

        // Serviços depois da UI (os widgets escutam eles até o destroy).
        this._mpris?.destroy();
        this._mpris = null;
        // Antes do ClaudeWatcher (escuta ele). Solta quem estiver esperando
        // e tira o objeto/nome do D-Bus.
        this._permissions?.destroy();
        this._permissions = null;
        this._battery?.destroy();
        this._battery = null;
        this._claude?.destroy();
        this._claude = null;

        this._clockMover?.restore();
        this._clockMover = null;
    }
}
