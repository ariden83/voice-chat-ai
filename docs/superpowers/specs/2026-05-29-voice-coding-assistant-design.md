# Voice Coding Assistant — Design Spec

**Date:** 2026-05-29
**Statut:** Validé (brainstorming), prêt pour le plan d'implémentation

## Objectif

Faire évoluer l'IA vocale existante (Oral / voice-chat-ai) en un **assistant de codage vocal** :
on lui dit oralement d'aller dans un repo (« va dans le repo bourse »), elle ouvre une session
**Claude Code** dans ce dossier, relaie et résume à l'oral les actions que Claude Code propose,
on lui répond à la voix pour poursuivre, et on peut lui dire de **terminer la session Claude Code**
sans que l'IA vocale ne s'arrête elle-même.

## Décisions de conception (validées)

| Sujet | Décision |
|---|---|
| **Fournisseur vocal** | Anthropic Claude : STT via Web Speech API (navigateur), TTS via `speechSynthesis` (voix FR). |
| **Pilotage de Claude Code** | **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`) en in-process — mode headless, pas de scraping du TUI. |
| **Cerveau conversationnel** | La session Claude Code **est** l'intelligence ; pas de LLM orchestrateur séparé. Routeur d'intention déterministe pour les commandes de contrôle. |
| **Modèle d'autonomie** | « Auto sauf actions risquées » : lecture/recherche/édition dans le repo auto-approuvées ; commandes shell, suppressions, `git push`, écritures hors `cwd` → confirmation vocale. |
| **Définition d'un projet** | Tout **dossier** à la racine de `github.com/` et `github.mpi-internal.com/` (sous `/home/parrochia/go/src`). Fichiers isolés et dossiers cachés (`.idea`, `.claude`) exclus. |
| **Matching nom→projet** | Meilleure correspondance (fuzzy / distance de chaînes) ; l'IA annonce le projet retenu. Exact gagne sur préfixe (`go` → `go`, pas `go-bis`). |
| **Sessions concurrentes** | Une seule session Claude Code à la fois. Changer de repo ferme proprement la session en cours puis en ouvre une nouvelle. |
| **Manifest** | Généré une fois (`projects.json`) ; régénéré sur commande vocale « rafraîchis la liste des projets ». Scan auto au premier lancement si absent. |
| **Transport navigateur↔serveur** | WebSocket (dialogue bidirectionnel continu : le serveur pousse résumés d'actions et demandes de permission). |

## Architecture

Le serveur Node passe de simple relais CORS à **orchestrateur**. Le navigateur reste l'interface
vocale (STT/TTS) ; toute la logique fichiers/process vit côté serveur.

```
┌─ Navigateur (public/) ──────────────┐        ┌─ Serveur Node (server.js + lib/) ──────────────┐
│ • STT  (Web Speech API)             │  WS    │ • intentRouter   → classe l'utterance          │
│ • TTS  (speechSynthesis, voix FR)   │ ◄────► │ • projectRegistry→ scan + manifest + matching  │
│ • UI état (idle/working/speaking)   │ texte  │ • claudeSession  → wrap Agent SDK query()      │
│ • affichage transcript + actions    │  JSON  │ • permissionGate → "auto sauf risqué"          │
└─────────────────────────────────────┘        │ • voiceSummarizer→ events → phrases courtes    │
                                                └────────────────────────────────────────────────┘
                                                                  │ Agent SDK
                                                                  ▼
                                                       claude code (headless, cwd=repo)
```

### Composants serveur (`lib/`, un fichier = une responsabilité)

| Module | Rôle | Dépend de |
|---|---|---|
| `projectRegistry.js` | Scanne les deux racines (dossiers uniquement, filtre fichiers/cachés), écrit/lit le manifest, fuzzy-match nom→chemin | `fs` |
| `intentRouter.js` | Classe chaque texte STT : `open_project` / `rescan` / `end_session` / `forward` | (pur) |
| `claudeSession.js` | Cycle de vie d'**une** session : `start(cwd)`, `send(text)`, flux d'événements, `stop()` | `@anthropic-ai/claude-agent-sdk` |
| `permissionGate.js` | `canUseTool` : auto-allow lecture/édition dans le repo, demande vocale pour le risqué | (pur, config) |
| `voiceSummarizer.js` | Convertit événements SDK (texte, `tool_use`) en phrases courtes à lire (sans markdown/émoji) | (pur) |
| `server.js` | Sert `public/`, expose le WebSocket `/ws`, câble les modules | tous |

Le `public/client.js` garde sa logique STT/TTS et sa machine d'état ; le chemin « Anthropic »
(appel direct navigateur `callClaude`) est remplacé par l'échange WebSocket avec le serveur.
Le sélecteur de provider et le chemin OpenAI Realtime restent en l'état (hors scope).

## Protocole WebSocket

Messages **navigateur → serveur** :
- `{type:"utterance", text}` — texte issu du STT
- `{type:"permission_reply", allow:boolean}` — réponse à une demande de permission

Messages **serveur → navigateur** :
- `{type:"say", text}` — texte à lire en TTS
- `{type:"state", value}` — `idle` | `working` | `speaking`
- `{type:"transcript", role, text}` — pour l'affichage (utilisateur / assistant)
- `{type:"permission_request", summary}` — action risquée à confirmer oralement

## Flux de données

### 1. « va dans le repo bourse »
```
utterance → intentRouter ⇒ open_project("bourse")
         → projectRegistry.match("bourse") ⇒ github.com/bourse (meilleure correspondance)
         → si session ouverte : claudeSession.stop()   (une seule à la fois)
         → claudeSession.start(cwd=".../github.com/bourse")
         → say:"J'ouvre bourse dans github point com. Que veux-tu faire ?"
```
Match imparfait → `say:"Je n'ai pas 'bourse' exact, j'ouvre le plus proche : <nom>."`

### 2. Requête de codage normale (« ajoute un test sur le parseur »)
```
utterance → intentRouter ⇒ forward → claudeSession.send(text)
         → flux d'événements SDK :
              • assistant text                  → voiceSummarizer ⇒ say (condensé)
              • tool_use (lecture/grep/edit)    → permissionGate=AUTO ⇒ say:"Je modifie parseur.go" (info)
              • result final                    → say:"C'est fait. J'ai ajouté le test X."
```

### 3. Action risquée (commande shell, rm, git push)
```
tool_use(Bash:"git push") → permissionGate=RISKY
         → permission_request{summary:"Claude veut exécuter : git push origin main. J'autorise ?"}
         → utterance "oui" → permission_reply{allow:true}  → canUseTool resolve(allow)
         → utterance "non" → permission_reply{allow:false} → canUseTool resolve(deny) → say:"Annulé."
```
Catégorie « risqué » (config explicite) : `Bash`, suppressions de fichiers, `git push` /
`git reset --hard`, toute écriture/commande hors du `cwd`. Tout le reste (Read, Grep, Glob,
Edit, Write **dans** le repo) est automatique.

### 4. « termine la session »
```
utterance → intentRouter ⇒ end_session → claudeSession.stop()
         → say:"Session Claude Code fermée. Je reste à l'écoute."
```
Le serveur, le WebSocket et la boucle STT/TTS **restent vivants** (exigence centrale :
on tue la session de code, pas l'IA vocale).

### 5. « rafraîchis la liste des projets »
```
utterance → intentRouter ⇒ rescan → projectRegistry.scan() réécrit le manifest
         → say:"Liste mise à jour, N projets trouvés."
```

### Manifest (`projects.json`)
```json
{
  "generatedAt": "...",
  "roots": [".../github.com", ".../github.mpi-internal.com"],
  "projects": [
    {"name": "bourse", "path": ".../github.com/bourse", "root": "github.com"}
  ]
}
```

## Gestion d'erreurs & cas limites

| Situation | Comportement |
|---|---|
| Projet introuvable | `say:"Je ne trouve pas de projet proche de 'X'. Dis 'rafraîchis la liste' si tu viens de l'ajouter."` — pas de session ouverte. |
| Match ambigu (best-match retenu) | On ouvre le plus proche **en l'annonçant**, pour permettre une correction vocale. |
| `forward` sans session ouverte | `say:"Aucun projet ouvert. Dis-moi d'abord dans quel repo aller."` |
| Claude Code crashe / erreur | Sortie capturée → `say:"La session Claude a rencontré une erreur : <résumé>. Je l'ai fermée."`, état remis à idle, serveur survit. |
| Claude pose une question | Texte assistant lu en TTS ; la réponse vocale repart en `forward`. |
| Réponse de permission ambiguë | Pas de devinette : `say:"Je n'ai pas compris, j'autorise ou pas ?"`, reste bloqué (défaut = refus si on passe à autre chose). |
| Barge-in (on parle pendant le TTS) | Coupe la synthèse en cours, traite la nouvelle phrase (pas de full-duplex avec Claude). |
| WebSocket coupé / onglet rechargé | Pas de reprise auto (une seule session, état serveur réinitialisé) → `say:"Reconnecté. Aucune session active."` |
| Manifest absent au démarrage | Scan automatique une fois, puis comportement normal. |
| Action risquée pendant un flux | La session se met en pause sur `canUseTool` jusqu'à la réponse (pas de course : le SDK attend la résolution de la promesse). |

**Garde-fou de sécurité :** le `cwd` de chaque session est verrouillé sur le chemin du projet
issu du manifest ; toute écriture/commande hors de ce dossier est traitée comme « risqué »
→ confirmation vocale obligatoire.

## Tests

Tests unitaires (`node --test`, sans réseau ni vrai Claude) :

| Module | Ce qu'on teste |
|---|---|
| `intentRouter` | Classe correctement les 4 intentions + variantes de formulation. |
| `projectRegistry` | Sur arbo temporaire (`fs` tmpdir) : ne liste que les dossiers racine, ignore fichiers et cachés. Fuzzy-match : « bourse »→`bourse`, « trading »→`trading-game`, exact gagne sur préfixe. |
| `permissionGate` | Read/Edit dans le repo → AUTO ; Bash, `git push`, écriture hors `cwd` → RISKY ; cas de chemins (`../`). |
| `voiceSummarizer` | `tool_use(Edit, file)` → « Je modifie X » ; texte assistant condensé ; pas d'émoji/markdown. |

Non couvert en unitaire :
- `claudeSession` (wrap SDK) → isolé derrière une interface ; un **fake** injectable permet de
  tester le câblage `server.js` (faux flux d'événements → messages WS attendus) sans vrai Claude.
- STT/TTS navigateur et audio → test manuel.

Test d'intégration léger (optionnel) : `server.js` + `claudeSession` *fake* → envoyer
`{type:"utterance", text:"va dans le repo bourse"}` sur le WS et vérifier la séquence de
messages (`state:working` → `say:"J'ouvre bourse…"`).

`npm test` relancera `node --test tests/`.

## Hors scope

- Reprise de session après reconnexion WebSocket.
- Sessions Claude Code multiples / simultanées.
- LLM orchestrateur en amont du routeur.
- Modifications du chemin OpenAI Realtime et du sélecteur de provider.
