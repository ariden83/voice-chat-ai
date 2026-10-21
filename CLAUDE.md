# CLAUDE.md — voice-chat-ai

Assistant vocal dans le navigateur, en cours d'évolution vers un **assistant de codage vocal**.

## Deux modes (sélecteur de provider dans l'UI)

- **OpenAI Realtime** — conversation vocale libre, audio bout-en-bout via WebRTC. Nécessite une clé OpenAI saisie dans le navigateur (`localStorage`). Inchangé, hors scope de l'évolution en cours.
- **Anthropic (assistant de codage)** — STT (Web Speech API) + TTS (`speechSynthesis`) côté navigateur, **aucune clé navigateur**. Le navigateur échange du texte JSON avec le serveur via **WebSocket `/ws`** ; le serveur orchestre une session **Claude Code** (Claude Agent SDK, headless) dans le dossier d'un projet. C'est le mode sur lequel porte tout le travail récent.

## Architecture (mode codage)

```
navigateur (public/client.js : STT, TTS, file d'attente TTS)
   ⇅ WebSocket /ws (messages JSON)
server.js (orchestrateur) → lib/*
   → Claude Code (Agent SDK, headless, cwd = dossier du projet)
```

Modules serveur (`lib/`, un fichier = une responsabilité) :
- `intentRouter.js` — classe un texte STT : `open_project` / `list_projects` / `rescan` / `end_session` / `forward` (regex, tolérante aux accents).
- `intentInterpreter.js` — **fallback LLM** : appelle Claude Haiku via l'API Messages directe (`ANTHROPIC_API_KEY`) pour rattraper une commande mal transcrite. Pur : `buildPrompt`, `parseIntent` ; factory : `createIntentInterpreter`.
- `projectRegistry.js` — scanne les racines (`DEFAULT_ROOTS`), lit/écrit le manifest `projects.json`, fuzzy-match nom→projet.
- `permissionGate.js` — classe un appel d'outil `auto` vs `risky` (verrou `cwd`).
- `voiceSummarizer.js` — événements/outils → phrases courtes parlées (sans markdown/émoji).
- `asyncQueue.js` — file async itérable alimentant le SDK en tours utilisateur.
- `claudeSession.js` — cycle de vie d'UNE session Claude Code (wrap `query()`, `queryFn` injectable).
- `connectionHandler.js` — orchestration par connexion : route les intents, applique le fallback LLM, câble `canUseTool` + résumés vocaux + permissions.

Protocole WS — navigateur→serveur : `{type:"utterance",text}`, `{type:"permission_reply",allow}`. Serveur→navigateur : `{type:"say",text}`, `{type:"state",value}`, `{type:"permission_request",summary}`.

## Commandes vocales

- « va dans le repo X » — ouvre une session Claude Code dans le projet (meilleure correspondance, annoncée). Une seule session à la fois.
- « quels sont les repos disponibles » — énonce le total + tous les noms.
- « rafraîchis la liste des projets » — re-scanne le filesystem.
- « termine la session » — ferme la session Claude Code **sans** arrêter l'IA vocale.
- toute autre phrase, session ouverte — transmise à Claude Code.
- « oui » / « non » — répond à une demande de confirmation (actions risquées).

**Autonomie « auto sauf risqué » :** lectures/recherches/éditions dans le projet auto-approuvées (annoncées) ; commandes shell et écritures hors `cwd` → confirmation vocale (réponse ambiguë = refus).

**Compréhension :** regex d'abord (rapide). Si `forward` **et** aucune session ouverte → fallback Haiku (~1 s) pour rattraper le jargon mal transcrit (« ripogo » → projet « go »). Nécessite `ANTHROPIC_API_KEY` côté serveur, sinon regex seule.

## Lancer / tester

- `make dev` — serveur avec rechargement auto (`node --watch`). **À privilégier en dev** : toute modif de `server.js` ou `lib/` exige un redémarrage du process (Node ne recharge pas les modules à chaud) ; `--watch` le fait. Les modifs de `public/` sont prises au simple rechargement du navigateur.
- `make run` — serveur sans watch. `make install` — deps. `make clean` — supprime node_modules.
- `npm test` — tests unitaires (`node --test tests/`). Modules purs + wiring avec fakes injectés (pas d'appel réseau ni de vrai Claude).
- Auth : les sessions Claude Code utilisent l'auth de la CLI `claude` de la machine (pas de clé). Le fallback d'intention utilise `ANTHROPIC_API_KEY` (env serveur).

## Docs de conception

- Spec : `docs/superpowers/specs/2026-05-29-voice-coding-assistant-design.md`
- Plan d'implémentation : `docs/superpowers/plans/2026-05-29-voice-coding-assistant.md`

## État actuel (au 2026-05-30)

- Branche de travail : **`feat/voice-coding-assistant`** (branchée sur `main`).
- Tout le mode assistant de codage est implémenté et testé (suite verte). Plusieurs modifs sont **non commitées** dans le working tree (voir `git status`) — l'utilisateur commite lui-même (voir ci-dessous).
- Vérifié en réel : liste des projets, fallback Haiku (« ripogo »→go, « termine la cession »→end_session, ~0,6-1 s).

### Points ouverts / non faits

- **Barge-in** non implémenté : le micro est coupé pendant que l'IA parle (évite l'écho) ; on ne peut pas l'interrompre à la voix. Décision de design en suspens.
- Mineurs : sur une tâche multi-fichiers longue, la narration auto peut monopoliser le micro ; la regex `open_project` exige un mot-clé (le fallback LLM compense hors session).

## Conventions / contraintes de travail

- **Ne jamais committer ni pousser sans demande explicite de l'utilisateur.** Implémenter, éditer, tester librement ; laisser les changements dans le working tree. (L'utilisateur fera la demande de commit/push lui-même.)
- ESM (`"type":"module"`), Node ≥ 20. Tests via `node --test`. Suivre le style existant (un fichier = une responsabilité, modules purs testables, dépendances injectées pour le wiring).
