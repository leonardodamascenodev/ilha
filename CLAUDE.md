# Ilha — guia para contribuir (e para o Claude Code)

Extensão do GNOME Shell: uma Dynamic Island no estilo dos apps de notch do macOS.
Uma pílula preta presa no topo central da tela que desce/expande no hover e mostra
música (MPRIS), status do Claude Code (com aprovação de permissões), notificações,
hora e bateria. O projeto foi desenvolvido com o Claude Code; este arquivo reúne as
regras e as armadilhas que apareceram no caminho.

O código, os comentários e a interface estão em português do Brasil. Responda no
idioma de quem está falando com você.

## Ambiente alvo
- **GNOME Shell 46**, Wayland (X11 também funciona). Testado no Ubuntu 24.04.
- Na sessão principal (Wayland) mudanças só carregam após logout/login: teste
  sempre na shell aninhada (`make nested`, `make test`).

## Estrutura
```
ilha@leonardodamascenodev/   ← o que vai pro zip
  extension.js      enable()/disable(); monta/desmonta tudo (e remonta quando uma
                    seção muda nas preferências)
  island.js         ator principal (estados collapsed/compact/expanded, animações, hover)
  clockMover.js     move o relógio (dateMenu) do centro p/ a direita e devolve
  prefs.js          preferências (Adw)
  schemas/          GSettings org.gnome.shell.extensions.ilha
  widgets/          clock.js, media.js (MediaWidget + MediaCompact), waveform.js,
                    claude.js (ClaudeIndicator/Widget/Compact + limites), compact.js
                    (CompactView), permission.js (PermissionCard), activity.js (textos),
                    notifications.js (NotificationsWidget + NotificationCompact)
  services/         mpris.js (MprisWatcher/MprisPlayer), claude.js (ClaudeWatcher),
                    permissions.js (PermissionBroker, D-Bus), notifications.js
                    (NotificationWatcher), battery.js (BatteryWatcher)
  stylesheet.css    tem no topo o guia visual (cores, grade de espaçamento)
hooks/ilha-hook.sh        chamado pelos hooks do Claude Code
hooks/ilha-statusline.sh  statusline do Claude Code; grava os limites do plano
tools/
  install-claude.sh       liga/desliga os hooks no ~/.claude/settings.json (com backup)
  nested-lib.sh           base isolada dos testes de ponta a ponta
  nested-smoke.sh, nested-permission-test.sh, nested-notification-test.sh
  nested-screenshot.sh, nested-demo.sh + framegrab.py, screenshot.py
  fake-player.py          player MPRIS falso; fake-claude.sh: eventos falsos pelo hook real
  test-helper/ilha-test@local   ajudante SÓ de teste (nunca instalar na sessão real nem pôr no zip)
docs/               demo.gif e screenshots (gerados por make demo / make screenshots)
```

## Comandos
- `make install` / `make uninstall` — instala a cópia (via `gnome-extensions install`)
  ou remove. Se houver symlink de desenvolvimento, `install` tira só o link.
- `make install-claude [DEV=1]` / `make uninstall-claude` — hooks do Claude Code.
  `DEV=1` aponta para `hooks/` do repositório (mudanças valem na hora).
- `make dev-link` — symlink da extensão para o repositório.
- `make check` — sintaxe dos .js (node --check; acha o node do nvm) e dos .sh.
- `make test` — check + smoke + permission-test + notification-test. Todos devem
  terminar com 0 falhas.
- `make smoke` — ciclos de liga/desliga, cada seção ligando/desligando, vazamentos.
- `make permission-test` (~50 asserções), `make notification-test` (~40).
- `make screenshots`, `make demo` — refazem docs/ só com dados de teste.
- `make nested` — shell aninhada interativa (1600x900). **Usa o dconf real**:
  ativar a extensão ali também a deixa ativa na sessão principal no próximo login.
- `make logs` — `journalctl -f -o cat /usr/bin/gnome-shell`.
- `make zip` — pacote para o extensions.gnome.org.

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
- O ajudante de teste clica nos botões só na aninhada isolada dos testes.

## Regras (diretrizes do extensions.gnome.org)
- API de módulos ES do GNOME 45+ (`import ... from 'resource:///org/gnome/shell/...'`,
  `gi://...`). Nada de `imports.*`.
- **Nada de IO síncrono** no código da shell (use `*_async`, `Gio.File.load_contents_async`,
  proxies D-Bus assíncronos).
- **Sem polling**: prefira sinais (WallClock `notify::clock`, PropertiesChanged,
  FileMonitor). Timers só quando a UI precisa e está visível.
- **`disable()` limpa tudo**: sinais, timeouts (`GLib.source_remove`), atores, monitores,
  proxies. Use `obj.connectObject(..., this)` para sinais externos — desconecta sozinho
  quando o ator é destruído. Não desconecte manualmente sinais do próprio ator.
- Não crie objetos no construtor da classe Extension; só em `enable()`.
- Perguntar antes de mexer em configurações do sistema ou do usuário
  (ex.: `~/.claude/settings.json` — o instalador sempre faz backup).

## Armadilhas conhecidas (shell 46)
- Para remover a Ilha do chrome basta `destroy()` (o LayoutManager escuta `destroy`).
  Chamar `removeChrome()` antes gera `GLib-GObject-CRITICAL: no handler with id`.
- O aviso `no handler with id` (3x) no disable vem do signalTracker da própria shell
  ao destruir ator de chrome; os avisos "sweeping phase of GC" no encerramento também
  aparecem sem a Ilha. Não são bugs nossos.
- A shell 46 NÃO chama `disable()` quando `enable()` lança: o `enable()` é envolvido
  em try/catch que chama `disable()`.
- Não ler `width`/`height`/tema antes do ator estar no stage (`St-CRITICAL`); por isso
  o posicionamento inicial é `island.snapToState()` depois do `addTopChrome`.
- **Não use `ease({repeatCount, autoReverse})` na Ilha**: deixava a transição de
  escala num estado inválido e a expansão seguinte levava scale a ~-7e13. O pulinho
  são dois `ease()` encadeados e `_setState()` sempre zera a escala.
- Animações infinitas usam `Clutter.PropertyTransition` direto, não `ease()`: o ease
  da shell chama `Meta.disable_unredirect_for_display` enquanto anima (pesaria em
  jogos/vídeo em tela cheia). Só animam quando mapeadas.
- Clutter pula transição implícita de ator ainda não mapeado, e no `notify::mapped`
  do pai os filhos ainda não estão mapeados: a trava do cartão escuta `notify::mapped`
  da própria caixa de botões. O getter (`opacity`) devolve o valor FINAL da transição.
- `Gio.DBusProxy.prototype.call` NÃO é promisificado na shell; use
  `Gio.DBus.session.call(...)` (DBusConnection.call é).
- BinLayout ignorava `x_align: START` e centralizava o fill das barras: trilha com
  layout fixo e fill em (0,0) com largura calculada.
- St não tem variáveis CSS: siga o guia visual no topo do `stylesheet.css`.

## Decisões de design
- A Ilha encosta em y = 0 com topo reto e cantos inferiores arredondados (raio =
  min(altura/2, 32), atualizado em `notify::height`). Ela mesma é a zona de hover.
- Expandir: `EASE_OUT_BACK` (mola) em x/width/height juntos, conteúdo com fade + leve
  descida. Recolher: após `collapse-delay` (padrão 400 ms), `EASE_IN_OUT_CUBIC`.
- Conteúdo com largura fixa (EXPANDED_WIDTH) num viewport com `clip_to_allocation`;
  a sombra fica na Ilha (que não recorta).
- `trackFullscreen: true` esconde a Ilha com app em tela cheia.
- Estado base = `compact` se houver atividade, senão `collapsed`. Hover → `expanded`;
  ao sair volta pro base (reavaliado quando o timer dispara). Altura expandida =
  altura preferida do conteúdo (mín. 120); `_targetHeight` evita re-animar a cada
  `changed` e atropelar a mola.
- Compacta (`CompactView`): attention do Claude > aviso de notificação > música
  (com ✳/✓ pequeno ao lado da ondinha) > Claude.
- **Seções** (`show-media`, `show-claude`, `show-notifications`, `show-battery`) e
  `move-clock`: mudar remonta a Ilha (desmonta tudo e monta de novo, num idle).
  Seção desligada = serviço nem criado; Island/CompactView/ClockWidget aceitam
  serviço `null`. Claude desligado = sem objeto no D-Bus (o hook cai no terminal).
- `ILHA_DEBUG_EXPAND=<ms>` no ambiente da shell abre a Ilha sozinha após o enable
  (timer próprio — o do hover bloqueia `_onActivityChanged`).

## Música (MPRIS)
- `MprisWatcher` acha players via `ListNames` + `NameOwnerChanged`; player ativo = o
  que está tocando (o que começou por último) → senão o último ativo com faixa.
- Proxies via `Gio.DBusProxy.makeProxyWrapper` + `Gio.Cancellable` (cancelado no
  destroy).
- MPRIS não notifica Position: lemos com Properties.Get só em play/pause, troca de
  faixa e `Seeked`, e estimamos (base + tempo × Rate). O timer de 1 s do progresso
  roda só com a Ilha expandida + mapeada + tocando.
- Capa: `Gio.FileIcon` do `mpris:artUrl` → ícone do app → `audio-x-generic-symbolic`.

## Claude Code → Ilha
- O hook lê o JSON do stdin com jq e grava atomicamente (`.tmp` + `mv`, `umask 077`)
  `~/.cache/ilha/claude/<session_id>.json` = {session_id, state, event, cwd, project,
  message, ts, ts_ms, prompt, turn_start, turn_end, activity, last_tool, pids}.
  Estados: SessionStart → idle; UserPromptSubmit/Pre/PostToolUse → working;
  Notification → attention (`idle_prompt` não rebaixa done/idle); Stop → done;
  SessionEnd → apaga. session_id validado (`[A-Za-z0-9_-]`).
- **Nunca escreve no stdout e sempre sai 0** (stdout de PreToolUse pode virar decisão
  de permissão!). A decisão de PermissionRequest sai no fd 3 (stdout original).
- PermissionRequest: `busctl --user --json=short --timeout=595 call <dono de
  org.gnome.Shell> ... RequestPermission s <json>`. `busctl` e não `gdbus`: o gdbus
  interpreta o argumento como texto GVariant. Strings > 4 KB saem do tool_input.
- Ler campos do jq com separador `\x1f`: com tab no IFS, campos vazios colapsam.
- Reserva: em Notification/Stop, se a Ilha não estiver ativa, `notify-send`.
- `pids` = ancestrais do processo do hook; clicar na sessão ativa a janela cujo
  `get_pid()` bate.
- `ClaudeWatcher`: `monitor_directory` (WATCH_MOVES — o `mv` chega como RENAMED com
  `other_file`), `load_contents_async`, ignora arquivos começando com `.`. Vencimentos
  com UM timer para o próximo deadline: working sem eventos há 20 min → idle; done
  na compacta por 10 s; sessão parada há 1 h some.
- `PermissionBroker` solta o pedido (responde '') em: PostToolUse/Failure casando
  ferramenta + `ilha_key`; UserPromptSubmit/Stop/StopFailure/SessionStart/SessionEnd
  da sessão (só com `ts_ms` > chegada); o `busctl` sumir do barramento; tool_result no
  transcript (FileMonitor só enquanto pendente; lê os últimos 512 KB async); 580 s;
  pref desligada; disable(). AskUserQuestion/ExitPlanMode nunca são segurados.
- Limites: `limits.json` = {five_hour, seven_day: {used, resets_at (s)}}; janela
  vencida some. Só aparecem junto das sessões.
- `install-claude.sh` mexe só em entradas que chamam `ilha-hook.sh`/`ilha-statusline.sh`
  (idempotente); grava só objeto JSON válido (calcula antes, `jq -e`), com backup.

## Notificações e bateria
- `NotificationWatcher` acompanha o MessageTray por sinais. Lista = as mesmas do
  calendário, mais novas primeiro; a Ilha mostra 3 e "+N no calendário".
- **Banner substituído** (`notifications-replace-banners`): override de
  `Main.messageTray._updateState` via `InjectionManager`. Antes do original marcamos
  as NÃO críticas da fila como `acknowledged` + `playSound()` + aviso na pílula.
  CRITICAL fica na fila: banner do GNOME E aviso na Ilha. Exceção no override →
  `_stopInterception()` na hora (banners voltam); `destroy()` restaura antes de tudo.
  Por que não `bannerBlocked`: bloqueia as críticas e o painel o reseta. Por que não
  `notification-added`: atualizações não passam por ele.
- Sem banner, a Ilha faz o que ele faria: transitória é destruída (EXPIRED) quando o
  aviso acaba; em tela cheia o aviso espera. Não Perturbe/urgência LOW: sem aviso.
- Clique = `notification.activate()`; ações = `action.activate()`; × = `destroy(DISMISSED)`.
- Bateria: proxy assíncrono do UPower DisplayDevice; some se não houver bateria.

## Testes na shell aninhada
- `nested-lib.sh` isola tudo: XDG_DATA/CONFIG/CACHE_HOME temporários, `dbus-run-session`,
  `enabled-extensions` vazio (extensões padrão da distro, como uma barra de tarefas,
  mudam o painel), fundo neutro e `prefer-dark`. O ajudante tem um stylesheet que
  escurece o painel (só para as capturas).
- `helper Método [assinatura args]` chama o ajudante via busctl — argumento precisa
  da assinatura (`helper Click s allow`), senão o busctl falha e o teste trava.
- Na aninhada sem mouse o GNOME acha o usuário ausente e NÃO fecha banners sozinho.
  O mouse real passando pela janela da aninhada muda o hover; os testes forçam o
  estado pelo ajudante antes de clicar.
- RemoteDesktop do Mutter não move o ponteiro na aninhada (backend X11) e não existe
  no `--headless`; por isso o ajudante emite `clicked` direto.
- **Não use `org.gnome.Shell.Screencast` na aninhada**: ele gravou conteúdo da
  sessão real por trás da janela. A demo captura quadro a quadro pela API de
  Screenshot (`framegrab.py`, dono do nome `org.gnome.Screenshot` p/ o allowlist).
- Imagens do `docs/` só com dados de teste (caminhos fictícios como `/home/demo/...`).
