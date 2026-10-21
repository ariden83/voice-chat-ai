# Oral — Voice AI

Conversation vocale bidirectionnelle avec une IA, dans le navigateur.

Tu parles dans ton micro, l'IA répond à voix haute. Deux fournisseurs au choix :

- **OpenAI Realtime** — conversation vocale libre, audio bout-en-bout via WebRTC, latence ~300 ms.
- **Anthropic Claude (assistant de codage)** — pilote une session **Claude Code** dans un de tes repos à la voix : reconnaissance et synthèse vocales du navigateur (français), et un serveur local qui orchestre Claude Code. Voir [Mode assistant de codage](#mode-assistant-de-codage).

Tout tourne en local sauf l'appel au fournisseur choisi.

## Prérequis

- Node.js ≥ 20
- Une clé API selon le fournisseur :
  - OpenAI : https://platform.openai.com/api-keys
  - Anthropic : https://console.anthropic.com/
- Un navigateur récent (Chrome, Firefox, Edge)
- Un micro

## Installation

```bash
make install
```

Aucune clé API à configurer côté serveur : elle se saisit directement dans le navigateur (voir [Utilisation](#utilisation)).

Optionnel — copier le fichier d'exemple si tu veux ajuster `PORT` ou `OPEN_BROWSER` :

```bash
cp .env.example .env
```

## Utilisation

```bash
make run
```

Puis :

1. Ouvrir `http://localhost:3000` dans le navigateur.
2. Choisir le fournisseur dans le **panneau (en bas à droite)** :
   - **OpenAI** : coller la clé API OpenAI (stockée en `localStorage`).
   - **Anthropic (assistant de codage)** : aucune clé à saisir dans le navigateur — le serveur réutilise l'authentification de ta CLI `claude` déjà connectée sur la machine.
3. Cliquer sur **Start conversation**, autoriser le micro, et parler.

**Ctrl-C** dans le terminal arrête proprement le serveur (fermeture gracieuse, *force-close* après 2 s si nécessaire).

## Mode assistant de codage

Avec le fournisseur **Anthropic**, l'IA vocale pilote une session **Claude Code** dans un de tes repos. Le serveur scanne les projets (dossiers à la racine de tes deux chemins `src`), lance Claude Code dans le dossier choisi, et te résume ses actions à l'oral.

**Prérequis :** la CLI `claude` doit être installée et authentifiée sur la machine (le serveur réutilise son auth ; aucune clé navigateur). À défaut, définir `ANTHROPIC_API_KEY` dans l'environnement du serveur.

**Commandes vocales :**

| Tu dis… | Effet |
|---|---|
| « va dans le repo *bourse* » | Ouvre une session Claude Code dans le projet le plus proche (annoncé à voix haute). Une seule session à la fois : changer de repo ferme la précédente. |
| *(une requête de codage)* « ajoute un test sur le parseur » | Transmis à Claude Code ; les actions sont résumées à l'oral. |
| « oui » / « non » | Répond à une demande de confirmation (voir ci-dessous). |
| « rafraîchis la liste des projets » | Re-scanne les dossiers (utile après avoir cloné un nouveau repo). |
| « termine la session » | Ferme la session Claude Code **sans** arrêter l'IA vocale (tu peux rouvrir un autre repo). |

**Modèle d'autonomie « auto sauf risqué » :** les lectures, recherches et éditions *dans* le projet sont auto-approuvées et juste annoncées. Les actions risquées — commandes shell, et toute écriture *hors* du dossier du projet — déclenchent une demande de confirmation vocale (réponds « oui » / « non »). Une réponse non comprise est traitée comme un refus.

**Compréhension des commandes :** les commandes claires sont reconnues par regex (rapide). La reconnaissance vocale du navigateur déforme souvent le jargon (« repo » entendu « ripo », etc.) ; si une commande n'est pas reconnue et qu'aucune session n'est ouverte, un fallback interroge **Claude Haiku** (~1 s) pour rattraper l'intention à partir du texte déformé et de la liste des projets. Ce fallback nécessite `ANTHROPIC_API_KEY` côté serveur ; sans clé, seule la regex opère.

> ⚠️ Le serveur exécute Claude Code avec les droits de ton utilisateur. À n'utiliser qu'en local, sur tes propres projets.

## Configuration

### Serveur (`.env`, optionnel)

Le serveur n'a besoin d'aucune clé API. Seules deux variables sont lues :

| Variable          | Default                              | Description                                                              |
|-------------------|--------------------------------------|--------------------------------------------------------------------------|
| `PORT`              | `3000`                               | Port HTTP du serveur                                                     |
| `OPEN_BROWSER`      | `false`                              | Auto-open du navigateur via `xdg-open` au démarrage                      |
| `PROJECTS_ROOTS`    | `github.com`, `github.mpi-internal.com` sous `~/go/src` | Racines scannées pour lister les projets (liste séparée par des virgules) |
| `ANTHROPIC_API_KEY` | (aucune)                             | Optionnelle. Active l'interprétation LLM (Haiku) des commandes vocales mal transcrites. Absente → regex seule. |

### Client (`public/client.js`)

Le modèle et la voix sont des constantes en haut de `public/client.js` :

| Constante         | Valeur                        | Description                          |
|-------------------|-------------------------------|--------------------------------------|
| `MODEL_OPENAI`    | `gpt-realtime`                | Modèle OpenAI Realtime               |
| `VOICE`           | `alloy`                       | Voix OpenAI                          |
| `MODEL_ANTHROPIC` | `claude-haiku-4-5-20251001`   | Modèle Anthropic                     |
| `INSTRUCTIONS`    | (prompt système)              | Consignes de style pour l'assistant  |

Pour l'audio Anthropic, la synthèse vocale utilise la première voix française disponible dans le navigateur (`window.speechSynthesis`).

## Architecture & sécurité

Selon le fournisseur, l'architecture diffère :

- **OpenAI** — la clé est saisie dans le navigateur (`localStorage`) puis envoyée au serveur local (header `X-OpenAI-Key`) qui sert uniquement de relais CORS vers `POST /v1/realtime/client_secrets` pour obtenir un token éphémère. Le client établit ensuite sa connexion WebRTC directement avec OpenAI. Le serveur ne stocke ni ne journalise la clé.
- **Anthropic (assistant de codage)** — aucune clé dans le navigateur. Le navigateur fait le STT/TTS et échange du texte JSON avec le serveur via **WebSocket** (`/ws`). Le serveur orchestre une session **Claude Code** (Claude Agent SDK, mode headless) dans le dossier du projet, en réutilisant l'authentification de la CLI `claude` de la machine. Les modules d'orchestration sont dans `lib/` (`intentRouter`, `projectRegistry`, `permissionGate`, `voiceSummarizer`, `claudeSession`, `connectionHandler`).

> ⚠️ En mode Anthropic, le serveur exécute Claude Code avec les droits de ton utilisateur (lecture/écriture de fichiers, commandes shell après confirmation). Ce projet est conçu pour un usage **local et personnel** — n'expose pas ce serveur sur un réseau non fiable.

## Coût

Les deux fournisseurs facturent à l'usage (audio à la minute côté OpenAI Realtime, tokens côté Anthropic). Voir les grilles tarifaires officielles (sujettes à changement) :

- https://openai.com/api/pricing/
- https://www.anthropic.com/pricing

## Troubleshooting

- **Permission refusée pour le micro** → autoriser dans les paramètres du navigateur (icône cadenas à gauche de l'URL).
- **OpenAI `401 Unauthorized`** → clé API invalide ou crédit épuisé.
- **`OpenAI Realtime a refusé l'offre`** → l'API a peut-être évolué ; vérifier la doc et le nom du modèle (`MODEL_OPENAI` dans `public/client.js`).
- **Anthropic — la session ne démarre pas / erreur d'auth** → vérifier que `claude --version` fonctionne et que la CLI est authentifiée (sinon définir `ANTHROPIC_API_KEY` côté serveur).
- **« Je ne trouve pas de projet… »** → le repo n'est pas à la racine d'un chemin scanné, ou vient d'être cloné : dire « rafraîchis la liste des projets ».
- **Pas de voix française (Anthropic)** → le navigateur n'a pas de voix FR installée ; la voix par défaut est alors utilisée.
- **Coupures audio (OpenAI)** → réseau instable ; WebRTC tente une reconnexion automatique.

## Tests

```bash
npm test
```

Lance les tests unitaires des modules d'orchestration (`node --test tests/`) : routage d'intention, registre de projets, garde de permissions, résumé vocal, file asynchrone, session Claude (avec un faux SDK injecté) et handler de connexion. Le STT/TTS navigateur et l'audio se testent manuellement.

## Vers un Chrome widget

Le mode **OpenAI** (`public/`) utilise uniquement des API navigateur (WebRTC, getUserMedia, fetch, speechSynthesis) et pourrait être porté en extension Chrome (Manifest V3) : copier `public/`, ajouter un `manifest.json` MV3 avec les permissions `activeTab`, `scripting` et le host `https://api.openai.com/*`, et remplacer l'appel à `/session` par un service worker qui mint le token.

Le mode **assistant de codage** (Anthropic) dépend du serveur local (WebSocket + Claude Code) et n'est pas portable en extension autonome.

## Licence

UNLICENSED — usage personnel.
