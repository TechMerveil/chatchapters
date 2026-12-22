// Mode démo, pour la version en ligne (GitHub Pages) : pas de serveur ni de clé API.
// Ce script est chargé avant app.js par scripts/build-demo.mjs. Il répond à la place du serveur
// (/api/...) avec du contenu préenregistré, et précharge des conversations d'exemple.
// Les données viennent de demo-data.js : window.DEMO = { repoUrl, conversations }.
(() => {
  const DEMO = window.DEMO || { conversations: [] };
  const REPO = DEMO.repoUrl || "https://github.com";
  // Même choix de langue que public/i18n.js.
  const FR = (() => {
    try { const l = localStorage.getItem("llm-chatbot:lang"); if (l) return l === "fr"; } catch { /* ignoré */ }
    return (navigator.language || "").toLowerCase().startsWith("fr");
  })();
  const MODEL = FR ? "démo" : "demo";
  const STORE_KEY = "llm-chatbot:v1";
  const SEEDED_KEY = "llm-chatbot:demo-seeded";

  // ---------------------------------------------------------------------------
  // Conversations d'exemple au premier passage. app.js (store.js) copie ces données de
  // localStorage vers IndexedDB au démarrage, comme pour une ancienne installation.
  // ---------------------------------------------------------------------------
  try {
    // Première visite, ou données de démo mises à jour depuis la dernière visite : on repart des
    // conversations d'exemple. La base IndexedDB est supprimée avant que app.js ne l'ouvre
    // (l'ouverture attend la fin de la suppression).
    const version = DEMO.version || "1";
    if (localStorage.getItem(SEEDED_KEY) !== version) {
      indexedDB.deleteDatabase("llm-chatbot");
      localStorage.removeItem(STORE_KEY + ":sauvegarde");
      localStorage.setItem(STORE_KEY, JSON.stringify({
        conversations: DEMO.conversations,
        currentId: DEMO.conversations[0]?.id || null,
        prefs: { provider: "demo", models: { demo: MODEL }, tocTab: "ai", prices: {} },
      }));
      localStorage.setItem(SEEDED_KEY, version);
    }
  } catch { /* stockage indisponible : l'app démarre vide */ }

  // Réponses déjà calculées pour les conversations d'exemple.
  const savedOutlines = new Map(); // première question + mode → items
  const savedKeypoints = new Map(); // texte de la réponse → items
  for (const conv of DEMO.conversations) {
    const first = conv.messages.find((m) => m.role === "user")?.content || "";
    if (conv.aiToc) savedOutlines.set(`${conv.aiToc.mode}|${first}`, conv.aiToc.items);
    for (const m of conv.messages) {
      const ai = (m.marks || []).filter((x) => x.ai);
      if (ai.length) savedKeypoints.set(m.content, ai.map((x) => ({ title: x.text, quote: x.quote })));
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const json = (data) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
  // Titres Markdown d'une réponse : { text, sub } (sub = titre ### ou plus petit).
  const headings = (text) => [...text.matchAll(/^(#{2,4})\s+(.+)$/gm)].map((m) => ({ text: m[2].replace(/[*_`]/g, "").trim(), sub: m[1].length > 2 }));
  const firstSentence = (text) => (text.replace(/^#+\s.*$/gm, "").replace(/[*_`>]/g, "").trim().match(/^[^.!?\n]{10,200}[.!?]?/) || [""])[0].trim();

  // Sommaire sans IA : chaque question (niveau 1) et les titres ## de sa réponse (niveau 2).
  function genericOutline(messages, mode) {
    const items = [];
    messages.forEach((m, i) => {
      if (m.role === "user" && mode === "questions") items.push({ level: 1, title: clip(m.content.replace(/\s+/g, " "), 80), ref: i, quote: "" });
      if (m.role !== "assistant") return;
      const hs = headings(m.content);
      if (mode === "themes" && !hs.length) {
        const s = firstSentence(m.content);
        if (s) items.push({ level: 1, title: clip(s, 70), ref: i, quote: s });
      }
      for (const h of hs) {
        if (mode === "questions" && h.sub) continue;
        items.push({ level: mode === "themes" && !h.sub ? 1 : 2, title: h.text, ref: i, quote: h.text });
      }
    });
    return items;
  }

  // Points clés sans IA : les titres ## de la réponse, sinon la première phrase de chaque paragraphe.
  function genericKeypoints(answer) {
    const hs = headings(answer);
    const main = hs.filter((h) => !h.sub);
    if (main.length) return main.slice(0, 6).map((h) => ({ title: h.text, quote: h.text }));
    return answer.split(/\n{2,}/).map(firstSentence).filter(Boolean).slice(0, 4)
      .map((s) => ({ title: clip(s.split(/\s+/).slice(0, 7).join(" ").replace(/[,;:.]$/, ""), 60), quote: s }));
  }

  const REPLY = FR ? [
    "**Ceci est la démo en ligne : aucun modèle d'IA ne répond ici.** Les réponses de cette page sont préenregistrées.",
    "",
    "Essaie plutôt ce que l'interface apporte aux longues conversations :",
    "",
    "- **Sommaire** (panneau de droite) : une entrée par question, cliquable.",
    "- **Sommaire IA** : par questions ou par thèmes, comme dans un livre.",
    "- **Surligne un passage** d'une réponse : *Titre*, *Sous-titre*, *Nommer…* ou *❝ Demander*.",
    "- **Ctrl+F** : recherche dans la conversation.",
    "",
    `Pour discuter avec Claude, GPT, Mistral, Groq, OpenRouter ou un modèle local (Ollama), installe le projet : ${REPO}`,
  ].join("\n") : [
    "**This is the online demo: no AI model answers here.** The answers on this page are pre-recorded.",
    "",
    "Try what the interface brings to long conversations instead:",
    "",
    "- **Contents** (right panel): one clickable entry per question.",
    "- **AI outline**: by questions or by themes, like a book.",
    "- **Highlight a passage** in an answer: *Title*, *Subtitle*, *Name…* or *❝ Ask*.",
    "- **Ctrl+F**: search inside the conversation.",
    "",
    `To chat with Claude, GPT, Mistral, Groq, OpenRouter or a local model (Ollama), install the project: ${REPO}`,
  ].join("\n");

  function chatStream() {
    const enc = new TextEncoder();
    const words = REPLY.split(/(?<=\s)/);
    return new Response(new ReadableStream({
      async start(ctrl) {
        const send = (ev) => ctrl.enqueue(enc.encode(JSON.stringify(ev) + "\n"));
        await sleep(400);
        for (const w of words) { send({ type: "text", text: w }); await sleep(18); }
        send({ type: "done", model: MODEL, usage: { input: 0, output: words.length, cached: 0 } });
        ctrl.close();
      },
    }), { headers: { "Content-Type": "application/x-ndjson" } });
  }

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (!url.pathname.endsWith("/api/providers") && !/\/api\/(models|chat|outline|keypoints)$/.test(url.pathname)) {
      return realFetch(input, init);
    }
    const body = init.body ? JSON.parse(init.body) : {};
    if (url.pathname.endsWith("/api/providers")) {
      return json([{ id: "demo", label: FR ? "Démo (sans clé API)" : "Demo (no API key)", configured: true, envKey: "", defaultModel: MODEL, suggestedModels: [MODEL], supportsEffort: false }]);
    }
    if (url.pathname.endsWith("/api/models")) return json({ models: [MODEL], pricing: {}, free: true });
    if (url.pathname.endsWith("/api/chat")) return chatStream();
    if (url.pathname.endsWith("/api/outline")) {
      await sleep(900);
      const msgs = body.messages || [];
      const first = msgs.find((m) => m.role === "user")?.content || "";
      const items = savedOutlines.get(`${body.mode}|${first}`) || genericOutline(msgs, body.mode);
      return json({ items, usage: { input: 0, output: 0, cached: 0 }, model: MODEL });
    }
    await sleep(600); // /api/keypoints
    const answer = String(body.answer || "");
    return json({ items: savedKeypoints.get(answer) || genericKeypoints(answer), usage: { input: 0, output: 0, cached: 0 }, model: MODEL });
  };

  // Bandeau discret : c'est une démo, avec le lien vers le dépôt.
  addEventListener("DOMContentLoaded", () => {
    const a = document.createElement("a");
    a.className = "demo-ribbon";
    a.href = REPO;
    a.target = "_blank";
    a.rel = "noopener";
    a.innerHTML = FR ? "<b>Démo</b> · réponses préenregistrées · <u>voir sur GitHub</u>" : "<b>Demo</b> · pre-recorded answers · <u>view on GitHub</u>";
    document.body.append(a);
  });
})();
