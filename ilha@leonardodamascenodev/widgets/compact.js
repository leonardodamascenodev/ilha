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

        // Serviços de seções desligadas chegam como null: a parte deles nem é criada.
        this._media = mpris ? new MediaCompact(mpris) : null;
        this._claudeView = claude ? new ClaudeCompact() : null;
        this._toast = notifications ? new NotificationCompact() : null;
        [this._media, this._claudeView, this._toast]
            .forEach(v => v && this.add_child(v));

        mpris?.connectObject('changed', () => this._sync(), this);
        claude?.connectObject('changed', () => this._sync(), this);
        notifications?.connectObject('toast-changed', () => this._sync(), this);
        this._sync();
    }

    get hasActivity() {
        return !!this._mpris?.player?.isPlaying || !!this._claude?.summary ||
            !!this._notifications?.toast;
    }

    _sync() {
        const playing = !!this._mpris?.player?.isPlaying;
        const summary = this._claude?.summary ?? null;
        const toast = this._notifications?.toast ?? null;
        const claudeUrgent = summary?.state === ClaudeState.ATTENTION;
        const showToast = !!toast && !claudeUrgent;
        const showClaude = summary !== null && !showToast && (claudeUrgent || !playing);

        if (this._toast) {
            this._toast.visible = showToast;
            if (showToast)
                this._toast.update(toast);
        }

        if (this._claudeView) {
            this._claudeView.visible = showClaude;
            if (showClaude)
                this._claudeView.update(summary);
        }

        if (this._media) {
            this._media.visible = playing && !showClaude && !showToast;
            this._media.setClaudeState(summary?.state ?? null);
        }
    }
});
