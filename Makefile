.PHONY: run dev install clean help

help:
	@echo "make install  - installe les dépendances npm"
	@echo "make run      - lance le service (Ctrl-C pour arrêter)"
	@echo "make dev      - lance le service avec rechargement auto (node --watch)"
	@echo "make clean    - supprime node_modules"

install:
	npm install

run:
	node server.js

dev:
	node --watch server.js

clean:
	rm -rf node_modules
