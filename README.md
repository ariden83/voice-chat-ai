# Oral — Voice AI

Conversation vocale bidirectionnelle avec une IA, dans le navigateur.

Tu parles dans ton micro, l'IA répond à voix haute. Deux fournisseurs au choix :

- **OpenAI Realtime** — audio bout-en-bout via WebRTC, latence ~300 ms.
- **Anthropic Claude** — reconnaissance vocale et synthèse vocale du navigateur (français), réponses générées par Claude.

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
2. Ouvrir le **panneau de clé (en bas à droite)**, choisir le fournisseur (OpenAI ou Anthropic) et coller la clé API correspondante. Elle est stockée en `localStorage` (par fournisseur) et persiste entre les sessions.
3. Cliquer sur **Start conversation**, autoriser le micro, et parler.

**Ctrl-C** dans le terminal arrête proprement le serveur (fermeture gracieuse, *force-close* après 2 s si nécessaire).

## Configuration

### Serveur (`.env`, optionnel)

Le serveur n'a besoin d'aucune clé API. Seules deux variables sont lues :

| Variable       | Default | Description                                          |
|----------------|---------|------------------------------------------------------|
| `PORT`         | `3000`  | Port HTTP du serveur                                 |
| `OPEN_BROWSER` | `false` | Auto-open du navigateur via `xdg-open` au démarrage  |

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

La clé API est saisie et stockée **dans le navigateur** (`localStorage`), pas côté serveur. Selon le fournisseur :

- **OpenAI** — la clé est envoyée au serveur local (header `X-OpenAI-Key`) qui sert uniquement de relais CORS vers `POST /v1/realtime/client_secrets` pour obtenir un token éphémère. Le client établit ensuite sa connexion WebRTC directement avec OpenAI. Le serveur ne stocke ni ne journalise la clé.
- **Anthropic** — le navigateur appelle l'API directement (header `anthropic-dangerous-direct-browser-access`). Aucun serveur n'est impliqué dans l'appel.

> ⚠️ La clé vit côté navigateur. Ce projet est conçu pour un usage **local et personnel**. N'expose pas ce serveur sur un réseau non fiable.

## Coût

Les deux fournisseurs facturent à l'usage (audio à la minute côté OpenAI Realtime, tokens côté Anthropic). Voir les grilles tarifaires officielles (sujettes à changement) :

- https://openai.com/api/pricing/
- https://www.anthropic.com/pricing

## Troubleshooting

- **Aucune réponse / clé absente** → vérifier que la clé du bon fournisseur est renseignée dans le panneau bas-droit.
- **Permission refusée pour le micro** → autoriser dans les paramètres du navigateur (icône cadenas à gauche de l'URL).
- **`401 Unauthorized`** → clé API invalide ou crédit épuisé chez le fournisseur.
- **`OpenAI Realtime a refusé l'offre`** → l'API a peut-être évolué ; vérifier la doc et le nom du modèle (`MODEL_OPENAI` dans `public/client.js`).
- **Pas de voix française (Anthropic)** → le navigateur n'a pas de voix FR installée ; la voix par défaut est alors utilisée.
- **Coupures audio (OpenAI)** → réseau instable ; WebRTC tente une reconnexion automatique.

## Vers un Chrome widget

Le code client (`public/`) utilise uniquement des API navigateur (WebRTC, getUserMedia, fetch, speechSynthesis). Pour le porter en extension Chrome (Manifest V3) :

1. Copier `public/` dans un dossier d'extension.
2. Ajouter un `manifest.json` MV3 avec les permissions `activeTab`, `scripting`, et les hosts `https://api.openai.com/*` et `https://api.anthropic.com/*`.
3. Pour OpenAI, remplacer l'appel à `/session` par un service worker qui mint le token (héberger la clé via Chrome Identity API ou un backend dédié). Pour Anthropic, l'appel direct fonctionne déjà sans serveur.

## Licence

UNLICENSED — usage personnel.
