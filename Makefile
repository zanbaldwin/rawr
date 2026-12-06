NPM := npm --prefix app/ui

require-node:
	@command -v npm >/dev/null || { echo >&2 'npm not found; install Node (see .nvmrc)'; exit 1; }
.PHONY: require-node
.SILENT: require-node

install: require-node
	npm --prefix app/ui clean-install
.PHONY: install
.SILENT: install

types:
	cargo test -p rawr-web --features ts
.PHONY: types
.SILENT: types

app: require-node install
	$(NPM) run build
.PHONY: app
.SILENT: app

build: app
	cargo deploy -p rawr-cli --all-features
.PHONY: build
.SILENT: build
