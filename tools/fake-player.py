#!/usr/bin/env python3
"""Player MPRIS falso para testar a Ilha sem Spotify/navegador.

Uso: python3 tools/fake-player.py [--paused]
Registra org.mpris.MediaPlayer2.ilhatest no barramento de sessão atual
(rode dentro do dbus-run-session da shell aninhada). Responde a
PlayPause/Next/Previous/SetPosition e gera uma capa em gradiente.
"""
import os
import sys
import tempfile
import time

import gi
gi.require_version('Gio', '2.0')
from gi.repository import Gio, GLib  # noqa: E402

BUS_NAME = 'org.mpris.MediaPlayer2.ilhatest'
PATH = '/org/mpris/MediaPlayer2'

XML = '''
<node>
  <interface name="org.mpris.MediaPlayer2">
    <method name="Raise"/>
    <property name="CanRaise" type="b" access="read"/>
    <property name="Identity" type="s" access="read"/>
    <property name="DesktopEntry" type="s" access="read"/>
  </interface>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="PlayPause"/>
    <method name="Next"/>
    <method name="Previous"/>
    <method name="SetPosition">
      <arg type="o" direction="in" name="TrackId"/>
      <arg type="x" direction="in" name="Position"/>
    </method>
    <signal name="Seeked"><arg type="x" name="Position"/></signal>
    <property name="PlaybackStatus" type="s" access="read"/>
    <property name="Metadata" type="a{sv}" access="read"/>
    <property name="Position" type="x" access="read"/>
    <property name="Rate" type="d" access="read"/>
    <property name="CanGoNext" type="b" access="read"/>
    <property name="CanGoPrevious" type="b" access="read"/>
    <property name="CanPlay" type="b" access="read"/>
    <property name="CanPause" type="b" access="read"/>
    <property name="CanSeek" type="b" access="read"/>
  </interface>
</node>'''

TRACKS = [
    ('Maré Alta', ['Os Ilhéus'], 215, ((255, 94, 58), (255, 42, 104))),
    ('Neon na Orla', ['Lua Cheia', 'DJ Farol'], 187, ((46, 49, 146), (27, 255, 255))),
    ('Café às Três', ['Trio Gnome'], 242, ((17, 153, 142), (56, 239, 125))),
]


def make_cover(path, colors):
    from PIL import Image
    (r1, g1, b1), (r2, g2, b2) = colors
    size = 256
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * size - 2)
            px[x, y] = (int(r1 + (r2 - r1) * t), int(g1 + (g2 - g1) * t), int(b1 + (b2 - b1) * t))
    img.save(path)


class Player:
    def __init__(self, playing):
        self.tmp = tempfile.mkdtemp(prefix='ilha-fake-player-')
        self.index = 0
        self.playing = playing
        self.base_pos = 42 * 1_000_000
        self.base_time = time.monotonic()
        self.conn = None
        for i, (*_, colors) in enumerate(TRACKS):
            make_cover(os.path.join(self.tmp, f'cover{i}.png'), colors)

    # ── estado
    def position(self):
        pos = self.base_pos
        if self.playing:
            pos += int((time.monotonic() - self.base_time) * 1_000_000)
        return min(pos, TRACKS[self.index][2] * 1_000_000)

    def metadata(self):
        title, artists, length, _ = TRACKS[self.index]
        return {
            'mpris:trackid': GLib.Variant('o', f'/org/ilha/track/{self.index}'),
            'xesam:title': GLib.Variant('s', title),
            'xesam:artist': GLib.Variant('as', artists),
            'mpris:length': GLib.Variant('x', length * 1_000_000),
            'mpris:artUrl': GLib.Variant('s', f'file://{self.tmp}/cover{self.index}.png'),
        }

    def props(self, iface):
        if iface == 'org.mpris.MediaPlayer2':
            return {
                'CanRaise': GLib.Variant('b', False),
                'Identity': GLib.Variant('s', 'Ilha Fake Player'),
                'DesktopEntry': GLib.Variant('s', ''),
            }
        return {
            'PlaybackStatus': GLib.Variant('s', 'Playing' if self.playing else 'Paused'),
            'Metadata': GLib.Variant('a{sv}', self.metadata()),
            'Position': GLib.Variant('x', self.position()),
            'Rate': GLib.Variant('d', 1.0),
            'CanGoNext': GLib.Variant('b', True),
            'CanGoPrevious': GLib.Variant('b', True),
            'CanPlay': GLib.Variant('b', True),
            'CanPause': GLib.Variant('b', True),
            'CanSeek': GLib.Variant('b', True),
        }

    def changed(self, *names):
        player = self.props('org.mpris.MediaPlayer2.Player')
        self.conn.emit_signal(None, PATH, 'org.freedesktop.DBus.Properties', 'PropertiesChanged',
                              GLib.Variant('(sa{sv}as)', ('org.mpris.MediaPlayer2.Player',
                                                          {n: player[n] for n in names}, [])))

    def set_pos(self, pos):
        self.base_pos = pos
        self.base_time = time.monotonic()

    # ── D-Bus
    def on_call(self, conn, sender, path, iface, method, params, invocation):
        if method == 'PlayPause':
            self.set_pos(self.position())
            self.playing = not self.playing
            self.changed('PlaybackStatus')
        elif method in ('Next', 'Previous'):
            self.index = (self.index + (1 if method == 'Next' else -1)) % len(TRACKS)
            self.set_pos(0)
            self.changed('Metadata')
        elif method == 'SetPosition':
            self.set_pos(params.unpack()[1])
            conn.emit_signal(None, PATH, iface, 'Seeked', GLib.Variant('(x)', (self.position(),)))
        print(f'← {method}', flush=True)
        invocation.return_value(None)

    def on_get(self, conn, sender, path, iface, prop):
        return self.props(iface)[prop]


def main():
    player = Player(playing='--paused' not in sys.argv)
    node = Gio.DBusNodeInfo.new_for_xml(XML)
    loop = GLib.MainLoop()

    def on_bus(conn, name):
        player.conn = conn
        for iface in node.interfaces:
            conn.register_object(PATH, iface, player.on_call, player.on_get, None)

    Gio.bus_own_name(Gio.BusType.SESSION, BUS_NAME, Gio.BusNameOwnerFlags.NONE,
                     on_bus, lambda *a: print(f'♪ {BUS_NAME} no ar', flush=True),
                     lambda *a: loop.quit())
    try:
        loop.run()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
