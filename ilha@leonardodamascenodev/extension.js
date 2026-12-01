// SPDX-License-Identifier: GPL-2.0-or-later
//
// Ilha — Dynamic Island para o GNOME Shell.

import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClockMover} from './clockMover.js';
import {Island} from './island.js';

export default class IlhaExtension extends Extension {
    enable() {
        this._clockMover = new ClockMover();
        this._clockMover.moveRight();

        this._island = new Island();
        Main.layoutManager.addTopChrome(this._island, {
            affectsInputRegion: true,
            trackFullscreen: true, // some quando um app está em tela cheia
        });
        this._island.snapToState();

        // Usado por tools/nested-screenshot.sh para fotografar a Ilha aberta.
        if (GLib.getenv('ILHA_DEBUG_EXPAND'))
            this._island.debugExpand(1500);
    }

    disable() {
        // destroy() já tira a Ilha do LayoutManager (ele escuta 'destroy').
        this._island?.destroy();
        this._island = null;

        this._clockMover?.restore();
        this._clockMover = null;
    }
}
