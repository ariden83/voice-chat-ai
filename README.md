# Oral — Voice AI

Conversation vocale bidirectionnelle avec une IA, via OpenAI Realtime API.

Tu parles dans ton micro, l'IA répond à voix haute. Latence ~300 ms. Tout tourne en local sauf l'appel à OpenAI.

## Prérequis

- Node.js ≥ 20
- Une clé API OpenAI : https://platform.openai.com/api-keys
- Un navigateur récent (Chrome, Firefox, Edge)
- Un micro

## Installation

```bash
make install
cp .env.example .env
# Éditer .env et renseigner OPENAI_API_KEY
```

## Utilisation

```bash
make run
```

Puis ouvrir `http://localhost:3000` dans le navigateur, cliquer sur **Start conversation**, autoriser le micro, et parler.

**Ctrl-C** dans le terminal arrête proprement le service.

## Configuration

Toutes les variables vont dans `.env` (voir `.env.example`).

| Variable             | Default       | Description                                              |
|----------------------|---------------|----------------------------------------------------------|
| `OPENAI_API_KEY`     | (requis)      | Clé API OpenAI                                           |
| `PORT`               | `3000`        | Port HTTP du serveur                                     |
| `VOICE`              | `alloy`       | Voix : `alloy`, `echo`, `fable`, `onyx`, `nova`, `shimmer`, `coral`, `sage`, `verse` |
| `SYSTEM_PROMPT_FILE` | (inline)      | Chemin vers un fichier texte pour personnaliser le prompt |
| `OPEN_BROWSER`       | `false`       | Auto-open du navigateur via `xdg-open` au démarrage      |

## Coût

OpenAI Realtime se facture à la minute audio. Ordre de grandeur : ~0,75 $ pour 5 min de conversation (tarifs sujets à changement — voir https://openai.com/api/pricing/).

## Sécurité

La clé API reste côté serveur. Le navigateur reçoit uniquement un **token éphémère** (~1 min de durée de vie) pour établir sa connexion WebRTC avec OpenAI. La vraie clé n'est jamais exposée.

## Troubleshooting

- **`Erreur: copiez .env.example vers .env...`** → étape 2 de l'installation oubliée.
- **Permission refusée pour le micro** → autoriser dans les paramètres Chrome (icône cadenas à gauche de l'URL).
- **`401 Unauthorized` côté serveur** → clé API invalide ou crédit OpenAI épuisé.
- **`OpenAI Realtime a refusé l'offre`** → l'API a peut-être évolué ; vérifier la doc et le nom du modèle dans `server.js`.
- **Coupures audio** → réseau instable ; WebRTC tente une reconnexion automatique.

## Vers un Chrome widget

Le code client (`public/`) utilise uniquement des API navigateur (WebRTC, getUserMedia, fetch). Pour le porter en extension Chrome (Manifest V3) :

1. Copier `public/` dans un dossier d'extension
2. Ajouter un `manifest.json` MV3 avec les permissions `activeTab`, `scripting`, et le host `https://api.openai.com/*`
3. Remplacer l'appel à `/session` par un service worker qui mint le token (héberger la clé API via Chrome Identity API ou un backend dédié)

## Tests

```bash
npm test
```

Lance les tests unitaires du handler `/session` (le client est testé manuellement via le navigateur).

## Licence

UNLICENSED — usage personnel.
