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

export default class IlhaExtension extends Extension {
    enable() {
        this._clockMover = new ClockMover();
        this._clockMover.moveRight();

        this._mpris = new MprisWatcher();
        this._claude = new ClaudeWatcher();

        this._island = new Island({mpris: this._mpris, claude: this._claude});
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
        // destroy() já tira a Ilha do LayoutManager (ele escuta 'destroy').
        this._island?.destroy();
        this._island = null;

        // Serviços depois da UI (os widgets escutam eles até o destroy).
        this._mpris?.destroy();
        this._mpris = null;
        this._claude?.destroy();
        this._claude = null;

        this._clockMover?.restore();
        this._clockMover = null;
    }
}
