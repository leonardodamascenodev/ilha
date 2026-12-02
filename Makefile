UUID      := ilha@leonardodamascenodev
SRC       := $(CURDIR)/$(UUID)
EXT_DIR   := $(or $(XDG_DATA_HOME),$(HOME)/.local/share)/gnome-shell/extensions
ZIP       := $(CURDIR)/$(UUID).shell-extension.zip
RESOLUTION ?= 1600x900
NODE      ?= $(or $(shell command -v node),$(lastword $(sort $(wildcard $(HOME)/.nvm/versions/node/*/bin/node))))
DEV       ?= 0

.PHONY: help install uninstall install-claude uninstall-claude dev-link link unlink \
        schemas zip nested smoke permission-test notification-test test \
        screenshots demo logs check

help:
	@echo "Instalação"
	@echo "  make install            instala a extensão (cópia) em $(EXT_DIR)"
	@echo "  make install-claude     liga os hooks do Claude Code (backup do settings.json)"
	@echo "                          DEV=1: hooks apontam para este repositório"
	@echo "  make uninstall          remove a extensão e as preferências dela"
	@echo "  make uninstall-claude   tira só as entradas da Ilha do settings.json"
	@echo "  make zip                pacote para o extensions.gnome.org"
	@echo
	@echo "Desenvolvimento"
	@echo "  make dev-link           symlink da extensão para este repositório"
	@echo "  make nested             GNOME Shell aninhada ($(RESOLUTION)) com a Ilha"
	@echo "  make check              sintaxe dos .js"
	@echo "  make test               smoke + permission-test + notification-test"
	@echo "  make screenshots        fotos dos estados em docs/screenshots"
	@echo "  make demo               grava docs/demo.gif na shell aninhada"
	@echo "  make logs               segue os logs da gnome-shell"

# ── Instalação ───────────────────────────────────────────────────────────────

install: zip
	@# Um symlink de desenvolvimento no lugar: tira só o link (nunca o repositório).
	@if [ -L "$(EXT_DIR)/$(UUID)" ]; then rm "$(EXT_DIR)/$(UUID)"; echo "symlink de desenvolvimento removido"; fi
	gnome-extensions install --force "$(ZIP)"
	glib-compile-schemas "$(EXT_DIR)/$(UUID)/schemas"
	@echo
	@echo "✅ Ilha instalada em $(EXT_DIR)/$(UUID)"
	@echo
	@echo "Para ativar:"
	@echo "  1. Saia da sessão e entre de novo (no Wayland o GNOME só carrega extensões novas no login)."
	@echo "     Em X11 basta Alt+F2, digitar r e Enter."
	@echo "  2. gnome-extensions enable $(UUID)"
	@echo "     (ou ative a Ilha no app Extensões)"
	@echo
	@echo "Usa o Claude Code? Rode também: make install-claude"

uninstall:
	-@gnome-extensions disable $(UUID) 2>/dev/null
	@if [ -L "$(EXT_DIR)/$(UUID)" ]; then rm "$(EXT_DIR)/$(UUID)"; \
	elif [ -d "$(EXT_DIR)/$(UUID)" ]; then rm -rf "$(EXT_DIR)/$(UUID)"; fi
	-@dconf reset -f /org/gnome/shell/extensions/ilha/
	@echo "Ilha removida. Os hooks do Claude Code (se houver) saem com: make uninstall-claude"

install-claude:
	@./tools/install-claude.sh install $(if $(filter 1,$(DEV)),--dev)

uninstall-claude:
	@./tools/install-claude.sh uninstall

zip: schemas
	cd $(SRC) && gnome-extensions pack --force \
		--extra-source=widgets --extra-source=services --extra-source=clockMover.js --extra-source=island.js \
		--out-dir=$(CURDIR)
	@echo "pacote: $(ZIP)"

# ── Desenvolvimento ──────────────────────────────────────────────────────────

dev-link: schemas
	mkdir -p $(EXT_DIR)
	@if [ -e "$(EXT_DIR)/$(UUID)" ] && [ ! -L "$(EXT_DIR)/$(UUID)" ]; then \
		echo "já existe uma cópia instalada; rode make uninstall antes"; exit 1; fi
	ln -sfn $(SRC) $(EXT_DIR)/$(UUID)

link: dev-link

unlink:
	@if [ -L "$(EXT_DIR)/$(UUID)" ]; then rm "$(EXT_DIR)/$(UUID)"; fi

schemas:
	@glib-compile-schemas --strict $(SRC)/schemas

nested: schemas
	MUTTER_DEBUG_DUMMY_MODE_SPECS=$(RESOLUTION) dbus-run-session -- \
		bash -c 'gnome-shell --nested --wayland & \
		         for i in $$(seq 120); do gnome-extensions info $(UUID) >/dev/null 2>&1 && break; sleep 0.5; done; \
		         gnome-extensions enable $(UUID); wait'

smoke: schemas
	./tools/nested-smoke.sh

permission-test: schemas
	./tools/nested-permission-test.sh

notification-test: schemas
	./tools/nested-notification-test.sh

test: check smoke permission-test notification-test

screenshots: schemas
	./tools/nested-screenshot.sh

demo: schemas
	./tools/nested-demo.sh

logs:
	journalctl -f -o cat /usr/bin/gnome-shell

check:
	@for f in $$(find $(SRC) tools/test-helper -name '*.js'); do $(NODE) --check "$$f" || exit 1; done
	@for f in hooks/*.sh tools/*.sh; do bash -n "$$f" || exit 1; done
	@echo "sintaxe ok"
