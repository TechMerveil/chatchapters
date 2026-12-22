import { openStore } from "./store.js";
import { t, plural, lang, locale, setLang, translatePage } from "./i18n.js";

translatePage();

// Interface du chatbot : conversations (IndexedDB, voir store.js), choix du modèle, envoi en flux,
// pièces jointes, dictée, bibliothèque de prompts, coût et temps de réponse.

const $ = (id) => document.getElementById(id);
const els = {
  kpAutoBtn: $("kpAutoBtn"),
  selTitle: $("selTitle"),
  quoteBar: $("quoteBar"), quoteText: $("quoteText"), quoteClear: $("quoteClear"),
  backdrop: $("backdrop"),
  tocClose: $("tocClose"),
  sidebar: $("sidebar"), convList: $("convList"), newChat: $("newChat"), toggleSidebar: $("toggleSidebar"), search: $("search"),
  main: $("main"), provider: $("provider"), model: $("model"), modelList: $("modelList"), effort: $("effort"), effortField: $("effortField"),
  toggleSystem: $("toggleSystem"), systemPanel: $("systemPanel"), system: $("system"), exportBtn: $("exportBtn"),
  banner: $("banner"), messages: $("messages"), composer: $("composer"), input: $("input"),
  send: $("send"), stop: $("stop"), convStats: $("convStats"),
  attachBar: $("attachBar"), attachBtn: $("attachBtn"), fileInput: $("fileInput"), dropOverlay: $("dropOverlay"),
  micBtn: $("micBtn"), promptsBtn: $("promptsBtn"),
  promptsDlg: $("promptsDlg"), promptList: $("promptList"), promptForm: $("promptForm"), promptFormTitle: $("promptFormTitle"),
  promptTitle: $("promptTitle"), promptText: $("promptText"), promptFromInput: $("promptFromInput"), promptCancelEdit: $("promptCancelEdit"),
  modelBtn: $("modelBtn"), modelBtnLabel: $("modelBtnLabel"), modelPop: $("modelPop"),
  openSidebar: $("openSidebar"), searchToggle: $("searchToggle"), searchWrap: $("searchWrap"), suggestions: $("suggestions"),
  autoHeadBtn: $("autoHeadBtn"), findBtn: $("findBtn"), findBar: $("findBar"), findInput: $("findInput"),
  findCount: $("findCount"), findPrev: $("findPrev"), findNext: $("findNext"), findClose: $("findClose"),
  selToolbar: $("selToolbar"), tocAi: $("tocAi"), tocHead: $("tocHead"),
  outlineBtn: $("outlineBtn"), outlineBtnLabel: $("outlineBtnLabel"), outlinePop: $("outlinePop"), outlineModel: $("outlineModel"),
  toc: $("toc"), tocList: $("tocList"), tocCount: $("tocCount"), tocBtn: $("tocBtn"),
  priceDlg: $("priceDlg"), priceForm: $("priceForm"), priceModel: $("priceModel"), priceIn: $("priceIn"), priceOut: $("priceOut"), priceClear: $("priceClear"),
};

const STORE_KEY = "llm-chatbot:v1";
const DEFAULT_PROMPTS = [
  { title: t("Résumer"), text: t("Résume le texte suivant en 5 points clés, en français :\n\n") },
  { title: t("Corriger un texte"), text: t("Corrige l'orthographe, la grammaire et la ponctuation du texte suivant, sans changer le style. Liste ensuite les corrections importantes :\n\n") },
  { title: t("Expliquer du code"), text: t("Explique ce que fait ce code, étape par étape, puis signale les bugs ou les risques éventuels :\n\n") },
];
const store = await openStore({
  legacyKey: STORE_KEY,
  onError: (err) => showBanner(err?.name === "QuotaExceededError"
    ? t("Le stockage du navigateur est plein : supprime d'anciennes conversations (les images prennent beaucoup de place).")
    : t("Échec de l'enregistrement des conversations : {msg}", { msg: err?.message || err })),
});
let state = loadState(store.data);
let providers = [];
let abortCtrl = null;
let pending = []; // pièces jointes du message en cours de rédaction
let askQuote = null; // passage cité par « Demander » : { text, from }
const pricingByProvider = {}; // { provider: { pricing: {model: {input, output, cacheRead?}}, free } }

// ---------------------------------------------------------------------------
// État persistant
// ---------------------------------------------------------------------------
function loadState(s) {
  if (!s || !Array.isArray(s.conversations)) s = { conversations: [], currentId: null, prefs: {} };
  s.prefs ||= {};
  s.prefs.prices ||= {};
  if (!Array.isArray(s.prompts)) s.prompts = DEFAULT_PROMPTS.map((p) => ({ id: uid(), ...p }));
  return s;
}
function save() { store.save(state); }
function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

function current() { return state.conversations.find((c) => c.id === state.currentId) || null; }

function newConversation() {
  const conv = { id: uid(), title: t("Nouvelle conversation"), system: state.prefs.system || "", messages: [], updatedAt: Date.now() };
  state.conversations.unshift(conv);
  state.currentId = conv.id;
  save();
  return conv;
}

// ---------------------------------------------------------------------------
// Fournisseurs, modèles et prix
// ---------------------------------------------------------------------------
async function initProviders() {
  providers = await fetch("/api/providers").then((r) => r.json());
  els.provider.innerHTML = providers
    .map((p) => `<option value="${p.id}">${esc(p.label)}${p.configured ? "" : t(" — clé manquante")}</option>`)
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
  showBanner(p.configured ? "" : t("{label} n'est pas configuré : ajoute {envKey} dans le fichier .env puis redémarre le serveur.", { label: p.label, envKey: p.envKey }));

  const savedModel = state.prefs.models?.[p.id];
  els.model.value = (keepModel && savedModel) || savedModel || p.defaultModel || "";
  fillModelList(p.suggestedModels);
  save();
  updateModelBtn();

  const data = await loadModels(p.id);
  if (!p.configured || els.provider.value !== p.id) return; // l'utilisateur a changé entre-temps
  // Pour Claude, les modèles suggérés passent en premier ; sinon la liste live.
  const list = [...new Set([...p.suggestedModels, ...data.models])];
  fillModelList(list);
  if (!els.model.value && list.length) {
    els.model.value = list[0];
    rememberModel();
  }
}

async function loadModels(providerId) {
  const data = await fetch(`/api/models?provider=${providerId}`, { headers: { "X-UI-Lang": lang } }).then((r) => r.json()).catch(() => null);
  const norm = { models: data?.models || [], pricing: data?.pricing || {}, free: Boolean(data?.free) };
  pricingByProvider[providerId] = norm;
  renderStats();
  return norm;
}

// Libellé du bouton de choix du modèle, en haut à gauche.
function updateModelBtn() {
  const p = providers.find((x) => x.id === els.provider.value);
  const model = els.model.value.trim();
  els.modelBtnLabel.innerHTML = model
    ? `${esc(model)} <span class="sub">· ${esc(p?.label || "")}</span>`
    : t("Choisir un modèle");
}

function setModelPop(open) {
  els.modelPop.hidden = !open;
  els.modelBtn.setAttribute("aria-expanded", String(open));
}

function fillModelList(list) {
  els.modelList.innerHTML = list.map((m) => `<option value="${esc(m)}"></option>`).join("");
}

function rememberModel() {
  state.prefs.models = { ...(state.prefs.models || {}), [els.provider.value]: els.model.value.trim() };
  save();
  updateModelBtn();
}

function showBanner(text) {
  els.banner.hidden = !text;
  els.banner.textContent = text;
}

// Prix d'un modèle : prix saisi par l'utilisateur, sinon prix connu du serveur, sinon gratuit (local).
function priceFor(provider, model) {
  const custom = state.prefs.prices[`${provider}/${model}`];
  if (custom) return custom;
  const info = pricingByProvider[provider];
  if (info?.free) return { input: 0, output: 0, free: true };
  return info?.pricing?.[model] || null;
}

function costOf(m) {
  if (!m.usage) return null;
  const price = state.prefs.prices[`${m.provider}/${m.model}`] || m.price || priceFor(m.provider, m.model);
  if (!price) return null;
  const u = m.usage;
  const inP = price.input / 1e6;
  const cacheP = (price.cacheRead ?? price.input * 0.1) / 1e6;
  return {
    usd: (u.input || 0) * inP + (u.cacheWrite || 0) * inP * 1.25 + (u.cached || 0) * cacheP + (u.output || 0) * (price.output / 1e6),
    free: Boolean(price.free),
  };
}

const usdFmt = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", maximumSignificantDigits: 2 });
const intFmt = new Intl.NumberFormat(locale);
function fmtCost(c) { return c.free ? t("gratuit (local)") : c.usd === 0 ? "0 $" : `≈ ${usdFmt.format(c.usd)}`; }
function fmtSec(ms) { return `${(ms / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`; }
function fmtSize(n) {
  const [b, kb, mb] = lang === "fr" ? ["o", "ko", "Mo"] : ["B", "KB", "MB"];
  return n < 1024 ? `${n} ${b}` : n < 1048576 ? `${Math.round(n / 1024)} ${kb}` : `${(n / 1048576).toFixed(1)} ${mb}`;
}

// ---------------------------------------------------------------------------
// Barre latérale : recherche, épingler, renommer, supprimer
// ---------------------------------------------------------------------------
const fold = (s) => String(s).toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

function renderSidebar() {
  const q = fold(els.search.value.trim());
  const list = state.conversations
    .filter((c) => !q || fold(c.title).includes(q) || c.messages.some((m) => fold(m.content || "").includes(q)))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));

  els.convList.innerHTML = "";
  if (q && !list.length) {
    els.convList.innerHTML = `<div class="conv-empty">${t("Aucun résultat")}</div>`;
    return;
  }
  let section = null;
  for (const c of list) {
    const s = c.pinned ? t("Épinglées") : t("Récentes");
    if (s !== section) {
      const h = document.createElement("div");
      h.className = "conv-section";
      h.textContent = s;
      els.convList.appendChild(h);
    }
    section = s;
    els.convList.appendChild(convRow(c));
  }
}

function convRow(c) {
  const row = document.createElement("div");
  row.className = "conv" + (c.id === state.currentId ? " active" : "") + (c.pinned ? " pinned" : "");
  row.innerHTML = `<span class="title"></span>
    <span class="actions">
      <button class="act pin" title="${c.pinned ? t("Désépingler") : t("Épingler")}">${c.pinned ? "★" : "☆"}</button>
      <button class="act ren" title="${t("Renommer")}">✎</button>
      <button class="act del" title="${t("Supprimer")}">✕</button>
    </span>`;
  const title = row.querySelector(".title");
  title.textContent = c.title;
  title.title = c.title;

  row.addEventListener("click", () => {
    if (abortCtrl || row.classList.contains("editing")) return;
    state.currentId = c.id;
    save();
    renderAll();
  });
  row.querySelector(".pin").addEventListener("click", (e) => {
    e.stopPropagation();
    c.pinned = !c.pinned;
    save();
    renderSidebar();
  });
  const startRename = (e) => { e.stopPropagation(); renameInline(row, c); };
  row.querySelector(".ren").addEventListener("click", startRename);
  title.addEventListener("dblclick", startRename);
  row.querySelector(".del").addEventListener("click", (e) => {
    e.stopPropagation();
    if (abortCtrl && c.id === state.currentId) return;
    if (!confirm(t("Supprimer « {title} » ?", { title: c.title }))) return;
    state.conversations = state.conversations.filter((x) => x.id !== c.id);
    if (state.currentId === c.id) state.currentId = state.conversations[0]?.id || null;
    save();
    renderAll();
  });
  return row;
}

function renameInline(row, c) {
  row.classList.add("editing");
  const input = document.createElement("input");
  input.className = "rename";
  input.value = c.title;
  row.querySelector(".title").replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (ok && v) { c.title = v.slice(0, 120); save(); }
    renderSidebar();
  };
  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish(true);
    else if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------
function renderMessages() {
  const conv = current();
  els.messages.innerHTML = "";
  const empty = !conv || conv.messages.length === 0;
  // Conversation vide : titre, saisie et suggestions centrés, comme sur les chatbots actuels.
  els.main.classList.toggle("is-empty", empty);
  if (empty) {
    els.messages.appendChild($("emptyTpl").content.cloneNode(true));
    renderSuggestions();
    return;
  }
  conv.messages.forEach((m, i) => els.messages.appendChild(messageEl(m, i, i === conv.messages.length - 1)));
  scrollToBottom(true);
}

// Suggestions de l'écran d'accueil : les premiers prompts de la bibliothèque.
function renderSuggestions() {
  els.suggestions.innerHTML = "";
  for (const p of state.prompts.slice(0, 4)) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "suggestion";
    b.innerHTML = `<svg><use href="#i-sparkle"/></svg><span></span>`;
    b.querySelector("span").textContent = p.title;
    b.addEventListener("click", () => {
      els.input.value = p.text;
      autoGrow();
      els.input.focus();
      els.input.setSelectionRange(p.text.length, p.text.length);
    });
    els.suggestions.appendChild(b);
  }
}

function attachmentsEl(list) {
  const box = document.createElement("div");
  box.className = "msg-attachments";
  for (const a of list) {
    if (a.kind === "image") {
      const img = document.createElement("img");
      img.src = `data:${a.mediaType};base64,${a.data}`;
      img.alt = a.name || "image";
      img.title = a.name || "";
      img.addEventListener("click", () => openImage(img.src));
      box.appendChild(img);
    } else {
      const chip = document.createElement("span");
      chip.className = "file-chip";
      chip.textContent = `📄 ${a.name} · ${fmtSize(a.size ?? a.text.length)}`;
      box.appendChild(chip);
    }
  }
  return box;
}

function openImage(src) {
  const dlg = document.createElement("dialog");
  dlg.className = "lightbox";
  dlg.innerHTML = `<img alt="">`;
  dlg.querySelector("img").src = src;
  dlg.addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => dlg.remove());
  document.body.appendChild(dlg);
  dlg.showModal();
}

function messageEl(m, index, isLast) {
  const wrap = document.createElement("div");
  wrap.className = `msg ${m.role}`;
  wrap.dataset.index = index;
  if (m.role === "user") wrap.id = `q-${index}`;

  if (m.role === "assistant" && m.thinking) {
    const d = document.createElement("details");
    d.className = "thinking";
    d.innerHTML = `<summary>${t("Réflexion")}</summary><div class="body"></div>`;
    d.querySelector(".body").textContent = m.thinking;
    wrap.appendChild(d);
  }

  if (m.role === "user" && m.attachments?.length) wrap.appendChild(attachmentsEl(m.attachments));
  if (m.role === "user" && m.quote?.text) {
    const q = document.createElement("button");
    q.type = "button";
    q.className = "msg-quote";
    q.title = t("Revoir ce passage dans la réponse");
    q.innerHTML = `<span aria-hidden="true">↳</span><span class="t"></span>`;
    q.querySelector(".t").textContent = m.quote.text.replace(/\s+/g, " ").trim();
    wrap.appendChild(q);
  }

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (m.role === "user") bubble.textContent = m.content;
  else {
    bubble.innerHTML = renderMarkdown(m.content);
    // Les titres écrits par le modèle (## …) servent d'ancres au sommaire.
    bubble.querySelectorAll("h1, h2, h3, h4").forEach((h, k) => { h.id = `h-${index}-${k}`; h.classList.add("toc-anchor"); });
    applyMarks(bubble, m);
  }
  if (m.content) wrap.appendChild(bubble);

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

  const meta = document.createElement("div");
  meta.className = "meta";
  if (m.role === "assistant") {
    const info = document.createElement("span");
    const parts = [];
    if (m.model) parts.push(esc(m.model));
    if (m.timing?.first != null) parts.push(t("1er mot {s}", { s: fmtSec(m.timing.first) }));
    if (m.timing?.total != null) parts.push(t("total {s}", { s: fmtSec(m.timing.total) }));
    if (m.usage) parts.push(`${intFmt.format((m.usage.input || 0) + (m.usage.cached || 0) + (m.usage.cacheWrite || 0))} → ${intFmt.format(m.usage.output || 0)} tokens`);
    info.innerHTML = parts.join(" · ");
    meta.appendChild(info);
    if (m.usage && m.model) {
      const c = costOf(m);
      if (c) {
        const span = document.createElement("span");
        span.className = "cost";
        span.textContent = fmtCost(c);
        meta.appendChild(span);
      }
      if (!c || !c.free) {
        meta.appendChild(button(c ? t("prix") : t("définir le prix"), () => openPriceDialog(m.provider, m.model), t("Prix utilisé pour estimer le coût")));
      }
    }
    if (m.content) meta.appendChild(button(t("Copier"), (b) => copy(m.content, b)));
    if (isLast) meta.appendChild(button(t("Régénérer"), regenerate));
  } else {
    if (m.content) meta.appendChild(button(t("Copier"), (b) => copy(m.content, b)));
    meta.appendChild(button(t("Modifier"), () => editMessage(wrap, index)));
  }
  wrap.appendChild(meta);
  return wrap;
}

function button(label, onClick, title) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  if (title) b.title = title;
  b.addEventListener("click", () => onClick(b));
  return b;
}

async function copy(text, btn) {
  let ok = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Repli si le presse-papiers moderne est refusé (page non sécurisée, permission…).
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.appendChild(ta);
    ta.select();
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
  }
  const old = btn.textContent;
  btn.textContent = ok ? t("Copié ✓") : t("Échec de la copie");
  setTimeout(() => (btn.textContent = old), 1200);
}

// Modifier un message utilisateur : la suite de la conversation est remplacée par une nouvelle réponse.
function editMessage(wrap, index) {
  if (abortCtrl) return;
  const conv = current();
  const msg = conv.messages[index];
  wrap.innerHTML = "";
  wrap.classList.add("editing");
  const ta = document.createElement("textarea");
  ta.className = "edit-box";
  ta.value = msg.content;
  const actions = document.createElement("div");
  actions.className = "edit-actions";
  const later = conv.messages.length - index - 1;
  const note = document.createElement("span");
  note.className = "muted";
  note.textContent = later ? t("Les {n} message(s) suivant(s) seront remplacés.", { n: later }) : "";
  const cancel = button(t("Annuler"), () => renderMessages());
  cancel.className = "btn-ghost";
  const ok = button(t("Enregistrer et renvoyer"), () => {
    const text = ta.value.trim();
    if (!text && !msg.attachments?.length) return;
    conv.messages = conv.messages.slice(0, index);
    conv.messages.push({ ...msg, content: text });
    if (index === 0) conv.title = text.slice(0, 60) || conv.title;
    sendMessage(null);
  });
  ok.className = "btn-primary";
  actions.append(note, cancel, ok);
  if (msg.attachments?.length) wrap.appendChild(attachmentsEl(msg.attachments));
  wrap.append(ta, actions);
  ta.style.height = Math.min(ta.scrollHeight + 4, 400) + "px";
  ta.focus();
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) ok.click();
    else if (e.key === "Escape") cancel.click();
  });
}

function renderStats() {
  const conv = current();
  const replies = conv?.messages.filter((m) => m.role === "assistant" && m.usage) || [];
  if (replies.length && conv.aiToc?.usage) replies.push(conv.aiToc); // le sommaire IA compte aussi
  for (const m of conv?.messages || []) if (m.kpMeta?.usage) replies.push(m.kpMeta); // et les points clés
  if (!replies.length) { els.convStats.textContent = ""; return; }
  let tokens = 0, usd = 0, unknown = 0, allFree = true;
  for (const m of replies) {
    tokens += (m.usage.input || 0) + (m.usage.cached || 0) + (m.usage.cacheWrite || 0) + (m.usage.output || 0);
    const c = costOf(m);
    if (c) { usd += c.usd; if (!c.free) allFree = false; } else { unknown++; allFree = false; }
  }
  let txt = t("Cette conversation : {n} tokens", { n: intFmt.format(tokens) });
  if (allFree) txt += ` · ${t("gratuit (local)")}`;
  else if (unknown < replies.length) txt += ` · ${fmtCost({ usd })}${unknown ? t(" (+ {n} réponse(s) sans prix connu)", { n: unknown }) : ""}`;
  els.convStats.textContent = txt;
}

// ---------------------------------------------------------------------------
// Table des matières automatique : une entrée par question de l'utilisateur
// ---------------------------------------------------------------------------
function tocTitle(m) {
  const firstLine = (m.content || "").trim().split("\n").find((l) => l.trim()) || "";
  const text = firstLine.replace(/[#*_`>]+/g, "").trim() || (m.attachments || []).map((a) => a.name).join(", ") || t("(message vide)");
  return text.length > 90 ? text.slice(0, 88).trimEnd() + "…" : text;
}

// Entrées du sommaire, dans l'ordre de la conversation :
//   { type: "q", n, index, key, title }            une question de l'utilisateur
//   { type: "mark", level, index, id, key, title } un titre (1) ou sous-titre (2) choisi dans une réponse
//                                                  (ai: true = point clé proposé par le modèle)
//   { type: "auto", … }                            un titre Markdown écrit par le modèle
function tocEntries() {
  const conv = current();
  if (!conv) return [];
  const out = [];
  let n = 0;
  conv.messages.forEach((m, index) => {
    if (m.role === "user") {
      n++;
      out.push({ type: "q", n, index, key: `q-${index}`, title: tocTitle(m), files: m.attachments?.length || 0 });
    } else {
      // Repères choisis par l'utilisateur + titres écrits par le modèle, dans l'ordre du texte.
      const items = (m.marks || []).map((mk) => ({ type: "mark", level: mk.level, index, id: mk.id, key: `mark-${mk.id}`, title: mk.text, pos: mk.pos, ai: !!mk.ai }));
      if (state.prefs.autoHeadings !== false) {
        const heads = autoHeadings(index);
        // Un point clé IA qui répète un titre déjà écrit par le modèle n'apporte rien : masqué.
        const norm = (t) => fold(t).replace(/^[\d.)\s#-]+/, "").replace(/[^\p{L}\p{N} ]/gu, "").trim();
        const titles = heads.map((h) => norm(h.title)).filter(Boolean);
        const dup = (e) => e.ai && titles.some((h) => { const t = norm(e.title); return t && (h === t || h.includes(t) || t.includes(h)); });
        for (let k = items.length - 1; k >= 0; k--) if (dup(items[k])) items.splice(k, 1);
        items.push(...heads);
      }
      items.sort((a, b) => a.pos - b.pos);
      out.push(...items);
    }
  });
  return out;
}

// Titres Markdown (#, ##, ###…) d'une réponse affichée, avec leur position dans le texte.
// Le niveau le plus haut de la réponse devient « titre », les suivants « sous-titres ».
function autoHeadings(index) {
  const bubble = els.messages.querySelector(`.msg[data-index="${index}"] .bubble`);
  const heads = bubble ? [...bubble.querySelectorAll(".toc-anchor")] : [];
  if (!heads.length) return [];
  const pos = new Map();
  let count = 0;
  const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement.closest(SKIP_TEXT)) continue;
    const h = node.parentElement.closest(".toc-anchor");
    if (h && !pos.has(h)) pos.set(h, count);
    count += node.data.replace(/\s/g, "").length;
  }
  const top = Math.min(...heads.map((h) => Number(h.tagName[1])));
  return heads
    .filter((h) => h.textContent.trim())
    .map((h) => ({
      type: "auto",
      level: Number(h.tagName[1]) === top ? 1 : 2,
      index,
      key: h.id,
      title: h.textContent.trim().slice(0, 120),
      pos: pos.get(h) ?? 0,
    }));
}

function flash(el) {
  el.classList.remove("flash");
  void el.offsetWidth; // relance l'animation
  el.classList.add("flash");
}

function renderToc() {
  const entries = tocEntries();
  const questions = entries.filter((e) => e.type === "q").length;
  const marks = entries.filter((e) => e.type === "mark" && !e.ai).length;
  const kps = entries.filter((e) => e.ai).length;
  els.autoHeadBtn.classList.toggle("on", state.prefs.autoHeadings !== false);
  els.kpAutoBtn.classList.toggle("on", !!state.prefs.autoKeypoints);
  const hits = findCountsByQuestion();
  // Visible dès qu'il y a une question, sauf si l'utilisateur l'a masquée.
  // Sur un écran étroit, elle recouvre les messages : masquée par défaut.
  // Petit écran : panneau ouvert à la demande (état non mémorisé), sinon préférence enregistrée.
  const hiddenPref = isNarrow() ? !tocOpenNarrow : (state.prefs.tocHidden ?? false);
  els.toc.hidden = hiddenPref || questions === 0;
  els.tocBtn.classList.toggle("on", !els.toc.hidden);
  els.tocCount.textContent = questions
    ? `${questions} ${t(plural(questions, "question", "questions"))}${marks ? ` · ${marks} ${t(plural(marks, "repère", "repères"))}` : ""}${kps ? ` · ${kps} ${t(plural(kps, "point clé", "points clés"))}` : ""}`
    : "";
  // Deux onglets : « Questions » (automatique + repères) et « Sommaire IA » (rédigé par le modèle).
  const tab = state.prefs.tocTab === "ai" ? "ai" : "manual";
  for (const b of els.toc.querySelectorAll(".toc-tabs button")) b.classList.toggle("active", b.dataset.tab === tab);
  els.tocList.hidden = els.tocHead.hidden = tab !== "manual";
  els.tocAi.hidden = tab !== "ai";
  if (tab === "ai") renderAiToc();
  els.tocList.innerHTML = "";
  for (const e of entries) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = `#${e.key}`;
    a.dataset.key = e.key;
    if (e.type === "q") {
      a.innerHTML = `<span class="num">${e.n}</span><span class="txt"></span>`;
      a.querySelector(".txt").textContent = e.title + (e.files ? `  📎${e.files}` : "");
      // Recherche en cours : nombre de résultats dans cette question et ses réponses.
      if (hits) {
        const n = hits.get(e.index) || 0;
        if (n) a.insertAdjacentHTML("beforeend", `<span class="hit-badge" title="${t("{n} résultat(s) dans cette partie", { n })}">${n}</span>`);
        else a.classList.add("dim");
      }
      // ✦ : demander au modèle les points clés de la réponse à cette question.
      const answer = answerIndexOf(e.index);
      if (answer != null) {
        li.className = "toc-q";
        const kp = document.createElement("button");
        kp.type = "button";
        kp.className = "toc-kp";
        const job = kpJobKey(current().id, answer);
        const has = current().messages[answer].marks?.some((x) => x.ai);
        kp.classList.toggle("busy", kpRunning.has(job) || kpQueue.some((j) => kpJobKey(j.convId, j.index) === job));
        kp.title = has ? t("Recréer les points clés de la réponse (IA)") : t("Ajouter les points clés de la réponse (IA)");
        kp.innerHTML = `<svg><use href="#i-sparkle"/></svg>`;
        kp.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); enqueueKeypoints(current().id, answer, true); });
        li.appendChild(kp);
      }
    } else if (e.type === "auto") {
      li.className = `toc-mark-item auto lvl${e.level}`;
      a.innerHTML = `<span class="bullet">#</span><span class="txt"></span>`;
      a.querySelector(".txt").textContent = e.title;
      a.title = `${e.title}\n${t("(titre écrit par le modèle)")}`;
    } else {
      li.className = `toc-mark-item lvl${e.level}${e.ai ? " ai" : ""}`;
      a.innerHTML = `<span class="bullet">${e.ai ? "✦" : ""}</span><span class="txt"></span>`;
      a.querySelector(".txt").textContent = e.title;
      a.title = `${e.title}\n(${e.ai ? t("point clé proposé par l'IA · ") : ""}${t("double-clic pour renommer")})`;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "toc-rm";
      rm.title = t("Retirer du sommaire");
      rm.textContent = "✕";
      rm.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); removeMark(e.index, e.id); });
      a.appendChild(rm);
      a.addEventListener("dblclick", (ev) => { ev.preventDefault(); renameMark(e.index, e.id); });
    }
    if (e.type === "q") a.title = e.title;
    a.addEventListener("click", (ev) => {
      ev.preventDefault();
      goToEntry(e);
    });
    li.prepend(a);
    els.tocList.appendChild(li);
  }
  updateTocActive();
}

// Fait défiler jusqu'à l'endroit exact d'une entrée du sommaire. Si le passage n'a pas
// été retrouvé dans le texte (citation inexacte), on va au début du message.
function goToEntry(e) {
  const target = document.getElementById(e.key) || els.messages.querySelector(`.msg[data-index="${e.index}"]`);
  if (!target) return;
  if (isNarrow()) closeDrawers(); // petit écran : le sommaire recouvre le texte, on le referme
  target.scrollIntoView({ behavior: "smooth", block: e.type === "q" ? "start" : "center" });
  flash(target);
}

// Index de la réponse de l'assistant qui suit une question (ou null).
function answerIndexOf(qIndex) {
  const msgs = current()?.messages || [];
  for (let i = qIndex + 1; i < msgs.length && msgs[i].role !== "user"; i++) {
    if (msgs[i].role === "assistant" && msgs[i].content?.trim()) return i;
  }
  return null;
}

// Met en surbrillance l'entrée (question ou repère) en cours de lecture.
function updateTocActive() {
  if (els.toc.hidden) return;
  const top = els.messages.getBoundingClientRect().top + 90;
  let active = null;
  const anchors = els.messages.querySelectorAll(
    ".msg.user, mark.toc-mark[data-key]" + (state.prefs.autoHeadings !== false ? ", .bubble .toc-anchor" : ""),
  );
  for (const el of anchors) {
    if (el.getBoundingClientRect().top <= top) active = el.id;
    else break;
  }
  if (active == null) active = anchors[0]?.id;
  for (const a of els.tocList.querySelectorAll("a")) {
    const on = a.dataset.key === active;
    if (on && !a.classList.contains("active")) a.scrollIntoView({ block: "nearest" });
    a.classList.toggle("active", on);
  }
}

els.autoHeadBtn.addEventListener("click", () => {
  state.prefs.autoHeadings = state.prefs.autoHeadings === false;
  save();
  renderToc();
});

// ---------------------------------------------------------------------------
// Recherche dans la conversation (Ctrl+F), reliée au sommaire
// ---------------------------------------------------------------------------
// Insensible à la casse et aux accents (« energie » trouve « Énergie »). Les résultats
// sont surlignés sans modifier le texte, grâce à l'API CSS Custom Highlight.
const find = { query: "", hits: [], cur: -1 };

function foldChar(c) {
  const f = c.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (f.length === 1) return f;
  const l = c.toLowerCase();
  return l.length === 1 ? l : c;
}
function foldText(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) out += foldChar(s[i]); // même longueur que le texte d'origine
  return out;
}

function runFind(scroll = true) {
  const q = foldText(els.findInput.value.trim());
  find.query = q;
  find.hits = [];
  if (q) {
    const walker = document.createTreeWalker(els.messages, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent.closest(".bubble") || parent.closest(SKIP_TEXT)) continue;
      const text = foldText(node.data);
      let i = text.indexOf(q);
      while (i >= 0) {
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + q.length);
        find.hits.push({ range, index: Number(parent.closest(".msg")?.dataset.index) });
        i = text.indexOf(q, i + q.length);
      }
    }
  }
  if (window.CSS?.highlights && window.Highlight) {
    CSS.highlights.set("find-hit", new Highlight(...find.hits.map((h) => h.range)));
  }
  find.cur = find.hits.length ? Math.min(Math.max(find.cur, 0), find.hits.length - 1) : -1;
  if (scroll && find.hits.length) find.cur = 0;
  showHit(scroll);
  renderToc();
}

function showHit(scroll = true) {
  const n = find.hits.length;
  els.findCount.textContent = !find.query ? "" : n ? `${find.cur + 1} / ${n}` : t("Aucun résultat");
  els.findCount.classList.toggle("none", Boolean(find.query) && !n);
  if (window.CSS?.highlights) {
    if (find.cur >= 0) CSS.highlights.set("find-current", new Highlight(find.hits[find.cur].range));
    else CSS.highlights.delete("find-current");
  }
  if (!scroll || find.cur < 0) return;
  const r = find.hits[find.cur].range.getBoundingClientRect();
  const box = els.messages.getBoundingClientRect();
  if (r.top < box.top + 60 || r.bottom > box.bottom - 60) {
    els.messages.scrollTo({ top: els.messages.scrollTop + r.top - box.top - box.height / 3, behavior: "smooth" });
  }
}

function stepFind(delta) {
  const n = find.hits.length;
  if (!n) return;
  find.cur = (find.cur + delta + n) % n;
  showHit(true);
}

// Nombre de résultats par question (la question + les réponses qui la suivent).
function findCountsByQuestion() {
  if (els.findBar.hidden || !find.query) return null;
  const conv = current();
  const qOf = [];
  let q = null;
  conv?.messages.forEach((m, i) => { if (m.role === "user") q = i; qOf[i] = q; });
  const counts = new Map();
  for (const h of find.hits) {
    const k = qOf[h.index];
    if (k != null) counts.set(k, (counts.get(k) || 0) + 1);
  }
  return counts;
}

function openFind() {
  if (!current()?.messages.length) return;
  els.findBar.hidden = false;
  els.findBtn.classList.add("on");
  els.findInput.focus();
  els.findInput.select();
  if (els.findInput.value) runFind(false);
}

function closeFind() {
  els.findBar.hidden = true;
  els.findBtn.classList.remove("on");
  find.query = "";
  find.hits = [];
  find.cur = -1;
  CSS.highlights?.delete("find-hit");
  CSS.highlights?.delete("find-current");
  renderToc();
}

els.findBtn.addEventListener("click", () => (els.findBar.hidden ? openFind() : closeFind()));
els.findInput.addEventListener("input", () => runFind(true));
els.findInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
  else if (e.key === "Escape") closeFind();
});
els.findNext.addEventListener("click", () => stepFind(1));
els.findPrev.addEventListener("click", () => stepFind(-1));
els.findClose.addEventListener("click", closeFind);
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && current()?.messages.length) {
    e.preventDefault();
    openFind();
  }
});

// ---------------------------------------------------------------------------
// Sommaire IA : le modèle lit toute la conversation et rédige un plan
// ---------------------------------------------------------------------------
const OUTLINE_LABELS = { questions: t("Guidé par les questions"), themes: t("Par thèmes") };
let outlineBusy = false;

function renderAiToc() {
  const conv = current();
  const ai = conv?.aiToc;
  els.tocAi.innerHTML = "";

  if (!ai) {
    const box = document.createElement("div");
    box.className = "ai-empty";
    box.innerHTML = `<p>${t("Le modèle sélectionné lit toute la conversation et rédige un sommaire.")}</p>`;
    for (const mode of ["questions", "themes"]) {
      const b = button(mode === "questions" ? t("Guidé par les questions") : t("Par thèmes, comme un livre"), () => generateOutline(mode));
      b.className = "btn-ghost";
      b.disabled = outlineBusy;
      box.appendChild(b);
    }
    if (outlineBusy) box.insertAdjacentHTML("beforeend", `<p class="muted">${t("Création du sommaire…")}</p>`);
    els.tocAi.appendChild(box);
    return;
  }

  const head = document.createElement("div");
  head.className = "ai-head";
  head.innerHTML = `<strong></strong><span class="muted"></span>`;
  head.querySelector("strong").textContent = OUTLINE_LABELS[ai.mode] || t("Sommaire");
  head.querySelector(".muted").textContent = ai.model;
  els.tocAi.appendChild(head);

  if (ai.msgCount !== conv.messages.length) {
    const warn = document.createElement("div");
    warn.className = "ai-stale";
    warn.textContent = t("La conversation a changé depuis ce sommaire.");
    els.tocAi.appendChild(warn);
  }

  const list = document.createElement("ol");
  list.className = "toc-list ai-list";
  let ch = 0, sec = 0;
  for (const it of ai.items) {
    if (it.level === 1) { ch++; sec = 0; } else sec++;
    const li = document.createElement("li");
    li.className = `ai-item lvl${it.level}`;
    const a = document.createElement("a");
    a.href = "#";
    a.innerHTML = `<span class="ai-num"></span><span class="txt"></span>`;
    a.querySelector(".ai-num").textContent = it.level === 1 ? `${ch}` : `${Math.max(ch, 1)}.${sec}`;
    a.querySelector(".txt").textContent = it.title;
    a.title = it.title;
    a.addEventListener("click", (ev) => { ev.preventDefault(); scrollToRef(it.ref, it.quote); });
    li.appendChild(a);
    list.appendChild(li);
  }
  els.tocAi.appendChild(list);

  const foot = document.createElement("div");
  foot.className = "ai-foot";
  const again = button(outlineBusy ? t("Création…") : t("Régénérer"), () => generateOutline(ai.mode));
  const other = ai.mode === "questions" ? "themes" : "questions";
  const swap = button(other === "themes" ? t("Par thèmes") : t("Par questions"), () => generateOutline(other));
  again.disabled = swap.disabled = outlineBusy;
  foot.append(again, swap);
  els.tocAi.appendChild(foot);
}

// Fait défiler jusqu'au message visé et, si la citation est retrouvée, jusqu'au passage exact.
function scrollToRef(ref, quote) {
  const msg = els.messages.querySelector(`.msg[data-index="${ref}"]`);
  if (!msg) return;
  const bubble = msg.querySelector(".bubble");
  const loc = quote && bubble ? locateQuote(bubble, quote) : null;
  if (!loc) {
    msg.scrollIntoView({ behavior: "smooth", block: "start" });
    flash(msg);
    return;
  }
  const range = document.createRange();
  let started = false;
  for (const { node, start } of loc.nodes) {
    const end = start + node.data.length;
    if (!started && loc.start < end) { range.setStart(node, loc.start - start); started = true; }
    if (started && loc.end <= end) { range.setEnd(node, loc.end - start); break; }
  }
  const box = els.messages.getBoundingClientRect();
  const r = range.getBoundingClientRect();
  els.messages.scrollTo({ top: els.messages.scrollTop + r.top - box.top - 120, behavior: "smooth" });
  // Surlignage temporaire sans modifier le texte (API CSS Custom Highlight).
  if (window.CSS?.highlights && window.Highlight) {
    CSS.highlights.set("ai-target", new Highlight(range));
    clearTimeout(scrollToRef.t);
    scrollToRef.t = setTimeout(() => CSS.highlights.delete("ai-target"), 2200);
  } else flash(msg);
}

async function generateOutline(mode) {
  setOutlinePop(false);
  const conv = current();
  if (outlineBusy) return;
  if (abortCtrl) { showBanner(t("Attends la fin de la réponse en cours avant de créer le sommaire.")); return; }
  if (!conv?.messages.some((m) => m.role === "user")) { showBanner(t("Pose d'abord au moins une question : le sommaire résume la conversation.")); return; }
  const model = els.model.value.trim();
  if (!model) { showBanner(t("Choisis un modèle pour créer le sommaire.")); return; }
  const provider = els.provider.value;

  outlineBusy = true;
  els.outlineBtn.disabled = true;
  els.outlineBtn.classList.add("busy");
  els.outlineBtnLabel.textContent = t("Création du sommaire…");
  state.prefs.tocTab = "ai";
  state.prefs.tocHidden = false;
  if (isNarrow()) tocOpenNarrow = true;
  renderToc();
  updateBackdrop();
  try {
    // Les images ne sont pas renvoyées : leur nom suffit pour le plan.
    const messages = conv.messages
      .filter((m) => m.content || m.attachments?.length)
      .map((m) => ({ role: m.role, content: m.content || "", attachments: (m.attachments || []).map((a) => ({ kind: a.kind, name: a.name })) }));
    // Les numéros [#n] envoyés au modèle doivent correspondre aux index des messages affichés.
    const indexMap = conv.messages.map((m, i) => (m.content || m.attachments?.length ? i : -1)).filter((i) => i >= 0);
    const res = await fetch("/api/outline", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-UI-Lang": lang },
      body: JSON.stringify({ provider, model, mode, messages }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || t("Erreur HTTP {status}", { status: res.status }));
    const items = data.items.map((it) => ({ ...it, ref: it.ref == null ? null : indexMap[it.ref] }));
    const usedModel = data.model || model;
    conv.aiToc = {
      mode, items, model: usedModel, provider, usage: data.usage,
      price: priceFor(provider, usedModel) || undefined,
      msgCount: conv.messages.length, createdAt: Date.now(),
    };
    save();
  } catch (err) {
    showBanner(t("Sommaire IA : {msg}", { msg: err.message }));
  } finally {
    outlineBusy = false;
    els.outlineBtn.disabled = false;
    els.outlineBtn.classList.remove("busy");
    els.outlineBtnLabel.textContent = t("Sommaire IA");
    renderToc();
    renderStats();
  }
}

function setOutlinePop(open) {
  if (open) els.outlineModel.textContent = els.model.value.trim() || t("aucun modèle choisi");
  els.outlinePop.hidden = !open;
  els.outlineBtn.setAttribute("aria-expanded", String(open));
}
els.outlineBtn.addEventListener("click", (e) => { e.stopPropagation(); setOutlinePop(els.outlinePop.hidden); });
els.outlinePop.addEventListener("click", (e) => {
  e.stopPropagation();
  const opt = e.target.closest("[data-mode]");
  if (opt) generateOutline(opt.dataset.mode);
});
document.addEventListener("click", () => setOutlinePop(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setOutlinePop(false); });
for (const b of els.toc.querySelectorAll(".toc-tabs button")) {
  b.addEventListener("click", () => { state.prefs.tocTab = b.dataset.tab; save(); renderToc(); });
}

// ---------------------------------------------------------------------------
// Repères : passages choisis dans les réponses, ajoutés au sommaire
// ---------------------------------------------------------------------------
// Le passage est retrouvé dans le texte affiché en ignorant les espaces et retours
// à la ligne, pour qu'une sélection à cheval sur plusieurs paragraphes fonctionne.
const SKIP_TEXT = ".code-head";

function locateQuote(bubble, quote) {
  const nodes = [];
  let full = "";
  const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement.closest(SKIP_TEXT)) continue; // en-tête des blocs de code (langage, bouton)
    nodes.push({ node, start: full.length });
    full += node.data;
  }
  let norm = "";
  const map = [];
  for (let i = 0; i < full.length; i++) if (!/\s/.test(full[i])) { norm += full[i]; map.push(i); }
  const q = quote.replace(/\s+/g, "");
  if (!q) return null;
  const pos = norm.indexOf(q);
  if (pos < 0) return null;
  return { nodes, pos, start: map[pos], end: map[pos + q.length - 1] + 1 };
}

function wrapQuote(bubble, mk) {
  const loc = locateQuote(bubble, mk.quote);
  if (!loc) return false;
  let first = true;
  for (const { node, start } of loc.nodes) {
    const end = start + node.data.length;
    if (end <= loc.start || start >= loc.end) continue;
    const range = document.createRange();
    range.setStart(node, Math.max(loc.start, start) - start);
    range.setEnd(node, Math.min(loc.end, end) - start);
    const el = document.createElement("mark");
    el.className = `toc-mark lvl${mk.level}${mk.ai ? " ai" : ""}`;
    el.title = mk.ai ? t("Point clé (IA) : {text}", { text: mk.text }) : mk.level === 1 ? t("Titre du sommaire") : t("Sous-titre du sommaire");
    if (first) { el.id = `mark-${mk.id}`; el.dataset.key = `mark-${mk.id}`; first = false; }
    range.surroundContents(el);
  }
  return true;
}

function applyMarks(bubble, m) {
  for (const mk of m.marks || []) wrapQuote(bubble, mk);
}

// Redessine un seul message (sans faire défiler la conversation), puis le sommaire.
function rerenderMessage(index) {
  const conv = current();
  const old = els.messages.querySelector(`.msg[data-index="${index}"]`);
  if (old) old.replaceWith(messageEl(conv.messages[index], index, index === conv.messages.length - 1));
  if (!els.findBar.hidden) runFind(false);
  renderToc();
}

function addMark(index, quote, level, customText) {
  const conv = current();
  const m = conv?.messages[index];
  if (!m || m.role !== "assistant") return;
  const bubble = els.messages.querySelector(`.msg[data-index="${index}"] .bubble`);
  const loc = bubble && locateQuote(bubble, quote);
  if (!loc) { showBanner(t("Impossible de retrouver ce passage dans la réponse : sélectionne un passage plus court.")); return; }
  const clean = quote.replace(/\s+/g, " ").trim();
  const text = customText?.trim() ? customText.trim().slice(0, 120) : clean.length > 100 ? clean.slice(0, 98).trimEnd() + "…" : clean;
  m.marks = [...(m.marks || []), { id: uid(), level, quote: clean, text, pos: loc.pos }].sort((a, b) => a.pos - b.pos);
  save();
  rerenderMessage(index);
  if (els.toc.hidden && state.prefs.tocHidden) { state.prefs.tocHidden = false; save(); renderToc(); }
}

function removeMark(index, id) {
  const m = current()?.messages[index];
  if (!m?.marks) return;
  m.marks = m.marks.filter((x) => x.id !== id);
  if (!m.marks.length) delete m.marks;
  save();
  rerenderMessage(index);
}

function renameMark(index, id) {
  const mk = current()?.messages[index]?.marks?.find((x) => x.id === id);
  if (!mk) return;
  const v = prompt(t("Titre affiché dans le sommaire :"), mk.text);
  if (v == null || !v.trim()) return;
  mk.text = v.trim().slice(0, 120);
  save();
  renderToc();
}

// ---------------------------------------------------------------------------
// Points clés IA : le modèle propose 2 à 5 sous-titres pour une réponse
// ---------------------------------------------------------------------------
// Ils deviennent des repères de niveau 2 (marqués ai) : cliquables, renommables et
// supprimables comme les repères choisis à la main. Les demandes passent une par une.
const kpQueue = [];
const kpRunning = new Set();
const kpJobKey = (convId, index) => `${convId}:${index}`;

function enqueueKeypoints(convId, index, force = false) {
  const conv = state.conversations.find((c) => c.id === convId);
  const m = conv?.messages[index];
  if (!m || m.role !== "assistant" || !m.content?.trim() || m.error) return;
  if (!force && m.marks?.some((x) => x.ai)) return;
  const key = kpJobKey(convId, index);
  if (kpRunning.has(key) || kpQueue.some((j) => kpJobKey(j.convId, j.index) === key)) return;
  kpQueue.push({ convId, index });
  renderToc();
  runKpQueue();
}

async function runKpQueue() {
  if (kpRunning.size || abortCtrl) return; // une demande à la fois, jamais pendant une réponse
  const job = kpQueue.shift();
  if (!job) return;
  const key = kpJobKey(job.convId, job.index);
  kpRunning.add(key);
  renderToc();
  try {
    await fetchKeypoints(job);
  } catch (err) {
    const conv = state.conversations.find((c) => c.id === job.convId);
    const n = conv ? conv.messages.slice(0, job.index).filter((m) => m.role === "user").length : "?";
    showBanner(t("Points clés de la question {n} : {msg}", { n, msg: err.message }));
  } finally {
    kpRunning.delete(key);
    renderToc();
    renderStats();
    runKpQueue();
  }
}

async function fetchKeypoints({ convId, index }) {
  const conv = state.conversations.find((c) => c.id === convId);
  const m = conv?.messages[index];
  if (!m) return;
  let q = index - 1;
  while (q >= 0 && conv.messages[q].role !== "user") q--;
  const provider = els.provider.value;
  const model = els.model.value.trim();
  if (!model) throw new Error(t("choisis un modèle."));
  const res = await fetch("/api/keypoints", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-UI-Lang": lang },
    body: JSON.stringify({ provider, model, question: conv.messages[q]?.content || "", answer: m.content }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || t("Erreur HTTP {status}", { status: res.status }));
  if (conv.messages[index] !== m) return; // la réponse a été régénérée entretemps

  // Position de chaque citation dans le texte affiché (rendu hors écran, même calcul que les repères).
  const probe = document.createElement("div");
  probe.innerHTML = renderMarkdown(m.content);
  const marks = data.items.map((it) => {
    const found = anchorFor(probe, it.quote, it.title);
    return { id: uid(), level: 2, ai: true, text: it.title, quote: found ? found.quote : "", pos: found ? found.loc.pos : 1e9 };
  });
  m.marks = [...(m.marks || []).filter((x) => !x.ai), ...marks].sort((a, b) => a.pos - b.pos);
  const usedModel = data.model || model;
  m.kpMeta = { model: usedModel, provider, usage: data.usage, price: priceFor(provider, usedModel) || undefined };
  save();
  if (current()?.id === convId) rerenderMessage(index);
}

// Retrouve l'endroit d'un point clé dans la réponse. Citation exacte d'abord ; sinon (petits
// modèles qui reformulent), la phrase qui partage le plus de mots avec la citation et le titre.
function anchorFor(root, quote, title) {
  if (quote) {
    const loc = locateQuote(root, quote);
    if (loc) return { quote: quote.replace(/\s+/g, " ").trim(), loc };
  }
  const words = (t) => fold(t).match(/[\p{L}\p{N}]{4,}/gu) || [];
  const target = new Set(words(`${quote || ""} ${title || ""}`));
  if (!target.size) return null;
  let best = "", bestScore = 0;
  for (const el of root.querySelectorAll("p, li, h1, h2, h3, h4, blockquote, td")) {
    if (el.querySelector("p, li, blockquote")) continue; // seulement les blocs de texte « feuilles »
    for (const sentence of el.textContent.split(/(?<=[.!?:;])\s+/)) {
      const w = new Set(words(sentence));
      let hit = 0;
      for (const x of target) if (w.has(x)) hit++;
      const score = hit / target.size;
      if (score > bestScore) { bestScore = score; best = sentence; }
    }
  }
  if (bestScore < 0.3) return null;
  const q = best.trim().split(/\s+/).slice(0, 12).join(" ");
  const loc = locateQuote(root, q);
  return loc ? { quote: q, loc } : null;
}

els.kpAutoBtn.addEventListener("click", () => {
  state.prefs.autoKeypoints = !state.prefs.autoKeypoints;
  save();
  renderToc();
  // Activation : on complète aussi les réponses déjà présentes dans cette conversation.
  const conv = current();
  if (state.prefs.autoKeypoints && conv) conv.messages.forEach((m, i) => enqueueKeypoints(conv.id, i));
});

// Barre flottante qui apparaît quand on sélectionne du texte dans une réponse.
let selInfo = null;
function hideSelToolbar() {
  els.selToolbar.hidden = true;
  els.selToolbar.classList.remove("naming");
  selInfo = null;
}
const isTouch = () => matchMedia("(pointer: coarse)").matches;

function onSelectionEnd() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return hideSelToolbar();
  const range = sel.getRangeAt(0);
  const el = (n) => (n.nodeType === 1 ? n : n.parentElement);
  const bubbleA = el(range.startContainer)?.closest(".msg.assistant .bubble");
  const bubbleB = el(range.endContainer)?.closest(".msg.assistant .bubble");
  if (!bubbleA || bubbleA !== bubbleB) return hideSelToolbar();
  const index = Number(bubbleA.closest(".msg").dataset.index);
  const conv = current();
  if (abortCtrl && index === conv.messages.length - 1) return hideSelToolbar(); // réponse en cours
  const quote = sel.toString();
  if (!quote.trim()) return hideSelToolbar();
  selInfo = { index, quote, range: range.cloneRange() };
  const r = range.getBoundingClientRect();
  els.selToolbar.hidden = false;
  const w = els.selToolbar.offsetWidth;
  const h = els.selToolbar.offsetHeight;
  const left = Math.min(window.innerWidth - w / 2 - 8, Math.max(w / 2 + 8, r.left + r.width / 2));
  // Sur écran tactile, le menu natif (Copier…) s'affiche au-dessus : on se place en dessous.
  const below = isTouch() || r.top - h - 10 <= 8;
  const top = below ? Math.min(window.innerHeight - h - 8, r.bottom + 12) : r.top - h - 10;
  els.selToolbar.style.left = `${left}px`;
  els.selToolbar.style.top = `${top}px`;
}

// Bouton « Copier » de chaque bloc de code
els.messages.addEventListener("click", (e) => {
  const btn = e.target.closest(".code-copy");
  if (btn) copy(btn.closest(".code-block").querySelector("code").textContent, btn);
});

els.messages.addEventListener("mouseup", () => setTimeout(onSelectionEnd, 0));
els.messages.addEventListener("keyup", (e) => { if (e.shiftKey) onSelectionEnd(); });
els.messages.addEventListener("scroll", () => { if (!selInfo?.naming) hideSelToolbar(); });
let selTimer = 0;
document.addEventListener("selectionchange", () => {
  if (selInfo?.naming) return; // saisie du titre en cours : la sélection est déjà mémorisée
  if (window.getSelection()?.isCollapsed) return hideSelToolbar();
  // Écran tactile : pas de mouseup fiable, on attend que la sélection se stabilise.
  if (isTouch()) { clearTimeout(selTimer); selTimer = setTimeout(onSelectionEnd, 450); }
});
els.selToolbar.addEventListener("mousedown", (e) => { if (e.target !== els.selTitle) e.preventDefault(); }); // garde la sélection
els.selToolbar.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn || !selInfo) return;
  if (btn.dataset.act === "name") {
    // « Nommer… » : l'utilisateur écrit lui-même le titre affiché dans le sommaire.
    selInfo.naming = true;
    els.selToolbar.classList.add("naming");
    els.selTitle.value = "";
    els.selTitle.focus();
    return;
  }
  if (btn.dataset.act === "cancel") { hideSelToolbar(); return; }
  if (btn.dataset.act === "ask") {
    // « Demander » : le passage part en citation au-dessus de la zone de saisie.
    const { index, range } = selInfo;
    const quote = wholeWords(range);
    window.getSelection().removeAllRanges();
    hideSelToolbar();
    setAskQuote({ text: quote.trim(), from: index, conv: current()?.id });
    els.input.focus();
    return;
  }
  if (!btn.dataset.level) return;
  const { index, quote, naming } = selInfo;
  const custom = naming ? els.selTitle.value : "";
  if (naming && !custom.trim()) { els.selTitle.focus(); return; }
  window.getSelection().removeAllRanges();
  hideSelToolbar();
  addMark(index, quote, Number(btn.dataset.level), custom);
});
els.selTitle.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); els.selToolbar.querySelector(".sel-form button[data-level]").click(); }
  else if (e.key === "Escape") hideSelToolbar();
});
// Étend la sélection aux mots entiers : « rer. Par exemple » devient « gérer. Par exemple ».
function wholeWords(range) {
  const r = range.cloneRange();
  const isWord = (c) => !!c && /[\p{L}\p{N}'’-]/u.test(c);
  const sc = r.startContainer;
  if (sc.nodeType === 3) { let o = r.startOffset; while (o > 0 && isWord(sc.data[o - 1]) && isWord(sc.data[o])) o--; r.setStart(sc, o); }
  const ec = r.endContainer;
  if (ec.nodeType === 3) { let o = r.endOffset; while (o < ec.data.length && isWord(ec.data[o]) && isWord(ec.data[o - 1])) o++; r.setEnd(ec, o); }
  return r.toString().trim();
}

function setAskQuote(q) {
  askQuote = q;
  els.quoteBar.hidden = !q;
  els.quoteText.textContent = q ? q.text.replace(/\s+/g, " ") : "";
  els.input.placeholder = q ? t("Pose ta question sur ce passage…") : t("Pose ta question…");
}
els.quoteClear.addEventListener("click", () => { setAskQuote(null); els.input.focus(); });
els.quoteBar.addEventListener("click", (e) => { if (!e.target.closest("button") && askQuote) showQuote(askQuote); });

// Retrouve le passage cité dans la réponse (même si la conversation a été réorganisée)
// et le surligne un instant.
function showQuote(quote) {
  const bubbles = [...els.messages.querySelectorAll(".msg.assistant .bubble")];
  const first = bubbles.find((b) => Number(b.closest(".msg").dataset.index) === quote.from);
  const order = first ? [first, ...bubbles.filter((b) => b !== first)] : bubbles;
  for (const b of order) {
    const loc = locateQuote(b, quote.text);
    if (!loc) continue;
    const startNode = loc.nodes.findLast((n) => n.start <= loc.start);
    const endNode = loc.nodes.findLast((n) => n.start < loc.end);
    const range = document.createRange();
    range.setStart(startNode.node, loc.start - startNode.start);
    range.setEnd(endNode.node, loc.end - endNode.start);
    const target = range.startContainer.parentElement;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    if (window.CSS?.highlights && window.Highlight) {
      CSS.highlights.set("ask-quote", new Highlight(range));
      clearTimeout(showQuote.t);
      showQuote.t = setTimeout(() => CSS.highlights.delete("ask-quote"), 2200);
    } else flash(b.closest(".msg"));
    return;
  }
  showBanner(t("Le passage cité n'est plus dans la conversation."));
}
els.messages.addEventListener("click", (e) => {
  const q = e.target.closest(".msg-quote");
  if (!q) return;
  const m = current()?.messages[Number(q.closest(".msg").dataset.index)];
  if (m?.quote) showQuote(m.quote);
});

let tocRaf = 0;
els.messages.addEventListener("scroll", () => {
  if (!tocRaf) tocRaf = requestAnimationFrame(() => { tocRaf = 0; updateTocActive(); });
});
els.tocBtn.addEventListener("click", () => {
  if (isNarrow()) {
    // Petit écran : le sommaire s'ouvre en panneau par-dessus la conversation.
    tocOpenNarrow = els.toc.hidden;
    if (tocOpenNarrow && isPhone()) setSidebar(false);
    renderToc();
    updateBackdrop();
    return;
  }
  state.prefs.tocHidden = !els.toc.hidden;
  save();
  renderToc();
});

function renderAll() {
  if (askQuote && askQuote.conv !== current()?.id) setAskQuote(null); // citation d'une autre conversation
  renderSidebar();
  renderMessages();
  if (!els.findBar.hidden) {
    // Changement de conversation : la recherche se ferme ; sinon elle est relancée sur le nouveau contenu.
    if (current()?.id !== find.convId || !current()?.messages.length) closeFind();
    else runFind(false);
  }
  find.convId = current()?.id;
  renderToc();
  renderStats();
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
// Le passage cité est envoyé au modèle en citation Markdown, avant la question.
function withQuote(content, quote) {
  if (!quote?.text) return content;
  const cited = quote.text.trim().split(/\n/).map((l) => `> ${l}`).join("\n");
  return `${t("À propos de ce passage de ta réponse :")}\n${cited}\n\n${content}`;
}

async function sendMessage(text, attachments = [], quote = null) {
  const model = els.model.value.trim();
  if (!model) { showBanner(t("Choisis ou saisis un nom de modèle.")); els.model.focus(); return false; }
  rememberModel();

  const conv = current() || newConversation();
  if (text != null) {
    const msg = { role: "user", content: text };
    if (attachments.length) msg.attachments = attachments;
    if (quote) msg.quote = quote;
    conv.messages.push(msg);
    if (conv.title === "Nouvelle conversation" || conv.title === "New conversation") conv.title = (text || attachments[0]?.name || "Conversation").slice(0, 60);
  }
  conv.system = els.system.value;
  conv.updatedAt = Date.now();
  // Les messages en erreur ne sont pas renvoyés au modèle.
  const history = conv.messages
    .filter((m) => !m.error || m.content)
    .map(({ role, content, attachments: att, quote }) => ({ role, content: withQuote(content, quote), attachments: att }));

  const provider = els.provider.value;
  const reply = { role: "assistant", content: "", thinking: "", model, provider };
  conv.messages.push(reply);
  save();
  renderAll();

  // Élément du message en cours de génération
  const node = els.messages.lastElementChild;
  node.innerHTML = "";
  const thinkingEl = document.createElement("details");
  thinkingEl.className = "thinking";
  thinkingEl.innerHTML = `<summary>${t("Réflexion…")}</summary><div class="body"></div>`;
  thinkingEl.hidden = true;
  const bubble = document.createElement("div");
  bubble.className = "bubble cursor";
  const live = document.createElement("div");
  live.className = "meta";
  node.append(thinkingEl, bubble, live);

  setBusy(true);
  abortCtrl = new AbortController();
  const t0 = performance.now();
  let tFirst = null;
  let raf = 0;
  const paint = () => {
    raf = 0;
    if (reply.thinking) { thinkingEl.hidden = false; thinkingEl.querySelector(".body").textContent = reply.thinking; }
    bubble.innerHTML = renderMarkdown(reply.content);
    scrollToBottom();
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
  // Chronomètre affiché pendant la génération
  const tick = setInterval(() => {
    live.textContent = `${model} · ${tFirst == null ? t("en attente de la réponse") : t("génération")} · ${fmtSec(performance.now() - t0)}`;
  }, 100);

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-UI-Lang": lang },
      body: JSON.stringify({ provider, model, system: conv.system, effort: els.effort.value, messages: history }),
      signal: abortCtrl.signal,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || t("Erreur HTTP {status}", { status: res.status }));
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
        if ((ev.type === "text" || ev.type === "thinking") && tFirst == null) tFirst = performance.now();
        if (ev.type === "text") reply.content += ev.text;
        else if (ev.type === "thinking") reply.thinking += ev.text;
        else if (ev.type === "notice") reply.notice = (reply.notice ? reply.notice + " " : "") + ev.message;
        else if (ev.type === "error") reply.error = ev.message;
        else if (ev.type === "done") { reply.usage = ev.usage; if (ev.model) reply.model = ev.model; }
        schedule();
      }
    }
  } catch (err) {
    if (err.name === "AbortError") reply.notice = t("Génération arrêtée.");
    else reply.error = err.message || String(err);
  } finally {
    clearInterval(tick);
    cancelAnimationFrame(raf);
    reply.timing = { first: tFirst == null ? null : Math.round(tFirst - t0), total: Math.round(performance.now() - t0) };
    // Le prix est mémorisé avec la réponse, pour que le coût reste juste si les tarifs changent.
    const price = priceFor(provider, reply.model);
    if (price) reply.price = price;
    abortCtrl = null;
    setBusy(false);
    if (!reply.thinking) delete reply.thinking;
    save();
    renderAll();
    const owner = state.conversations.find((c) => c.messages.includes(reply));
    if (state.prefs.autoKeypoints && owner) enqueueKeypoints(owner.id, owner.messages.indexOf(reply));
    runKpQueue(); // reprend les points clés mis en attente pendant la réponse
  }
  return true;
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
// Pièces jointes : bouton 📎, glisser-déposer, coller
// ---------------------------------------------------------------------------
const MAX_TEXT_CHARS = 300_000;
const MAX_IMAGE_SIDE = 1568; // au-delà, les images sont réduites (taille utile pour les modèles)
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|css|js|mjs|cjs|ts|tsx|jsx|py|rb|php|java|kt|c|h|cpp|hpp|cs|go|rs|swift|sh|bat|ps1|sql|yaml|yml|toml|ini|cfg|conf|log|env|srt|vtt|tex)$/i;

async function addFiles(files) {
  for (const f of files) {
    try {
      if (f.type.startsWith("image/")) {
        pending.push(await readImage(f));
      } else if (f.type.startsWith("text/") || /json|xml|javascript|yaml|csv/.test(f.type) || TEXT_EXT.test(f.name)) {
        const text = await f.text();
        if (text.length > MAX_TEXT_CHARS) {
          showBanner(t("« {name} » est trop long ({n} caractères, maximum {max}).", { name: f.name, n: intFmt.format(text.length), max: intFmt.format(MAX_TEXT_CHARS) }));
          continue;
        }
        pending.push({ kind: "text", name: f.name, text, size: f.size });
      } else {
        showBanner(t("« {name} » n'est pas pris en charge : seulement les images et les fichiers texte (code, Markdown, CSV, JSON…).", { name: f.name }));
      }
    } catch (err) {
      showBanner(t("Impossible de lire « {name} » : {msg}", { name: f.name, msg: err.message }));
    }
  }
  renderPending();
}

// Réduit l'image si besoin et la convertit en JPEG (ou garde le PNG/GIF/WebP s'il est petit).
async function readImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const keep = scale === 1 && file.size < 1_000_000 && ["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type);
  let dataUrl;
  if (keep) {
    dataUrl = await new Promise((ok, ko) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = () => ko(r.error);
      r.readAsDataURL(file);
    });
  } else {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; // fond blanc pour les images transparentes
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  }
  bitmap.close?.();
  const [, mediaType, data] = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
  return { kind: "image", name: file.name || "image", mediaType, data };
}

function renderPending() {
  els.attachBar.hidden = pending.length === 0;
  els.attachBar.innerHTML = "";
  pending.forEach((a, i) => {
    const chip = document.createElement("span");
    chip.className = "pending-chip";
    if (a.kind === "image") {
      const img = document.createElement("img");
      img.src = `data:${a.mediaType};base64,${a.data}`;
      img.alt = "";
      chip.appendChild(img);
    }
    const name = document.createElement("span");
    name.textContent = a.kind === "image" ? a.name : `📄 ${a.name} · ${fmtSize(a.size)}`;
    const rm = document.createElement("button");
    rm.type = "button";
    rm.textContent = "✕";
    rm.title = t("Retirer");
    rm.addEventListener("click", () => { pending.splice(i, 1); renderPending(); });
    chip.append(name, rm);
    els.attachBar.appendChild(chip);
  });
}

els.attachBtn.addEventListener("click", () => els.fileInput.click());
els.fileInput.addEventListener("change", () => { addFiles([...els.fileInput.files]); els.fileInput.value = ""; });
els.input.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); addFiles(files); }
});
let dragDepth = 0;
els.main.addEventListener("dragenter", (e) => {
  if (![...e.dataTransfer.types].includes("Files")) return;
  e.preventDefault();
  dragDepth++;
  els.dropOverlay.hidden = false;
});
els.main.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("Files")) e.preventDefault(); });
els.main.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; els.dropOverlay.hidden = true; } });
els.main.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  els.dropOverlay.hidden = true;
  if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]);
});

// ---------------------------------------------------------------------------
// Dictée vocale (API Web Speech, disponible dans Chrome et Edge)
// ---------------------------------------------------------------------------
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;
if (!SpeechRec) {
  els.micBtn.disabled = true;
  els.micBtn.title = t("Dictée non disponible dans ce navigateur (utilise Chrome ou Edge)");
}
els.micBtn.addEventListener("click", () => {
  if (recognizer) { recognizer.stop(); return; }
  recognizer = new SpeechRec();
  recognizer.lang = lang === "fr" ? "fr-FR" : navigator.language || "en-US";
  recognizer.interimResults = true;
  recognizer.continuous = true;
  const base = els.input.value.trim();
  recognizer.onresult = (e) => {
    let said = "";
    for (const r of e.results) said += r[0].transcript;
    els.input.value = (base ? base + " " : "") + said.trim();
    autoGrow();
  };
  recognizer.onerror = (e) => {
    const msg = { "not-allowed": t("accès au micro refusé"), "no-speech": t("aucune parole détectée"), network: t("service de reconnaissance injoignable") }[e.error] || e.error;
    showBanner(t("Dictée : {msg}.", { msg }));
  };
  recognizer.onend = () => { recognizer = null; els.micBtn.classList.remove("recording"); els.input.focus(); };
  recognizer.start();
  els.micBtn.classList.add("recording");
});

// ---------------------------------------------------------------------------
// Bibliothèque de prompts
// ---------------------------------------------------------------------------
let editingPromptId = null;

function renderPrompts() {
  els.promptList.innerHTML = "";
  if (!state.prompts.length) {
    els.promptList.innerHTML = `<p class="muted">${t("Aucun prompt enregistré pour l'instant.")}</p>`;
    return;
  }
  for (const p of state.prompts) {
    const row = document.createElement("div");
    row.className = "prompt-item";
    row.innerHTML = `<button type="button" class="use"><strong></strong><span></span></button>
      <button type="button" class="act" data-act="edit" title="${t("Modifier")}">✎</button>
      <button type="button" class="act" data-act="del" title="${t("Supprimer")}">✕</button>`;
    row.querySelector("strong").textContent = p.title;
    row.querySelector(".use span").textContent = p.text.slice(0, 140);
    row.querySelector(".use").addEventListener("click", () => {
      const cur = els.input.value;
      els.input.value = cur ? `${cur}\n${p.text}` : p.text;
      els.promptsDlg.close();
      autoGrow();
      els.input.focus();
      els.input.setSelectionRange(els.input.value.length, els.input.value.length);
    });
    row.querySelector('[data-act="edit"]').addEventListener("click", () => {
      editingPromptId = p.id;
      els.promptTitle.value = p.title;
      els.promptText.value = p.text;
      els.promptFormTitle.textContent = t("Modifier le prompt");
      els.promptCancelEdit.hidden = false;
      els.promptTitle.focus();
    });
    row.querySelector('[data-act="del"]').addEventListener("click", () => {
      if (!confirm(t("Supprimer le prompt « {title} » ?", { title: p.title }))) return;
      state.prompts = state.prompts.filter((x) => x.id !== p.id);
      save();
      renderPrompts();
    });
    els.promptList.appendChild(row);
  }
}

function resetPromptForm() {
  editingPromptId = null;
  els.promptForm.reset();
  els.promptFormTitle.textContent = t("Nouveau prompt");
  els.promptCancelEdit.hidden = true;
}

els.promptsBtn.addEventListener("click", () => { resetPromptForm(); renderPrompts(); els.promptsDlg.showModal(); });
els.promptFromInput.addEventListener("click", () => {
  els.promptText.value = els.input.value;
  if (!els.promptTitle.value) els.promptTitle.value = els.input.value.trim().split("\n")[0].slice(0, 40);
  els.promptTitle.focus();
});
els.promptCancelEdit.addEventListener("click", resetPromptForm);
els.promptForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const title = els.promptTitle.value.trim();
  const text = els.promptText.value;
  if (!title || !text.trim()) return;
  const existing = state.prompts.find((p) => p.id === editingPromptId);
  if (existing) Object.assign(existing, { title, text });
  else state.prompts.unshift({ id: uid(), title, text });
  save();
  resetPromptForm();
  renderPrompts();
});

// ---------------------------------------------------------------------------
// Prix saisis à la main (fournisseurs qui ne donnent pas leurs tarifs)
// ---------------------------------------------------------------------------
let priceKey = null;
function openPriceDialog(provider, model) {
  priceKey = `${provider}/${model}`;
  const p = state.prefs.prices[priceKey] || priceFor(provider, model);
  els.priceModel.textContent = model;
  els.priceIn.value = p ? p.input : "";
  els.priceOut.value = p ? p.output : "";
  els.priceDlg.showModal();
  els.priceIn.focus();
}
els.priceForm.addEventListener("submit", (e) => {
  e.preventDefault();
  state.prefs.prices[priceKey] = { input: Number(els.priceIn.value), output: Number(els.priceOut.value) };
  save();
  els.priceDlg.close();
  renderAll();
});
els.priceClear.addEventListener("click", () => {
  delete state.prefs.prices[priceKey];
  save();
  els.priceDlg.close();
  renderAll();
});

for (const btn of document.querySelectorAll("dialog [data-close]")) {
  btn.addEventListener("click", () => btn.closest("dialog").close());
}

// ---------------------------------------------------------------------------
// Export Markdown
// ---------------------------------------------------------------------------
function exportMarkdown() {
  const conv = current();
  if (!conv || !conv.messages.length) { showBanner(t("Rien à exporter : la conversation est vide.")); return; }
  const lines = [`# ${conv.title}`, "", t("_Exporté le {date}_", { date: new Date().toLocaleString(locale) }), ""];
  if (conv.system?.trim()) lines.push(t("> **Prompt système :** ") + conv.system.trim().replace(/\n/g, "\n> "), "");
  const toc = tocEntries();
  if (toc.length > 1) {
    lines.push(t("## Sommaire"), "");
    for (const e of toc) {
      if (e.type === "q") lines.push(`${e.n}. [${e.title.replace(/[[\]]/g, "")}](#question-${e.n})`);
      else lines.push(`${e.level === 1 ? "   - **" : "      - "}${e.title}${e.level === 1 ? "**" : ""}`);
    }
    lines.push("");
  }
  if (conv.aiToc?.items?.length) {
    lines.push(t("## Sommaire IA ({mode}, {model})", { mode: OUTLINE_LABELS[conv.aiToc.mode] || "", model: conv.aiToc.model }), "");
    let ch = 0, sec = 0;
    for (const it of conv.aiToc.items) {
      if (it.level === 1) { ch++; sec = 0; lines.push(`${ch}. **${it.title}**`); }
      else { sec++; lines.push(`   ${ch}.${sec}. ${it.title}`); }
    }
    lines.push("");
  }
  let qn = 0;
  for (const m of conv.messages) {
    if (m.role === "user") {
      qn++;
      lines.push(`<a id="question-${qn}"></a>`, "", `## Question ${qn}`, "");
      if (m.attachments?.length) lines.push(t("_Pièces jointes : {list}_", { list: m.attachments.map((a) => a.name).join(", ") }), "");
      if (m.quote?.text) lines.push(m.quote.text.trim().split(/\n/).map((l) => `> ${l}`).join("\n"), "");
      lines.push(m.content || "", "");
    } else {
      const extra = [m.model, m.usage && costOf(m) ? fmtCost(costOf(m)) : null].filter(Boolean).join(" · ");
      lines.push(`## Assistant${extra ? ` (${extra})` : ""}`, "");
      if (m.content) lines.push(m.content, "");
      if (m.error) lines.push(t("> Erreur : {msg}", { msg: m.error }), "");
    }
  }
  const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = (conv.title.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "conversation") + ".md";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------------------
// Markdown minimal (le HTML est échappé d'abord : aucun HTML du modèle n'est exécuté)
// ---------------------------------------------------------------------------
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------------------------------------------------------------------------
// Coloration syntaxique légère (sans bibliothèque externe)
// ---------------------------------------------------------------------------
const CODE_KEYWORDS = new Set((
  "if else elif for while do return function def class import from export default const let var new try catch " +
  "finally throw throws raise with as in of is not and or pass break continue switch case async await yield lambda " +
  "public private protected static final void int float double bool boolean string char long short byte struct enum " +
  "interface extends implements package fn mut impl use pub match loop where type typeof instanceof delete " +
  "select insert update into values create table drop alter join left right inner outer on group by order having " +
  "limit distinct null true false none nil undefined this self super echo then fi esac done begin end func go " +
  "defer chan map range val object when trait override abstract virtual namespace using template auto include"
).split(" "));
const HASH_COMMENT_LANGS = /^(py|python|sh|bash|shell|zsh|console|rb|ruby|yaml|yml|toml|ps1|powershell|r|perl|pl|dockerfile|makefile|ini|conf|cfg|env|nginx)$/;
const DASH_COMMENT_LANGS = /^(sql|mysql|postgresql|psql|sqlite|lua|haskell|hs)$/;
const R_BLOCK = /\/\*[\s\S]*?\*\//.source;
const R_SLASH = /\/\/[^\n]*/.source;
const R_HASH = /#[^\n]*/.source;
const R_DASH = /--[^\n]*/.source;
const R_STR = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/.source;
const R_NUM = /\b\d[\d_]*(?:\.\d+)?\b/.source;
const R_ID = /[A-Za-z_$][\w$]*/.source;

function highlightCode(code, lang) {
  if (/^(html?|xml|svg|xhtml)$/.test(lang)) return highlightMarkup(code);
  const hash = HASH_COMMENT_LANGS.test(lang);
  const dash = DASH_COMMENT_LANGS.test(lang);
  const comments = [];
  if (!hash && !dash) comments.push(R_BLOCK, R_SLASH);
  if (hash) comments.push(R_HASH);
  if (dash) comments.push(R_DASH, R_BLOCK);
  const re = new RegExp(`(${comments.join("|")})|(${R_STR})|(${R_NUM})|(${R_ID})`, "g");
  const caseless = dash; // SQL : mots-clés en majuscules ou minuscules
  let out = "";
  let last = 0;
  let m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const [tok, comment, str, num, id] = m;
    let cls = comment ? "c" : str ? "s" : num ? "n" : "";
    if (id) {
      if (CODE_KEYWORDS.has(caseless ? id.toLowerCase() : id)) cls = "k";
      else if (/^\s*\(/.test(code.slice(re.lastIndex, re.lastIndex + 40))) cls = "f";
      else if (/^[A-Z][a-z0-9]\w*$/.test(id) && !caseless) cls = "t";
    }
    out += cls ? `<span class="tok-${cls}">${esc(tok)}</span>` : esc(tok);
    last = re.lastIndex;
  }
  return out + esc(code.slice(last));
}

function highlightMarkup(code) {
  const re = /(<!--[\s\S]*?-->)|(<\/?[A-Za-z][\w:-]*)|(\s[\w:-]+)(?==)|("[^"\n]*"|'[^'\n]*')/g;
  let out = "";
  let last = 0;
  let m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const cls = m[1] ? "c" : m[2] ? "k" : m[3] ? "a" : "s";
    out += `<span class="tok-${cls}">${esc(m[0])}</span>`;
    last = re.lastIndex;
  }
  return out + esc(code.slice(last));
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
      html += `<div class="code-block"><div class="code-head"><span class="lang">${esc(fence[1] || "code")}</span>`
        + `<button type="button" class="code-copy">${t("Copier")}</button></div>`
        + `<pre><code>${highlightCode(body.join("\n"), fence[1].toLowerCase())}</code></pre></div>`;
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
      // Une liste numérotée garde le numéro écrit par le modèle (« 3. » reste 3, même après un paragraphe).
      const start = ordered ? parseInt(line, 10) : 1;
      html += ordered ? (start !== 1 ? `<ol start="${start}">` : "<ol>") : "<ul>";
      const sameKind = (l) => listRe.test(l) && /^\s*\d/.test(l) === ordered;
      while (i < lines.length) {
        if (sameKind(lines[i])) {
          html += `<li>${inline(lines[i].match(listRe)[2])}</li>`;
          i++;
          continue;
        }
        // Lignes vides entre deux éléments : la liste continue (liste « aérée »).
        let j = i;
        while (j < lines.length && !lines[j].trim()) j++;
        if (j > i && j < lines.length && sameKind(lines[j])) { i = j; continue; }
        break;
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
els.composer.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = els.input.value.trim();
  if ((!text && !pending.length) || abortCtrl) return;
  if (recognizer) recognizer.stop();
  const attachments = pending;
  const quote = askQuote && { text: askQuote.text, from: askQuote.from };
  const quoteState = askQuote;
  els.input.value = "";
  pending = [];
  setAskQuote(null);
  renderPending();
  autoGrow();
  const sent = await sendMessage(text, attachments, quote);
  if (sent === false) { els.input.value = text; pending = attachments; setAskQuote(quoteState); renderPending(); autoGrow(); }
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
els.newChat.addEventListener("click", () => {
  // Réutilise une conversation encore vide plutôt que d'en empiler plusieurs.
  const blank = state.conversations.find((c) => c.messages.length === 0);
  if (blank) { state.currentId = blank.id; blank.updatedAt = Date.now(); save(); } else newConversation(); els.search.value = ""; renderAll(); els.input.focus(); });
els.search.addEventListener("input", renderSidebar);
els.exportBtn.addEventListener("click", exportMarkdown);
els.provider.addEventListener("change", () => onProviderChange());
els.model.addEventListener("change", rememberModel);
els.effort.addEventListener("change", () => { state.prefs.effort = els.effort.value; save(); });
els.toggleSystem.addEventListener("click", () => { els.systemPanel.hidden = !els.systemPanel.hidden; if (!els.systemPanel.hidden) els.system.focus(); });
function setSidebar(open) {
  els.sidebar.classList.toggle("collapsed", !open);
  els.openSidebar.hidden = open;
  // Sur téléphone, la barre latérale est un panneau temporaire : on ne mémorise pas son état.
  if (!isPhone()) { state.prefs.sidebarClosed = !open; save(); }
  if (open && isPhone() && tocOpenNarrow) { tocOpenNarrow = false; renderToc(); }
  updateBackdrop();
}

// ---------------------------------------------------------------------------
// Petits écrans : barre latérale et sommaire en panneaux par-dessus la conversation
// ---------------------------------------------------------------------------
function isNarrow() { return window.innerWidth < 900; }
function isPhone() { return window.innerWidth < 760; }
var tocOpenNarrow = false; // var : utilisé par renderToc avant cette ligne

function updateBackdrop() {
  const sideOpen = isPhone() && !els.sidebar.classList.contains("collapsed");
  const tocOpen = isNarrow() && !els.toc.hidden;
  els.backdrop.hidden = !(sideOpen || tocOpen);
}
function closeDrawers() {
  if (isPhone() && !els.sidebar.classList.contains("collapsed")) setSidebar(false);
  if (isNarrow() && tocOpenNarrow) { tocOpenNarrow = false; renderToc(); }
  updateBackdrop();
}
els.backdrop.addEventListener("click", closeDrawers);
els.tocClose.addEventListener("click", () => {
  if (isNarrow()) { closeDrawers(); return; }
  state.prefs.tocHidden = true; save(); renderToc();
});
// Choisir une conversation ou en créer une referme la barre latérale sur téléphone.
els.convList.addEventListener("click", (e) => {
  if (isPhone() && e.target.closest(".conv") && !e.target.closest("button, input")) setSidebar(false);
});
els.newChat.addEventListener("click", () => { if (isPhone()) setSidebar(false); });
let wasNarrow = isNarrow();
window.addEventListener("resize", () => {
  if (isNarrow() !== wasNarrow) { wasNarrow = isNarrow(); tocOpenNarrow = false; renderToc(); }
  updateBackdrop();
});
els.toggleSidebar.addEventListener("click", () => setSidebar(false));
els.openSidebar.addEventListener("click", () => setSidebar(true));
if (state.prefs.sidebarClosed || window.innerWidth < 760) { els.sidebar.classList.add("collapsed"); els.openSidebar.hidden = false; }

els.searchToggle.addEventListener("click", () => {
  els.searchWrap.hidden = !els.searchWrap.hidden;
  if (els.searchWrap.hidden) { els.search.value = ""; renderSidebar(); } else els.search.focus();
});
els.search.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { els.search.value = ""; els.searchWrap.hidden = true; renderSidebar(); }
});

els.modelBtn.addEventListener("click", (e) => { e.stopPropagation(); setModelPop(els.modelPop.hidden); });
els.modelPop.addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", () => setModelPop(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setModelPop(false); });
els.model.addEventListener("input", updateModelBtn);
els.system.addEventListener("input", () => {
  const conv = current();
  if (conv) conv.system = els.system.value;
  state.prefs.system = els.system.value;
  save();
});

renderAll();
initProviders().catch((err) => showBanner(t("Impossible de contacter le serveur : {msg}", { msg: err.message })));

// Bouton de langue (EN / FR), en bas de la barre latérale.
$("langBtn").textContent = lang === "fr" ? "EN" : "FR";
$("langBtn").addEventListener("click", () => setLang(lang === "fr" ? "en" : "fr"));
