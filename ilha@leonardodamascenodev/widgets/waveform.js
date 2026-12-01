// SPDX-License-Identifier: GPL-2.0-or-later
//
// "Ondinha" de música: barrinhas que sobem e descem enquanto toca.
//
// Usa Clutter.PropertyTransition direto (e não actor.ease()) de propósito:
// o ease() da shell desliga o unredirect de janelas em tela cheia enquanto a
// animação roda, e esta animação é infinita. Além disso ela só roda quando a
// ondinha está mapeada (visível) e o player está tocando.

import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

const TRANSITION = 'ilha-wave';
const DURATIONS = [520, 380, 610, 450];
const IDLE_SCALE = 0.3;

export const Waveform = GObject.registerClass(
class IlhaWaveform extends St.BoxLayout {
    _init() {
        super._init({
            style_class: 'ilha-waveform',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._playing = false;
        this._bars = DURATIONS.map(() => {
            const bar = new St.Widget({
                style_class: 'ilha-waveform-bar',
                y_align: Clutter.ActorAlign.CENTER,
                scale_y: IDLE_SCALE,
            });
            bar.set_pivot_point(0.5, 0.5);
            this.add_child(bar);
            return bar;
        });

        this.connect('notify::mapped', () => this._sync());
    }

    setPlaying(playing) {
        if (this._playing === playing)
            return;
        this._playing = playing;
        this._sync();
    }

    _sync() {
        const animate = this._playing && this.mapped;
        this._bars.forEach((bar, i) => {
            if (!animate) {
                bar.remove_transition(TRANSITION);
                bar.scale_y = IDLE_SCALE;
                return;
            }
            if (bar.get_transition(TRANSITION))
                return;

            const t = new Clutter.PropertyTransition({
                property_name: 'scale-y',
                duration: DURATIONS[i],
                repeat_count: -1,
                auto_reverse: true,
                progress_mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
            });
            t.set_from(IDLE_SCALE);
            t.set_to(1.0);
            bar.add_transition(TRANSITION, t);
        });
    }
});
