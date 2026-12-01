// SPDX-License-Identifier: GPL-2.0-or-later
//
// Conteúdo da pílula compacta. Decide o que mostrar quando há atividade:
//   - Claude precisando de você        → Claude (é o mais urgente)
//   - música tocando                   → capinha + ondinha (+ ✳ do Claude, se houver)
//   - só Claude (trabalhando/terminou) → Claude
// `hasActivity` diz à Ilha se ela deve ficar compacta ou recolher.

import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import {ClaudeState} from '../services/claude.js';
import {ClaudeCompact} from './claude.js';
import {MediaCompact} from './media.js';

export const CompactView = GObject.registerClass(
class IlhaCompactView extends St.Widget {
    _init({mpris, claude}) {
        super._init({
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
            y_expand: true,
        });
        this._mpris = mpris;
        this._claude = claude;

        this._media = new MediaCompact(mpris);
        this._claudeView = new ClaudeCompact();
        this.add_child(this._media);
        this.add_child(this._claudeView);

        mpris.connectObject('changed', () => this._sync(), this);
        claude.connectObject('changed', () => this._sync(), this);
        this._sync();
    }

    get hasActivity() {
        return !!this._mpris.player?.isPlaying || this._claude.summary !== null;
    }

    _sync() {
        const playing = !!this._mpris.player?.isPlaying;
        const summary = this._claude.summary;
        const showClaude = summary !== null &&
            (summary.state === ClaudeState.ATTENTION || !playing);

        this._claudeView.visible = showClaude;
        if (showClaude)
            this._claudeView.update(summary);

        this._media.visible = playing && !showClaude;
        this._media.setClaudeState(summary?.state ?? null);
    }
});
