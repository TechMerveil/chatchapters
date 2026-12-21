# LLM Chatbot

Interface web pour dialoguer avec plusieurs LLM via leurs API, avec réponses en streaming.

**Fournisseurs :** Claude (Anthropic), OpenAI, Mistral, OpenRouter, Groq et Ollama (local).

## Fonctionnalités

- Choix du fournisseur et du modèle (liste chargée en direct depuis l'API du fournisseur)
- Réponses affichées au fil de l'eau, bouton **Arrêter**
- Plusieurs conversations, enregistrées dans le navigateur (localStorage)
- Prompt système par conversation (bouton ⚙)
- Rendu Markdown (code, listes, tableaux…), boutons **Copier** et **Régénérer**
- Claude : pensée adaptative (résumé de la réflexion affiché), réglage de l'**effort**, cache de prompt automatique, repli automatique en cas de refus
- On peut changer de modèle en cours de conversation : l'historique (texte) est envoyé au nouveau modèle
- Les clés API restent côté serveur (fichier `.env`), jamais dans le navigateur

## Installation

Prérequis : Node.js 22 ou plus.

```powershell
npm install
copy .env.example .env
```

Ouvre `.env` et colle les clés des fournisseurs que tu veux utiliser. Pour Ollama, aucune clé : il suffit que Ollama tourne sur ta machine.

## Lancement

```powershell
npm start
```

Puis ouvre http://localhost:3210

`npm run dev` relance le serveur automatiquement à chaque modification du code.

## Structure

```
server.js          Serveur Express : relaie les requêtes vers les API (streaming NDJSON)
public/index.html  Page
public/style.css   Styles (thème sombre)
public/app.js      Logique de l'interface
.env               Tes clés API (non versionné)
```

## Ajouter un fournisseur

Tout fournisseur compatible avec l'API OpenAI (`/v1/chat/completions`) s'ajoute en une entrée dans l'objet `PROVIDERS` de `server.js` :

```js
deepseek: {
  label: "DeepSeek",
  kind: "openai",
  envKey: "DEEPSEEK_API_KEY",
  baseURL: "https://api.deepseek.com/v1",
  defaultModel: "",
  suggestedModels: [],
},
```

## API du serveur

| Route | Rôle |
|---|---|
| `GET /api/providers` | Fournisseurs et état de configuration |
| `GET /api/models?provider=…` | Modèles disponibles chez ce fournisseur |
| `POST /api/chat` | `{ provider, model, system, effort, messages }` → flux NDJSON d'événements `text`, `thinking`, `notice`, `error`, `done` |
