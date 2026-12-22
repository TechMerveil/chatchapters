# ChatChapters : un sommaire pour les conversations avec une IA

**Une proposition d'interface ouverte pour les chatbots, avec une version qui fonctionne.**

Tu as demandé quelque chose d'important au début d'une longue discussion. Quarante messages plus tard, tu veux y revenir, et tu n'as qu'une barre de défilement. Tu fais défiler, tu survoles, tu abandonnes, et tu reposes la question au modèle.

Tous les chatbots ont ce problème, parce qu'ils affichent tous une conversation comme une seule longue colonne. Ce projet propose une solution simple : **donner un sommaire à chaque conversation**, créé automatiquement, enrichi par le modèle et modifiable par toi.

C'est d'abord une **contribution** : des idées d'interface que les équipes de ChatGPT, Claude, Gemini, Grok, Le Chat, l'application Ollama, opencode et des autres outils de chat sont libres de reprendre et d'adapter. C'est aussi un client de chat complet, à installer chez soi, avec des modèles locaux ou tes propres clés API.

**[▶ Essayer la démo en ligne](https://techmerveil.github.io/chatchapters/)** (sans clé API, rien à installer) · [English](README.md)

> 🖥️ **Utilisable dès maintenant chez toi.** ChatChapters est aussi une application de chat complète qui tourne sur ton ordinateur : avec des **modèles locaux via [Ollama](https://ollama.com)** (gratuit, privé, sans compte ni clé), ou avec des **modèles en ligne grâce à ta propre clé API** (Claude, OpenAI, Mistral, OpenRouter, Groq). Tu peux mélanger les deux et changer de modèle en pleine conversation. [Lancement en un double-clic ↓](#lancement-en-un-double-clic)

> 🌟 **Tu aimerais avoir ça dans le chatbot que tu utilises tous les jours ?** Donne une étoile au dépôt. Chaque étoile rend l'idée plus visible et l'aide à arriver jusqu'aux équipes qui peuvent l'intégrer à leurs produits.

![Démo : naviguer dans une longue conversation avec le sommaire, puis demander sur un passage](media/demo.gif)

## Le problème

- **Retrouver ce qui a été dit tôt.** Une définition, un chiffre, une liste d'options des premiers messages se retrouvent enfouis sous tout ce qui a suivi.
- **Relire prend du temps.** Les longues réponses ont une structure (titres, étapes, points clés), mais rien ne la montre en dehors du texte.
- **Impossible de marquer l'essentiel.** On ne peut pas mettre un signet sur une phrase d'une réponse, la nommer et y revenir.
- **Les questions de suivi perdent leur contexte.** Pour demander quelque chose sur une phrase d'une longue réponse, il faut la recopier à la main.

## La proposition

Six idées, utilisables séparément. La première ne demande aucun appel supplémentaire au modèle.

| Idée | Ce qu'elle fait | Coût |
|---|---|---|
| **Sommaire automatique** | Chaque question devient une entrée cliquable ; les titres écrits par le modèle (`##`) apparaissent dessous. L'entrée en cours de lecture est surlignée. | Gratuit : construit à partir du texte affiché |
| **Sommaire IA** | En un clic, le modèle résume toute la conversation **par questions** ou **par thèmes**, comme la table des matières d'un livre. Chaque entrée amène au passage exact. | Un appel au modèle, à la demande |
| **Points clés IA** | Sous chaque question, 2 à 5 points clés de la réponse, ancrés sur la phrase d'origine et soulignés dans le texte. | Un petit appel par réponse, facultatif |
| **Tes propres repères** | Sélectionne un passage → **+ Titre**, **+ Sous-titre** ou **Nommer…** : il est surligné et ajouté au sommaire. | Gratuit |
| **Demander sur un passage** | Sélectionne un passage → **❝ Demander** : il est cité au-dessus de ta question, et la citation ramène au passage. | Gratuit |
| **Recherche reliée au sommaire** | **Ctrl+F** dans la conversation, sans tenir compte des accents ni des majuscules : les résultats sont surlignés et le sommaire indique **combien de résultats contient chaque question**, pour voir d'un coup d'œil où un sujet a été abordé. La recherche de la barre latérale fouille **dans toutes les conversations**, pas seulement dans les titres. | Gratuit |

> 🔎 **La recherche, c'est la moitié de la réponse.** Le sommaire montre comment la conversation est organisée ; la recherche montre où un mot apparaît. Reliés, « où a-t-on parlé du JR Pass ? » se règle en une frappe : tu tapes le mot, et le sommaire signale les questions qui en parlent.
| **Recherche reliée au sommaire** | Ctrl+F dans la conversation, sans tenir compte des accents ni des majuscules ; le sommaire indique le nombre de résultats par question. | Gratuit |

## Pour les équipes qui créent des interfaces de chat

Tout est sous licence MIT : les idées, les prompts et le code peuvent être repris.

- **Commencer par la partie gratuite.** Le sommaire automatique lit seulement les questions et les titres déjà présents dans les réponses. Il marche avec n'importe quel modèle, ne coûte rien et règle déjà le « où était-ce ? ».
- **Des ancres, pas des positions.** Les entrées du sommaire IA et les points clés désignent un message et une courte citation exacte. L'interface retrouve la citation dans le texte affiché et y fait défiler : les liens résistent au réaffichage, au redimensionnement et aux modifications ailleurs dans la conversation.
- **Les prompts sont dans [`server.js`](server.js)** (`outlinePrompt`, `KEYPOINTS_PROMPT`). Ils demandent un JSON compact et fonctionnent avec de petits modèles (testés jusqu'à un modèle local de 7B).
- **S'intègre à la mise en page existante.** Le sommaire est un panneau latéral sur ordinateur et un tiroir sur mobile ; la barre de sélection prolonge celle que la plupart des chatbots affichent déjà.

Les retours des personnes qui construisent ces produits sont ce qui peut le plus aider ce dépôt : ouvre une issue, ou reprends les idées et dis ce qui a marché.

## Aide-le à arriver jusqu'à eux 🌟

Ce projet a un seul but : que les chatbots utilisés chaque jour cessent de rendre les longues conversations difficiles à parcourir. Un petit dépôt n'y arrive que si on le voit. Si tu veux un sommaire dans ton propre chatbot, **[donne une étoile au dépôt](https://github.com/TechMerveil/chatchapters)** et partage la [démo en ligne](https://techmerveil.github.io/chatchapters/) : chaque étoile et chaque partage augmentent ses chances d'arriver jusqu'aux équipes qui décident.

## L'utiliser chez soi : modèles locaux ou clés API

Le projet est aussi un client de chat complet qui tourne sur ta machine, avec **Ollama** (local et gratuit) ou Claude (Anthropic), OpenAI, Mistral, OpenRouter et Groq. Les conversations restent dans ton navigateur et les clés API sur ta machine. Interface en **anglais et en français** (bouton en bas de la barre latérale).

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

## Lancement en un double-clic

1. Installe **[Node.js](https://nodejs.org)** (version 22 ou plus), une seule fois.
2. Télécharge le projet : bouton vert **Code** → **Download ZIP**, puis décompresse-le (ou fais un `git clone`).
3. Double-clique sur **`start.bat`** (Windows) ou sur **`start.command`** (Mac).

C'est tout. La première fois, il installe ce qu'il faut et crée le fichier de réglages `.env` ; ensuite il lance l'application et l'ouvre dans ton navigateur sur http://localhost:3210. Les fois suivantes, le même double-clic la démarre en quelques secondes.

- **Avec des modèles locaux :** installe [Ollama](https://ollama.com), télécharge un modèle (`ollama pull qwen2.5:7b`) et choisis « Ollama » dans l'application. Ni clé, ni compte, rien ne sort de ton ordinateur.
- **Avec des modèles en ligne :** ouvre `.env` avec n'importe quel éditeur de texte, colle la clé API des fournisseurs que tu utilises (Claude, OpenAI, Mistral, OpenRouter, Groq), puis relance.
- **Sur Mac, la première fois,** macOS peut bloquer un script téléchargé : clic droit sur `start.command` → **Ouvrir**. S'il a perdu ses droits d'exécution (téléchargement en ZIP), lance une fois `chmod +x start.command` dans le Terminal.

Ou en ligne de commande :

```powershell
npm install
copy .env.example .env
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
public/i18n.js     Langue de l'interface (anglais / français)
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

Projet indépendant, sans lien avec les entreprises ni les produits cités.

[MIT](LICENSE)
