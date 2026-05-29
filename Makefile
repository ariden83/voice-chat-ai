.PHONY: run install clean help

help:
	@echo "make install  - installe les dépendances npm"
	@echo "make run      - lance le service (Ctrl-C pour arrêter)"
	@echo "make clean    - supprime node_modules"

install:
	npm install

run:
	node server.js

clean:
	rm -rf node_modules
