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
  prefs.js          preferências (Adw); por enquanto: responder permissões na Ilha,
                    notificações no lugar do banner do GNOME
  schemas/          GSettings org.gnome.shell.extensions.ilha
  widgets/          UI: clock.js, media.js (MediaWidget + MediaCompact), waveform.js,
                    claude.js (ClaudeIndicator/Widget/Compact + limites), compact.js
                    (CompactView), permission.js (PermissionCard), activity.js (textos pt-BR),
                    notifications.js (NotificationsWidget + NotificationCompact)
  services/         fontes de dados: mpris.js (MprisWatcher/MprisPlayer), claude.js
                    (ClaudeWatcher), permissions.js (PermissionBroker, D-Bus),
                    notifications.js (NotificationWatcher), battery.js (BatteryWatcher)
  stylesheet.css
tools/              testes na shell aninhada, captura de tela, fake-player.py (MPRIS falso),
                    fake-claude.sh (simula eventos do Claude Code pelo hook real),
                    nested-lib.sh (base isolada dos testes de ponta a ponta),
                    nested-permission-test.sh, nested-notification-test.sh,
                    test-helper/ilha-test@local (só teste)
hooks/ilha-hook.sh        chamado pelos hooks do Claude Code (~/.claude/settings.json)
hooks/ilha-statusline.sh  statusline do Claude Code; grava os limites do plano
docs/screenshots/   imagens do README (geradas por `make screenshots`)
```

## Comandos
- `make link` — cria o symlink da extensão
- `make check` — checa sintaxe dos .js (node --check; acha o node do nvm sozinho)
- `make smoke` — sobe shell aninhada, liga/desliga/religa a Ilha e lista erros dela
- `make permission-test` — teste de ponta a ponta das permissões (aninhada isolada:
  XDG_DATA/CONFIG/CACHE_HOME temporários; ~50 asserções; deve terminar com 0 falhas)
- `make notification-test` — idem para notificações e bateria (notify-send de verdade
  no daemon da aninhada; ~40 asserções)
- `make screenshots` — fotografa recolhida/compacta/expandida/claude/notifications em docs/screenshots
  (sobe o `tools/fake-player.py` para a música e usa XDG_CACHE_HOME temporário)
- `tools/fake-player.py [--paused]` — player MPRIS falso (rodar dentro do
  dbus-run-session da aninhada; controlável via `gdbus call ... Player.PlayPause`)
- `make nested` — shell aninhada interativa (1600x900) pra testar com o mouse
- `make logs` — `journalctl -f -o cat /usr/bin/gnome-shell`
- `make zip` — pacote para o extensions.gnome.org

Na sessão principal (Wayland) mudanças só carregam após logout/login; teste sempre na
shell aninhada. O dconf é compartilhado: ativar a extensão na aninhada também a deixa
ativa na sessão principal no próximo login.

## Regra de segurança: permissões do Claude Code
- O D-Bus da Ilha (`io.github.leonardodamascenodev.Ilha`, objeto
  `/io/github/leonardodamascenodev/Ilha`) expõe **SÓ `RequestPermission`**. Nenhum
  método D-Bus (nem outra API) pode responder, aprovar, negar ou listar pedidos.
- A decisão sai **exclusivamente de um clique do usuário** no cartão da Ilha:
  `PermissionCard` → `PermissionBroker.decide()`. Não chamar `decide()` de nenhum
  outro lugar; não criar atalho, timer ou "auto-aprovar".
- Anti-clique acidental: botões travados por 600 ms (esmaecidos) sempre que o cartão
  aparece ou troca de pedido; `can_focus: false`; um clique desativa todos.
  "Sempre" é visualmente mais discreto que "Permitir" (grava regra permanente).
- "Sempre" só repassa sugestões que PERMITEM (addRules allow, setMode exceto
  bypassPermissions, addDirectories); o resto é descartado.
- O hook chama o método no dono único atual de `org.gnome.Shell` (não no nome
  bem-conhecido), e só imprime a resposta se for um JSON de decisão válido.
- `tools/test-helper/ilha-test@local` clica nos botões só na aninhada isolada do
  teste; nunca instalar na sessão real nem pôr no zip.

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

## Claude Code avançado (etapa 3.5)
Inspirado em parte por windows-dynamic-island (HeyyCzer, GPL-3.0; clone de estudo em
~/projetos/ref/). **Não copiar código de lá**: a Ilha é GPL-2.0-or-later.
- Hooks no settings.json (backup em `settings.json.bak-etapa3.5`): os de antes +
  PermissionRequest (timeout 600), PostToolUseFailure, StopFailure; `statusLine` →
  `hooks/ilha-statusline.sh`.
- Arquivo da sessão ganhou: `ts_ms`, `prompt` (1ª linha, 200 chars), `turn_start`/
  `turn_end` (ms), `activity` {tool, arg} (PreToolUse; null = "pensando…"), `last_tool`
  (PostToolUse, casa com pedidos). O hook mescla com o arquivo anterior e usa
  `umask 077` (o prompt é pessoal).
- PermissionRequest: hook grava attention e chama `busctl --user --json=short
  --timeout=595 call <dono de org.gnome.Shell> ... RequestPermission s <json>`.
  `busctl` e não `gdbus`: o gdbus interpreta o argumento como texto GVariant.
  Strings > 4 KB saem do tool_input (limite de argv; o casamento tolera campos a
  menos). Resposta vazia = não imprime nada → diálogo do terminal decide.
  Com decisão, imprime no fd 3 (stdout original) e grava working.
- Ler campos do jq com separador `\x1f`: com tab no IFS, campos vazios colapsam.
- `PermissionBroker` solta o pedido (responde '') em: PostToolUse/Failure com mesma
  ferramenta + `ilha_key` (arg da atividade); UserPromptSubmit/Stop/StopFailure/
  SessionStart/SessionEnd da sessão (só eventos com `ts_ms` > chegada do pedido);
  o `busctl` sumir do barramento (`bus_watch_name` no sender); tool_result no
  transcript (FileMonitor só enquanto pendente; lê os últimos 512 KB async; só vale
  resultado escrito depois do tamanho do arquivo na chegada); 580 s; pref desligada;
  disable(). AskUserQuestion/ExitPlanMode nunca são segurados.
- Clutter pula transição implícita de ator ainda não mapeado, e no `notify::mapped`
  do pai os filhos ainda não estão mapeados: a trava escuta `notify::mapped` da
  própria caixa de botões. O getter (`opacity`) devolve o valor FINAL da transição.
- Limites: `limits.json` = {five_hour, seven_day: {used, resets_at (s)}}; janela com
  resets_at passado some (o timer de vencimentos inclui esses deadlines). Só aparecem
  junto das sessões, para não deixar toda expansão mais alta.
- Cronômetro do turno: timer de 1 s só com o ClaudeWidget mapeado e sessão working.
- Testar a fundo: `make permission-test`. RemoteDesktop do Mutter não move o ponteiro
  na aninhada (backend X11) e não existe no `--headless`; por isso o ajudante de teste.

## Notificações e bateria (etapa 4)
- `NotificationWatcher` acompanha o MessageTray por sinais (source-added/removed;
  notification-added/removed por fonte; notify::title/body/gicon/datetime,
  action-added/removed, destroy por notificação). Lista = as mesmas do calendário,
  mais novas primeiro; a Ilha mostra 3 e "+N no calendário".
- **Banner substituído** (opção `notifications-replace-banners`, padrão ligada):
  override de `Main.messageTray._updateState` via `InjectionManager`. Todo pedido de
  banner (novo ou atualização com `acknowledged: false`) chama `this._updateState()`;
  antes do original marcamos as NÃO críticas da fila como `acknowledged` (o que o
  banner faria ao aparecer) + `playSound()` + aviso na pílula; o original descarta as
  vistas. CRITICAL fica na fila: banner do GNOME E aviso na Ilha.
  Por que não `bannerBlocked`: bloqueia as críticas também e o painel o reseta ao
  fechar o calendário. Por que não `notification-added`: atualizações não passam
  por ele, e o banner é pedido antes de qualquer handler nosso.
- Segurança da sessão: exceção dentro do override → `_stopInterception()` na hora
  (banners voltam); `destroy()` restaura antes de tudo; o `enable()` é envolvido em
  try/catch que chama `disable()` (a shell 46 NÃO chama disable quando enable lança).
- Sem banner, a Ilha faz o que ele faria: transitória é destruída (EXPIRED) quando o
  aviso acaba; em tela cheia (Ilha escondida) o aviso espera sair da tela cheia.
  Não Perturbe/urgência LOW: o MessageTray nem enfileira → sem aviso, só na lista.
- Clique = `notification.activate()` (igual ao banner); ações = `action.activate()`
  (a ação `default` não vira botão); × = `destroy(DISMISSED)`. Corpo com markup vira
  texto puro. Horário relativo recalculado ao mapear (sem timer).
- Compacta: attention do Claude > aviso de notificação > música > Claude.
- Bateria: proxy assíncrono do UPower DisplayDevice no barramento de sistema; some
  se não houver bateria; "Carregada" quando cheia; vermelho ≤ 20% descarregando.
- Testes: na aninhada sem mouse o GNOME acha o usuário ausente e NÃO fecha banners
  sozinho (feche pelo ×). O mouse real passando pela janela da aninhada muda o hover:
  o `NotifClick` do ajudante garante a Ilha expandida antes de clicar.

## Fluxo de trabalho
Etapas, um commit cada: 1 MVP ✅ · 2 Música ✅ · 3 Claude Code ✅ ·
3.5 Claude Code avançado (permissões, atividade, limites) ✅ ·
4 Notificações + bateria ✅ ·
5 Preferências (GSettings + prefs.js Adw; inclui opção de mover o relógio) ·
6 Polimento visual + README.
Perguntar ao usuário antes de mexer em configurações do sistema.
