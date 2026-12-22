# LLM Chatbot : un sommaire pour les longues conversations avec une IA

**Les longues conversations avec une IA sont difficiles à relire.** Après vingt questions, la réponse dont on a besoin est perdue dans un mur de texte, et les chatbots actuels n'offrent qu'une barre de défilement pour la retrouver.

Ce projet est une proposition ouverte et fonctionnelle : une interface de chat multi-fournisseurs où **chaque conversation a son sommaire**, créé automatiquement et enrichi par toi ou par le modèle.

**[▶ Essayer la démo en ligne](https://techmerveil.github.io/llm-chatbot/)** (sans clé API, rien à installer) · [English](README.md)

![Démo : naviguer dans une longue conversation avec le sommaire, puis demander sur un passage](media/demo.gif)

**Fournisseurs :** Claude (Anthropic), OpenAI, Mistral, OpenRouter, Groq et Ollama (local).

## Fonctionnalités

- Choix du fournisseur et du modèle (liste chargée en direct depuis l'API du fournisseur)
- Réponses affichées au fil de l'eau, bouton **Arrêter**
- Plusieurs conversations, enregistrées dans le navigateur (IndexedDB, avec retour à localStorage si besoin ; les anciennes données sont copiées automatiquement)
- Prompt système par conversation (bouton ⚙)
- Rendu Markdown (code, listes, tableaux…), boutons **Copier** et **Régénérer**
- Claude : pensée adaptative (résumé de la réflexion affiché), réglage de l'**effort**, cache de prompt automatique, repli automatique en cas de refus
- On peut changer de modèle en cours de conversation : l'historique (texte) est envoyé au nouveau modèle
- Les clés API restent côté serveur (fichier `.env`), jamais dans le navigateur
- **Table des matières automatique** (bouton ≣) : chaque question devient une entrée cliquable du sommaire, qui se met à jour à chaque message et surligne la question en cours de lecture
- **Sommaire IA** (bouton « Sommaire IA » en bas du chat) : le modèle sélectionné lit toute la conversation et rédige un sommaire, au choix **guidé par les questions** (un titre par question + points clés de la réponse) ou **par thèmes** comme la table des matières d'un livre (chapitres et sections). Il s'affiche dans l'onglet « Par l'IA » du panneau ; un clic fait défiler jusqu'au passage concerné
- **Titres auto** : les titres que le modèle écrit dans ses réponses (`##`, `###`…) apparaissent dans le sommaire sous la question (bouton « # Titres auto » pour les masquer)
- **Recherche dans la conversation** (loupe en haut ou Ctrl+F) : insensible aux majuscules et aux accents, résultats surlignés, navigation avec Entrée / Maj+Entrée ; le sommaire indique le nombre de résultats par question et estompe les autres
- **Blocs de code** : coloration syntaxique (Python, JavaScript, SQL, HTML, JSON…) et bouton **Copier** sur chaque bloc
- **Repères dans le sommaire** : sélectionne un passage d'une réponse, puis « + Titre » ou « + Sous-titre » ; il est surligné dans la réponse et ajouté sous la question correspondante (double-clic pour renommer, ✕ pour retirer). **« ✎ Nommer… »** permet d'écrire soi-même le titre affiché dans le sommaire (Entrée = titre)
- **Demander sur un passage** : sélectionne un passage d'une réponse, puis « ❝ Demander » ; le passage s'affiche en citation au-dessus de la zone de saisie et part avec ta question. La citation reste au-dessus du message : un clic ramène au passage surligné
- **Points clés IA (sommaire mixte)** : sous chaque question, le modèle ajoute 2 à 5 points clés de sa réponse (✦), ancrés sur la phrase concernée et soulignés dans le texte ; un clic y ramène directement. Bouton ✦ à droite d'une question pour la traiter seule, ou « ✦ Points clés auto » pour le faire après chaque réponse (un petit appel au modèle par réponse, compté dans le coût). Les points clés qui répètent un titre `##` déjà présent sont masqués
- **Mobile et petits écrans** : barre latérale et sommaire en panneaux par-dessus la conversation (fond assombri, bouton ✕) ; un clic dans le sommaire referme le panneau et amène au passage ; sélection tactile prise en charge pour les repères
- **Modifier** une question déjà envoyée : la suite de la conversation est régénérée
- Conversations : **recherche** (titres et contenu), **épingler** ☆, **renommer** ✎ (ou double-clic)
- **Export Markdown** de la conversation (bouton ⤓), avec sommaire
- **Bibliothèque de prompts** (bouton 📚) : enregistrer, modifier, insérer des prompts réutilisables
- **Pièces jointes** (bouton 📎, glisser-déposer ou coller) : images (modèles avec vision) et fichiers texte/code
- **Dictée vocale** (bouton 🎤, Chrome et Edge)
- **Temps de réponse** (avant le 1er mot et total) et **coût estimé** par réponse et par conversation. Prix connus pour Claude et OpenRouter, Ollama gratuit ; pour les autres, clic sur « définir le prix »

## Installation

Prérequis : Node.js 22 ou plus.

```powershell
npm install
copy .env.example .env
```

Ouvre `.env` et colle les clés des fournisseurs que tu veux utiliser. Pour Ollama, aucune clé : il suffit que Ollama tourne sur ta machine.

## Lancement

Le plus simple : double-clique sur `start.bat` (Windows) ou sur `start.command` (Mac). Il installe les dépendances et crée `.env` si besoin, lance le serveur et ouvre le navigateur.

Sur Mac, la première fois, macOS peut bloquer un script téléchargé : clic droit sur `start.command` → **Ouvrir**. S'il a perdu ses droits d'exécution (téléchargement en ZIP), lance une fois `chmod +x start.command` dans le Terminal.

Ou en ligne de commande :

```powershell
npm start
```

Puis ouvre http://localhost:3210

`npm run dev` relance le serveur automatiquement à chaque modification du code.

## Structure

```
server.js          Serveur Express : relaie les requêtes vers les API (streaming NDJSON)
public/index.html  Page
public/style.css   Styles
public/app.js      Logique de l'interface
public/store.js    Stockage des conversations (IndexedDB)
demo/              Mode démo : réponses préenregistrées et conversations d'exemple, sans serveur
scripts/           build-demo.mjs construit la démo statique dans docs/ (GitHub Pages)
.env               Tes clés API (non versionné)
```

## Démo en ligne

La démo est la même interface, avec un petit script (`demo/demo.js`) qui répond aux appels `/api/...` avec du contenu préenregistré : elle tourne sur GitHub Pages sans aucune clé. Pour la reconstruire : `npm run build:demo` (résultat dans `docs/`).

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

## Licence

[MIT](LICENSE)
