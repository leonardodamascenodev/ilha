# Ilha — contexto do projeto

Extensão do GNOME Shell: uma Dynamic Island no estilo dos apps de notch do macOS
(NotchNook). Uma "notch" preta presa no topo central da tela que desce/expande no
hover e mostra música (MPRIS), status do Claude Code, notificações, hora e bateria.

**Fale com o usuário em português do Brasil.**

## Ambiente alvo
- Zorin OS 18 (Ubuntu 24.04), **GNOME Shell 46**, Wayland
- Outras extensões ativas: Dash2Dock Animated, Blur my Shell, User Themes, Zorin
  Tiling Shell, Zorin AppIndicator/Desktop Icons. Tema WhiteSur-Dark.
- `dynamic-island@bjagetic` está instalada mas **desativada** (conflita com a Ilha).

## Estrutura
```
ilha@leonardodamascenodev/   ← o que vai pro zip; symlink em ~/.local/share/gnome-shell/extensions/
  extension.js      enable()/disable(): monta e desmonta tudo
  island.js         ator principal (estados collapsed/compact/expanded, animações, hover)
  clockMover.js     move o relógio (dateMenu) do centro p/ a direita e devolve no disable
  widgets/          UI: clock.js, media.js (MediaWidget + MediaCompact), waveform.js,
                    claude.js (ClaudeIndicator/Widget/Compact), compact.js (CompactView)
  services/         fontes de dados: mpris.js (MprisWatcher/MprisPlayer), claude.js
                    (ClaudeWatcher); notificações e bateria na etapa 4
  stylesheet.css
tools/              testes na shell aninhada, captura de tela, fake-player.py (MPRIS falso),
                    fake-claude.sh (simula eventos do Claude Code pelo hook real)
hooks/ilha-hook.sh  chamado pelos hooks do Claude Code (~/.claude/settings.json)
docs/screenshots/   imagens do README (geradas por `make screenshots`)
```

## Comandos
- `make link` — cria o symlink da extensão
- `make check` — checa sintaxe dos .js (node --check; acha o node do nvm sozinho)
- `make smoke` — sobe shell aninhada, liga/desliga/religa a Ilha e lista erros dela
- `make screenshots` — fotografa recolhida/compacta/expandida em docs/screenshots
  (sobe o `tools/fake-player.py` para a música)
- `tools/fake-player.py [--paused]` — player MPRIS falso (rodar dentro do
  dbus-run-session da aninhada; controlável via `gdbus call ... Player.PlayPause`)
- `make nested` — shell aninhada interativa (1600x900) pra testar com o mouse
- `make logs` — `journalctl -f -o cat /usr/bin/gnome-shell`
- `make zip` — pacote para o extensions.gnome.org

Na sessão principal (Wayland) mudanças só carregam após logout/login; teste sempre na
shell aninhada. O dconf é compartilhado: ativar a extensão na aninhada também a deixa
ativa na sessão principal no próximo login.

## Regras (diretrizes do extensions.gnome.org)
- API de módulos ES do GNOME 45+ (`import ... from 'resource:///org/gnome/shell/...'`,
  `gi://...`). Nada de `imports.*`.
- **Nada de IO síncrono** no código da shell (use `*_async`, `Gio.File.load_contents_async`,
  proxies D-Bus assíncronos).
- **Sem polling pesado**: prefira sinais (WallClock `notify::clock`, PropertiesChanged,
  FileMonitor). Timers só quando a UI precisa e estão visíveis.
- **`disable()` limpa tudo**: sinais, timeouts (`GLib.source_remove`), atores, monitores,
  proxies. Use `obj.connectObject(..., this)` para sinais externos — desconecta sozinho
  quando o ator é destruído. Não desconecte manualmente sinais do próprio ator.
- Não crie objetos no construtor da classe Extension; só em `enable()`.
- Para remover a Ilha do chrome basta `destroy()` (o LayoutManager escuta `destroy`).
  Chamar `removeChrome()` antes gera `GLib-GObject-CRITICAL: no handler with id`.
- O aviso `no handler with id` (3x) no disable vem do signalTracker da própria shell 46
  ao destruir ator de chrome; os avisos "sweeping phase of GC" no encerramento também
  aparecem sem a Ilha (baseline). Não são bugs nossos.
- Não ler `width`/`height`/tema antes do ator estar no stage (`St-CRITICAL`); por isso
  o posicionamento inicial é `island.snapToState()` depois do `addTopChrome`.

## Decisões de design
- A Ilha encosta em y = 0 com topo reto e cantos inferiores arredondados (raio =
  min(altura/2, 32), atualizado em `notify::height`). Ela mesma é a zona de hover.
- Expandir: `EASE_OUT_BACK` (efeito mola) em x/width/height juntos, conteúdo com fade +
  leve descida. Recolher: 400 ms após o mouse sair, `EASE_IN_OUT_CUBIC`.
- O conteúdo tem largura fixa (EXPANDED_WIDTH) dentro de um viewport com
  `clip_to_allocation`; a sombra fica na Ilha (que não recorta).
- `trackFullscreen: true` esconde a Ilha com app em tela cheia.
- `ILHA_DEBUG_EXPAND=<ms>` no ambiente da shell faz a Ilha abrir sozinha esse tempo
  após o enable (só para screenshots). Usa timer próprio — o timer do hover bloqueia
  `_onActivityChanged`.
- Estado base = `compact` se tiver atividade (música tocando; depois Claude Code),
  senão `collapsed`. Hover → `expanded`; ao sair volta pro base (reavaliado quando o
  timer dispara). Altura expandida = altura preferida do conteúdo (mín. 120);
  `_targetHeight` evita re-animar a cada `changed` e atropelar a mola.

## Música (MPRIS)
- `MprisWatcher` acha players via `ListNames` + `NameOwnerChanged`; player ativo =
  o que está tocando (o que começou por último) → senão o último ativo com faixa.
- Proxies via `Gio.DBusProxy.makeProxyWrapper` com XML próprio + `Gio.Cancellable`
  (cancelado no destroy). Métodos `XxxAsync()` retornam promise.
- `Gio.DBusProxy.prototype.call` NÃO é promisificado na shell; use
  `Gio.DBus.session.call(...)` (DBusConnection.call é).
- Posição: MPRIS não notifica Position. Lemos com Properties.Get só em play/pause,
  troca de faixa e `Seeked`, e estimamos (base + tempo × Rate). O timer de 1 s do
  progresso roda só com a Ilha expandida + mapeada + tocando.
- Capa: `Gio.FileIcon` do `mpris:artUrl` (file:// ou https:// — o St carrega async
  via GVfs); fallback ícone do app (DesktopEntry) → `audio-x-generic-symbolic`.
- Ondinha usa `Clutter.PropertyTransition` direto (repeat infinito), não `ease()`:
  o ease da shell chama `Meta.disable_unredirect_for_display` enquanto anima, o que
  pesaria em jogos/vídeo em tela cheia. Só anima quando mapeada e tocando.
- Barra de progresso: trilha com layout fixo e fill em (0,0) com largura calculada
  (BinLayout ignorava `x_align: START` e centralizava o fill).

## Claude Code → Ilha
- `~/.claude/settings.json` (backup em `settings.json.bak`) chama
  `hooks/ilha-hook.sh` em SessionStart, UserPromptSubmit, Pre/PostToolUse,
  Notification, Stop e SessionEnd (timeout 5 s). Manter `"theme": "auto"`.
- O hook lê o JSON do stdin com jq e grava atomicamente (`.tmp` + `mv`)
  `~/.cache/ilha/claude/<session_id>.json` = {session_id, state, event, cwd, project,
  message, ts, pids}. Estados: SessionStart → idle; UserPromptSubmit/Pre/PostToolUse
  → working; Notification → attention (mas `idle_prompt` não rebaixa done/idle);
  Stop → done; SessionEnd → apaga o arquivo. session_id validado (`[A-Za-z0-9_-]`).
- Nunca escreve no stdout e sempre sai 0 (stdout de PreToolUse pode virar decisão
  de permissão!).
- Reserva: em Notification/Stop, se `GetExtensionInfo` (gdbus no org.gnome.Shell) não
  disser `'state': <1.0>`, chama `notify-send` com os textos antigos.
- `pids` = ancestrais do processo do hook (claude → shell → terminal); clicar na
  sessão na Ilha ativa a janela cujo `get_pid()` bate (ou o app do PID).
- `ClaudeWatcher`: cria a pasta com `make_directory_async`, `monitor_directory`
  (WATCH_MOVES — o `mv` chega como RENAMED com `other_file`), lê com
  `load_contents_async`. Ignora arquivos começando com `.` (temporários).
- Vencimentos por tempo com UM timer para o próximo deadline (sem polling):
  working sem eventos há 20 min → idle; done aparece na compacta por 10 s; sessão
  sem eventos há 1 h some da lista.
- Compacta (`CompactView`): attention do Claude > música (com ✳/✓ pequeno ao lado da
  ondinha) > só Claude. Transição para attention/done dá um "pulinho" na Ilha.
- **Não use `ease({repeatCount, autoReverse})` na Ilha**: deixava a transição de
  escala num estado inválido e a expansão seguinte levava scale a ~-7e13 (Ilha sumia
  e a sombra escurecia a tela). O pulinho são dois `ease()` encadeados e
  `_setState()` sempre zera a escala.
- Testar sem mexer no cache real: `XDG_CACHE_HOME=<tmp>` na shell aninhada e no hook.

## Fluxo de trabalho
Etapas, um commit cada: 1 MVP ✅ · 2 Música ✅ · 3 Claude Code ✅ · 4 Notificações ·
5 Preferências (GSettings + prefs.js Adw; inclui opção de mover o relógio) ·
6 Polimento visual + README.
Perguntar ao usuário antes de mexer em configurações do sistema.
