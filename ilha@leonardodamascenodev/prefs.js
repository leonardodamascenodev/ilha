// SPDX-License-Identifier: GPL-2.0-or-later
//
// Preferências da Ilha (mínimo por enquanto; a etapa 5 amplia).

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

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

        const claude = new Adw.PreferencesGroup({
            title: 'Claude Code',
            description: 'Integração via hooks do Claude Code (hooks/ilha-hook.sh).',
        });
        page.add(claude);

        const approve = new Adw.SwitchRow({
            title: 'Responder permissões na Ilha',
            subtitle: 'Mostra Permitir / Sempre / Negar quando o Claude Code pede permissão. ' +
                'Desligado, a Ilha só avisa e você responde no terminal.',
        });
        settings.bind('claude-approve-in-island', approve, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        claude.add(approve);
    }
}
