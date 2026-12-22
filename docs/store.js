// Stockage des conversations dans IndexedDB (des centaines de Mo, au lieu d'environ 5 Mo
// pour localStorage). Chaque conversation est un enregistrement : une sauvegarde n'écrit que
// les conversations qui ont changé. Si IndexedDB est indisponible (certains modes privés),
// on revient à localStorage.

const DB_NAME = "llm-chatbot";
const DB_VERSION = 1;
const CONVS = "conversations";
const META = "meta";
const META_KEY = "main";
const DELAY = 250; // ms : plusieurs sauvegardes rapprochées n'en font qu'une

function req(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}
function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new DOMException("Transaction annulée", "AbortError"));
  });
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("IndexedDB indisponible"));
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(CONVS)) db.createObjectStore(CONVS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error("IndexedDB bloqué par un autre onglet"));
  });
}

// legacyKey : clé localStorage de l'ancienne version, copiée au premier lancement puis
// renommée en `${legacyKey}:sauvegarde` (gardée en secours, plus jamais relue).
export async function openStore({ legacyKey, onError }) {
  try {
    return await idbStore(await openDb(), legacyKey, onError);
  } catch (err) {
    console.warn("IndexedDB indisponible, retour à localStorage :", err);
    return localStore(legacyKey, onError);
  }
}

async function idbStore(db, legacyKey, onError) {

  const tx = db.transaction([CONVS, META], "readonly");
  const [meta, convs] = await Promise.all([req(tx.objectStore(META).get(META_KEY)), req(tx.objectStore(CONVS).getAll())]);

  let data = null;
  let migrated = false;
  if (meta) {
    const byId = new Map(convs.map((c) => [c.id, c]));
    // L'ordre de la liste est gardé dans meta.order ; une conversation absente de l'ordre va à la fin.
    const order = Array.isArray(meta.order) ? meta.order : [];
    const list = order.map((id) => byId.get(id)).filter(Boolean);
    for (const c of convs) if (!order.includes(c.id)) list.push(c);
    data = { conversations: list, currentId: meta.currentId ?? null, prefs: meta.prefs || {}, prompts: meta.prompts };
  } else {
    try { data = JSON.parse(localStorage.getItem(legacyKey)); } catch {}
    migrated = !!data;
  }

  // Dernière version écrite de chaque conversation (texte JSON), pour n'écrire que ce qui change.
  const written = new Map();
  if (!migrated) for (const c of data?.conversations || []) written.set(c.id, JSON.stringify(c));

  let latest = null;
  let timer = 0;
  let chain = Promise.resolve();

  async function write(state) {
    const t = db.transaction([CONVS, META], "readwrite");
    const cs = t.objectStore(CONVS);
    const seen = new Set();
    const next = new Map();
    for (const c of state.conversations) {
      seen.add(c.id);
      const json = JSON.stringify(c);
      next.set(c.id, json);
      if (written.get(c.id) !== json) cs.put(JSON.parse(json));
    }
    for (const id of written.keys()) if (!seen.has(id)) cs.delete(id);
    t.objectStore(META).put({
      order: state.conversations.map((c) => c.id),
      currentId: state.currentId,
      prefs: state.prefs,
      prompts: state.prompts,
    }, META_KEY);
    t.commit?.(); // valide sans attendre la fin du tour : utile quand la page se ferme
    await done(t);
    written.clear();
    for (const [id, json] of next) written.set(id, json);
  }

  let busy = false;
  // Sans écriture en cours, la transaction est ouverte tout de suite (dans le même tour) :
  // c'est ce qui la fait aboutir quand la page se ferme.
  function flush() {
    clearTimeout(timer);
    timer = 0;
    if (!latest) return chain;
    if (busy) { chain = chain.then(flush); return chain; }
    const state = latest;
    latest = null;
    busy = true;
    let p;
    try { p = write(state); } catch (err) { p = Promise.reject(err); }
    chain = p.catch((err) => onError?.(err)).finally(() => { busy = false; });
    return chain;
  }

  // La page se ferme ou passe en arrière-plan : on écrit tout de suite.
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });

  const store = {
    kind: "indexeddb",
    data,
    migrated,
    save(state) {
      latest = state;
      if (!timer) timer = setTimeout(flush, DELAY);
    },
    flush,
  };

  if (migrated) {
    // Copie immédiate des anciennes données ; l'original n'est renommé qu'une fois la copie réussie.
    latest = data;
    await flush();
    if (written.size === data.conversations?.length || !data.conversations?.length) {
      try {
        localStorage.setItem(`${legacyKey}:sauvegarde`, localStorage.getItem(legacyKey));
        localStorage.removeItem(legacyKey);
      } catch {}
    }
  }

  // Demande au navigateur de ne pas effacer ces données quand l'espace disque manque.
  navigator.storage?.persist?.().catch(() => {});
  return store;
}

function localStore(key, onError) {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(key)); } catch {}
  return {
    kind: "localstorage",
    data,
    migrated: false,
    save(state) {
      try { localStorage.setItem(key, JSON.stringify(state)); } catch (err) { onError?.(err); }
    },
    flush() { return Promise.resolve(); },
  };
}
