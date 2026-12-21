// Interface du chatbot : conversations (localStorage), choix du modèle, envoi en flux.

const $ = (id) => document.getElementById(id);
const els = {
  sidebar: $("sidebar"), convList: $("convList"), newChat: $("newChat"), toggleSidebar: $("toggleSidebar"),
  provider: $("provider"), model: $("model"), modelList: $("modelList"), effort: $("effort"), effortField: $("effortField"),
  toggleSystem: $("toggleSystem"), systemPanel: $("systemPanel"), system: $("system"),
  banner: $("banner"), messages: $("messages"), composer: $("composer"), input: $("input"),
  send: $("send"), stop: $("stop"),
};

const STORE_KEY = "llm-chatbot:v1";
let state = loadState();
let providers = [];
let abortCtrl = null;

// ---------------------------------------------------------------------------
// État persistant
// ---------------------------------------------------------------------------
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.conversations)) return s;
  } catch {}
  return { conversations: [], currentId: null, prefs: {} };
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function current() { return state.conversations.find((c) => c.id === state.currentId) || null; }

function newConversation() {
  const conv = { id: uid(), title: "Nouvelle conversation", system: state.prefs.system || "", messages: [], updatedAt: Date.now() };
  state.conversations.unshift(conv);
  state.currentId = conv.id;
  save();
  return conv;
}

// ---------------------------------------------------------------------------
// Fournisseurs et modèles
// ---------------------------------------------------------------------------
async function initProviders() {
  providers = await fetch("/api/providers").then((r) => r.json());
  els.provider.innerHTML = providers
    .map((p) => `<option value="${p.id}">${esc(p.label)}${p.configured ? "" : " — clé manquante"}</option>`)
    .join("");
  const firstConfigured = providers.find((p) => p.configured)?.id || providers[0].id;
  els.provider.value = providers.some((p) => p.id === state.prefs.provider) ? state.prefs.provider : firstConfigured;
  if (state.prefs.effort) els.effort.value = state.prefs.effort;
  await onProviderChange(true);
}

async function onProviderChange(keepModel = false) {
  const p = providers.find((x) => x.id === els.provider.value);
  state.prefs.provider = p.id;
  els.effortField.hidden = !p.supportsEffort;
  showBanner(p.configured ? "" : `${p.label} n'est pas configuré : ajoute ${p.envKey} dans le fichier .env puis redémarre le serveur.`);

  const savedModel = state.prefs.models?.[p.id];
  els.model.value = (keepModel && savedModel) || savedModel || p.defaultModel || "";
  fillModelList(p.suggestedModels);
  save();

  if (!p.configured) return;
  const models = await fetch(`/api/models?provider=${p.id}`).then((r) => r.json()).catch(() => []);
  if (els.provider.value !== p.id) return; // l'utilisateur a changé entre-temps
  // Pour Claude, les modèles suggérés passent en premier ; sinon la liste live.
  const list = [...new Set([...p.suggestedModels, ...models])];
  fillModelList(list);
  if (!els.model.value && list.length) {
    els.model.value = list[0];
    rememberModel();
  }
}

function fillModelList(list) {
  els.modelList.innerHTML = list.map((m) => `<option value="${esc(m)}"></option>`).join("");
}

function rememberModel() {
  state.prefs.models = { ...(state.prefs.models || {}), [els.provider.value]: els.model.value.trim() };
  save();
}

function showBanner(text) {
  els.banner.hidden = !text;
  els.banner.textContent = text;
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------
function renderSidebar() {
  els.convList.innerHTML = "";
  for (const c of state.conversations) {
    const row = document.createElement("div");
    row.className = "conv" + (c.id === state.currentId ? " active" : "");
    row.innerHTML = `<span class="title"></span><button class="del" title="Supprimer">✕</button>`;
    row.querySelector(".title").textContent = c.title;
    row.addEventListener("click", () => { if (!abortCtrl) { state.currentId = c.id; save(); renderAll(); } });
    row.querySelector(".del").addEventListener("click", (e) => {
      e.stopPropagation();
      if (abortCtrl && c.id === state.currentId) return;
      if (!confirm(`Supprimer « ${c.title} » ?`)) return;
      state.conversations = state.conversations.filter((x) => x.id !== c.id);
      if (state.currentId === c.id) state.currentId = state.conversations[0]?.id || null;
      save();
      renderAll();
    });
    els.convList.appendChild(row);
  }
}

function renderMessages() {
  const conv = current();
  els.messages.innerHTML = "";
  if (!conv || conv.messages.length === 0) {
    els.messages.appendChild($("emptyTpl").content.cloneNode(true));
    return;
  }
  conv.messages.forEach((m, i) => els.messages.appendChild(messageEl(m, i === conv.messages.length - 1)));
  scrollToBottom(true);
}

function messageEl(m, isLast) {
  const wrap = document.createElement("div");
  wrap.className = `msg ${m.role}`;

  if (m.role === "assistant" && m.thinking) {
    const d = document.createElement("details");
    d.className = "thinking";
    d.innerHTML = `<summary>Réflexion</summary><div class="body"></div>`;
    d.querySelector(".body").textContent = m.thinking;
    wrap.appendChild(d);
  }

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (m.role === "user") bubble.textContent = m.content;
  else bubble.innerHTML = renderMarkdown(m.content);
  if (m.content || m.role === "user") wrap.appendChild(bubble);

  if (m.notice) {
    const n = document.createElement("div");
    n.className = "notice";
    n.textContent = m.notice;
    wrap.appendChild(n);
  }
  if (m.error) {
    const e = document.createElement("div");
    e.className = "error";
    e.textContent = m.error;
    wrap.appendChild(e);
  }

  if (m.role === "assistant") {
    const meta = document.createElement("div");
    meta.className = "meta";
    const parts = [];
    if (m.model) parts.push(esc(m.model));
    if (m.usage) parts.push(`${m.usage.input ?? "?"} → ${m.usage.output ?? "?"} tokens${m.usage.cached ? ` (${m.usage.cached} en cache)` : ""}`);
    meta.innerHTML = `<span>${parts.join(" · ")}</span>`;
    if (m.content) meta.appendChild(button("Copier", (b) => copy(m.content, b)));
    if (isLast) meta.appendChild(button("Régénérer", regenerate));
    wrap.appendChild(meta);
  }
  return wrap;
}

function button(label, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", () => onClick(b));
  return b;
}

async function copy(text, btn) {
  await navigator.clipboard.writeText(text);
  const old = btn.textContent;
  btn.textContent = "Copié ✓";
  setTimeout(() => (btn.textContent = old), 1200);
}

function renderAll() {
  renderSidebar();
  renderMessages();
  els.system.value = current()?.system ?? state.prefs.system ?? "";
}

function scrollToBottom(force = false) {
  const el = els.messages;
  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  if (force || nearBottom) el.scrollTop = el.scrollHeight;
}

// ---------------------------------------------------------------------------
// Envoi
// ---------------------------------------------------------------------------
async function sendMessage(text) {
  const model = els.model.value.trim();
  if (!model) { showBanner("Choisis ou saisis un nom de modèle."); els.model.focus(); return; }
  rememberModel();

  const conv = current() || newConversation();
  if (text) {
    conv.messages.push({ role: "user", content: text });
    if (conv.title === "Nouvelle conversation") conv.title = text.slice(0, 60);
  }
  conv.system = els.system.value;
  conv.updatedAt = Date.now();
  // Les messages en erreur ne sont pas renvoyés au modèle.
  const history = conv.messages.filter((m) => !m.error || m.content).map(({ role, content }) => ({ role, content }));

  const reply = { role: "assistant", content: "", thinking: "", model, provider: els.provider.value };
  conv.messages.push(reply);
  save();
  renderAll();

  // Élément du message en cours de génération
  const node = els.messages.lastElementChild;
  node.innerHTML = "";
  const thinkingEl = document.createElement("details");
  thinkingEl.className = "thinking";
  thinkingEl.innerHTML = `<summary>Réflexion…</summary><div class="body"></div>`;
  thinkingEl.hidden = true;
  const bubble = document.createElement("div");
  bubble.className = "bubble cursor";
  node.append(thinkingEl, bubble);

  setBusy(true);
  abortCtrl = new AbortController();
  let raf = 0;
  const paint = () => {
    raf = 0;
    if (reply.thinking) { thinkingEl.hidden = false; thinkingEl.querySelector(".body").textContent = reply.thinking; }
    bubble.innerHTML = renderMarkdown(reply.content);
    scrollToBottom();
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: els.provider.value, model, system: conv.system, effort: els.effort.value, messages: history }),
      signal: abortCtrl.signal,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Erreur HTTP ${res.status}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.type === "text") reply.content += ev.text;
        else if (ev.type === "thinking") reply.thinking += ev.text;
        else if (ev.type === "notice") reply.notice = (reply.notice ? reply.notice + " " : "") + ev.message;
        else if (ev.type === "error") reply.error = ev.message;
        else if (ev.type === "done") { reply.usage = ev.usage; if (ev.model) reply.model = ev.model; }
        schedule();
      }
    }
  } catch (err) {
    if (err.name === "AbortError") reply.notice = "Génération arrêtée.";
    else reply.error = err.message || String(err);
  } finally {
    cancelAnimationFrame(raf);
    abortCtrl = null;
    setBusy(false);
    if (!reply.thinking) delete reply.thinking;
    save();
    renderAll();
  }
}

function regenerate() {
  const conv = current();
  if (!conv || abortCtrl) return;
  if (conv.messages.at(-1)?.role === "assistant") conv.messages.pop();
  if (conv.messages.at(-1)?.role !== "user") return;
  sendMessage(null);
}

function setBusy(busy) {
  els.send.hidden = busy;
  els.stop.hidden = !busy;
  els.newChat.disabled = busy;
}

// ---------------------------------------------------------------------------
// Markdown minimal (le HTML est échappé d'abord : aucun HTML du modèle n'est exécuté)
// ---------------------------------------------------------------------------
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}

function renderMarkdown(src) {
  if (!src) return "";
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  let html = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Bloc de code ``` (fermé ou en cours de génération)
    const fence = line.match(/^\s*```\s*([\w+#.-]*)/);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++;
      html += `<pre>${fence[1] ? `<span class="lang">${esc(fence[1])}</span>` : ""}<code>${esc(body.join("\n"))}</code></pre>`;
      continue;
    }
    if (!line.trim()) { i++; continue; }

    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { html += `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`; i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) { html += "<hr>"; i++; continue; }

    if (/^\s*>/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ""));
      html += `<blockquote>${renderMarkdown(q.join("\n"))}</blockquote>`;
      continue;
    }

    // Tableau
    if (line.includes("|") && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] || "")) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
      html += "<table><thead><tr>" + cells(line).map((c) => `<th>${c}</th>`).join("") + "</tr></thead><tbody>";
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        html += "<tr>" + cells(lines[i++]).map((c) => `<td>${c}</td>`).join("") + "</tr>";
      }
      html += "</tbody></table>";
      continue;
    }

    // Listes
    const listRe = /^\s*([-*+]|\d+[.)])\s+(.*)/;
    if (listRe.test(line)) {
      const ordered = /^\s*\d/.test(line);
      html += ordered ? "<ol>" : "<ul>";
      while (i < lines.length && listRe.test(lines[i])) {
        html += `<li>${inline(lines[i].match(listRe)[2])}</li>`;
        i++;
      }
      html += ordered ? "</ol>" : "</ul>";
      continue;
    }

    // Paragraphe
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,4}\s|>|([-*+]|\d+[.)])\s)/.test(lines[i])) para.push(lines[i++]);
    if (para.length === 0) para.push(lines[i++]);
    html += `<p>${para.map(inline).join("<br>")}</p>`;
  }
  return html;
}

// ---------------------------------------------------------------------------
// Événements
// ---------------------------------------------------------------------------
els.composer.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = els.input.value.trim();
  if (!text || abortCtrl) return;
  els.input.value = "";
  autoGrow();
  sendMessage(text);
});
els.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    els.composer.requestSubmit();
  }
});
function autoGrow() {
  els.input.style.height = "auto";
  els.input.style.height = Math.min(els.input.scrollHeight, 220) + "px";
}
els.input.addEventListener("input", autoGrow);

els.stop.addEventListener("click", () => abortCtrl?.abort());
els.newChat.addEventListener("click", () => { newConversation(); renderAll(); els.input.focus(); });
els.provider.addEventListener("change", () => onProviderChange());
els.model.addEventListener("change", rememberModel);
els.effort.addEventListener("change", () => { state.prefs.effort = els.effort.value; save(); });
els.toggleSystem.addEventListener("click", () => { els.systemPanel.hidden = !els.systemPanel.hidden; if (!els.systemPanel.hidden) els.system.focus(); });
els.toggleSidebar.addEventListener("click", () => els.sidebar.classList.toggle("collapsed"));
els.system.addEventListener("input", () => {
  const conv = current();
  if (conv) conv.system = els.system.value;
  state.prefs.system = els.system.value;
  save();
});

renderAll();
initProviders().catch((err) => showBanner(`Impossible de contacter le serveur : ${err.message}`));
