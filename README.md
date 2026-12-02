<div align="center">

# Ilha 🏝️

**A Dynamic Island for GNOME Shell**: music, Claude Code, notifications, clock and battery in a black pill that drops down from the top of your screen.

[![GNOME 46](https://img.shields.io/badge/GNOME_Shell-46-4A86CF?logo=gnome&logoColor=white)](https://release.gnome.org/46/)
[![Wayland](https://img.shields.io/badge/Wayland-ready-FFBC00?logo=wayland&logoColor=black)](#requirements)
[![Claude Code](https://img.shields.io/badge/Claude_Code-integrated-D97757?logo=claude&logoColor=white)](#claude-code-integration)
[![License: GPL-2.0-or-later](https://img.shields.io/badge/license-GPL--2.0--or--later-blue)](LICENSE)

**English** · [Português (Brasil)](README.pt-BR.md)

<img src="docs/demo.gif" alt="Ilha demo: the pill drops down on hover, shows music with a waveform, Claude Code working, a permission request being approved with a click, and a notification arriving" width="560">

</div>

Ilha ("island" in Portuguese) is a GNOME Shell extension inspired by the notch apps on macOS. A black pill lives at the top center of the screen. Touch the top edge with your mouse and it springs down to show what is going on. When something happens (a song starts, Claude Code needs you, a message arrives) it grows a little and tells you without getting in the way.

> [!NOTE]
> The interface is currently in **Brazilian Portuguese**. Translations are on the [roadmap](#roadmap).

## Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Claude Code integration](#claude-code-integration)
- [How to use](#how-to-use)
- [Preferences](#preferences)
- [Uninstalling](#uninstalling)
- [Troubleshooting](#troubleshooting)
- [Security](#security)
- [Architecture](#architecture)
- [Development](#development)
- [Roadmap](#roadmap)
- [Credits](#credits)
- [License](#license)

## Features

| | |
|---|---|
| <img src="docs/screenshots/expanded.png" alt="Expanded with the music player" width="400"> | **🎵 Music.** Any MPRIS player (Spotify, browsers, Rhythmbox, VLC…). Cover art, title, artist, play/pause, previous/next and a seekable progress bar. While music plays, the pill shows the cover and an animated waveform. |
| <img src="docs/screenshots/claude.png" alt="Claude Code permission request with Deny, Always and Allow buttons" width="400"> | **✳ Claude Code.** Every session with what it is doing right now ("editing app.test.ts", "running npm test"), your last prompt and a turn timer. **Approve permission requests with a click.** Your plan's 5-hour and weekly usage limits are shown too. Click a session to jump to its terminal. |
| <img src="docs/screenshots/notifications.png" alt="Latest notifications with action buttons" width="400"> | **🔔 Notifications.** New notifications appear in the pill instead of GNOME's banner. The expanded island lists the latest three, with their action buttons ("Reply", "Mark as read"). Critical ones still get GNOME's banner, so you never miss them. |

Also included:

- **🕐 Clock and battery** in the header, with "Charged" when full and red at 20% or less.
- **Spring animations.** It expands with a little bounce and pulses when Claude finishes or needs you.
- **Stays out of the way.** It hides with fullscreen apps, and timers and animations only run while visible.
- **Moves the clock to the right**, like macOS, so the island has the center (optional).

<p align="center">
  <img src="docs/screenshots/compact.png" alt="Compact pill while music plays" width="280">
  <img src="docs/screenshots/compact-claude.png" alt="Compact pill while Claude Code works" width="280">
  <img src="docs/screenshots/compact-notification.png" alt="Compact pill with a new notification" width="280">
</p>

## Requirements

- **GNOME Shell 46** (tested on Ubuntu 24.04 / Zorin OS 18, Wayland). X11 works too. Other versions are not supported yet.
- `make`, `git` and `glib-compile-schemas` to install from source.
- For the Claude Code integration: [Claude Code](https://docs.anthropic.com/en/docs/claude-code), `jq` and `busctl` (comes with systemd). `notify-send` is optional.

## Installation

**1. Install the tools** (if you don't have them yet):

```bash
# Ubuntu, Debian, Zorin, Pop!_OS…
sudo apt install git make jq libglib2.0-bin

# Fedora
sudo dnf install git make jq glib2
```

**2. Download and install the extension:**

```bash
git clone https://github.com/leonardodamascenodev/ilha.git
cd ilha
make install
```

**3. Log out and log back in.** On Wayland, GNOME only loads new extensions at login. On X11 you can press <kbd>Alt</kbd>+<kbd>F2</kbd>, type `r` and press <kbd>Enter</kbd> instead.

**4. Enable it:**

```bash
gnome-extensions enable ilha@leonardodamascenodev
```

You can also use the **Extensions** app. The pill appears at the top center of the screen. Move your mouse there to open it.

To update later, run `git pull && make install` and log in again.

## Claude Code integration

Ilha learns what [Claude Code](https://docs.anthropic.com/en/docs/claude-code) is doing through its [hooks](https://docs.anthropic.com/en/docs/claude-code/hooks). To set them up:

```bash
make install-claude
```

This command:

1. copies `ilha-hook.sh` and `ilha-statusline.sh` to `~/.local/share/ilha/hooks/`;
2. **backs up** `~/.claude/settings.json` to `settings.json.ilha-backup-<date>`;
3. adds Ilha's hooks to 10 events (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `Notification`, `Stop`, `StopFailure`, `SessionEnd`) **without touching your other hooks or settings**. Running it again gives the same result;
4. sets Ilha's status line, which feeds the usage limits, **unless you already have one**. Yours is kept. Use `FORCE_STATUSLINE=1 make install-claude` to replace it.

New Claude Code sessions show up in Ilha right away. You don't need to log out.

**Permission requests.** When Claude Code asks to run a command, edit a file or fetch a URL, Ilha shows what it is and three buttons:

- **Allow** — this time only.
- **Always** — saves the rule Claude Code suggested, like `Bash(npm test:*)`. It is styled more quietly on purpose.
- **Deny**.

You can still answer in the terminal; Ilha notices and lets go. Questions (`AskUserQuestion`) and plans (`ExitPlanMode`) always stay in the terminal.

**Usage limits** come from what Claude Code passes to the status line (Pro/Max plans only). No token or extra API call is used.

If Ilha is disabled, the hooks fall back to a regular desktop notification when Claude finishes or needs you.

## How to use

| Do this | And this happens |
|---|---|
| Move the mouse to the top center | The island opens. Move away and it closes after a short delay. |
| Click the album cover | Raises the music player window. |
| Click the progress bar | Seeks to that point. |
| Click a Claude Code session | Focuses the terminal running it. |
| Click **Allow / Always / Deny** | Answers Claude Code. The buttons are locked for 600 ms whenever a card appears, to prevent accidental clicks. |
| Click a notification | Same as clicking GNOME's banner: opens the app or runs the default action. |
| Click **×** on a notification | Dismisses it. |

The pill shows, in order of priority: Claude Code needing you, then a new notification (about 5 s), then music playing (with a small ✳ if Claude is working too), then Claude Code working or done.

## Preferences

Open them with `gnome-extensions prefs ilha@leonardodamascenodev` or from the Extensions app. Changes apply immediately.

| Option | Default | |
|---|---|---|
| Music / Claude Code / Notifications / Battery | on | Turn each section on or off. A disabled section uses no resources. |
| Collapse delay | 400 ms | How long the island waits after the mouse leaves. |
| Move the clock to the right | on | Frees the center of the top bar. |
| Answer permissions in Ilha | on | Off: Ilha only lets you know, and you answer in the terminal. |
| Show in Ilha instead of GNOME's banner | on | Off: GNOME's banners come back (the list stays in Ilha). |

## Uninstalling

```bash
make uninstall          # removes the extension and its settings
make uninstall-claude   # removes only Ilha's entries from ~/.claude/settings.json
```

`uninstall-claude` makes a new backup first and leaves your other hooks untouched. Your backups are kept in `~/.claude/settings.json.ilha-backup-*`. To go back to the most recent one, run `RESTORE_BACKUP=1 make uninstall-claude`.

Log out and back in to finish removing the extension from GNOME Shell.

## Troubleshooting

<details>
<summary><b>🚨 Emergency: the desktop froze or won't load</b></summary>

1. Press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F3</kbd> to open a text console and log in with your username and password.
2. Disable Ilha:

   ```bash
   export DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus
   gnome-extensions disable ilha@leonardodamascenodev
   ```

   If that does not work, remove the extension folder:

   ```bash
   rm -rf ~/.local/share/gnome-shell/extensions/ilha@leonardodamascenodev
   ```

3. Go back to the graphical session with <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F2</kbd> (or <kbd>F1</kbd>), or run `sudo reboot`.

Please [open an issue](https://github.com/leonardodamascenodev/ilha/issues) with the log from `journalctl -b -o cat /usr/bin/gnome-shell | grep -i -A5 ilha`.
</details>

<details>
<summary><b>The island does not appear after installing</b></summary>

- Log out and back in (required on Wayland).
- Check its state with `gnome-extensions info ilha@leonardodamascenodev`. It should say `ACTIVE`.
- If it says `ERROR`, see the reason with `journalctl -b -o cat /usr/bin/gnome-shell | grep -i -A5 ilha`.
- Check your GNOME version with `gnome-shell --version`. Only 46 is supported for now.
</details>

<details>
<summary><b>Claude Code sessions don't show up</b></summary>

- Run `make install-claude` and start a **new** Claude Code session.
- Check that `jq` is installed: `jq --version`.
- Look for session files with `ls ~/.cache/ilha/claude/`. If the folder is empty, the hooks are not running. Check `~/.claude/settings.json` or run `/hooks` inside Claude Code.
- Make sure the **Claude Code** section is on in the preferences.
</details>

<details>
<summary><b>The permission card doesn't appear</b></summary>

- **Answer permissions in Ilha** must be on in the preferences.
- `busctl` must be available (`busctl --version`).
- Questions and plans (`AskUserQuestion`, `ExitPlanMode`) are always answered in the terminal, by design.
</details>

<details>
<summary><b>Usage limits don't show up</b></summary>

They only exist on Pro/Max plans, after the first answer in a session. If you kept your own status line, Ilha has no way to read them. See `FORCE_STATUSLINE=1` above.
</details>

<details>
<summary><b>I still see GNOME's notification banners</b></summary>

- Critical notifications (like low battery) always show GNOME's banner too, on purpose.
- Check the **Show in Ilha instead of GNOME's banner** preference.
- With Do Not Disturb on, GNOME shows no banner and Ilha doesn't either. The notification still goes to the list.
</details>

<details>
<summary><b>The clock did not move to the right</b></summary>

Another extension (Dash to Panel, a taskbar…) already moved it. Ilha leaves it alone to avoid fighting over the clock.
</details>

## Security

Ilha can answer Claude Code permission requests, so it was designed so that **only a click from you can approve anything**:

- **One-way D-Bus API.** Ilha exports a single method, `RequestPermission`, at `io.github.leonardodamascenodev.Ilha`. The hook calls it and waits. There is **no** method to answer, approve, deny or list requests. Another program on your session cannot approve anything through Ilha.
- **Decisions come only from a click** on the card. There are no shortcuts, timers or auto-approve.
- **Anti-accidental click.** Buttons are locked and dimmed for 600 ms whenever a card appears or changes. They cannot take keyboard focus, so a stray <kbd>Enter</kbd> does nothing, and one click disables them all.
- **"Always" is filtered.** It only forwards suggestions that *allow*: rules, directories, and mode changes **except `bypassPermissions`**, which is dropped. Anything else is discarded.
- **The hook talks to the real shell.** It calls the current unique owner of `org.gnome.Shell` (not a well-known name another process could grab), and only prints a decision if it is valid JSON.
- **Fails closed.** If anything goes wrong (Ilha disabled, timeout, you answered in the terminal), the hook prints nothing and Claude Code's own dialog decides.
- **Private data stays private.** Session files with your last prompt are written with `umask 077` to `~/.cache/ilha/claude/`.

The end-to-end test suite (`make permission-test`) checks these rules in an isolated nested GNOME Shell.

## Architecture

```mermaid
flowchart LR
    subgraph sources[Sources]
        CC[Claude Code] -- hooks --> HOOK[ilha-hook.sh]
        CC -- status line --> SL[ilha-statusline.sh]
        MP[Music players<br/>MPRIS]
        MT[GNOME MessageTray]
        UP[UPower]
    end

    HOOK -- "atomic JSON<br/>~/.cache/ilha/claude/" --> CW
    SL -- limits.json --> CW
    HOOK -- "PermissionRequest<br/>busctl → D-Bus" --> PB

    subgraph shell[GNOME Shell — Ilha extension]
        CW[ClaudeWatcher<br/>FileMonitor]
        PB[PermissionBroker<br/>RequestPermission only]
        MW[MprisWatcher]
        NW[NotificationWatcher]
        BW[BatteryWatcher]
        ISL((Island<br/>collapsed · compact · expanded))
    end

    MP -- D-Bus signals --> MW
    MT -- signals --> NW
    UP -- D-Bus signals --> BW
    CW & PB & MW & NW & BW --> ISL
    ISL -- "your click" --> PB
    PB -- decision --> HOOK
```

Everything is event-driven: D-Bus signals, `Gio.FileMonitor` and `PropertiesChanged`, with no polling. The few timers (song progress, turn timer) only run while the island is open and showing them.

```
ilha@leonardodamascenodev/   the extension (what goes into the zip)
  extension.js               enable()/disable(): mounts and unmounts everything
  island.js                  main actor: states, spring animations, hover
  clockMover.js              moves the clock to the right and back
  prefs.js                   preferences window (libadwaita)
  services/                  data sources: mpris, claude, permissions, notifications, battery
  widgets/                   UI: clock, media, waveform, claude, permission card, notifications
hooks/                       Claude Code hook + status line (bash + jq)
tools/                       installer, nested-shell tests, screenshots, demo recorder, fakes
```

## Development

```bash
make dev-link                # symlink the extension to this repository
make install-claude DEV=1    # point Claude Code's hooks at this repository
make nested                  # a nested GNOME Shell window (1600x900) to play with
make logs                    # follow GNOME Shell's log
```

On Wayland the main session only reloads the extension at login, so test in the nested shell.

**Tests.** They run in a nested GNOME Shell that is **fully isolated**: temporary `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `XDG_CACHE_HOME`, its own D-Bus, and no other extensions. Your real session and settings are never touched.

```bash
make test                # everything below
make check               # syntax of every .js and .sh
make smoke               # enable/disable cycles, toggling each section, leak checks
make permission-test     # Claude Code permissions end to end (~50 checks)
make notification-test   # notifications and battery end to end (~40 checks)
```

**Images.** `make screenshots` and `make demo` regenerate `docs/` using only fake data: a fake MPRIS player (`tools/fake-player.py`), fake Claude Code events going through the real hook (`tools/fake-claude.sh`), and `notify-send` inside the nested shell.

**Package.** `make zip` builds the bundle for [extensions.gnome.org](https://extensions.gnome.org).

The project follows the [GNOME Shell extension review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html): ES modules, no synchronous I/O, everything created in `enable()` and destroyed in `disable()`. [CLAUDE.md](CLAUDE.md) has the project rules and known pitfalls.

## Roadmap

- [ ] Translations (gettext), starting with English
- [ ] Support for GNOME 45 and 47+
- [ ] Publish on extensions.gnome.org
- [ ] Width and size preferences
- [ ] Choose the monitor (today: primary)
- [ ] Per-app notification filter
- [ ] Keyboard shortcut to open the island
- [ ] More widgets: next calendar event, timer
- [ ] Demo GIF with the mouse cursor

Ideas and bug reports are welcome in [issues](https://github.com/leonardodamascenodev/ilha/issues).

## Credits

- Inspired by macOS notch apps like NotchNook, and in part by [windows-dynamic-island](https://github.com/heyyczer/windows-dynamic-island) by **HeyyCzer**. The Claude Code integration was written from scratch in GJS and bash. No code was copied.
- Built with the help of [Claude Code](https://claude.com/claude-code).

## License

[GPL-2.0-or-later](LICENSE) © Leonardo Damasceno
