// SPDX-License-Identifier: GPL-2.0-or-later
//
// Preferências da Ilha. Tudo vale na hora: as chaves de seção fazem a
// extensão remontar a Ilha; o resto é lido quando é usado.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

function switchRow(settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

export default class IlhaPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // Mantém a referência viva enquanto a janela existir.
        window._ilhaSettings = settings;

        const page = new Adw.PreferencesPage({
            title: 'Geral',
            icon_name: 'preferences-system-symbolic',
        });
        window.add(page);

        // ── Seções ─────────────────────────────────────────────────────────
        const sections = new Adw.PreferencesGroup({
            title: 'Seções',
            description: 'O que aparece na Ilha. Seção desligada não consome nada.',
        });
        page.add(sections);
        sections.add(switchRow(settings, 'show-media', 'Música',
            'Player atual (Spotify, navegador, etc.) com controles e ondinha.'));
        sections.add(switchRow(settings, 'show-claude', 'Claude Code',
            'Sessões, atividade, limites do plano e pedidos de permissão. ' +
            'Requer os hooks (make install-claude).'));
        sections.add(switchRow(settings, 'show-notifications', 'Notificações',
            'As últimas notificações e o aviso na pílula.'));
        sections.add(switchRow(settings, 'show-battery', 'Bateria',
            'Ao lado da data, em aparelhos com bateria.'));

        // ── Comportamento ──────────────────────────────────────────────────
        const behavior = new Adw.PreferencesGroup({title: 'Comportamento'});
        page.add(behavior);

        const delay = new Adw.SpinRow({
            title: 'Atraso para recolher',
            subtitle: 'Milissegundos depois que o mouse sai da Ilha.',
            adjustment: new Gtk.Adjustment({
                lower: 0,
                upper: 2000,
                step_increment: 50,
                page_increment: 200,
            }),
        });
        settings.bind('collapse-delay', delay, 'value', Gio.SettingsBindFlags.DEFAULT);
        behavior.add(delay);

        behavior.add(switchRow(settings, 'move-clock', 'Mover o relógio para a direita',
            'Libera o centro da barra superior para a Ilha, como no macOS.'));

        // ── Claude Code ────────────────────────────────────────────────────
        const claude = new Adw.PreferencesGroup({title: 'Claude Code'});
        page.add(claude);
        const approve = switchRow(settings, 'claude-approve-in-island',
            'Responder permissões na Ilha',
            'Mostra Permitir / Sempre / Negar quando o Claude Code pede permissão. ' +
            'Desligado, a Ilha só avisa e você responde no terminal.');
        settings.bind('show-claude', approve, 'sensitive', Gio.SettingsBindFlags.GET);
        claude.add(approve);

        // ── Notificações ───────────────────────────────────────────────────
        const notifications = new Adw.PreferencesGroup({title: 'Notificações'});
        page.add(notifications);
        const replace = switchRow(settings, 'notifications-replace-banners',
            'Mostrar na Ilha em vez do banner do GNOME',
            'A notificação aparece por alguns segundos na pílula. ' +
            'Notificações críticas continuam com o banner do GNOME também.');
        settings.bind('show-notifications', replace, 'sensitive', Gio.SettingsBindFlags.GET);
        notifications.add(replace);
    }
}
