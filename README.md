# Ilha 🏝️

Uma **Dynamic Island para o GNOME Shell**, no estilo dos apps de notch do MacBook.

Uma pílula preta mora no centro da barra superior. Encoste o mouse no topo da tela e ela desce com uma animação de mola, mostrando hora, música, o status do Claude Code e suas notificações.

| Recolhida | Tocando música | Expandida |
|---|---|---|
| ![Ilha recolhida](docs/screenshots/collapsed.png) | ![Ilha compacta com música](docs/screenshots/compact.png) | ![Ilha expandida](docs/screenshots/expanded.png) |

> 🚧 Em desenvolvimento: este README ganha a versão completa na etapa de polimento.

## Instalação (desenvolvimento)

```bash
git clone https://github.com/leonardodamascenodev/ilha ~/projetos/ilha
cd ~/projetos/ilha
make link      # symlink em ~/.local/share/gnome-shell/extensions
make nested    # testa numa GNOME Shell aninhada
```

Requer GNOME Shell 46.

## Notificações

![Ilha com as últimas notificações](docs/screenshots/notifications.png)

- **Aviso na pílula:** uma notificação nova aparece por uns 5 s na pílula compacta, com um pulinho, no lugar do banner do GNOME. As **críticas**, como bateria acabando, continuam com o banner do GNOME também, para você não perder nada importante. O modo Não Perturbe é respeitado.
- **Lista:** a Ilha expandida mostra as 3 últimas, as mesmas do calendário do GNOME. Clicar faz o mesmo que clicar no banner, ou seja, abre o app ou executa a ação padrão. Botões como "Responder" e "Marcar como lida" aparecem embaixo, e o × dispensa.
- **Bateria:** fica no cabeçalho, ao lado da data, e é lida do UPower por sinais.

Tudo é desfeito ao desativar a extensão: os banners do GNOME voltam ao normal. A substituição dos banners pode ser desligada nas preferências.

## Claude Code

![Ilha com um pedido de permissão do Claude Code](docs/screenshots/claude.png)

A Ilha mostra as sessões do Claude Code e o que cada uma está fazendo, com frases como "editando app.js", "rodando npm test" ou "github: create issue". Junto aparecem o último prompt e o cronômetro do turno. Também dá para responder pedidos de permissão direto nela.

- **Permissões:** quando o Claude Code pede para rodar um comando, editar um arquivo ou abrir uma URL, a Ilha mostra o que é e oferece três botões:
  - **Permitir**;
  - **Sempre**, que grava a regra sugerida pelo Claude Code, como `Bash(npm test:*)`, e é mostrado de forma mais discreta;
  - **Negar**.

  Os botões ficam travados por 600 ms quando o cartão aparece, contra clique acidental. Se você responder no terminal, a Ilha solta o pedido sozinha. Perguntas (AskUserQuestion) e planos (ExitPlanMode) continuam no terminal. A opção pode ser desligada nas preferências da extensão.
- **Limites do plano:** o uso da janela de 5 h e da semanal, lido da statusline do Claude Code (só nos planos Pro/Max). Nenhum token é usado.

### Ligando os hooks

Requer `jq`, além do `busctl` e do `gdbus`, que já vêm no Ubuntu. Em `~/.claude/settings.json`, aponte os eventos para `hooks/ilha-hook.sh` e a statusline para `hooks/ilha-statusline.sh`:

```jsonc
{
  "hooks": {
    // SessionStart, UserPromptSubmit, PreToolUse, PostToolUse,
    // PostToolUseFailure, Notification, Stop, StopFailure, SessionEnd:
    "PreToolUse": [{ "hooks": [{ "type": "command", "command": "~/projetos/ilha/hooks/ilha-hook.sh", "timeout": 5 }] }],
    // PermissionRequest espera o seu clique: timeout longo.
    "PermissionRequest": [{ "hooks": [{ "type": "command", "command": "~/projetos/ilha/hooks/ilha-hook.sh", "timeout": 600 }] }]
  },
  "statusLine": { "type": "command", "command": "~/projetos/ilha/hooks/ilha-statusline.sh" }
}
```

**Segurança.** A Ilha expõe no D-Bus só um método, `RequestPermission`, que o hook chama e fica esperando. Nenhum método responde ou aprova um pedido: a decisão só sai de um clique na Ilha. Além disso, o hook fala com o dono atual de `org.gnome.Shell`, nunca com um nome que outro processo poderia registrar.

## Créditos

Inspirado em parte por [windows-dynamic-island](https://github.com/heyyczer/windows-dynamic-island), de HeyyCzer. A integração com o Claude Code foi reimplementada do zero em GJS/bash, sem código copiado.

## Licença

GPL-2.0-or-later
