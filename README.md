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

## Licença

GPL-2.0-or-later
