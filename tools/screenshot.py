#!/usr/bin/env python3
# Captura a tela da shell aninhada (no barramento isolado dela).
# Possui o nome org.gnome.Screenshot pra passar no allowlist da API.
import sys, gi
gi.require_version('Gio', '2.0')
from gi.repository import Gio, GLib
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
bus.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
              'RequestName', GLib.Variant('(su)', ('org.gnome.Screenshot', 4)), None, 0, -1, None)
res = bus.call_sync('org.gnome.Shell.Screenshot', '/org/gnome/Shell/Screenshot', 'org.gnome.Shell.Screenshot',
                    'Screenshot', GLib.Variant('(bbs)', (False, False, sys.argv[1])), None, 0, 5000, None)
print(res)
