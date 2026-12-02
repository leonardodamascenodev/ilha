#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-2.0-or-later
# Captura quadros de uma área da shell aninhada pela API de Screenshot (no
# barramento isolado dela) até receber SIGTERM/SIGINT, e escreve a lista de
# quadros com a duração de cada um (formato concat do ffmpeg).
#
# Não usa o org.gnome.Shell.Screencast de propósito: na aninhada ele pode
# gravar conteúdo da sessão real por trás da janela.
#
# Uso: framegrab.py PASTA X Y LARGURA ALTURA [FPS_MAX]
import os, signal, sys, time, gi
gi.require_version('Gio', '2.0')
from gi.repository import Gio, GLib

out, x, y, w, h = sys.argv[1], *map(int, sys.argv[2:6])
interval = 1 / (int(sys.argv[6]) if len(sys.argv) > 6 else 20)
os.makedirs(out, exist_ok=True)

bus = Gio.bus_get_sync(Gio.BusType.SESSION)
# A API só aceita chamadas de nomes conhecidos (ver screenshot.py).
bus.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
              'RequestName', GLib.Variant('(su)', ('org.gnome.Screenshot', 4)), None, 0, -1, None)

running = True
def stop(*_):
    global running
    running = False
signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGINT, stop)

frames = []
while running:
    t = time.monotonic()
    path = os.path.join(out, f'{len(frames):05d}.png')
    bus.call_sync('org.gnome.Shell.Screenshot', '/org/gnome/Shell/Screenshot',
                  'org.gnome.Shell.Screenshot', 'ScreenshotArea',
                  GLib.Variant('(iiiibs)', (x, y, w, h, False, path)), None, 0, 5000, None)
    frames.append((path, t))
    time.sleep(max(0, interval - (time.monotonic() - t)))

with open(os.path.join(out, 'frames.txt'), 'w') as f:
    for i, (path, t) in enumerate(frames):
        nxt = frames[i + 1][1] if i + 1 < len(frames) else t + interval
        f.write(f"file '{path}'\nduration {nxt - t:.3f}\n")
    if frames:
        f.write(f"file '{frames[-1][0]}'\n")  # o concat ignora a duração do último
print(f'{len(frames)} quadros')
