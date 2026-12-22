// Langue de l'interface : anglais ou français.
// Le français est la langue de référence : chaque texte de l'interface sert de clé, et EN donne
// sa traduction. t("…") traduit un texte du code ; translatePage() traduit la page HTML
// (textes, title, placeholder, aria-label) au démarrage.
// Choix : celui de l'utilisateur (bouton EN / FR), sinon la langue du navigateur, sinon l'anglais.
const KEY = "llm-chatbot:lang";

export const lang = (() => {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "fr" || saved === "en") return saved;
  } catch { /* stockage indisponible */ }
  return (navigator.language || "").toLowerCase().startsWith("fr") ? "fr" : "en";
})();
export const locale = lang === "fr" ? "fr-FR" : "en-US";

export function setLang(l) {
  try { localStorage.setItem(KEY, l); } catch { /* ignoré */ }
  location.reload();
}

// t("Bonjour {name}", { name }) : traduit puis remplace les {variables}.
export function t(fr, vars) {
  let s = lang === "fr" ? fr : (EN[fr] ?? fr);
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}

// Choix du singulier ou du pluriel : plural(n, "question", "questions").
export const plural = (n, one, many) => (n > 1 ? many : one);

export function translatePage(root = document) {
  document.documentElement.lang = lang;
  if (lang === "fr") return;
  const walk = (node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (const n of texts) {
      const key = n.data.trim();
      if (key && EN[key] != null) n.data = n.data.replace(key, EN[key]);
    }
    for (const el of node.querySelectorAll("[title], [placeholder], [aria-label]")) {
      for (const attr of ["title", "placeholder", "aria-label"]) {
        const v = el.getAttribute(attr);
        if (v && EN[v] != null) el.setAttribute(attr, EN[v]);
      }
    }
    for (const tpl of node.querySelectorAll("template")) walk(tpl.content);
  };
  walk(root.body || root);
  if (EN[document.title] != null) document.title = EN[document.title];
}

const EN = {
  // --- Page (index.html) ---
  "Rechercher dans les conversations": "Search conversations",
  "Rechercher": "Search",
  "Rechercher…": "Search…",
  "Fermer la barre latérale": "Close sidebar",
  "Ouvrir la barre latérale": "Open sidebar",
  "Nouveau chat": "New chat",
  "Bibliothèque de prompts": "Prompt library",
  "Conversations enregistrées dans ce navigateur": "Conversations saved in this browser",
  "Choisir un modèle": "Choose a model",
  "Fournisseur": "Provider",
  "Modèle": "Model",
  "nom du modèle": "model name",
  "Effort de réflexion": "Thinking effort",
  "Bas": "Low",
  "Moyen": "Medium",
  "Élevé": "High",
  "Très élevé": "Very high",
  "Rechercher dans cette conversation (Ctrl+F)": "Search in this conversation (Ctrl+F)",
  "Rechercher dans cette conversation": "Search in this conversation",
  "Prompt système": "System prompt",
  "Afficher / masquer le sommaire": "Show / hide the table of contents",
  "Sommaire": "Contents",
  "Exporter la conversation en Markdown": "Export the conversation as Markdown",
  "Exporter": "Export",
  "Prompt système (pour cette conversation)": "System prompt (for this conversation)",
  "Ex. : Tu es un assistant concis qui répond en français.": "E.g.: You are a concise assistant.",
  "Résultat précédent (Maj+Entrée)": "Previous match (Shift+Enter)",
  "Précédent": "Previous",
  "Résultat suivant (Entrée)": "Next match (Enter)",
  "Suivant": "Next",
  "Fermer (Échap)": "Close (Esc)",
  "Fermer": "Close",
  "Par l'IA": "By AI",
  "Fermer le sommaire": "Close the table of contents",
  "Afficher dans le sommaire les titres que le modèle écrit dans ses réponses": "Show the headings the model writes in its answers",
  "# Titres auto": "# Auto headings",
  "Après chaque réponse, le modèle choisi ajoute 2 à 5 points clés sous la question (un appel au modèle par réponse)":
    "After each answer, the selected model adds 2 to 5 key points under the question (one model call per answer)",
  "✦ Points clés auto": "✦ Auto key points",
  "Retirer la citation": "Remove the quote",
  "Joindre des images ou des fichiers texte": "Attach images or text files",
  "Joindre": "Attach",
  "Demander au modèle de créer un sommaire de la conversation": "Ask the model to outline the conversation",
  "Sommaire IA": "AI outline",
  "Créer un sommaire avec le modèle": "Create an outline with the model",
  "Guidé par les questions": "Guided by questions",
  "Un titre par question, avec les points clés de chaque réponse": "One title per question, with the key points of each answer",
  "Par thèmes, comme un livre": "By themes, like a book",
  "Chapitres et sections regroupés par sujet": "Chapters and sections grouped by topic",
  "Le modèle sélectionné lit toute la conversation :": "The selected model reads the whole conversation:",
  "Entrée pour envoyer, Maj+Entrée pour aller à la ligne": "Enter to send, Shift+Enter for a new line",
  "Dicter (cliquer pour démarrer / arrêter)": "Dictate (click to start / stop)",
  "Dicter": "Dictate",
  "Envoyer": "Send",
  "Arrêter la génération": "Stop generating",
  "Arrêter": "Stop",
  "Ajouter au sommaire": "Add to the table of contents",
  "Poser une question sur ce passage": "Ask a question about this passage",
  "❝ Demander": "❝ Ask",
  "+ Titre": "+ Title",
  "+ Sous-titre": "+ Subtitle",
  "Écrire soi-même le titre affiché dans le sommaire": "Write the title shown in the table of contents yourself",
  "✎ Nommer…": "✎ Name…",
  "Titre dans le sommaire": "Title in the table of contents",
  "Titre": "Title",
  "Sous-titre": "Subtitle",
  "Annuler": "Cancel",
  "Dépose tes images ou fichiers texte ici": "Drop your images or text files here",
  "Bonjour ! On s'y met ?": "Hi! Where should we start?",
  "Nouveau prompt": "New prompt",
  "Titre (ex. : Corriger un texte)": "Title (e.g.: Proofread a text)",
  "Texte du prompt": "Prompt text",
  "Reprendre le message en cours": "Use the current message",
  "Enregistrer": "Save",
  "Prix du modèle": "Model price",
  "Pour": "For",
  ", en dollars par million de tokens. Utilisé seulement pour estimer le coût affiché.":
    ", in dollars per million tokens. Only used to estimate the displayed cost.",
  "Entrée ($ / 1M tokens)": "Input ($ / 1M tokens)",
  "Sortie ($ / 1M tokens)": "Output ($ / 1M tokens)",
  "Effacer": "Clear",
  "Changer de langue": "Change language",

  // --- Interface (app.js) ---
  "Le stockage du navigateur est plein : supprime d'anciennes conversations (les images prennent beaucoup de place).":
    "Browser storage is full: delete old conversations (images take a lot of space).",
  "Échec de l'enregistrement des conversations : {msg}": "Could not save conversations: {msg}",
  " — clé manquante": " — key missing",
  "{label} n'est pas configuré : ajoute {envKey} dans le fichier .env puis redémarre le serveur.":
    "{label} is not configured: add {envKey} to the .env file, then restart the server.",
  "gratuit (local)": "free (local)",
  "Aucun résultat": "No results",
  "Épinglées": "Pinned",
  "Récentes": "Recent",
  "Désépingler": "Unpin",
  "Épingler": "Pin",
  "Renommer": "Rename",
  "Supprimer": "Delete",
  "Supprimer « {title} » ?": "Delete “{title}”?",
  "Réflexion": "Thinking",
  "Réflexion…": "Thinking…",
  "Revoir ce passage dans la réponse": "Show this passage in the answer",
  "1er mot {s}": "first word {s}",
  "total {s}": "total {s}",
  "prix": "price",
  "définir le prix": "set price",
  "Prix utilisé pour estimer le coût": "Price used to estimate the cost",
  "Copier": "Copy",
  "Régénérer": "Regenerate",
  "Modifier": "Edit",
  "Copié ✓": "Copied ✓",
  "Échec de la copie": "Copy failed",
  "Les {n} message(s) suivant(s) seront remplacés.": "The next {n} message(s) will be replaced.",
  "Enregistrer et renvoyer": "Save and resend",
  "Cette conversation : {n} tokens": "This conversation: {n} tokens",
  " (+ {n} réponse(s) sans prix connu)": " (+ {n} answer(s) with unknown price)",
  "(message vide)": "(empty message)",
  "question": "question",
  "questions": "questions",
  "repère": "landmark",
  "repères": "landmarks",
  "point clé": "key point",
  "points clés": "key points",
  "{n} résultat(s) dans cette partie": "{n} match(es) in this part",
  "Recréer les points clés de la réponse (IA)": "Regenerate the answer's key points (AI)",
  "Ajouter les points clés de la réponse (IA)": "Add the answer's key points (AI)",
  "(titre écrit par le modèle)": "(heading written by the model)",
  "point clé proposé par l'IA · ": "key point suggested by the AI · ",
  "double-clic pour renommer": "double-click to rename",
  "Retirer du sommaire": "Remove from the table of contents",
  "Par thèmes": "By themes",
  "Par questions": "By questions",
  "Le modèle sélectionné lit toute la conversation et rédige un sommaire.":
    "The selected model reads the whole conversation and writes an outline.",
  "Création du sommaire…": "Creating the outline…",
  "La conversation a changé depuis ce sommaire.": "The conversation has changed since this outline.",
  "Création…": "Creating…",
  "Attends la fin de la réponse en cours avant de créer le sommaire.": "Wait for the current answer to finish before creating the outline.",
  "Pose d'abord au moins une question : le sommaire résume la conversation.":
    "Ask at least one question first: the outline summarizes the conversation.",
  "Choisis un modèle pour créer le sommaire.": "Choose a model to create the outline.",
  "Erreur HTTP {status}": "HTTP error {status}",
  "Sommaire IA : {msg}": "AI outline: {msg}",
  "aucun modèle choisi": "no model selected",
  "Point clé (IA) : {text}": "Key point (AI): {text}",
  "Titre du sommaire": "Table of contents title",
  "Sous-titre du sommaire": "Table of contents subtitle",
  "Impossible de retrouver ce passage dans la réponse : sélectionne un passage plus court.":
    "Could not find this passage in the answer: select a shorter passage.",
  "Titre affiché dans le sommaire :": "Title shown in the table of contents:",
  "Points clés de la question {n} : {msg}": "Key points for question {n}: {msg}",
  "choisis un modèle.": "choose a model.",
  "Pose ta question sur ce passage…": "Ask about this passage…",
  "Pose ta question…": "Ask anything…",
  "Le passage cité n'est plus dans la conversation.": "The quoted passage is no longer in the conversation.",
  "À propos de ce passage de ta réponse :": "About this passage from your answer:",
  "Choisis ou saisis un nom de modèle.": "Choose or type a model name.",
  "Nouvelle conversation": "New conversation",
  "en attente de la réponse": "waiting for the answer",
  "génération": "generating",
  "Génération arrêtée.": "Generation stopped.",
  "« {name} » est trop long ({n} caractères, maximum {max}).": "“{name}” is too long ({n} characters, maximum {max}).",
  "« {name} » n'est pas pris en charge : seulement les images et les fichiers texte (code, Markdown, CSV, JSON…).":
    "“{name}” is not supported: only images and text files (code, Markdown, CSV, JSON…).",
  "Impossible de lire « {name} » : {msg}": "Could not read “{name}”: {msg}",
  "Retirer": "Remove",
  "Dictée non disponible dans ce navigateur (utilise Chrome ou Edge)": "Dictation is not available in this browser (use Chrome or Edge)",
  "accès au micro refusé": "microphone access denied",
  "aucune parole détectée": "no speech detected",
  "service de reconnaissance injoignable": "speech service unreachable",
  "Dictée : {msg}.": "Dictation: {msg}.",
  "Aucun prompt enregistré pour l'instant.": "No saved prompts yet.",
  "Modifier le prompt": "Edit prompt",
  "Supprimer le prompt « {title} » ?": "Delete the prompt “{title}”?",
  "Rien à exporter : la conversation est vide.": "Nothing to export: the conversation is empty.",
  "_Exporté le {date}_": "_Exported on {date}_",
  "> **Prompt système :** ": "> **System prompt:** ",
  "## Sommaire": "## Contents",
  "## Sommaire IA ({mode}, {model})": "## AI outline ({mode}, {model})",
  "_Pièces jointes : {list}_": "_Attachments: {list}_",
  "> Erreur : {msg}": "> Error: {msg}",
  "Impossible de contacter le serveur : {msg}": "Could not reach the server: {msg}",

  // Prompts proposés à la première utilisation
  "Résumer": "Summarize",
  "Résume le texte suivant en 5 points clés, en français :\n\n": "Summarize the following text in 5 key points:\n\n",
  "Corriger un texte": "Proofread a text",
  "Corrige l'orthographe, la grammaire et la ponctuation du texte suivant, sans changer le style. Liste ensuite les corrections importantes :\n\n":
    "Fix the spelling, grammar and punctuation of the following text without changing its style. Then list the important corrections:\n\n",
  "Expliquer du code": "Explain code",
  "Explique ce que fait ce code, étape par étape, puis signale les bugs ou les risques éventuels :\n\n":
    "Explain what this code does, step by step, then point out any bugs or risks:\n\n",
};
