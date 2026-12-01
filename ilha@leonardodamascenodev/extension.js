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

export default class IlhaExtension extends Extension {
    enable() {
        // A shell 46 não chama disable() quando o enable() lança erro: se algo
        // quebrar no meio, desmontamos o que já subiu (inclusive o override dos
        // banners do GNOME) antes de repassar o erro.
        try {
            this._enable();
        } catch (e) {
            this.disable();
            throw e;
        }
    }

    _enable() {
        this._clockMover = new ClockMover();
        this._clockMover.moveRight();

        this._mpris = new MprisWatcher();
        this._claude = new ClaudeWatcher();
        this._settings = this.getSettings();
        this._permissions = new PermissionBroker({claude: this._claude, settings: this._settings});
        this._battery = new BatteryWatcher();
        // Por último entre os serviços: passa a interceptar os banners do GNOME.
        this._notifications = new NotificationWatcher({settings: this._settings});

        this._island = new Island({
            mpris: this._mpris,
            claude: this._claude,
            permissions: this._permissions,
            notifications: this._notifications,
            battery: this._battery,
        });
        Main.layoutManager.addTopChrome(this._island, {
            affectsInputRegion: true,
            trackFullscreen: true, // some quando um app está em tela cheia
        });
        this._island.snapToState();

        // Usado por tools/nested-screenshot.sh para fotografar a Ilha aberta.
        // ILHA_DEBUG_EXPAND=<ms> abre a Ilha sozinha depois desse atraso.
        const debugDelay = Number(GLib.getenv('ILHA_DEBUG_EXPAND'));
        if (debugDelay > 0)
            this._island.debugExpand(debugDelay);
    }

    disable() {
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
        this._settings = null;
        this._claude?.destroy();
        this._claude = null;

        this._clockMover?.restore();
        this._clockMover = null;
    }
}
