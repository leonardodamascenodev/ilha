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
  island.js         ator principal (estados collapsed/expanded, animações, hover)
  clockMover.js     move o relógio (dateMenu) do centro p/ a direita e devolve no disable
  widgets/          pedaços de UI (clock.js, ...)
  services/         fontes de dados (mpris, claude, notificações, bateria) — etapas 2–4
  stylesheet.css
tools/              testes na shell aninhada + captura de tela
hooks/              script chamado pelos hooks do Claude Code (etapa 3)
docs/screenshots/   imagens do README (geradas por `make screenshots`)
```

## Comandos
- `make link` — cria o symlink da extensão
- `make check` — checa sintaxe dos .js (node --check)
- `make smoke` — sobe shell aninhada, liga/desliga/religa a Ilha e lista erros dela
- `make screenshots` — fotografa recolhida/expandida em docs/screenshots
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
- `ILHA_DEBUG_EXPAND=1` no ambiente da shell faz a Ilha abrir sozinha 1,5 s após o
  enable (só para `tools/nested-screenshot.sh`).

## Claude Code → Ilha (etapa 3, planejado)
Hooks chamam `hooks/ilha-hook.sh`, que lê o JSON do stdin e grava atomicamente
(`tmp` + `mv`) `~/.cache/ilha/claude/<session_id>.json` com {state, cwd, event, ts}.
Estados: UserPromptSubmit/PreToolUse → working, Notification → attention,
Stop → done, SessionEnd → apaga o arquivo. A extensão observa a pasta com
`Gio.FileMonitor`. Se a Ilha não estiver ativa, o script cai no `notify-send`.
Antes de editar `~/.claude/settings.json`, fazer backup em `settings.json.bak` e
manter `"theme": "auto"`.

## Fluxo de trabalho
Etapas, um commit cada: 1 MVP ✅ · 2 Música · 3 Claude Code · 4 Notificações ·
5 Preferências (GSettings + prefs.js Adw; inclui opção de mover o relógio) ·
6 Polimento visual + README.
Perguntar ao usuário antes de mexer em configurações do sistema.
