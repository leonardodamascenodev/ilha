// SPDX-License-Identifier: GPL-2.0-or-later
//
// Move o relógio (dateMenu) do centro da barra superior para a direita,
// como no macOS, liberando o centro para a Ilha. restore() desfaz tudo.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class ClockMover {
    constructor() {
        this._moved = false;
        this._originalIndex = 0;
    }

    moveRight() {
        const container = Main.panel.statusArea.dateMenu?.container;
        const centerBox = Main.panel._centerBox;
        const rightBox = Main.panel._rightBox;
        if (!container || !centerBox || !rightBox)
            return;
        if (container.get_parent() !== centerBox)
            return; // outra extensão já mexeu no relógio; não brigamos

        this._originalIndex = centerBox.get_children().indexOf(container);
        centerBox.remove_child(container);
        rightBox.add_child(container); // último item, igual ao macOS
        this._moved = true;
    }

    restore() {
        if (!this._moved)
            return;
        this._moved = false;

        const container = Main.panel.statusArea.dateMenu?.container;
        const centerBox = Main.panel._centerBox;
        if (!container || !centerBox)
            return;

        container.get_parent()?.remove_child(container);
        const index = Math.min(this._originalIndex, centerBox.get_n_children());
        centerBox.insert_child_at_index(container, index);
    }
}
