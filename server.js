// Serveur du chatbot multi-LLM.
// Sert l'interface (dossier public/) et relaie les requêtes vers les API des fournisseurs,
// pour que les clés API restent côté serveur et ne soient jamais envoyées au navigateur.
import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
      defaultHeaders: id === "openrouter" ? { "X-Title": "LLM Chatbot" } : undefined,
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

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(ROOT, "public")));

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

// Liste des modèles disponibles, lue en direct chez le fournisseur (mise en cache 10 min).
const modelCache = new Map();
app.get("/api/models", async (req, res) => {
  const id = String(req.query.provider || "");
  const p = PROVIDERS[id];
  if (!p) return res.status(400).json({ error: "Fournisseur inconnu" });
  const cached = modelCache.get(id);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return res.json(cached.models);
  try {
    const ids = [];
    for await (const m of getClient(id).models.list()) ids.push(m.id);
    ids.sort();
    modelCache.set(id, { at: Date.now(), models: ids });
    res.json(ids);
  } catch (err) {
    // Pas bloquant : l'interface retombe sur les modèles suggérés.
    res.json(p.suggestedModels);
  }
});

app.post("/api/chat", async (req, res) => {
  const { provider, model, system, messages, effort } = req.body || {};
  const p = PROVIDERS[provider];
  if (!p) return res.status(400).json({ error: "Fournisseur inconnu" });
  if (!model) return res.status(400).json({ error: "Aucun modèle choisi" });
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Aucun message" });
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
  const history = messages
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content }));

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

async function streamAnthropic({ model, system, history, effort, send, signal }) {
  const client = getClient("anthropic");
  const params = {
    model,
    max_tokens: 64000,
    messages: history,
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
  if (fallback) send({ type: "notice", message: `${fallback.from.model} a décliné ; ${fallback.to.model} a pris le relais.` });
  if (final.stop_reason === "refusal") {
    const why = final.stop_details?.explanation || "Le modèle a refusé de répondre à cette demande.";
    send({ type: "notice", message: `Refus : ${why}` });
  } else if (final.stop_reason === "max_tokens") {
    send({ type: "notice", message: "Réponse tronquée : limite de longueur atteinte." });
  }
  send({
    type: "done",
    model: final.model,
    usage: { input: final.usage.input_tokens, output: final.usage.output_tokens, cached: final.usage.cache_read_input_tokens || 0 },
  });
}

async function streamOpenAICompatible({ provider, model, system, history, send, signal }) {
  const client = getClient(provider);
  const msgs = system && system.trim() ? [{ role: "system", content: system }, ...history] : history;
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
  if (finish === "length") send({ type: "notice", message: "Réponse tronquée : limite de longueur atteinte." });
  send({
    type: "done",
    model,
    usage: usage ? { input: usage.prompt_tokens, output: usage.completion_tokens, cached: 0 } : null,
  });
}

function describeError(err, p) {
  if (err instanceof Anthropic.AuthenticationError || err instanceof OpenAI.AuthenticationError) {
    return p.envKey
      ? `Clé API invalide ou manquante pour ${p.label}. Renseigne ${p.envKey} dans le fichier .env puis redémarre le serveur.`
      : `Authentification refusée par ${p.label}.`;
  }
  if (err instanceof Anthropic.RateLimitError || err instanceof OpenAI.RateLimitError) {
    return `Limite de requêtes atteinte chez ${p.label}. Réessaie dans un instant.`;
  }
  if (err instanceof Anthropic.NotFoundError || err instanceof OpenAI.NotFoundError) {
    return `Modèle introuvable chez ${p.label} : ${err.message}`;
  }
  if (err instanceof Anthropic.APIConnectionError || err instanceof OpenAI.APIConnectionError) {
    return `Impossible de joindre ${p.label}${p.envKey ? "" : " (Ollama est-il lancé ?)"}.`;
  }
  if (err instanceof Anthropic.APIError || err instanceof OpenAI.APIError) {
    return `Erreur ${err.status ?? ""} de ${p.label} : ${err.message}`;
  }
  // Sans clé, le SDK Anthropic lève une erreur avant même d'appeler l'API.
  if (p.kind === "anthropic" && /api ?key|auth/i.test(String(err?.message))) {
    return "Aucune clé Claude trouvée. Renseigne ANTHROPIC_API_KEY dans le fichier .env puis redémarre le serveur.";
  }
  return err?.message || String(err);
}

app.listen(PORT, () => {
  console.log(`LLM Chatbot prêt sur http://localhost:${PORT}`);
  for (const [id, p] of Object.entries(PROVIDERS)) {
    console.log(`  ${isConfigured(id) ? "✓" : "·"} ${p.label}${isConfigured(id) ? "" : ` (${p.envKey} manquante)`}`);
  }
});
