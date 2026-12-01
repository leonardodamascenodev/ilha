// SPDX-License-Identifier: GPL-2.0-or-later
//
// Conteúdo da pílula compacta. Decide o que mostrar quando há atividade:
//   - Claude precisando de você        → Claude (é o mais urgente)
//   - notificação nova (~5 s)          → ícone + título + corpo
//   - música tocando                   → capinha + ondinha (+ ✳ do Claude, se houver)
//   - só Claude (trabalhando/terminou) → Claude
// `hasActivity` diz à Ilha se ela deve ficar compacta ou recolher.

import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import {ClaudeState} from '../services/claude.js';
import {ClaudeCompact} from './claude.js';
import {MediaCompact} from './media.js';
import {NotificationCompact} from './notifications.js';

export const CompactView = GObject.registerClass(
class IlhaCompactView extends St.Widget {
    _init({mpris, claude, notifications}) {
        super._init({
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
            y_expand: true,
        });
        this._mpris = mpris;
        this._claude = claude;
        this._notifications = notifications;

        this._media = new MediaCompact(mpris);
        this._claudeView = new ClaudeCompact();
        this._toast = new NotificationCompact();
        this.add_child(this._media);
        this.add_child(this._claudeView);
        this.add_child(this._toast);

        mpris.connectObject('changed', () => this._sync(), this);
        claude.connectObject('changed', () => this._sync(), this);
        notifications.connectObject('toast-changed', () => this._sync(), this);
        this._sync();
    }

    get hasActivity() {
        return !!this._mpris.player?.isPlaying || this._claude.summary !== null ||
            this._notifications.toast !== null;
    }

    _sync() {
        const playing = !!this._mpris.player?.isPlaying;
        const summary = this._claude.summary;
        const toast = this._notifications.toast;
        const claudeUrgent = summary?.state === ClaudeState.ATTENTION;
        const showToast = !!toast && !claudeUrgent;
        const showClaude = summary !== null && !showToast && (claudeUrgent || !playing);

        this._toast.visible = showToast;
        if (showToast)
            this._toast.update(toast);

        this._claudeView.visible = showClaude;
        if (showClaude)
            this._claudeView.update(summary);

        this._media.visible = playing && !showClaude && !showToast;
        this._media.setClaudeState(summary?.state ?? null);
    }
});
