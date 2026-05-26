# Oral — Voice AI : Design

**Date** : 2026-05-17
**Statut** : Validé par l'utilisateur, prêt pour planification

## Objectif

Construire un outil réutilisable qui permet une **conversation vocale bidirectionnelle** avec une IA :
- L'utilisateur parle dans son micro
- L'IA répond à voix haute
- Latence cible : ~300ms (perceptible comme temps-réel)

Le code client doit être structuré de sorte qu'il puisse être porté en **Chrome extension** plus tard, sans refactor majeur.

## Approche retenue

**OpenAI Realtime API**, connexion **WebRTC directe** depuis le navigateur, avec un mini-serveur Node qui sert uniquement à :
1. Servir le client statique (HTML/JS/CSS)
2. Émettre des **tokens éphémères** OpenAI (la vraie clé API ne sort jamais du serveur)

Alternatives rejetées :
- **CLI Node pur** : dépendances natives audio (PortAudio) lourdes, et code non réutilisable pour Chrome extension.
- **Electron** : overkill pour un outil de test.

## Architecture

```
oral/
├── server.js           # Express : sert le client + endpoint /session
├── public/
│   ├── index.html      # UI minimale
│   ├── client.js       # WebRTC vers OpenAI Realtime
│   └── style.css
├── .env.example
├── .gitignore          # node_modules, .env
├── Makefile
├── package.json
└── README.md
```

### Flux d'une session

1. L'utilisateur lance `make run` → `node server.js` écoute sur `localhost:3000`
2. Optionnel : si `OPEN_BROWSER=true`, le serveur exécute `xdg-open http://localhost:3000`
3. L'utilisateur ouvre la page dans Chrome
4. L'utilisateur clique sur **Start conversation**
5. Le client appelle `GET /session` → le serveur appelle `POST /v1/realtime/sessions` sur l'API OpenAI avec la vraie clé → retourne au client une `client_secret` éphémère (durée de vie ~1 min)
6. Le client crée une `RTCPeerConnection`, capture le micro via `getUserMedia({audio: true})`, génère une offre SDP, l'envoie à OpenAI Realtime (HTTP POST signé avec le token éphémère), reçoit la réponse SDP
7. Audio bidirectionnel via WebRTC, transcription via DataChannel
8. **Stop** ou `beforeunload` → fermeture propre de la `RTCPeerConnection` côté client
9. **Ctrl-C** dans le terminal → SIGINT → `httpServer.close()` + force-close après 2s → `process.exit(0)`

### Frontières des unités

- **`server.js`** ne connaît rien du flux WebRTC. Il fait deux choses : servir des fichiers statiques, et exposer `/session`. Testable isolément.
- **`public/client.js`** ne connaît rien de Node ou Express. Il appelle `/session` puis parle directement à OpenAI. Portable tel quel en Chrome extension (avec un mint de token côté service worker à la place de `/session`).
- **`public/index.html` + `style.css`** : présentation. Pas de logique métier.

## Configuration (`.env`)

| Variable             | Default       | Description                                              |
|----------------------|---------------|----------------------------------------------------------|
| `OPENAI_API_KEY`     | (requis)      | Clé API OpenAI                                           |
| `PORT`               | `3000`        | Port HTTP du serveur                                     |
| `VOICE`              | `alloy`       | Voix OpenAI : `alloy`, `echo`, `fable`, `onyx`, `nova`, `shimmer`, `coral`, `sage`, `verse` |
| `SYSTEM_PROMPT_FILE` | (inline)      | Chemin vers un fichier texte. Sinon, prompt par défaut inline. |
| `OPEN_BROWSER`       | `false`       | Auto-open Chrome via `xdg-open` au démarrage             |

**Modèle** : `gpt-realtime` (GA OpenAI Realtime).

**System prompt par défaut** (inline dans `server.js`) :
> "Tu es un assistant vocal francophone. Réponds de manière concise et naturelle, comme dans une vraie conversation orale. Évite les listes à puces et les structures trop formelles."

**Pas de persistance** : pas de DB, pas d'historique. Chaque rechargement = nouvelle session.

## UX/UI

Page unique, sans framework. HTML + CSS + JS vanilla.

**Éléments à l'écran** :
- Titre : "Oral — Voice AI"
- Bouton central toggle : `Start conversation` / `Stop conversation`
- Indicateur d'état (4 états) :
  - `Idle` (gris) — pas connecté
  - `Connecting...` (jaune) — handshake WebRTC en cours
  - `Listening` (vert) — micro actif, en attente de parole
  - `Speaking` (bleu pulsant) — IA en train de parler
- Zone de transcription dépliable (cachée par défaut), avec toggle "Show transcript"

**Comportement** :
- Au premier `Start`, popup natif Chrome pour l'autorisation micro
- Refus de permission → message d'erreur clair en bandeau
- Erreur réseau ou OpenAI → bandeau rouge avec le message
- `Stop` ferme la `RTCPeerConnection` proprement (pas juste mute)

**Détection vocale** : VAD serveur (par défaut côté OpenAI). Pas de push-to-talk.

**Volontairement absent** : login, paramètres en UI, historique, multi-conversations.

## Makefile

```make
.PHONY: run install clean help

help:
	@echo "make install  - installe les dépendances npm"
	@echo "make run      - lance le service (Ctrl-C pour arrêter)"
	@echo "make clean    - supprime node_modules"

install:
	npm install

run:
	@test -f .env || (echo "Erreur: copiez .env.example vers .env et configurez OPENAI_API_KEY" && exit 1)
	node server.js

clean:
	rm -rf node_modules
```

**Une seule commande** pour démarrer : `make run`.
- Vérifie l'existence de `.env`
- Lance `node server.js` au premier plan
- Stdout : URL d'accès, état session, logs erreur

## Arrêt propre (SIGINT)

Le serveur Node attache un handler `SIGINT` :
1. Log "Arrêt en cours..."
2. `httpServer.close()` — refuse nouvelles connexions
3. Timeout de 2s puis force-close des connexions HTTP actives
4. `process.exit(0)`

Côté client, listener `beforeunload` ferme la `RTCPeerConnection` et libère le micro.

## Sécurité

- La clé OpenAI reste côté serveur, **jamais envoyée au navigateur**
- Le token éphémère envoyé au client a une durée de vie courte (~1 min côté OpenAI)
- `.env` est dans `.gitignore`
- CORS : non nécessaire (même origine)
- Pas d'auth utilisateur — l'outil est destiné à un usage local sur `localhost`

## Tests

- **`server.js`** : test unitaire de `/session` avec une clé OpenAI mockée (vérifie qu'elle n'est pas leakée et que la réponse a bien la forme attendue)
- **`public/client.js`** : tests manuels via le navigateur (le mock de WebRTC + getUserMedia en JS automatisé est coûteux pour peu de valeur sur un projet de cette taille)
- **Test end-to-end manuel** : `make run` → ouvrir browser → cliquer Start → parler → vérifier la réponse audio → Ctrl-C → vérifier que tout se ferme proprement

## Coût indicatif

OpenAI Realtime (à 2026) : ~0,06 $ / min audio entrant + ~0,24 $ / min audio sortant. Une conversation de 5 min ≈ 0,75 $. À documenter dans le README pour que l'utilisateur ne soit pas surpris.

## README

Voir le contenu détaillé dans la section dédiée du brainstorming. Sections : Prérequis, Installation, Utilisation, Configuration, Coût, Troubleshooting, Vers un Chrome widget, Licence.

## Hors scope (volontairement)

- Authentification multi-utilisateur
- Persistance / historique de conversations
- Multi-langue dynamique en UI (la langue est fixée par le system prompt)
- Function calling / tools côté Realtime (peut s'ajouter plus tard)
- Déploiement cloud (l'outil est local-first)
- Le port en Chrome extension lui-même (préparé architecturalement, mais hors scope de ce spec)

## Décisions différées au plan d'implémentation

- Choix exact des packages npm (`express` vs `fastify`, `dotenv`, etc.)
- Format précis du payload `/session` (à confirmer contre la doc OpenAI au moment de l'implémentation)
- Gestion d'erreur fine sur les codes HTTP OpenAI (401, 429, 5xx)
