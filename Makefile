UUID      := ilha@leonardodamascenodev
SRC       := $(CURDIR)/$(UUID)
EXT_DIR   := $(HOME)/.local/share/gnome-shell/extensions
RESOLUTION ?= 1600x900
NODE      ?= $(or $(shell command -v node),$(lastword $(sort $(wildcard $(HOME)/.nvm/versions/node/*/bin/node))))

.PHONY: help link unlink schemas nested smoke permission-test notification-test screenshots logs zip check

help:
	@echo "make link     - cria o symlink em $(EXT_DIR)"
	@echo "make schemas  - compila os GSettings schemas"
	@echo "make nested   - abre uma GNOME Shell aninhada (Wayland) com a Ilha ativa"
	@echo "make smoke    - liga/desliga a Ilha numa shell aninhada e mostra erros"
	@echo "make permission-test - testa as permissões do Claude Code de ponta a ponta"
	@echo "make notification-test - testa notificações e bateria de ponta a ponta"
	@echo "make screenshots - captura a Ilha recolhida/expandida em docs/screenshots"
	@echo "make logs     - segue os logs da gnome-shell"
	@echo "make check    - checa a sintaxe dos .js"
	@echo "make zip      - empacota para o extensions.gnome.org"

link:
	mkdir -p $(EXT_DIR)
	ln -sfn $(SRC) $(EXT_DIR)/$(UUID)

unlink:
	rm -f $(EXT_DIR)/$(UUID)

schemas:
	@if [ -d $(SRC)/schemas ]; then glib-compile-schemas $(SRC)/schemas; fi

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

screenshots: schemas
	./tools/nested-screenshot.sh

logs:
	journalctl -f -o cat /usr/bin/gnome-shell

check:
	@for f in $$(find $(SRC) -name '*.js'); do $(NODE) --check "$$f" || exit 1; done && echo "sintaxe ok"

zip: schemas
	cd $(SRC) && gnome-extensions pack --force \
		--extra-source=widgets --extra-source=services --extra-source=clockMover.js --extra-source=island.js \
		--out-dir=$(CURDIR)
