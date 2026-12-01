// SPDX-License-Identifier: GPL-2.0-or-later
//
// Notificações do GNOME na Ilha.
//
// Lista: acompanha as notificações do MessageTray (as mesmas do calendário)
// por sinais: source-added/removed na bandeja, notification-added/removed em
// cada fonte. Nada de polling.
//
// Aviso na pílula ("toast"), no lugar do banner do GNOME (opção
// notifications-replace-banners):
//   Todo pedido de banner passa por MessageTray._updateState(), chamado via
//   `this` (então dá pra interceptar). Antes do original, as notificações
//   NÃO críticas da fila são marcadas como `acknowledged` (o mesmo que o banner
//   faz ao aparecer) e entregues à Ilha; o MessageTray descarta da fila as já
//   vistas e não mostra banner. Críticas ficam na fila: o GNOME mostra o banner
//   e a Ilha avisa também.
//
// Segurança da sessão: o override é instalado com o InjectionManager da API de
// extensões e restaurado no destroy() (disable) ou ao desligar a opção. Qualquer
// exceção dentro dele desliga a interceptação na hora e os banners do GNOME
// voltam ao normal.
//
// Sinais: changed (a lista mudou), toast-changed (o aviso da pílula mudou).

import GLib from 'gi://GLib';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';

const REPLACE_KEY = 'notifications-replace-banners';
export const TOAST_MS = 5000;

export class NotificationWatcher extends Signals.EventEmitter {
    constructor({settings}) {
        super();
        this._settings = settings;
        this._items = new Set();          // MessageTray.Notification
        this._sources = new Set();
        this._ackedByIlha = new WeakSet(); // não críticas que a Ilha "mostrou"
        this._toastedCritical = new WeakSet();
        this._toast = null;
        this._toastDeferred = false;       // chegou em tela cheia (Ilha escondida)
        this._toastId = 0;
        this._injections = null;

        Main.messageTray.connectObject(
            'source-added', (tray, source) => this._addSource(source),
            'source-removed', (tray, source) => this._removeSource(source),
            this);
        Main.messageTray.getSources().forEach(s => this._addSource(s));

        global.display.connectObject('in-fullscreen-changed',
            () => this._onFullscreenChanged(), this);
        settings.connectObject(`changed::${REPLACE_KEY}`,
            () => this._syncInterception(), this);

        // Por último: só intercepta depois que todo o resto deu certo.
        this._syncInterception();
    }

    // ── Lista ─────────────────────────────────────────────────────────────

    _addSource(source) {
        if (this._sources.has(source))
            return;
        this._sources.add(source);
        source.connectObject(
            'notification-added', (s, n) => this._add(n),
            'notification-removed', (s, n) => this._remove(n),
            this);
        source.notifications.forEach(n => this._add(n));
    }

    _removeSource(source) {
        if (!this._sources.delete(source))
            return;
        source.disconnectObject(this);
        for (const n of [...this._items]) {
            if (n.source === source)
                this._remove(n);
        }
    }

    _add(n) {
        if (this._items.has(n))
            return;
        this._items.add(n);
        n.connectObject(
            'notify::title', () => this._changed(),
            'notify::body', () => this._changed(),
            'notify::gicon', () => this._changed(),
            'notify::datetime', () => this._changed(),
            'action-added', () => this._changed(),
            'action-removed', () => this._changed(),
            'notify::acknowledged', () => {
                // Atualizada pelo app: pode avisar de novo.
                if (!n.acknowledged)
                    this._toastedCritical.delete(n);
            },
            'destroy', () => this._remove(n),
            this);
        this._changed();
    }

    _remove(n) {
        if (!this._items.delete(n))
            return;
        n.disconnectObject(this);
        if (this._toast === n)
            this._endToast(true);
        this._changed();
    }

    _changed() {
        this.emit('changed');
    }

    /** Notificações, da mais nova para a mais antiga. */
    get notifications() {
        const time = n => n.datetime?.to_unix() ?? 0;
        return [...this._items].sort((a, b) => time(b) - time(a));
    }

    /** Clique na notificação: o mesmo que clicar no banner. */
    activate(n) {
        if (this._items.has(n))
            n.activate();
    }

    /** Botão de ação ("Responder", "Marcar como lida"…). */
    runAction(n, action) {
        if (this._items.has(n) && n.actions.includes(action))
            action.activate();
    }

    dismiss(n) {
        if (this._items.has(n))
            n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
    }

    // ── Aviso na pílula ───────────────────────────────────────────────────

    /** A notificação do aviso, ou null (nenhum, ou esperando sair da tela cheia). */
    get toast() {
        return this._toastDeferred ? null : this._toast;
    }

    _showToast(n) {
        this._endToast(false);
        this._toast = n;
        this._toastDeferred = !!Main.layoutManager.primaryMonitor?.inFullscreen;
        if (!this._toastDeferred)
            this._startToastTimer();
        this.emit('toast-changed');
    }

    _startToastTimer() {
        this._toastId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TOAST_MS, () => {
            this._toastId = 0;
            this._endToast(true);
            return GLib.SOURCE_REMOVE;
        });
    }

    _onFullscreenChanged() {
        // A Ilha some em tela cheia; o aviso espera ela voltar.
        if (this._toast && this._toastDeferred && !Main.layoutManager.primaryMonitor?.inFullscreen) {
            this._toastDeferred = false;
            this._startToastTimer();
            this.emit('toast-changed');
        }
    }

    _endToast(emit) {
        if (this._toastId) {
            GLib.source_remove(this._toastId);
            this._toastId = 0;
        }
        const n = this._toast;
        this._toast = null;
        this._toastDeferred = false;
        // O banner do GNOME descarta as transitórias quando some; sem banner,
        // fazemos o mesmo quando o aviso da Ilha acaba.
        if (n && this._ackedByIlha.has(n) && n.isTransient && this._items.has(n))
            n.destroy(MessageTray.NotificationDestroyedReason.EXPIRED);
        if (emit)
            this.emit('toast-changed');
    }

    // ── Interceptação dos banners ─────────────────────────────────────────

    _syncInterception() {
        const want = this._settings.get_boolean(REPLACE_KEY);
        if (want && !this._injections) {
            this._injections = new InjectionManager();
            const watcher = this;
            this._injections.overrideMethod(Main.messageTray, '_updateState',
                original => function (...args) {
                    try {
                        watcher._takeQueue(this._notificationQueue);
                    } catch (e) {
                        console.error(`[Ilha] notificações: ${e.message}; banners do GNOME restaurados`);
                        watcher._stopInterception();
                    }
                    return original.apply(this, args);
                });
        } else if (!want) {
            this._stopInterception();
        }
    }

    _stopInterception() {
        this._injections?.clear();
        this._injections = null;
    }

    /** Pega da fila de banners o que a Ilha vai mostrar. */
    _takeQueue(queue) {
        if (!Array.isArray(queue))
            return;
        let latest = null;
        for (const n of queue) {
            if (n.acknowledged)
                continue;
            if (n.urgency === MessageTray.Urgency.CRITICAL) {
                // Fica na fila: o GNOME mostra o banner; a Ilha avisa também.
                if (!this._toastedCritical.has(n)) {
                    this._toastedCritical.add(n);
                    latest = n;
                }
                continue;
            }
            n.acknowledged = true; // o MessageTray não mostra banner de notificação vista
            this._ackedByIlha.add(n);
            n.playSound();
            latest = n;
        }
        if (latest)
            this._showToast(latest);
    }

    destroy() {
        // Primeiro devolve os banners ao GNOME.
        this._stopInterception();
        this._endToast(false);
        Main.messageTray.disconnectObject(this);
        global.display.disconnectObject(this);
        this._settings.disconnectObject(this);
        this._sources.forEach(s => s.disconnectObject(this));
        this._sources.clear();
        this._items.forEach(n => n.disconnectObject(this));
        this._items.clear();
    }
}
