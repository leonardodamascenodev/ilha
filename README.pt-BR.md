<div align="center">

# Ilha 🏝️

**Uma Dynamic Island para o GNOME Shell**: música, Claude Code, notificações, hora e bateria numa pílula preta que desce do topo da tela.

[![GNOME 46](https://img.shields.io/badge/GNOME_Shell-46-4A86CF?logo=gnome&logoColor=white)](https://release.gnome.org/46/)
[![Wayland](https://img.shields.io/badge/Wayland-pronto-FFBC00?logo=wayland&logoColor=black)](#requisitos)
[![Claude Code](https://img.shields.io/badge/Claude_Code-integrado-D97757?logo=claude&logoColor=white)](#integração-com-o-claude-code)
[![Licença: GPL-2.0-or-later](https://img.shields.io/badge/licen%C3%A7a-GPL--2.0--or--later-blue)](LICENSE)

[English](README.md) · **Português (Brasil)**

<img src="docs/demo.gif" alt="Demonstração da Ilha: a pílula desce no hover, mostra a música com a ondinha, o Claude Code trabalhando, um pedido de permissão aprovado com um clique e uma notificação chegando" width="560">

</div>

A Ilha é uma extensão do GNOME Shell inspirada nos apps de notch do macOS. Uma pílula preta mora no topo central da tela. Encoste o mouse na borda de cima e ela desce com uma animação de mola, mostrando o que está acontecendo. Quando algo acontece (começa uma música, o Claude Code precisa de você, chega uma mensagem), ela cresce um pouco e avisa sem atrapalhar.

## Sumário

- [Recursos](#recursos)
- [Requisitos](#requisitos)
- [Instalação](#instalação)
- [Integração com o Claude Code](#integração-com-o-claude-code)
- [Como usar](#como-usar)
- [Preferências](#preferências)
- [Desinstalação](#desinstalação)
- [Solução de problemas](#solução-de-problemas)
- [Segurança](#segurança)
- [Arquitetura](#arquitetura)
- [Desenvolvimento](#desenvolvimento)
- [Roadmap](#roadmap)
- [Créditos](#créditos)
- [Licença](#licença)

## Recursos

| | |
|---|---|
| <img src="docs/screenshots/expanded.png" alt="Expandida com o player de música" width="400"> | **🎵 Música.** Qualquer player MPRIS (Spotify, navegadores, Rhythmbox, VLC…). Capa, título, artista, tocar/pausar, anterior/próxima e barra de progresso clicável. Com música tocando, a pílula mostra a capa e uma ondinha animada. |
| <img src="docs/screenshots/claude.png" alt="Pedido de permissão do Claude Code com os botões Negar, Sempre e Permitir" width="400"> | **✳ Claude Code.** Cada sessão com o que está fazendo agora ("editando app.test.ts", "rodando npm test"), o seu último prompt e o cronômetro do turno. **Aprove pedidos de permissão com um clique.** Os limites de uso de 5 h e da semana do seu plano também aparecem. Clique numa sessão para ir ao terminal dela. |
| <img src="docs/screenshots/notifications.png" alt="Últimas notificações com botões de ação" width="400"> | **🔔 Notificações.** As novas aparecem na pílula no lugar do banner do GNOME. A Ilha expandida lista as 3 últimas, com os botões de ação ("Responder", "Marcar como lida"). As críticas continuam com o banner do GNOME também, para você não perder nada. |

E também:

- **🕐 Hora e bateria** no cabeçalho, com "Carregada" quando cheia e vermelho em 20% ou menos.
- **Animações de mola.** Ela abre com um leve quique e dá um pulinho quando o Claude termina ou precisa de você.
- **Não atrapalha.** Some com apps em tela cheia, e timers e animações só rodam enquanto ela está visível.
- **Move o relógio para a direita**, como no macOS, para a Ilha ficar com o centro (opcional).

<p align="center">
  <img src="docs/screenshots/compact.png" alt="Pílula compacta tocando música" width="280">
  <img src="docs/screenshots/compact-claude.png" alt="Pílula compacta com o Claude Code trabalhando" width="280">
  <img src="docs/screenshots/compact-notification.png" alt="Pílula compacta com uma notificação nova" width="280">
</p>

## Requisitos

- **GNOME Shell 46** (testado no Ubuntu 24.04 / Zorin OS 18, Wayland). Funciona no X11 também. Outras versões ainda não são suportadas.
- `make`, `git` e `glib-compile-schemas` para instalar pelo código-fonte.
- Para a integração com o Claude Code: o [Claude Code](https://docs.anthropic.com/pt/docs/claude-code), o `jq` e o `busctl` (vem com o systemd). O `notify-send` é opcional.

## Instalação

**1. Instale as ferramentas** (se ainda não tiver):

```bash
# Ubuntu, Debian, Zorin, Pop!_OS…
sudo apt install git make jq libglib2.0-bin

# Fedora
sudo dnf install git make jq glib2
```

**2. Baixe e instale a extensão:**

```bash
git clone https://github.com/leonardodamascenodev/ilha.git
cd ilha
make install
```

**3. Saia da sessão e entre de novo.** No Wayland, o GNOME só carrega extensões novas no login. No X11, dá para apertar <kbd>Alt</kbd>+<kbd>F2</kbd>, digitar `r` e <kbd>Enter</kbd>.

**4. Ative:**

```bash
gnome-extensions enable ilha@leonardodamascenodev
```

Também dá para ativar pelo app **Extensões**. A pílula aparece no topo central da tela; leve o mouse até lá para abrir.

Para atualizar depois, rode `git pull && make install` e entre de novo na sessão.

## Integração com o Claude Code

A Ilha fica sabendo o que o [Claude Code](https://docs.anthropic.com/pt/docs/claude-code) está fazendo pelos [hooks](https://docs.anthropic.com/pt/docs/claude-code/hooks) dele. Para configurar:

```bash
make install-claude
```

Esse comando:

1. copia o `ilha-hook.sh` e o `ilha-statusline.sh` para `~/.local/share/ilha/hooks/`;
2. faz um **backup** do `~/.claude/settings.json` em `settings.json.ilha-backup-<data>`;
3. liga os hooks da Ilha em 10 eventos (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `Notification`, `Stop`, `StopFailure`, `SessionEnd`) **sem mexer nos seus outros hooks e configurações**. Rodar de novo dá o mesmo resultado;
4. configura a statusline da Ilha, que alimenta os limites de uso, **a não ser que você já tenha uma**. A sua é mantida. Use `FORCE_STATUSLINE=1 make install-claude` para trocar.

Sessões novas do Claude Code já aparecem na Ilha, sem precisar sair da sessão.

**Pedidos de permissão.** Quando o Claude Code pede para rodar um comando, editar um arquivo ou abrir uma URL, a Ilha mostra o que é e três botões:

- **Permitir**: só desta vez.
- **Sempre**: grava a regra sugerida pelo Claude Code, como `Bash(npm test:*)`. Ele é mais discreto de propósito.
- **Negar**.

Você ainda pode responder no terminal; a Ilha percebe e solta o pedido. Perguntas (`AskUserQuestion`) e planos (`ExitPlanMode`) ficam sempre no terminal.

**Os limites de uso** vêm do que o Claude Code passa para a statusline (só nos planos Pro/Max). Nenhum token ou chamada extra de API é usado.

Se a Ilha estiver desativada, os hooks avisam por uma notificação comum quando o Claude termina ou precisa de você.

## Como usar

| Faça isto | E acontece isto |
|---|---|
| Leve o mouse ao topo central | A Ilha abre. Tire o mouse e ela fecha depois de um instante. |
| Clique na capa do álbum | Traz a janela do player para a frente. |
| Clique na barra de progresso | Pula para aquele ponto. |
| Clique numa sessão do Claude Code | Foca o terminal dela. |
| Clique em **Permitir / Sempre / Negar** | Responde ao Claude Code. Os botões ficam travados por 600 ms sempre que um cartão aparece, contra clique acidental. |
| Clique numa notificação | O mesmo que clicar no banner do GNOME: abre o app ou executa a ação padrão. |
| Clique no **×** de uma notificação | Dispensa a notificação. |

A pílula mostra, por prioridade: o Claude Code precisando de você, depois uma notificação nova (uns 5 s), depois a música tocando (com um ✳ pequeno se o Claude estiver trabalhando também), depois o Claude Code trabalhando ou pronto.

## Preferências

Abra com `gnome-extensions prefs ilha@leonardodamascenodev` ou pelo app Extensões. As mudanças valem na hora.

| Opção | Padrão | |
|---|---|---|
| Música / Claude Code / Notificações / Bateria | ligadas | Liga ou desliga cada seção. Seção desligada não consome nada. |
| Atraso para recolher | 400 ms | Quanto a Ilha espera depois que o mouse sai. |
| Mover o relógio para a direita | ligado | Libera o centro da barra superior. |
| Responder permissões na Ilha | ligado | Desligado: a Ilha só avisa e você responde no terminal. |
| Mostrar na Ilha em vez do banner do GNOME | ligado | Desligado: os banners do GNOME voltam (a lista continua na Ilha). |

## Desinstalação

```bash
make uninstall          # remove a extensão e as preferências dela
make uninstall-claude   # tira só as entradas da Ilha do ~/.claude/settings.json
```

O `uninstall-claude` faz um backup novo antes e não mexe nos seus outros hooks. Os backups ficam em `~/.claude/settings.json.ilha-backup-*`. Para voltar ao mais recente, rode `RESTORE_BACKUP=1 make uninstall-claude`.

Saia e entre de novo na sessão para a extensão sair de vez do GNOME Shell.

## Solução de problemas

<details>
<summary><b>🚨 Emergência: a área de trabalho travou ou não carrega</b></summary>

1. Aperte <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F3</kbd> para abrir um console de texto e entre com seu usuário e senha.
2. Desative a Ilha:

   ```bash
   export DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus
   gnome-extensions disable ilha@leonardodamascenodev
   ```

   Se não funcionar, apague a pasta da extensão:

   ```bash
   rm -rf ~/.local/share/gnome-shell/extensions/ilha@leonardodamascenodev
   ```

3. Volte para a sessão gráfica com <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F2</kbd> (ou <kbd>F1</kbd>), ou rode `sudo reboot`.

Por favor, [abra uma issue](https://github.com/leonardodamascenodev/ilha/issues) com o log de `journalctl -b -o cat /usr/bin/gnome-shell | grep -i -A5 ilha`.
</details>

<details>
<summary><b>A Ilha não aparece depois de instalar</b></summary>

- Saia e entre de novo na sessão (obrigatório no Wayland).
- Veja o estado com `gnome-extensions info ilha@leonardodamascenodev`. Deve aparecer `ACTIVE`.
- Se aparecer `ERROR`, veja o motivo com `journalctl -b -o cat /usr/bin/gnome-shell | grep -i -A5 ilha`.
- Confira a versão do GNOME com `gnome-shell --version`. Por enquanto, só a 46 é suportada.
</details>

<details>
<summary><b>As sessões do Claude Code não aparecem</b></summary>

- Rode `make install-claude` e abra uma sessão **nova** do Claude Code.
- Confira se o `jq` está instalado: `jq --version`.
- Procure os arquivos das sessões com `ls ~/.cache/ilha/claude/`. Se a pasta estiver vazia, os hooks não estão rodando. Confira o `~/.claude/settings.json` ou rode `/hooks` dentro do Claude Code.
- Veja se a seção **Claude Code** está ligada nas preferências.
</details>

<details>
<summary><b>O cartão de permissão não aparece</b></summary>

- **Responder permissões na Ilha** precisa estar ligado nas preferências.
- O `busctl` precisa estar disponível (`busctl --version`).
- Perguntas e planos (`AskUserQuestion`, `ExitPlanMode`) são sempre respondidos no terminal, de propósito.
</details>

<details>
<summary><b>Os limites de uso não aparecem</b></summary>

Eles só existem nos planos Pro/Max, depois da primeira resposta da sessão. Se você manteve a sua própria statusline, a Ilha não tem como lê-los. Veja o `FORCE_STATUSLINE=1` acima.
</details>

<details>
<summary><b>Ainda vejo os banners de notificação do GNOME</b></summary>

- Notificações críticas (como bateria acabando) sempre mostram o banner do GNOME também, de propósito.
- Confira a preferência **Mostrar na Ilha em vez do banner do GNOME**.
- Com o Não Perturbe ligado, o GNOME não mostra banner e a Ilha também não avisa. A notificação ainda entra na lista.
</details>

<details>
<summary><b>O relógio não foi para a direita</b></summary>

Outra extensão (Dash to Panel, uma barra de tarefas…) já tinha mexido nele. A Ilha não mexe para não brigar pelo relógio.
</details>

## Segurança

A Ilha pode responder pedidos de permissão do Claude Code, por isso foi desenhada para que **só um clique seu aprove alguma coisa**:

- **API D-Bus de mão única.** A Ilha exporta um único método, `RequestPermission`, em `io.github.leonardodamascenodev.Ilha`. O hook chama e fica esperando. **Não existe** método para responder, aprovar, negar ou listar pedidos. Outro programa na sua sessão não consegue aprovar nada pela Ilha.
- **A decisão só sai de um clique** no cartão. Não há atalho, timer nem "auto-aprovar".
- **Anti-clique acidental.** Os botões ficam travados e esmaecidos por 600 ms sempre que um cartão aparece ou troca. Eles não recebem foco de teclado, então um <kbd>Enter</kbd> perdido não faz nada, e um clique desativa todos.
- **O "Sempre" é filtrado.** Só repassa sugestões que *permitem*: regras, diretórios e trocas de modo **exceto `bypassPermissions`**, que é descartada. O resto é ignorado.
- **O hook fala com a shell de verdade.** Ele chama o dono único atual de `org.gnome.Shell` (e não um nome conhecido que outro processo poderia registrar) e só imprime uma decisão se for um JSON válido.
- **Na dúvida, não aprova.** Se algo der errado (Ilha desativada, tempo esgotado, você respondeu no terminal), o hook não imprime nada e o diálogo do próprio Claude Code decide.
- **Dados pessoais ficam com você.** Os arquivos das sessões, com o seu último prompt, são gravados com `umask 077` em `~/.cache/ilha/claude/`.

Os testes de ponta a ponta (`make permission-test`) conferem essas regras numa GNOME Shell aninhada isolada.

## Arquitetura

```mermaid
flowchart LR
    subgraph fontes[Fontes]
        CC[Claude Code] -- hooks --> HOOK[ilha-hook.sh]
        CC -- statusline --> SL[ilha-statusline.sh]
        MP[Players de música<br/>MPRIS]
        MT[MessageTray do GNOME]
        UP[UPower]
    end

    HOOK -- "JSON atômico<br/>~/.cache/ilha/claude/" --> CW
    SL -- limits.json --> CW
    HOOK -- "PermissionRequest<br/>busctl → D-Bus" --> PB

    subgraph shell[GNOME Shell — extensão Ilha]
        CW[ClaudeWatcher<br/>FileMonitor]
        PB[PermissionBroker<br/>só RequestPermission]
        MW[MprisWatcher]
        NW[NotificationWatcher]
        BW[BatteryWatcher]
        ISL((Ilha<br/>recolhida · compacta · expandida))
    end

    MP -- sinais D-Bus --> MW
    MT -- sinais --> NW
    UP -- sinais D-Bus --> BW
    CW & PB & MW & NW & BW --> ISL
    ISL -- "seu clique" --> PB
    PB -- decisão --> HOOK
```

Tudo é orientado a eventos (sinais D-Bus, `Gio.FileMonitor`, `PropertiesChanged`), sem polling. Os poucos timers (progresso da música, cronômetro do turno) só rodam com a Ilha aberta e mostrando aquilo.

```
ilha@leonardodamascenodev/   a extensão (o que vai no zip)
  extension.js               enable()/disable(): monta e desmonta tudo
  island.js                  ator principal: estados, animações de mola, hover
  clockMover.js              move o relógio para a direita e devolve
  prefs.js                   janela de preferências (libadwaita)
  services/                  fontes de dados: mpris, claude, permissions, notifications, battery
  widgets/                   UI: relógio, música, ondinha, claude, cartão de permissão, notificações
hooks/                       hook e statusline do Claude Code (bash + jq)
tools/                       instalador, testes na shell aninhada, screenshots, gravador da demo, simuladores
```

## Desenvolvimento

```bash
make dev-link                # symlink da extensão para este repositório
make install-claude DEV=1    # hooks do Claude Code apontando para este repositório
make nested                  # uma GNOME Shell aninhada (1600x900) para testar com o mouse
make logs                    # segue o log da GNOME Shell
```

No Wayland, a sessão principal só recarrega a extensão no login; teste na shell aninhada.

**Testes.** Rodam numa GNOME Shell aninhada **totalmente isolada**: `XDG_DATA_HOME`, `XDG_CONFIG_HOME` e `XDG_CACHE_HOME` temporários, D-Bus próprio e nenhuma outra extensão. Sua sessão e suas configurações reais nunca são tocadas.

```bash
make test                # tudo abaixo
make check               # sintaxe de todos os .js e .sh
make smoke               # ciclos de liga/desliga, cada seção ligando e desligando, vazamentos
make permission-test     # permissões do Claude Code de ponta a ponta (~50 asserções)
make notification-test   # notificações e bateria de ponta a ponta (~40 asserções)
```

**Imagens.** `make screenshots` e `make demo` refazem o `docs/` só com dados de teste: um player MPRIS falso (`tools/fake-player.py`), eventos falsos do Claude Code passando pelo hook de verdade (`tools/fake-claude.sh`) e `notify-send` dentro da shell aninhada.

**Pacote.** `make zip` gera o pacote para o [extensions.gnome.org](https://extensions.gnome.org).

O projeto segue as [diretrizes de revisão de extensões do GNOME Shell](https://gjs.guide/extensions/review-guidelines/review-guidelines.html): módulos ES, nada de IO síncrono, tudo criado no `enable()` e destruído no `disable()`. O [CLAUDE.md](CLAUDE.md) tem as regras do projeto e as armadilhas conhecidas.

## Roadmap

- [ ] Traduções (gettext), começando pelo inglês
- [ ] Suporte ao GNOME 45 e 47+
- [ ] Publicar no extensions.gnome.org
- [ ] Preferências de largura e tamanho
- [ ] Escolher o monitor (hoje: o principal)
- [ ] Filtro de notificações por app
- [ ] Atalho de teclado para abrir a Ilha
- [ ] Mais widgets: próximo evento da agenda, timer
- [ ] GIF de demonstração com o cursor do mouse

Ideias e bugs são bem-vindos nas [issues](https://github.com/leonardodamascenodev/ilha/issues).

## Créditos

- Inspirada nos apps de notch do macOS, como o NotchNook, e em parte pelo [windows-dynamic-island](https://github.com/heyyczer/windows-dynamic-island), de **HeyyCzer**. A integração com o Claude Code foi escrita do zero em GJS e bash, sem código copiado.
- Desenvolvida com a ajuda do [Claude Code](https://claude.com/claude-code).

## Licença

[GPL-2.0-or-later](LICENSE) © Leonardo Damasceno
