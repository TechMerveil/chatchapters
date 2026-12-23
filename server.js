// Serveur du chatbot multi-LLM.
// Sert l'interface (dossier public/) et relaie les requêtes vers les API des fournisseurs,
// pour que les clés API restent côté serveur et ne soient jamais envoyées au navigateur.
import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AsyncLocalStorage } from "node:async_hooks";

// Chemins relatifs au dossier du projet, quel que soit le dossier de lancement.
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(ROOT, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const PORT = Number(process.env.PORT) || 3210;

// ---------------------------------------------------------------------------
// Fournisseurs
// ---------------------------------------------------------------------------
// "anthropic" passe par le SDK officiel Anthropic ; les autres exposent une API
// compatible OpenAI (chat.completions) et passent par le SDK openai avec leur baseURL.
const PROVIDERS = {
  anthropic: {
    label: "Claude (Anthropic)",
    kind: "anthropic",
    envKey: "ANTHROPIC_API_KEY",
    defaultModel: "claude-opus-5-5",
    suggestedModels: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"],
  },
  openai: {
    label: "OpenAI",
    kind: "openai",
    envKey: "OPENAI_API_KEY",
    baseURL: process.env.OPENAI_BASE_URL || undefined,
    defaultModel: process.env.OPENAI_DEFAULT_MODEL || "",
    suggestedModels: [],
  },
  mistral: {
    label: "Mistral",
    kind: "openai",
    envKey: "MISTRAL_API_KEY",
    baseURL: "https://api.mistral.ai/v1",
    defaultModel: process.env.MISTRAL_DEFAULT_MODEL || "mistral-large-latest",
    suggestedModels: ["mistral-large-latest", "mistral-small-latest"],
  },
  openrouter: {
    label: "OpenRouter",
    kind: "openai",
    envKey: "OPENROUTER_API_KEY",
    baseURL: "https://openrouter.ai/api/v1",
    defaultModel: process.env.OPENROUTER_DEFAULT_MODEL || "",
    suggestedModels: [],
  },
  groq: {
    label: "Groq",
    kind: "openai",
    envKey: "GROQ_API_KEY",
    baseURL: "https://api.groq.com/openai/v1",
    defaultModel: process.env.GROQ_DEFAULT_MODEL || "",
    suggestedModels: [],
  },
  ollama: {
    label: "Ollama (local)",
    kind: "openai",
    envKey: null, // pas de clé : serveur local
    baseURL: process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1",
    defaultModel: process.env.OLLAMA_DEFAULT_MODEL || "",
    suggestedModels: [],
  },
};

const clients = new Map();
function getClient(id) {
  if (clients.has(id)) return clients.get(id);
  const p = PROVIDERS[id];
  let client;
  if (p.kind === "anthropic") {
    // Sans argument, le SDK lit ANTHROPIC_API_KEY (ou un profil `ant auth login`).
    client = new Anthropic();
  } else {
    client = new OpenAI({
      apiKey: p.envKey ? process.env[p.envKey] : "ollama",
      baseURL: p.baseURL,
      defaultHeaders: id === "openrouter" ? { "X-Title": "ChatChapters" } : undefined,
    });
  }
  clients.set(id, client);
  return client;
}

function isConfigured(id) {
  const p = PROVIDERS[id];
  if (!p.envKey) return true;
  return Boolean(process.env[p.envKey]);
}

// ---------------------------------------------------------------------------
// Capacités des modèles Claude
// ---------------------------------------------------------------------------
// Pensée adaptative + paramètre effort : Claude 4.6 et ultérieurs (Opus 4.5 : effort seulement).
const ADAPTIVE_RE = /^claude-(fable|mythos|opus|sonnet|haiku)-5|^claude-(opus|sonnet)-4-[6-9]/;
const EFFORT_RE = /^claude-(fable|mythos|opus|sonnet|haiku)-5|^claude-opus-4-[5-9]|^claude-sonnet-4-6/;
// Repli côté serveur en cas de refus (stop_reason "refusal").
const FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);

// Prix publics Claude en dollars par million de tokens (entrée, sortie, lecture du cache).
// Sert uniquement à afficher un coût estimé dans l'interface.
const CLAUDE_PRICING = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-fable-5-1": { input: 10, output: 50 },
  "claude-fable-5": { input: 10, output: 50 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-opus-4-7": { input: 5, output: 25 },
  "claude-opus-4-6": { input: 5, output: 25 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};

// ---------------------------------------------------------------------------
// Pièces jointes
// ---------------------------------------------------------------------------
// Le navigateur envoie, pour chaque message utilisateur, une liste de pièces jointes :
//   { kind: "image", name, mediaType, data }   (data = base64 sans préfixe)
//   { kind: "text",  name, text }
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

function cleanAttachments(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (a) =>
      (a?.kind === "image" && IMAGE_TYPES.has(a.mediaType) && typeof a.data === "string" && a.data) ||
      (a?.kind === "text" && typeof a.text === "string"),
  );
}

// Les fichiers texte sont insérés dans le message, chacun dans un bloc délimité.
function fileBlock(a) {
  return `Fichier joint « ${a.name || "sans nom"} » :\n<file name="${String(a.name || "").replace(/"/g, "'")}">\n${a.text}\n</file>`;
}

function toAnthropicMessage(m) {
  if (!m.attachments.length) return { role: m.role, content: m.content };
  const blocks = [];
  for (const a of m.attachments) {
    if (a.kind === "image") blocks.push({ type: "image", source: { type: "base64", media_type: a.mediaType, data: a.data } });
    else blocks.push({ type: "text", text: fileBlock(a) });
  }
  if (m.content.trim()) blocks.push({ type: "text", text: m.content });
  return { role: m.role, content: blocks };
}

function toOpenAIMessage(m) {
  if (!m.attachments.length) return { role: m.role, content: m.content };
  const texts = m.attachments.filter((a) => a.kind === "text").map(fileBlock);
  const text = [...texts, m.content].filter((t) => t.trim()).join("\n\n");
  const images = m.attachments.filter((a) => a.kind === "image");
  // Sans image, un simple texte : compatible avec tous les fournisseurs.
  if (!images.length) return { role: m.role, content: text };
  return {
    role: m.role,
    content: [
      ...images.map((a) => ({ type: "image_url", image_url: { url: `data:${a.mediaType};base64,${a.data}` } })),
      ...(text ? [{ type: "text", text }] : []),
    ],
  };
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(ROOT, "public")));

// Langue de l'interface (en-tête X-UI-Lang envoyé par la page) : les messages d'erreur la suivent.
const uiLang = new AsyncLocalStorage();
app.use((req, _res, next) => uiLang.run(req.get("X-UI-Lang") === "fr" ? "fr" : "en", next));
const tr = (fr, en) => (uiLang.getStore() === "fr" ? fr : en);

app.get("/api/providers", (_req, res) => {
  res.json(
    Object.entries(PROVIDERS).map(([id, p]) => ({
      id,
      label: p.label,
      configured: isConfigured(id),
      envKey: p.envKey,
      defaultModel: p.defaultModel,
      suggestedModels: p.suggestedModels,
      supportsEffort: p.kind === "anthropic",
    })),
  );
});

// Liste des modèles disponibles, lue en direct chez le fournisseur (mise en cache 10 min),
// avec leurs prix quand on les connaît ($ par million de tokens).
//   { models: [...], pricing: { "<modèle>": { input, output, cacheRead? } }, free: bool }
const modelCache = new Map();
app.get("/api/models", async (req, res) => {
  const id = String(req.query.provider || "");
  const p = PROVIDERS[id];
  if (!p) return res.status(400).json({ error: tr("Fournisseur inconnu", "Unknown provider") });
  const cached = modelCache.get(id);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return res.json(cached.data);

  const pricing = id === "anthropic" ? { ...CLAUDE_PRICING } : {};
  const free = id === "ollama"; // modèles locaux : aucun coût d'API
  try {
    const ids = [];
    for await (const m of getClient(id).models.list()) {
      ids.push(m.id);
      // OpenRouter donne le prix par token dans la liste des modèles.
      const pr = m.pricing;
      if (pr && pr.prompt != null && pr.completion != null) {
        pricing[m.id] = { input: Number(pr.prompt) * 1e6, output: Number(pr.completion) * 1e6 };
      }
    }
    ids.sort();
    const data = { models: ids, pricing, free };
    modelCache.set(id, { at: Date.now(), data });
    res.json(data);
  } catch (err) {
    // Pas bloquant : l'interface retombe sur les modèles suggérés.
    res.json({ models: p.suggestedModels, pricing, free });
  }
});

app.post("/api/chat", async (req, res) => {
  const { provider, model, system, messages, effort } = req.body || {};
  const p = PROVIDERS[provider];
  if (!p) return res.status(400).json({ error: tr("Fournisseur inconnu", "Unknown provider") });
  if (!model) return res.status(400).json({ error: tr("Aucun modèle choisi", "No model selected") });
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: tr("Aucun message", "No messages") });
  }

  // Réponse en flux NDJSON : une ligne JSON par événement.
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("X-Accel-Buffering", "no");
  const send = (obj) => res.write(JSON.stringify(obj) + "\n");

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) controller.abort();
  });

  // Historique en texte seul : compatible avec tous les fournisseurs,
  // et permet de changer de modèle ou de prompt système en cours de conversation.
  // Les pièces jointes (images, fichiers texte) ne sont acceptées que sur les messages utilisateur.
  const history = messages
    .filter((m) => m && (m.role === "user" || m.role === "assistant"))
    .map((m) => ({
      role: m.role,
      content: typeof m.content === "string" ? m.content : "",
      attachments: m.role === "user" ? cleanAttachments(m.attachments) : [],
    }))
    .filter((m) => m.content.trim() || m.attachments.length);

  try {
    if (p.kind === "anthropic") {
      await streamAnthropic({ model, system, history, effort, send, signal: controller.signal });
    } else {
      await streamOpenAICompatible({ provider, model, system, history, send, signal: controller.signal });
    }
  } catch (err) {
    if (!controller.signal.aborted) send({ type: "error", message: describeError(err, p) });
  } finally {
    res.end();
  }
});

// ---------------------------------------------------------------------------
// Sommaire généré par le modèle
// ---------------------------------------------------------------------------
// Le modèle lit toute la conversation (messages numérotés) et renvoie un plan en JSON.
// Chaque entrée pointe vers le message où le sujet est traité (ref) et, si possible,
// une courte citation exacte de ce message, pour que l'interface y fasse défiler.
const OUTLINE_MODES = {
  questions: `Mode « guidé par les questions » :
- Une entrée de niveau 1 par question de l'utilisateur, dans l'ordre. Son titre reformule la question en un titre court (3 à 8 mots), sans la recopier ni finir par « ? ». ref = numéro du message de la question.
- Sous chaque entrée de niveau 1, de 1 à 4 entrées de niveau 2 pour les points clés de la réponse de l'assistant. ref = numéro du message de la réponse.
- Si une question est sans intérêt (salutation, remerciement), ne crée pas d'entrée pour elle.`,
  themes: `Mode « par thèmes », comme la table des matières d'un livre :
- Regroupe le contenu de toute la conversation par thèmes, sans suivre forcément l'ordre des questions.
- Les entrées de niveau 1 sont des chapitres (de 2 à 8 selon la longueur de la conversation), avec des titres courts et parlants.
- Sous chaque chapitre, de 1 à 5 entrées de niveau 2 pour les sections.
- ref = numéro du message (de préférence une réponse de l'assistant) où le sujet est le mieux traité.
- Ordonne les chapitres de façon logique, du général au particulier.`,
};

function outlinePrompt(mode) {
  return `Tu crées le sommaire d'une conversation entre un utilisateur et un assistant IA.
Les messages sont numérotés [#n].

${OUTLINE_MODES[mode]}

Règles :
- Écris les titres dans la langue de la conversation.
- Chaque titre résume le contenu précis : jamais de titres génériques comme « Réponse », « Question », « Introduction » ou « Points clés ».
- Les titres sont des groupes nominaux, sans point d'interrogation.

Exemple (conversation sur la cuisine) :
mauvais : {"level":1,"title":"Comment faire une pâte à crêpes ?"}, {"level":2,"title":"Réponse"}
bon : {"level":1,"title":"Recette de la pâte à crêpes"}, {"level":2,"title":"Proportions farine, œufs et lait"}, {"level":2,"title":"Temps de repos de la pâte"}

- "quote" : une citation EXACTE de 4 à 12 mots copiée telle quelle du message ref, à l'endroit où le sujet commence ; mets "" si tu n'es pas sûr.
- Réponds uniquement avec un objet JSON, sans texte autour, de la forme :
{"items":[{"level":1,"title":"…","ref":0,"quote":"…"},{"level":2,"title":"…","ref":1,"quote":"…"}]}`;
}

function transcriptOf(messages) {
  const MAX = 6000; // caractères par message, pour les très longues réponses
  return messages
    .map((m, i) => {
      const who = m.role === "user" ? "Utilisateur" : "Assistant";
      let text = typeof m.content === "string" ? m.content : "";
      if (text.length > MAX) text = text.slice(0, MAX) + " […]";
      const files = (m.attachments || []).map((a) => `[pièce jointe : ${a.name || a.kind}]`).join(" ");
      return `[#${i}] ${who} :\n${[files, text].filter(Boolean).join("\n")}`;
    })
    .join("\n\n");
}

// Extrait le premier objet JSON de la réponse (certains modèles ajoutent du texte ou des ```).
function parseOutline(text, count) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error(tr("Le modèle n'a pas renvoyé de sommaire lisible. Réessaie ou choisis un autre modèle.", "The model did not return a readable outline. Try again or choose another model."));
  let data;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch (err) {
    // Petits modèles : texte autour du JSON, ou virgule en trop avant } ou ].
    data = extractJson(text.replace(/,(\s*[}\]])/g, "$1")) || extractJson(text);
    if (!data) {
      console.warn(`Outline: malformed JSON (${err.message}). Model output, first and last 300 chars:\n${text.slice(0, 300)}\n…\n${text.slice(-300)}`);
      throw new Error(tr("Le sommaire renvoyé par le modèle est mal formé. Réessaie ou choisis un autre modèle.", "The outline returned by the model is malformed. Try again or choose another model."));
    }
  }
  const items = (Array.isArray(data) ? data : data.items || [])
    .map((it) => ({
      level: Number(it.level) === 2 ? 2 : 1,
      title: String(it.title || "").trim().slice(0, 140),
      ref: Number.isInteger(Number(it.ref)) && Number(it.ref) >= 0 && Number(it.ref) < count ? Number(it.ref) : null,
      quote: typeof it.quote === "string" ? it.quote.trim().slice(0, 200) : "",
    }))
    .filter((it) => it.title);
  if (!items.length) throw new Error(tr("Le modèle a renvoyé un sommaire vide.", "The model returned an empty outline."));
  return items;
}

app.post("/api/outline", async (req, res) => {
  const { provider, model, messages, mode } = req.body || {};
  const p = PROVIDERS[provider];
  if (!p) return res.status(400).json({ error: tr("Fournisseur inconnu", "Unknown provider") });
  if (!model) return res.status(400).json({ error: tr("Aucun modèle choisi", "No model selected") });
  if (!OUTLINE_MODES[mode]) return res.status(400).json({ error: tr("Type de sommaire inconnu", "Unknown outline type") });
  if (!Array.isArray(messages) || !messages.some((m) => m?.role === "user")) {
    return res.status(400).json({ error: tr("La conversation est vide.", "The conversation is empty.") });
  }

  const controller = new AbortController();
  res.on("close", () => { if (!res.writableFinished) controller.abort(); });

  const system = outlinePrompt(mode);
  const transcript = transcriptOf(messages);
  const user = `Voici la conversation :\n\n${transcript}\n\nCrée maintenant le sommaire en JSON.${langHint(transcript)}`;
  try {
    const { text, usage } = await askModel({ p, provider, model, system, user, signal: controller.signal });
    res.json({ items: parseOutline(text, messages.length), usage, model });
  } catch (err) {
    sendJsonError(res, err, p, controller);
  }
});

// Appel simple (non diffusé) utilisé par le sommaire IA et les points clés.
async function askModel({ p, provider, model, system, user, signal }) {
  if (p.kind === "anthropic") {
    const params = { model, max_tokens: 16000, system, messages: [{ role: "user", content: user }] };
    if (ADAPTIVE_RE.test(model)) params.thinking = { type: "adaptive" };
    if (EFFORT_RE.test(model)) params.output_config = { effort: "low" }; // tâche simple : réponse rapide
    const final = await getClient("anthropic").messages.stream(params, { signal }).finalMessage();
    if (final.stop_reason === "refusal") throw new Error(tr("Le modèle a refusé cette demande.", "The model refused this request."));
    return {
      text: final.content.filter((b) => b.type === "text").map((b) => b.text).join(""),
      usage: { input: final.usage.input_tokens, output: final.usage.output_tokens, cached: final.usage.cache_read_input_tokens || 0, cacheWrite: final.usage.cache_creation_input_tokens || 0 },
    };
  }
  const r = await getClient(provider).chat.completions.create(
    { model, messages: [{ role: "system", content: system }, { role: "user", content: user }] },
    { signal },
  );
  return {
    text: r.choices?.[0]?.message?.content || "",
    usage: r.usage ? { input: r.usage.prompt_tokens, output: r.usage.completion_tokens, cached: 0 } : null,
  };
}

function sendJsonError(res, err, p, controller) {
  if (controller.signal.aborted) return;
  const known = err instanceof Anthropic.APIError || err instanceof OpenAI.APIError || /api ?key|auth/i.test(String(err?.message));
  res.status(known ? 502 : 500).json({ error: known ? describeError(err, p) : err.message || String(err) });
}

// Premier objet ou tableau JSON valide trouvé dans le texte (ignore le texte et les ``` autour).
function extractJson(text) {
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{" && text[i] !== "[") continue;
    let depth = 0, inStr = false;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (inStr) { if (ch === "\\") j++; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === "{" || ch === "[") depth++;
      else if (ch === "}" || ch === "]") {
        if (--depth === 0) {
          try { return JSON.parse(text.slice(i, j + 1)); } catch { break; }
        }
      }
    }
  }
  return null;
}

function addUsage(a, b) {
  if (!b) return a;
  if (!a) return b;
  return { input: a.input + b.input, output: a.output + b.output, cached: (a.cached || 0) + (b.cached || 0), cacheWrite: (a.cacheWrite || 0) + (b.cacheWrite || 0) };
}

// ---------------------------------------------------------------------------
// Points clés d'une réponse : sous-titres ajoutés au sommaire, sous la question
// ---------------------------------------------------------------------------
const KEYPOINTS_PROMPT = `Tu lis une question d'un utilisateur et la réponse d'un assistant IA.
Tu extrais les points clés de la RÉPONSE, pour en faire les sous-titres d'un sommaire.

Règles :
- De 2 à 5 points clés selon la longueur de la réponse (2 pour une réponse courte), dans l'ordre du texte.
- "title" : un groupe nominal court (2 à 7 mots) qui résume précisément le point.
  Écris-le dans la MÊME LANGUE que la réponse : réponse en français → titre en français, jamais en anglais.
  Jamais de titre générique (« Introduction », « Conclusion », « Points clés », « Réponse »).
- "quote" : une citation EXACTE de 4 à 12 mots, copiée telle quelle de la réponse, là où ce point commence.
- Réponds uniquement avec un objet JSON, sans texte autour :
{"items":[{"title":"…","quote":"…"}]}

Exemple (réponse sur la pâte à crêpes) :
{"items":[{"title":"Proportions farine, œufs et lait","quote":"Pour 250 g de farine, comptez"},{"title":"Temps de repos de la pâte","quote":"Laissez reposer la pâte au moins une heure"}]}`;

// Les petits modèles écrivent parfois les titres dans la langue des consignes (le français) : la langue du texte est rappelée en fin de demande.
function langHint(text) {
  const count = (re) => (text.match(re) || []).length;
  const fr = count(/\b(le|la|les|des|une|est|pour|que|dans|avec|qui|pas)\b/gi);
  const en = count(/\b(the|and|is|of|to|in|that|with|for|are|this)\b/gi);
  if (fr > en) return "\nIMPORTANT : le texte est en français, donc chaque \"title\" est écrit en français.";
  if (en > fr) return "\nIMPORTANT: the text is in English, so every \"title\" is written in English.";
  return "";
}

app.post("/api/keypoints", async (req, res) => {
  const { provider, model, question, answer } = req.body || {};
  const p = PROVIDERS[provider];
  if (!p) return res.status(400).json({ error: tr("Fournisseur inconnu", "Unknown provider") });
  if (!model) return res.status(400).json({ error: tr("Aucun modèle choisi", "No model selected") });
  if (typeof answer !== "string" || !answer.trim()) return res.status(400).json({ error: tr("Réponse vide.", "Empty answer.") });

  const controller = new AbortController();
  res.on("close", () => { if (!res.writableFinished) controller.abort(); });
  const MAX = 12000;
  const user = `Question de l'utilisateur :\n${String(question || "").slice(0, 2000)}\n\nRéponse de l'assistant :\n${answer.length > MAX ? answer.slice(0, MAX) + " […]" : answer}\n\nDonne maintenant les points clés en JSON.${langHint(answer)}`;
  try {
    // Les petits modèles renvoient parfois un JSON mal formé : une seconde tentative suffit en général.
    let items = [], usage = null;
    for (let attempt = 0; attempt < 2 && !items.length; attempt++) {
      const r = await askModel({ p, provider, model, system: KEYPOINTS_PROMPT, user, signal: controller.signal });
      usage = addUsage(usage, r.usage);
      const data = extractJson(r.text);
      const list = Array.isArray(data) ? data : data?.items || data?.points || data?.keypoints || data?.key_points || [];
      items = (Array.isArray(list) ? list : [])
        .map((it) => ({
          title: String(it?.title ?? it?.titre ?? "").trim().slice(0, 100),
          quote: String(it?.quote ?? it?.citation ?? "").trim().slice(0, 200),
        }))
        .filter((it) => it.title)
        .slice(0, 6);
    }
    if (!items.length) throw new Error(tr("Le modèle n'a pas renvoyé de points clés lisibles. Réessaie ou choisis un autre modèle.", "The model did not return readable key points. Try again or choose another model."));
    res.json({ items, usage, model });
  } catch (err) {
    sendJsonError(res, err, p, controller);
  }
});

async function streamAnthropic({ model, system, history, effort, send, signal }) {
  const client = getClient("anthropic");
  const params = {
    model,
    max_tokens: 64000,
    messages: history.map(toAnthropicMessage),
    cache_control: { type: "ephemeral" }, // mise en cache automatique de l'historique
  };
  if (system && system.trim()) params.system = system;
  if (ADAPTIVE_RE.test(model)) params.thinking = { type: "adaptive", display: "summarized" };
  if (EFFORT_RE.test(model) && ["low", "medium", "high", "xhigh", "max"].includes(effort)) {
    params.output_config = { effort };
  }

  let stream;
  if (FALLBACK_MODELS.has(model)) {
    // En cas de refus par les classifieurs de sécurité, l'API relance la requête
    // sur un modèle de repli adapté, dans le même appel.
    stream = client.beta.messages.stream(
      { ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" },
      { signal },
    );
  } else {
    stream = client.messages.stream(params, { signal });
  }

  stream.on("streamEvent", (event) => {
    if (event.type === "content_block_delta") {
      if (event.delta.type === "text_delta") send({ type: "text", text: event.delta.text });
      else if (event.delta.type === "thinking_delta") send({ type: "thinking", text: event.delta.thinking });
    }
  });

  const final = await stream.finalMessage();
  const fallback = final.content.find((b) => b.type === "fallback");
  if (fallback) send({ type: "notice", message: tr(`${fallback.from.model} a décliné ; ${fallback.to.model} a pris le relais.`, `${fallback.from.model} declined; ${fallback.to.model} took over.`) });
  if (final.stop_reason === "refusal") {
    const why = final.stop_details?.explanation || tr("Le modèle a refusé de répondre à cette demande.", "The model declined to answer this request.");
    send({ type: "notice", message: tr(`Refus : ${why}`, `Refusal: ${why}`) });
  } else if (final.stop_reason === "max_tokens") {
    send({ type: "notice", message: tr("Réponse tronquée : limite de longueur atteinte.", "Answer truncated: length limit reached.") });
  }
  send({
    type: "done",
    model: final.model,
    usage: {
      input: final.usage.input_tokens,
      output: final.usage.output_tokens,
      cached: final.usage.cache_read_input_tokens || 0,
      cacheWrite: final.usage.cache_creation_input_tokens || 0,
    },
  });
}

async function streamOpenAICompatible({ provider, model, system, history, send, signal }) {
  const client = getClient(provider);
  const converted = history.map(toOpenAIMessage);
  const msgs = system && system.trim() ? [{ role: "system", content: system }, ...converted] : converted;
  const stream = await client.chat.completions.create(
    { model, messages: msgs, stream: true, stream_options: { include_usage: true } },
    { signal },
  );
  let usage;
  let finish;
  for await (const chunk of stream) {
    const choice = chunk.choices?.[0];
    const delta = choice?.delta;
    // Certains modèles (DeepSeek R1, Qwen…) renvoient leur raisonnement à part.
    const reasoning = delta?.reasoning_content || delta?.reasoning;
    if (reasoning) send({ type: "thinking", text: reasoning });
    if (delta?.content) send({ type: "text", text: delta.content });
    if (choice?.finish_reason) finish = choice.finish_reason;
    if (chunk.usage) usage = chunk.usage;
  }
  if (finish === "length") send({ type: "notice", message: tr("Réponse tronquée : limite de longueur atteinte.", "Answer truncated: length limit reached.") });
  send({
    type: "done",
    model,
    usage: usage ? { input: usage.prompt_tokens, output: usage.completion_tokens, cached: 0 } : null,
  });
}

function describeError(err, p) {
  if (err instanceof Anthropic.AuthenticationError || err instanceof OpenAI.AuthenticationError) {
    return p.envKey
      ? tr(`Clé API invalide ou manquante pour ${p.label}. Renseigne ${p.envKey} dans le fichier .env puis redémarre le serveur.`, `Invalid or missing API key for ${p.label}. Set ${p.envKey} in the .env file, then restart the server.`)
      : tr(`Authentification refusée par ${p.label}.`, `Authentication refused by ${p.label}.`);
  }
  if (err instanceof Anthropic.RateLimitError || err instanceof OpenAI.RateLimitError) {
    return tr(`Limite de requêtes atteinte chez ${p.label}. Réessaie dans un instant.`, `Rate limit reached at ${p.label}. Try again in a moment.`);
  }
  if (err instanceof Anthropic.NotFoundError || err instanceof OpenAI.NotFoundError) {
    return tr(`Modèle introuvable chez ${p.label} : ${err.message}`, `Model not found at ${p.label}: ${err.message}`);
  }
  if (err instanceof Anthropic.APIConnectionError || err instanceof OpenAI.APIConnectionError) {
    return tr(`Impossible de joindre ${p.label}${p.envKey ? "" : " (Ollama est-il lancé ?)"}.`, `Could not reach ${p.label}${p.envKey ? "" : " (is Ollama running?)"}.`);
  }
  if (err instanceof Anthropic.APIError || err instanceof OpenAI.APIError) {
    return tr(`Erreur ${err.status ?? ""} de ${p.label} : ${err.message}`, `${p.label} error ${err.status ?? ""}: ${err.message}`);
  }
  // Sans clé, le SDK Anthropic lève une erreur avant même d'appeler l'API.
  if (p.kind === "anthropic" && /api ?key|auth/i.test(String(err?.message))) {
    return tr("Aucune clé Claude trouvée. Renseigne ANTHROPIC_API_KEY dans le fichier .env puis redémarre le serveur.", "No Claude key found. Set ANTHROPIC_API_KEY in the .env file, then restart the server.");
  }
  return err?.message || String(err);
}

app.listen(PORT, () => {
  console.log(`ChatChapters ready on http://localhost:${PORT}`);
  for (const [id, p] of Object.entries(PROVIDERS)) {
    console.log(`  ${isConfigured(id) ? "✓" : "·"} ${p.label}${isConfigured(id) ? "" : ` (${p.envKey} missing)`}`);
  }
});
