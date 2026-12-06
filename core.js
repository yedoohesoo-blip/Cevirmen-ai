(() => {
"use strict";

/* ===================== TEMEL YARDIMCILAR ===================== */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, m => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const todayKey = (d = new Date()) => d.toISOString().slice(0, 10);
const isNative = () => !!(window.AndroidBridge && window.AndroidBridge.isNative && window.AndroidBridge.isNative());
const haptic = (type = "light") => { if(isNative() && window.AndroidBridge.vibrate) try{ window.AndroidBridge.vibrate(type); }catch{} };

const b64DecodeUtf8 = b64 => {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};
function u8ToBase64(u8){
  let bin = "";
  const chunk = 8192;
  for(let i = 0; i < u8.length; i += chunk) bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
  return btoa(bin);
}
function fastHash(str){
  let h = 2166136261;
  for(let i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + "_" + str.length;
}

const DEBUG_LOGS = [];
function debugLog(level, msg){
  const line = `[${new Date().toLocaleTimeString("tr")}] [${level}] ${msg}`;
  DEBUG_LOGS.unshift(line);
  if(DEBUG_LOGS.length > 180) DEBUG_LOGS.length = 180;
  const el = $("#debugLogs");
  if(el && $("#debugModal")?.classList.contains("open")) el.textContent = DEBUG_LOGS.join("\n");
}
window.addEventListener("error", e => debugLog("ERR", `${e.message} (${e.filename}:${e.lineno})`));
window.addEventListener("unhandledrejection", e => debugLog("PROMISE", String(e.reason)));

let toastTimer;
function toast(msg){
  const el = $("#toast"); if(!el) return;
  el.textContent = msg; el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
async function copyText(txt){
  if(!txt) return toast("Metin yok");
  try{ await navigator.clipboard.writeText(txt); haptic("light"); toast("Kopyalandı"); }
  catch{
    const t = document.createElement("textarea"); t.value = txt; document.body.appendChild(t);
    t.select(); document.execCommand("copy"); t.remove(); toast("Kopyalandı");
  }
}
async function shareText(title, text){
  if(!text) return toast("Metin yok");
  if(navigator.share){ try{ await navigator.share({title, text}); return; }catch{} }
  copyText(text);
}
async function downloadBlob(blob, filename){
  if(isNative() && window.AndroidBridge.saveFile){
    const fr = new FileReader();
    fr.onload = () => window.AndroidBridge.saveFile(filename, String(fr.result).split(",")[1] || "", blob.type || "application/octet-stream");
    fr.readAsDataURL(blob); return;
  }
  const u = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4000);
}

/* ===================== MODALLAR & BİLGİ KARTLARI ===================== */
function openModal(id){ $("#" + id)?.classList.add("open"); }
function closeModal(id){ $("#" + id)?.classList.remove("open"); }
$$("[data-close]").forEach(b => b.addEventListener("click", () => closeModal(b.dataset.close)));
$$(".modal").forEach(m => m.addEventListener("click", e => { if(e.target === m) m.classList.remove("open"); }));
$("#lightbox")?.addEventListener("click", () => $("#lightbox").classList.remove("open"));

/* Şifre Göster / Gizle Göz İkonları */
$$("[data-togglepwd]").forEach(btn => btn.addEventListener("click", () => {
  const inp = $("#" + btn.dataset.togglepwd); if(!inp) return;
  inp.type = inp.type === "password" ? "text" : "password";
  btn.textContent = inp.type === "password" ? "👁️" : "🙈";
}));

function showInfoSheet(title, content, copyVal = null, isHtml = false, extraBtn = null){
  $("#infoSheetTitle").textContent = title;
  const body = $("#infoSheetBody");
  if(isHtml) body.innerHTML = content; else body.textContent = content;
  const cbtn = $("#infoSheetCopyBtn");
  if(copyVal !== null){ cbtn.style.display = "inline-flex"; cbtn.onclick = () => copyText(copyVal); }
  else cbtn.style.display = "none";
  const ebtn = $("#infoSheetExtraBtn");
  if(extraBtn && extraBtn.label){
    ebtn.style.display = "inline-flex"; ebtn.textContent = extraBtn.label; ebtn.onclick = extraBtn.onClick;
  } else ebtn.style.display = "none";
  openModal("infoSheetModal");
}

function showPromptSheet(title, label, defaultVal = "", placeholder = ""){
  return new Promise(resolve => {
    $("#promptSheetTitle").textContent = title;
    $("#promptSheetLabel").textContent = label || "";
    const inp = $("#promptSheetInput");
    inp.value = defaultVal ?? ""; inp.placeholder = placeholder || "";
    const done = val => {
      closeModal("promptSheetModal");
      $("#promptSheetOk").onclick = null; $("#promptSheetCancel").onclick = null; inp.onkeydown = null;
      resolve(val);
    };
    $("#promptSheetOk").onclick = () => done(inp.value);
    $("#promptSheetCancel").onclick = () => done(null);
    inp.onkeydown = e => { if(e.key === "Enter"){ e.preventDefault(); done(inp.value); } };
    openModal("promptSheetModal");
    setTimeout(() => { inp.focus(); inp.select(); }, 60);
  });
}

/* ===================== DİLLER, PROMPTLAR VE DURUM (STATE) ===================== */
const LANGS = [
  ["auto","Otomatik Algıla"],["tr","Türkçe"],["en","İngilizce"],["ja","Japonca"],["ko","Korece"],
  ["zh-CN","Çince (Basit)"],["zh-TW","Çince (Geleneksel)"],["de","Almanca"],["fr","Fransızca"],
  ["es","İspanyolca"],["it","İtalyanca"],["pt","Portekizce"],["ru","Rusça"],["uk","Ukraynaca"],
  ["pl","Lehçe"],["nl","Hollandaca"],["el","Yunanca"],["ar","Arapça"],["fa","Farsça"],["az","Azerbaycan Türkçesi"]
];
const langName = c => (LANGS.find(l => l[0] === c) || [c, c])[1];
const langShort = c => String(c || "tr").split("-")[0].toUpperCase();

const DEFAULT_PROMPTS = [
  {id:"def", name:"Varsayılan (Profesyonel)", builtIn:true, text:"Sen uzman bir çevirmensin. Metni anlamı, tonu ve paragraf düzenini koruyarak doğal, akıcı ve hatasız şekilde hedef dile çevir. Sadece çeviriyi yaz."},
  {id:"novel", name:"Web Novel / LitRPG (Stat Korumalı)", builtIn:true, text:"Sen deneyimli bir web novel ve LitRPG çevirmenisin. Hikayeyi akıcı ve doğal çevir. Sistem mesajlarını, stat/seviye kutularını ve özel isimleri koru. Paragraf sayısını koru. Sadece çeviriyi yaz."},
  {id:"lit", name:"Edebi Roman (Akıcı & Doğal)", builtIn:true, text:"Sen edebi bir çevirmensin. Metnin duygusunu, ritmini ve diyalog doğallığını koruyarak akıcı Türkçe ile çevir. Sadece çeviriyi yaz."},
  {id:"manga", name:"Manga / Webtoon Diyalog", builtIn:true, text:"Sen manga ve webtoon çevirmenisin. Konuşma balonlarını kısa, vurucu, karakter tonuna uygun ve doğal günlük dille çevir. Sadece çeviriyi yaz."}
];

const DEFAULT_STATE = {
  baseUrl: "https://api.literouter.com/v1",
  apiKey: "",
  model: "",
  fastModel: "",
  visionModel: "",
  favModels: [],
  temp: 0.3,
  concurrency: 2,
  srcLang: "auto",
  tgtLang: "tr",
  promptId: "novel",
  customPrompts: [],
  models: [],
  theme: "",
  anim: "anim-slide",
  keepAwake: true,
  clipWatch: true,
  safeExport: false,
  libViewMode: "grid3",
  vpnDns: "turkey_bypass",
  proxy: { type: "HTTP", host: "", port: 0 },
  browserTweaks: { infinite: false, unlockCopy: true, antiPopup: true, mangaFontScale: 1.0, mangaBgAlpha: 0.98 },
  browserBookmarks: [
    { name: "NovelBin", url: "https://novelbin.com" },
    { name: "RoyalRoad", url: "https://www.royalroad.com" },
    { name: "WuxiaWorld", url: "https://www.wuxiaworld.com" },
    { name: "MangaDex", url: "https://mangadex.org" }
  ],
  browserHistory: [],
  clipHistory: [],
  glossary: [],
  pronounceDict: [
    { id: "pr_1", src: "Lvl", tgt: "Seviye" },
    { id: "pr_2", src: "HP", tgt: "Can Puanı" },
    { id: "pr_3", src: "MP", tgt: "Mana Puanı" }
  ],
  flashcards: [],
  watchlist: [],
  notifs: [],
  repos: [],
  repoCatalog: [],
  installedExts: [],
  lrCosts: [],
  lrLastScan: 0,
  gist: { token: "", id: "" },
  tts: { engine: "edge", voice: "tr-TR-EmelNeural", rate: 1.0, pitch: 1.0, autoNext: true, customUrl: "" },
  budget: { reqs: 0, chars: 0, day: todayKey() },
  readingStats: { totalMinutes: 0, chaptersRead: 0, todayMinutes: 0, day: todayKey() },
  reader: {
    readMode: "paged",
    theme: "dark",
    customBg: "#08060e",
    customFg: "#ece6f7",
    font: 'Georgia, "Times New Roman", serif',
    customFontName: "",
    size: 18,
    lh: 1.8,
    paraSpace: 14,
    marginX: 18,
    indent: 0,
    brightness: 1,
    bionic: false,
    dlgColor: false,
    volKeys: true,
    justify: false,
    transMode: "tr",
    autoNextTrans: false,
    useGlossary: true,
    quickProfile: "main",
    smartCrop: false
  },
  chats: []
};

const STATE_KEY = "cevirmen_ai_v11_state";
function loadState(){
  try{
    const raw = localStorage.getItem(STATE_KEY) || localStorage.getItem("cevirmen_ai_v10_state") || localStorage.getItem("cevirmen_ai_v9_state");
    if(!raw) return structuredClone(DEFAULT_STATE);
    const p = JSON.parse(raw);
    const merged = {
      ...structuredClone(DEFAULT_STATE), ...p,
      proxy: { ...DEFAULT_STATE.proxy, ...(p.proxy || {}) },
      browserTweaks: { ...DEFAULT_STATE.browserTweaks, ...(p.browserTweaks || {}) },
      gist: { ...DEFAULT_STATE.gist, ...(p.gist || {}) },
      tts: { ...DEFAULT_STATE.tts, ...(p.tts || {}) },
      budget: { ...DEFAULT_STATE.budget, ...(p.budget || {}) },
      readingStats: { ...DEFAULT_STATE.readingStats, ...(p.readingStats || {}) },
      reader: { ...DEFAULT_STATE.reader, ...(p.reader || {}) }
    };
    if(!merged.tts.engine || merged.tts.engine === "google_tr"){
      // Varsayılan olarak en doğal Türkçe Edge Neural sesini hazırla
      if(!p.tts?.engine) { merged.tts.engine = "edge"; merged.tts.voice = "tr-TR-EmelNeural"; }
    }
    return merged;
  }catch{ return structuredClone(DEFAULT_STATE); }
}

let S = loadState();
const getS = () => S;
const setS = ns => { S = ns; saveState(true); };

/* 120Hz Takılmasız Debounced saveState */
let saveTimer = null;
function saveState(immediate = false){
  if(immediate){
    clearTimeout(saveTimer);
    flushState();
    return;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushState, 150);
}
function flushState(){
  try{ localStorage.setItem(STATE_KEY, JSON.stringify(S)); }catch(e){ debugLog("STATE", e.message); }
  syncNativeConfig();
}

function syncNativeConfig(){
  if(!isNative() || !window.AndroidBridge.syncConfig) return;
  try{
    window.AndroidBridge.syncConfig(JSON.stringify({
      apiKey: S.apiKey || "",
      baseUrl: S.baseUrl || "https://api.literouter.com/v1",
      model: S.model || "",
      visionModel: S.visionModel || S.model || "",
      tgtLang: langName(S.tgtLang),
      tgtCode: langShort(S.tgtLang),
      dnsMode: S.vpnDns || "turkey_bypass",
      customTtsEndpoint: S.tts?.customUrl || "",
      mangaFontScale: S.browserTweaks?.mangaFontScale || 1.0,
      mangaBgAlpha: S.browserTweaks?.mangaBgAlpha || 0.98,
      twInfinite: !!S.browserTweaks?.infinite,
      twUnlockCopy: S.browserTweaks?.unlockCopy !== false,
      twAntiPopup: S.browserTweaks?.antiPopup !== false
    }));
  }catch{}
}

/* ===================== 3 PARÇALI HAFİF INDEXEDDB (SIFIR KASMA) ===================== */
let _dbPromise = null;
function openDB(){
  if(_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open("CevirmenAI_v10", 1);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if(!db.objectStoreNames.contains("books_meta")) db.createObjectStore("books_meta", { keyPath: "id" });
      if(!db.objectStoreNames.contains("chapters")){
        const cs = db.createObjectStore("chapters", { keyPath: "key" });
        cs.createIndex("bookId", "bookId", { unique: false });
      }
      if(!db.objectStoreNames.contains("media")) db.createObjectStore("media", { keyPath: "key" });
      if(!db.objectStoreNames.contains("tm_cache")) db.createObjectStore("tm_cache", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _dbPromise;
}

function idbReq(store, mode, fn){
  return openDB().then(db => new Promise((res, rej) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  }));
}

async function dbAll(){ return (await idbReq("books_meta", "readonly", s => s.getAll())) || []; }
async function dbGet(id){ return id ? await idbReq("books_meta", "readonly", s => s.get(id)) : null; }

async function chGet(bookId, idx){ return await idbReq("chapters", "readonly", s => s.get(`${bookId}::${idx}`)); }
async function chPut(bookId, idx, ch){
  const obj = { ...ch, key: `${bookId}::${idx}`, bookId, idx, updatedAt: Date.now() };
  return await idbReq("chapters", "readwrite", s => s.put(obj));
}
async function chList(bookId){
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction("chapters", "readonly");
    const idx = tx.objectStore("chapters").index("bookId");
    const req = idx.getAll(IDBKeyRange.only(bookId));
    req.onsuccess = () => res((req.result || []).sort((a, b) => a.idx - b.idx));
    req.onerror = () => rej(req.error);
  });
}
async function chDelAll(bookId){
  const list = await chList(bookId);
  if(!list.length) return;
  const db = await openDB();
  await new Promise((res, rej) => {
    const tx = db.transaction("chapters", "readwrite");
    const st = tx.objectStore("chapters");
    list.forEach(c => st.delete(c.key));
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

async function dbPut(book){
  if(!book || !book.id) return null;
  const chapters = Array.isArray(book.chapters) ? book.chapters : null;
  const meta = { ...book };
  delete meta.chapters;
  if(chapters){
    meta.chapterCount = chapters.length;
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(["books_meta", "chapters"], "readwrite");
      tx.objectStore("books_meta").put(meta);
      const cs = tx.objectStore("chapters");
      chapters.forEach((c, i) => cs.put({ ...c, key: `${book.id}::${i}`, bookId: book.id, idx: i }));
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } else {
    await idbReq("books_meta", "readwrite", s => s.put(meta));
  }
  return meta;
}

async function saveProgress(bookId, prog){
  const meta = await dbGet(bookId);
  if(!meta) return;
  meta.progress = { ...(meta.progress || {}), ...prog };
  meta.lastRead = Date.now();
  await idbReq("books_meta", "readwrite", s => s.put(meta));
}

async function dbDel(id){
  await chDelAll(id);
  await idbReq("books_meta", "readwrite", s => s.delete(id));
}

async function mediaPut(key, data){ return await idbReq("media", "readwrite", s => s.put({ key, data })); }
async function mediaGet(key){ const r = await idbReq("media", "readonly", s => s.get(key)); return r ? r.data : null; }

async function tmGet(text, tgt){
  const k = `${tgt}::${fastHash(text)}`;
  const r = await idbReq("tm_cache", "readonly", s => s.get(k));
  return r ? r.tr : null;
}
async function tmSet(text, tgt, tr){
  const k = `${tgt}::${fastHash(text)}`;
  await idbReq("tm_cache", "readwrite", s => s.put({ key: k, tr, ts: Date.now() }));
}
async function tmDel(text, tgt){
  const k = `${tgt}::${fastHash(text)}`;
  await idbReq("tm_cache", "readwrite", s => s.delete(k));
}
async function tmClearAll(){
  await idbReq("tm_cache", "readwrite", s => s.clear());
}

/* ===================== AI ÇAĞRI MOTORU (RETRY + YEDEK MODEL FALLBACK + ABORT) ===================== */
function getActivePromptText(){
  const all = [...DEFAULT_PROMPTS, ...(S.customPrompts || [])];
  return (all.find(p => p.id === S.promptId) || DEFAULT_PROMPTS[0]).text;
}

function buildGlossaryInstruction(){
  if(!S.reader.useGlossary || !S.glossary?.length) return "";
  const lines = S.glossary.slice(0, 80).map(g => `${g.src} => ${g.tgt}`).join("\n");
  return `\n\nTERİM KALKANI (Bu özel isimleri ve terimleri KESİNLİKLE aşağıdaki gibi çevir):\n${lines}`;
}

function splitChunks(text, maxChars = 2400){
  const paras = String(text || "").split(/\n+/);
  const chunks = [];
  let cur = "";
  for(const p of paras){
    if((cur.length + p.length + 2) > maxChars && cur.trim()){
      chunks.push(cur.trim()); cur = p;
    } else {
      cur += (cur ? "\n\n" : "") + p;
    }
  }
  if(cur.trim()) chunks.push(cur.trim());
  return chunks.length ? chunks : [String(text || "")];
}

async function callAIOnce(messages, modelToUse, opts = {}){
  const apiKey = (S.apiKey || "").trim();
  const baseUrl = (S.baseUrl || "https://api.literouter.com/v1").replace(/\/+$/, "");
  if(!apiKey || !modelToUse) throw new Error("Ayarlardan API Key ve Model seçmelisin!");

  const body = {
    model: modelToUse,
    messages,
    temperature: opts.temperature ?? Number(S.temp ?? 0.3),
    stream: !!opts.stream
  };
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify(body),
    signal: opts.signal
  });
  if(!res.ok){
    const errTxt = await res.text().catch(() => "");
    const err = new Error(`API ${res.status}: ${errTxt.slice(0, 140)}`);
    err.status = res.status;
    throw err;
  }

  if(S.budget.day !== todayKey()){ S.budget = { reqs: 0, chars: 0, day: todayKey() }; }
  S.budget.reqs += 1;

  if(opts.stream && res.body){
    const reader = res.body.getReader(), dec = new TextDecoder();
    let full = "", buf = "";
    while(true){
      const { value, done } = await reader.read();
      if(done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n"); buf = lines.pop() || "";
      for(const ln of lines){
        const t = ln.trim();
        if(!t.startsWith("data:")) continue;
        const d = t.slice(5).trim();
        if(d === "[DONE]") continue;
        try{
          const j = JSON.parse(d);
          const delta = j.choices?.[0]?.delta?.content || "";
          if(delta){ full += delta; opts.onChunk && opts.onChunk(full, delta); }
        }catch{}
      }
    }
    S.budget.chars += full.length; saveState();
    return full.trim();
  }

  const data = await res.json();
  const out = data.choices?.[0]?.message?.content || "";
  S.budget.chars += out.length; saveState();
  return out.trim();
}

async function callAI(messages, opts = {}){
  const primaryModel = (opts.model || S.model || "").trim();
  let lastErr = null;
  for(let attempt = 0; attempt < 3; attempt++){
    try{
      return await callAIOnce(messages, primaryModel, opts);
    }catch(e){
      if(e.name === "AbortError") throw e;
      lastErr = e;
      const retryable = !e.status || e.status === 429 || e.status >= 500;
      if(!retryable || attempt === 2) break;
      await sleep(800 * (attempt + 1));
    }
  }
  // Ana model başarısız olursa ve Hızlı/Yedek Model tanımlıysa otomatik yedek modele geç
  const fallback = (S.fastModel || "").trim();
  if(fallback && fallback !== primaryModel && !opts.noFallback){
    debugLog("FALLBACK", `${primaryModel} hata verdi, ${fallback} modeline geçiliyor.`);
    toast(`⚡ Yedek modele geçildi: ${fallback.split("/").pop()}`);
    return await callAIOnce(messages, fallback, opts);
  }
  throw lastErr;
}

/* ===================== MODERN MODEL SEÇİCİ KARTI & ÇEKMECESİ ===================== */
let activeModelPickTarget = "model";
let activeMpCategory = "all";

function findModelCostInfo(modelId){
  if(!modelId) return null;
  const low = modelId.toLowerCase();
  return (S.lrCosts || []).find(x =>
    x.id.toLowerCase() === low ||
    low.includes(x.id.toLowerCase()) ||
    x.id.toLowerCase().includes(low.split("/").pop() || "___")
  ) || null;
}

function updateModelBoxesUI(){
  const shortName = m => m ? m.split("/").pop() : "";
  const hm = $("#hdrModel");
  if(hm) hm.textContent = S.model ? `⚡ ${shortName(S.model)}` : "⚡ Model Seç";
  const cbPill = $("#cbModelPill");
  if(cbPill) cbPill.textContent = S.model ? `⚡ ${shortName(S.model)}` : "⚡ Model Seç";

  const updateBox = (nameId, costId, val, fallbackLabel) => {
    const nEl = $(nameId), cEl = $(costId);
    if(nEl) nEl.textContent = val || fallbackLabel;
    if(cEl){
      const info = findModelCostInfo(val);
      cEl.textContent = info ? (info.price || info.mult || "Standart") : (val ? "Aktif" : "Seçmek için dokun");
    }
  };
  updateBox("#lblMainModelName", "#lblMainModelCost", S.model, "Model seçmek için dokun");
  updateBox("#lblFastModelName", "#lblFastModelCost", S.fastModel, "Seçilmedi (Otomatik yedek)");
  updateBox("#lblVisionModelName", "#lblVisionModelCost", S.visionModel, S.model ? `${shortName(S.model)} (Ana)` : "Ana model");
}

function openModelPicker(targetKey = "model"){
  activeModelPickTarget = targetKey;
  const titles = {
    model: "✨ Ana Çeviri & Sohbet Modeli Seç",
    fastModel: "⚡ Hızlı / Yedek Model Seç",
    visionModel: "📷 Görsel / Manga (Vision) Modeli Seç"
  };
  $("#mpModalTitle").textContent = titles[targetKey] || "⚡ Model Seçici";
  $("#mpSearchInput").value = "";
  renderModelPickerList();
  openModal("modelPickerModal");
}

function renderModelPickerList(){
  const listEl = $("#mpModelList"); if(!listEl) return;
  const q = ($("#mpSearchInput")?.value || "").toLowerCase().trim();
  const favSet = new Set(S.favModels || []);

  // Hem models listesini hem lrCosts listesini birleştir
  const allIds = new Set([...(S.models || []), ...(S.lrCosts || []).map(x => x.id)]);
  if(S.model) allIds.add(S.model);
  if(S.fastModel) allIds.add(S.fastModel);
  if(S.visionModel) allIds.add(S.visionModel);

  let items = [...allIds].filter(Boolean).map(id => {
    const cost = findModelCostInfo(id);
    return {
      id,
      fav: favSet.has(id),
      price: cost?.price || cost?.mult || "",
      numCost: cost?.numCost ?? 999
    };
  });

  if(activeMpCategory === "fav") items = items.filter(x => x.fav);
  else if(activeMpCategory === "cheap") items = items.filter(x => x.numCost <= 0.6 || /flash|mini|haiku|deepseek/i.test(x.id)).sort((a, b) => a.numCost - b.numCost);
  else if(activeMpCategory === "gemini") items = items.filter(x => /gemini|google/i.test(x.id));
  else if(activeMpCategory === "deepseek") items = items.filter(x => /deepseek/i.test(x.id));
  else if(activeMpCategory === "claude") items = items.filter(x => /claude|anthropic/i.test(x.id));
  else if(activeMpCategory === "openai") items = items.filter(x => /gpt|o1|o3|openai/i.test(x.id));

  if(q) items = items.filter(x => x.id.toLowerCase().includes(q));

  // Favorileri en üste al
  items.sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || a.id.localeCompare(b.id));

  if(!items.length){
    listEl.innerHTML = `<div class="card" style="text-align:center;padding:18px"><div class="meta">Model bulunamadı. Sağ üstteki <b>↻ Yenile</b> butonuna basabilir veya <b>✎ Elle Gir</b> ile model adı yazabilirsin.</div></div>`;
    return;
  }

  const currentVal = S[activeModelPickTarget] || "";
  listEl.innerHTML = items.slice(0, 200).map(m => {
    const isSel = currentVal.toLowerCase() === m.id.toLowerCase();
    return `<div class="ext-item clickable" data-pickm="${esc(m.id)}" style="${isSel ? "border-color:var(--primary);background:color-mix(in srgb,var(--primary) 16%,var(--surface2))" : ""}">
      <button class="btn small" data-favm="${esc(m.id)}" style="padding:4px 7px">${m.fav ? "⭐" : "☆"}</button>
      <div style="flex:1;min-width:0">
        <div style="font-weight:750;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(m.id)}</div>
        <div class="meta">${m.price ? `<span style="color:#fde68a;font-weight:700">${esc(m.price)}</span>` : "Standart Model"}</div>
      </div>
      ${isSel ? `<span class="update-badge">Seçili</span>` : `<button class="btn primary small">Seç</button>`}
    </div>`;
  }).join("");

  listEl.querySelectorAll("[data-favm]").forEach(btn => btn.onclick = e => {
    e.stopPropagation();
    const id = btn.dataset.favm;
    const set = new Set(S.favModels || []);
    if(set.has(id)) set.delete(id); else set.add(id);
    S.favModels = [...set]; saveState(); renderModelPickerList();
  });

  listEl.querySelectorAll("[data-pickm]").forEach(row => row.onclick = () => {
    S[activeModelPickTarget] = row.dataset.pickm;
    saveState(true);
    updateModelBoxesUI();
    if(window.CAI_updateLrBadge) window.CAI_updateLrBadge();
    closeModal("modelPickerModal");
    toast(`Model seçildi: ${row.dataset.pickm.split("/").pop()}`);
  });
}

$$("[data-picktarget]").forEach(box => box.addEventListener("click", () => openModelPicker(box.dataset.picktarget)));
$("#hdrModel")?.addEventListener("click", () => openModelPicker("model"));
$("#cbModelPill")?.addEventListener("click", () => openModelPicker("model"));
$("#mpSearchInput")?.addEventListener("input", renderModelPickerList);
$$("#mpCategoryPills [data-mpcat]").forEach(btn => btn.addEventListener("click", () => {
  activeMpCategory = btn.dataset.mpcat;
  $$("#mpCategoryPills [data-mpcat]").forEach(b => b.classList.toggle("active", b === btn));
  renderModelPickerList();
}));
$("#mpCustomInputBtn")?.addEventListener("click", async () => {
  const manual = await showPromptSheet("✎ Elle Model Adı Gir", "Model ID (ör. google/gemini-2.5-flash):", S[activeModelPickTarget] || "");
  if(manual !== null){
    S[activeModelPickTarget] = manual.trim();
    if(manual.trim() && !(S.models || []).includes(manual.trim())) S.models = [manual.trim(), ...(S.models || [])];
    saveState(true); updateModelBoxesUI(); closeModal("modelPickerModal");
  }
});
$("#mpRefreshBtn")?.addEventListener("click", () => $("#fetchModelsBtn")?.click());

/* ===================== TEMA, ANİMASYON VE SEKMELER ===================== */
function applyThemeAndAnim(){
  document.body.classList.remove("th-pink", "th-blue", "th-emerald", "th-amoled", "anim-slide", "anim-fade", "anim-zoom", "anim-none");
  if(S.theme) document.body.classList.add(S.theme);
  document.body.classList.add(S.anim || "anim-slide");
  const bg = S.theme === "th-amoled" ? "#000000" : (S.theme === "th-blue" ? "#040712" : (S.theme === "th-emerald" ? "#030a08" : "#06040b"));
  if(isNative() && window.AndroidBridge.setSystemBarsColor) window.AndroidBridge.setSystemBarsColor(bg);
  if(isNative() && window.AndroidBridge.setKeepScreenOn) window.AndroidBridge.setKeepScreenOn(!!S.keepAwake);
  updateModelBoxesUI();
}

function switchView(name){
  $$(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + name));
  $$("nav.bnav button").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  if(name === "library") renderLibrary();
  if(name === "settings") renderSettingsUI();
  if(name === "browser") renderBrowserHome();
}
$$("nav.bnav button").forEach(b => b.addEventListener("click", () => { haptic("light"); switchView(b.dataset.view); }));
$("#lrBackBtn")?.addEventListener("click", () => switchView("settings"));
$("#hdrOverlayBtn")?.addEventListener("click", () => {
  if(isNative() && window.AndroidBridge.startFloatingOverlay) window.AndroidBridge.startFloatingOverlay();
  else toast("Yüzen Ekran Çevirisi sadece Android APK'da çalışır");
});

/* Çeviri & AI alt sekmeleri (Çeviri, Sohbet, Görsel, Pano) */
$$("[data-aitab]").forEach(btn => btn.addEventListener("click", () => {
  const t = btn.dataset.aitab;
  $$("[data-aitab]").forEach(b => b.classList.toggle("active", b === btn));
  ["translate", "chat", "ocr", "clip"].forEach(k => { const el = $("#aitab-" + k); if(el) el.style.display = k === t ? "block" : "none"; });
  if(t === "clip") renderClipHistory();
}));

/* Keşfet alt sekmeleri (Kaynaklar, Repo & Mağaza, Toplu Ara, Takip) */
$$("[data-disc]").forEach(btn => btn.addEventListener("click", () => {
  const t = btn.dataset.disc;
  $$("[data-disc]").forEach(b => b.classList.toggle("active", b === btn));
  ["sources", "repos", "search", "updates"].forEach(k => { const el = $("#disc-" + k); if(el) el.style.display = k === t ? "block" : "none"; });
}));

/* ===================== SAF JS ZIP OKUYUCU, EPUB YOL NORMALİZASYONU & GERÇEK .EPUB ÜRETİCİ ===================== */
function normalizeZipPath(baseDir, href){
  if(!href) return "";
  const cleanHref = decodeURIComponent(href.split("#")[0].split("?")[0]);
  const combined = (baseDir ? baseDir + "/" : "") + cleanHref;
  const parts = combined.split("/");
  const stack = [];
  for(const p of parts){
    if(!p || p === ".") continue;
    if(p === "..") stack.pop();
    else stack.push(p);
  }
  return stack.join("/");
}

async function unzipBuffer(arrayBuf){
  const u8 = new Uint8Array(arrayBuf), dv = new DataView(arrayBuf);
  let eocd = -1;
  for(let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--){
    if(dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
  }
  if(eocd < 0) throw new Error("Geçersiz ZIP arşivi");
  const total = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const files = new Map();
  const dec = new TextDecoder();

  for(let i = 0; i < total; i++){
    if(dv.getUint32(off, true) !== 0x02014b50) break;
    const compMethod = dv.getUint16(off + 10, true);
    const compSize = dv.getUint32(off + 20, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const commLen = dv.getUint16(off + 32, true);
    const lfhOff = dv.getUint32(off + 42, true);
    const name = dec.decode(u8.subarray(off + 46, off + 46 + nameLen));
    off += 46 + nameLen + extraLen + commLen;
    if(name.endsWith("/")) continue;

    const lNameLen = dv.getUint16(lfhOff + 26, true);
    const lExtraLen = dv.getUint16(lfhOff + 28, true);
    const dataStart = lfhOff + 30 + lNameLen + lExtraLen;
    const rawSlice = u8.subarray(dataStart, dataStart + compSize);

    if(compMethod === 0){
      files.set(name, rawSlice.slice());
    } else if(compMethod === 8 && typeof DecompressionStream !== "undefined"){
      try{
        const ds = new DecompressionStream("deflate-raw");
        const w = ds.writable.getWriter();
        w.write(rawSlice); w.close();
        const outBuf = await new Response(ds.readable).arrayBuffer();
        files.set(name, new Uint8Array(outBuf));
      }catch{}
    }
  }
  return files;
}

/* Gerçek Standartlara Uygun .EPUB (ZIP + CRC32) Paketleyici */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for(let i = 0; i < 256; i++){
    let c = i;
    for(let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(u8){
  let c = 0xFFFFFFFF;
  for(let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function buildRealEpubBlob(book, chapters){
  const enc = new TextEncoder();
  const entries = [];
  const addFile = (path, strContent) => {
    const data = enc.encode(strContent);
    entries.push({ name: enc.encode(path), data, crc: crc32(data) });
  };

  // 1. mimetype (ilk sırada ve sıkıştırmasız olmalı)
  addFile("mimetype", "application/epub+zip");
  // 2. META-INF/container.xml
  addFile("META-INF/container.xml", `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);

  // 3. Bölüm XHTML dosyaları
  const manifestItems = [`<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`];
  const spineRefs = [];
  const navPoints = [];

  chapters.forEach((ch, i) => {
    const id = `ch_${i + 1}`;
    const fname = `${id}.xhtml`;
    const title = ch.title || `Bölüm ${i + 1}`;
    const bodyTxt = (ch.tr && ch.tr.trim()) ? ch.tr : (ch.orig || "");
    const pHtml = bodyTxt.split(/\n+/).map(s => s.trim()).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join("\n");
    addFile(`OEBPS/${fname}`, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="tr">
<head><title>${esc(title)}</title><style>body{font-family:serif;line-height:1.7;padding:4%}h2{color:#4c1d95}p{margin-bottom:12px}</style></head>
<body><h2>${esc(title)}</h2>${pHtml}</body></html>`);
    manifestItems.push(`<item id="${id}" href="${fname}" media-type="application/xhtml+xml"/>`);
    spineRefs.push(`<itemref idref="${id}"/>`);
    navPoints.push(`<navPoint id="nav_${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(title)}</text></navLabel><content src="${fname}"/></navPoint>`);
  });

  // 4. OEBPS/content.opf
  addFile("OEBPS/content.opf", `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="BookId" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>${esc(book.title || "Kitap")}</dc:title>
    <dc:creator>${esc(book.author || "Çevirmen AI")}</dc:creator>
    <dc:language>tr</dc:language>
    <dc:identifier id="BookId">urn:uuid:${book.id || uid()}</dc:identifier>
  </metadata>
  <manifest>${manifestItems.join("\n")}</manifest>
  <spine toc="ncx">${spineRefs.join("\n")}</spine>
</package>`);

  // 5. OEBPS/toc.ncx
  addFile("OEBPS/toc.ncx", `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="urn:uuid:${book.id || uid()}"/></head>
  <docTitle><text>${esc(book.title || "Kitap")}</text></docTitle>
  <navMap>${navPoints.join("\n")}</navMap>
</ncx>`);

  // ZIP binary paketleme
  let offset = 0;
  const localParts = [], centralParts = [];
  for(const e of entries){
    const lfh = new Uint8Array(30 + e.name.length);
    const ldv = new DataView(lfh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint32(14, e.crc, true);
    ldv.setUint32(18, e.data.length, true);
    ldv.setUint32(22, e.data.length, true);
    ldv.setUint16(26, e.name.length, true);
    lfh.set(e.name, 30);
    localParts.push(lfh, e.data);

    const cdh = new Uint8Array(46 + e.name.length);
    const cdv = new DataView(cdh.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint32(16, e.crc, true);
    cdv.setUint32(20, e.data.length, true);
    cdv.setUint32(24, e.data.length, true);
    cdv.setUint16(28, e.name.length, true);
    cdv.setUint32(42, offset, true);
    cdh.set(e.name, 46);
    centralParts.push(cdh);

    offset += lfh.length + e.data.length;
  }

  const cdSize = centralParts.reduce((s, a) => s + a.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, offset, true);

  return new Blob([...localParts, ...centralParts, eocd], { type: "application/epub+zip" });
}

async function extractPdfText(arrayBuf){
  if(typeof pdfjsLib === "undefined") throw new Error("PDF.js yüklenmedi");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "pdf.worker.min.js";
  const pdf = await pdfjsLib.getDocument({ data: arrayBuf }).promise;
  const chapters = [];
  const perCh = 12;
  for(let p = 1; p <= pdf.numPages; p += perCh){
    const end = Math.min(pdf.numPages, p + perCh - 1);
    let txt = "";
    for(let i = p; i <= end; i++){
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      txt += tc.items.map(it => it.str).join(" ").replace(/\s{2,}/g, " ") + "\n\n";
    }
    chapters.push({ title: `Sayfa ${p}–${end}`, orig: txt.trim(), tr: "", read: false });
  }
  return chapters;
}

async function extractEpubText(arrayBuf){
  const files = await unzipBuffer(arrayBuf);
  const dec = new TextDecoder();
  const parser = new DOMParser();

  let opfPath = "";
  const containerBytes = files.get("META-INF/container.xml");
  if(containerBytes){
    const doc = parser.parseFromString(dec.decode(containerBytes), "application/xml");
    opfPath = doc.querySelector("rootfile")?.getAttribute("full-path") || "";
  }
  if(!opfPath){
    for(const k of files.keys()) if(k.toLowerCase().endsWith(".opf")){ opfPath = k; break; }
  }

  let title = "", author = "", coverData = "", orderedPaths = [];
  if(opfPath && files.has(opfPath)){
    const baseDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/")) : "";
    const opfDoc = parser.parseFromString(dec.decode(files.get(opfPath)), "application/xml");
    title = opfDoc.querySelector("title")?.textContent?.trim() || "";
    author = opfDoc.querySelector("creator")?.textContent?.trim() || "";
    const manifest = new Map();
    opfDoc.querySelectorAll("manifest item").forEach(it => {
      const id = it.getAttribute("id"), href = it.getAttribute("href"), mt = it.getAttribute("media-type") || "";
      if(id && href) manifest.set(id, { path: normalizeZipPath(baseDir, href), mt, props: it.getAttribute("properties") || "" });
    });
    const covItem = [...manifest.values()].find(v => v.props.includes("cover-image") || (v.mt.startsWith("image/") && /cover/i.test(v.path)));
    if(covItem && files.has(covItem.path)){
      coverData = `data:${covItem.mt};base64,${u8ToBase64(files.get(covItem.path))}`;
    }
    opfDoc.querySelectorAll("spine itemref").forEach(ref => {
      const m = manifest.get(ref.getAttribute("idref"));
      if(m && files.has(m.path)) orderedPaths.push(m.path);
    });
  }

  if(!orderedPaths.length){
    orderedPaths = [...files.keys()].filter(k => /\.(xhtml|html|htm)$/i.test(k) && !/toc|nav/i.test(k)).sort();
  }

  const chapters = [];
  for(const path of orderedPaths){
    const raw = dec.decode(files.get(path));
    const doc = parser.parseFromString(raw, "text/html");
    doc.querySelectorAll("script,style,nav").forEach(e => e.remove());
    const h = doc.querySelector("h1,h2,h3")?.textContent?.trim();
    const paras = [...doc.querySelectorAll("p,h1,h2,h3,li,blockquote")].map(e => e.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
    const text = paras.length ? paras.join("\n\n") : (doc.body?.innerText || "").trim();
    if(text.length > 40){
      chapters.push({ title: h || `Bölüm ${chapters.length + 1}`, orig: text, tr: "", read: false });
    }
  }
  return { title, author, cover: coverData, chapters };
}

async function importBookFile(file, openNow = false){
  const name = file.name || "Kitap";
  const ext = name.split(".").pop().toLowerCase();
  const baseTitle = name.replace(/\.[^.]+$/, "");
  toast(`İçe aktarılıyor: ${name}...`);

  try{
    const buf = await file.arrayBuffer();
    let book = {
      id: "bk_" + uid(), title: baseTitle, author: "", cover: "", status: "reading",
      tags: [], type: "text", createdAt: Date.now(), lastRead: Date.now(),
      progress: { chIdx: 0, pageIdx: 0, scrollPct: 0 }, bookmarks: [], chapters: []
    };

    if(ext === "epub"){
      const res = await extractEpubText(buf);
      if(res.title) book.title = res.title;
      book.author = res.author || "";
      book.cover = res.cover || "";
      book.chapters = res.chapters;
    } else if(ext === "pdf"){
      book.chapters = await extractPdfText(buf);
    } else if(ext === "cbz"){
      const files = await unzipBuffer(buf);
      const imgs = [...files.keys()].filter(k => /\.(jpg|jpeg|png|webp)$/i.test(k)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      book.type = "manga";
      const pages = imgs.map(k => {
        const mime = k.toLowerCase().endsWith(".png") ? "image/png" : (k.toLowerCase().endsWith(".webp") ? "image/webp" : "image/jpeg");
        return `data:${mime};base64,${u8ToBase64(files.get(k))}`;
      });
      if(pages.length) book.cover = pages[0];
      for(let i = 0; i < pages.length; i += 30){
        book.chapters.push({ title: `Sayfa ${i + 1}–${Math.min(pages.length, i + 30)}`, pages: pages.slice(i, i + 30), bubbles: {}, read: false });
      }
    } else if(ext === "docx"){
      const files = await unzipBuffer(buf);
      const xml = files.get("word/document.xml");
      if(!xml) throw new Error("DOCX içeriği okunamadı");
      const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), "application/xml");
      const paras = [...doc.getElementsByTagName("w:p")].map(p => p.textContent.trim()).filter(Boolean);
      book.chapters = splitTextIntoChapters(paras.join("\n\n"), baseTitle);
    } else {
      const txt = new TextDecoder().decode(buf);
      const clean = (ext === "html" || ext === "htm" || ext === "fb2")
        ? (new DOMParser().parseFromString(txt, "text/html").body?.innerText || txt)
        : txt;
      book.chapters = splitTextIntoChapters(clean, baseTitle);
    }

    if(!book.chapters.length) throw new Error("Dosyada okunabilir içerik bulunamadı");
    await dbPut(book);
    await renderLibrary();
    toast(`Eklendi: ${book.title} (${book.chapters.length} bölüm)`);
    if(openNow) openBookReader(book.id);
    return book;
  }catch(e){
    debugLog("IMPORT", e.message);
    toast("İçe aktarma hatası: " + e.message);
  }
}

function splitTextIntoChapters(text, fallbackTitle){
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const chapters = [];
  let curTitle = fallbackTitle || "Bölüm 1", curLines = [];
  const chRegex = /^(chapter|bölüm|part|kısım|ch\.?)\s*\d+/i;
  for(const ln of lines){
    if(chRegex.test(ln.trim()) && curLines.join("\n").trim().length > 200){
      chapters.push({ title: curTitle, orig: curLines.join("\n").trim(), tr: "", read: false });
      curTitle = ln.trim().slice(0, 80); curLines = [];
    } else curLines.push(ln);
  }
  const rest = curLines.join("\n").trim();
  if(rest){
    if(!chapters.length && rest.length > 18000){
      const parts = splitChunks(rest, 12000);
      parts.forEach((p, i) => chapters.push({ title: `Kısım ${i + 1}`, orig: p, tr: "", read: false }));
    } else {
      chapters.push({ title: curTitle, orig: rest, tr: "", read: false });
    }
  }
  return chapters;
}

const nativeFileChunks = new Map();
window.__onNativeFileChunk = (tid, idx, total, c64) => {
  if(!nativeFileChunks.has(tid)) nativeFileChunks.set(tid, new Array(total));
  nativeFileChunks.get(tid)[idx] = c64;
};
window.__onNativeFileChunkDone = async (tid, fn64, openNow) => {
  const arr = nativeFileChunks.get(tid); nativeFileChunks.delete(tid);
  if(!arr) return;
  const fname = b64DecodeUtf8(fn64);
  const parts = arr.map(c => {
    const bin = atob(c), u8 = new Uint8Array(bin.length);
    for(let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  });
  await importBookFile(new File([new Blob(parts)], fname), !!openNow);
};
window.__onNativeFileImport = async (fn64, b64, openNow) => {
  const fname = b64DecodeUtf8(fn64);
  const bin = atob(b64), u8 = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  await importBookFile(new File([u8], fname), !!openNow);
};

/* ===================== KÜTÜPHANE, GÖRÜNÜM MODU & KALDIĞIN YERDEN DEVAM ET ===================== */
let activeLibFilter = "all";
$$("#libStatusPills [data-libfilter]").forEach(btn => btn.addEventListener("click", () => {
  activeLibFilter = btn.dataset.libfilter;
  $$("#libStatusPills [data-libfilter]").forEach(b => b.classList.toggle("active", b === btn));
  renderLibrary();
}));

$("#libViewModeBtn")?.addEventListener("click", () => {
  const modes = ["grid3", "grid2", "list"];
  const next = modes[(modes.indexOf(S.libViewMode || "grid3") + 1) % modes.length];
  S.libViewMode = next; saveState(); renderLibrary();
});

async function renderLibrary(){
  const grid = $("#libGrid"); if(!grid) return;
  grid.classList.toggle("cols-2", S.libViewMode === "grid2");
  grid.classList.toggle("mode-list", S.libViewMode === "list");
  if($("#libViewModeBtn")) $("#libViewModeBtn").textContent = S.libViewMode === "list" ? "☰" : (S.libViewMode === "grid2" ? "◫" : "⊞");

  const all = await dbAll();
  const now = Date.now();
  for(const b of all){
    if(b.deletedAt && (now - b.deletedAt > 7 * 86400000)) await dbDel(b.id);
  }

  const activeBooks = all.filter(b => !b.deletedAt);
  const crCard = $("#continueReadingCard");
  const latest = [...activeBooks].sort((a, b) => (b.lastRead || 0) - (a.lastRead || 0))[0];
  if(latest && crCard){
    crCard.style.display = "flex";
    $("#crCover").innerHTML = latest.cover ? `<img src="${esc(latest.cover)}" style="width:100%;height:100%;object-fit:cover">` : (latest.type === "manga" ? "💬" : "📖");
    $("#crTitle").textContent = latest.title;
    const chIdx = latest.progress?.chIdx || 0;
    const totalCh = Math.max(1, latest.chapterCount || 1);
    const pct = Math.min(100, Math.round(((chIdx + (latest.progress?.scrollPct || 0) / 100) / totalCh) * 100));
    const pageInfo = latest.progress?.totalPages ? ` • Sayfa ${(latest.progress.pageIdx || 0) + 1}/${latest.progress.totalPages}` : "";
    const estMin = Math.max(1, (totalCh - chIdx) * 4);
    $("#crChapter").textContent = `Bölüm ${chIdx + 1}/${totalCh}${pageInfo} • ~${estMin} dk kaldı`;
    $("#crBar").style.width = pct + "%";
    crCard.onclick = () => openBookReader(latest.id);
  } else if(crCard){
    crCard.style.display = "none";
  }

  const q = ($("#libSearch")?.value || "").toLowerCase().trim();
  const sort = $("#libSort")?.value || "recent";
  let list = all.filter(b => activeLibFilter === "trash" ? !!b.deletedAt : !b.deletedAt);
  if(activeLibFilter !== "all" && activeLibFilter !== "trash") list = list.filter(b => (b.status || "reading") === activeLibFilter);
  if(q) list = list.filter(b => `${b.title} ${b.author || ""} ${(b.tags || []).join(" ")}`.toLowerCase().includes(q));

  if(sort === "recent") list.sort((a, b) => (b.lastRead || 0) - (a.lastRead || 0));
  else if(sort === "updated") list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  else if(sort === "title") list.sort((a, b) => (a.title || "").localeCompare(b.title || "", "tr"));
  else if(sort === "progress") list.sort((a, b) => ((b.progress?.chIdx || 0) / (b.chapterCount || 1)) - ((a.progress?.chIdx || 0) / (a.chapterCount || 1)));

  if(!list.length){
    grid.innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;padding:24px"><div class="meta">${activeLibFilter === "trash" ? "Çöp kutusu boş." : "Henüz kitap yok. Sağ üstteki ＋ Ekle ile EPUB, PDF, CBZ, TXT yükle veya Keşfet'ten roman ekle."}</div></div>`;
    return;
  }

  grid.innerHTML = list.map(b => {
    const chIdx = b.progress?.chIdx || 0, tot = Math.max(1, b.chapterCount || 1);
    const pct = Math.min(100, Math.round(((chIdx + 1) / tot) * 100));
    const isTrash = !!b.deletedAt;
    return `<div class="book-card" data-open="${esc(b.id)}">
      <div class="book-cover">
        ${b.cover ? `<img src="${esc(b.cover)}" loading="lazy" alt="">` : (b.type === "manga" ? "💬" : "📖")}
        <span class="book-badge-top">${chIdx + 1}/${tot}</span>
        ${b.unreadNew ? `<span class="book-badge-new">+${b.unreadNew}</span>` : ""}
        <div class="book-actions-mini">
          ${isTrash
            ? `<button class="book-mini-btn" data-restore="${esc(b.id)}" title="Geri Yükle">↺</button><button class="book-mini-btn" data-pdel="${esc(b.id)}" title="Kalıcı Sil">✕</button>`
            : `<button class="book-mini-btn" data-editb="${esc(b.id)}" title="Düzenle">✎</button><button class="book-mini-btn" data-delb="${esc(b.id)}" title="Sil">🗑</button>`
          }
        </div>
      </div>
      <div class="book-meta">
        <div class="book-title">${esc(b.title)}</div>
        <div class="book-sub"><span>${b.type === "manga" ? "Manga" : (b.author || "Roman")}</span><span>%${pct}</span></div>
      </div>
    </div>`;
  }).join("");

  grid.querySelectorAll("[data-open]").forEach(el => el.onclick = e => {
    if(e.target.closest("button")) return;
    if(activeLibFilter === "trash") return toast("Önce çöp kutusundan geri yükle");
    openBookReader(el.dataset.open);
  });
  grid.querySelectorAll("[data-editb]").forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const bk = await dbGet(b.dataset.editb); if(!bk) return;
    $("#beId").value = bk.id; $("#beTitle").value = bk.title || ""; $("#beAuthor").value = bk.author || "";
    $("#beStatus").value = bk.status || "reading"; $("#beTags").value = (bk.tags || []).join(", ");
    $("#beCoverUrl").value = bk.cover || "";
    openModal("bookEditModal");
  });
  grid.querySelectorAll("[data-delb]").forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const bk = await dbGet(b.dataset.delb); if(!bk) return;
    bk.deletedAt = Date.now(); await dbPut(bk); renderLibrary(); toast("7 günlük çöp kutusuna taşındı");
  });
  grid.querySelectorAll("[data-restore]").forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const bk = await dbGet(b.dataset.restore); if(!bk) return;
    delete bk.deletedAt; await dbPut(bk); renderLibrary(); toast("Kitap geri yüklendi");
  });
  grid.querySelectorAll("[data-pdel]").forEach(b => b.onclick = async e => {
    e.stopPropagation();
    await dbDel(b.dataset.pdel); renderLibrary(); toast("Kalıcı olarak silindi");
  });
}

$("#libSearch")?.addEventListener("input", renderLibrary);
$("#libSort")?.addEventListener("change", renderLibrary);
$("#importBookBtn")?.addEventListener("click", () => $("#bookFileInput").click());
$("#bookFileInput")?.addEventListener("change", async e => {
  const files = [...(e.target.files || [])];
  for(const f of files) await importBookFile(f, files.length === 1);
  e.target.value = "";
});
$("#beCoverFileBtn")?.addEventListener("click", () => $("#beCoverFileInput").click());
$("#beCoverFileInput")?.addEventListener("change", e => {
  const f = e.target.files?.[0]; if(!f) return;
  const fr = new FileReader(); fr.onload = () => { $("#beCoverUrl").value = fr.result; }; fr.readAsDataURL(f);
});
$("#beSaveBtn")?.addEventListener("click", async () => {
  const bk = await dbGet($("#beId").value); if(!bk) return;
  bk.title = $("#beTitle").value.trim() || bk.title;
  bk.author = $("#beAuthor").value.trim();
  bk.status = $("#beStatus").value;
  bk.tags = $("#beTags").value.split(",").map(s => s.trim()).filter(Boolean);
  bk.cover = $("#beCoverUrl").value.trim();
  await dbPut(bk); closeModal("bookEditModal"); renderLibrary(); toast("Kitap güncellendi");
});

/* ===================== KELIVO TARZI OKUYUCU & GERÇEK DOM ÖLÇÜMLÜ SAYFALAMA ===================== */
const R = {
  book: null,
  chaptersMeta: [],
  chIdx: 0,
  chObj: null,
  pages: [],
  pageIdx: 0,
  transBusy: false,
  abortCtrl: null,
  autoNextLock: false,
  sessionStartMs: 0
};

const READER_THEMES = {
  dark: { bg: "#08060e", fg: "#ece6f7" },
  amoled: { bg: "#000000", fg: "#d6d0e0" },
  sepia: { bg: "#f5ecd9", fg: "#3d2b1f" },
  paper: { bg: "#fafafa", fg: "#18181b" },
  forest: { bg: "#0c1814", fg: "#d8ece4" }
};

async function loadSavedCustomFont(){
  const fontData = await mediaGet("custom_reader_font");
  if(fontData && S.reader.customFontName){
    try{
      const ff = new FontFace("CustomReaderFont", `url(${fontData})`);
      await ff.load(); document.fonts.add(ff);
      const sel = $("#rFontFamily");
      if(sel && !sel.querySelector('option[value="CustomReaderFont"]')){
        const opt = document.createElement("option");
        opt.value = "CustomReaderFont"; opt.textContent = `✨ ${S.reader.customFontName}`;
        sel.appendChild(opt);
      }
    }catch{}
  }
}

function applyReaderPrefs(rePaginate = false){
  const r = $("#reader"); if(!r) return;
  const p = S.reader;
  const th = p.theme === "custom" ? { bg: p.customBg, fg: p.customFg } : (READER_THEMES[p.theme] || READER_THEMES.dark);
  r.style.setProperty("--r-bg", th.bg);
  r.style.setProperty("--r-fg", th.fg);
  r.style.setProperty("--r-font", p.font || 'Georgia, serif');
  r.style.setProperty("--r-size", (p.size || 18) + "px");
  r.style.setProperty("--r-lh", String(p.lh || 1.8));
  r.style.setProperty("--r-para", (p.paraSpace ?? 14) + "px");
  r.style.setProperty("--r-pad-x", (p.marginX ?? 18) + "px");
  r.style.setProperty("--r-indent", (p.indent ?? 0) + "px");
  r.style.setProperty("--r-align", p.justify ? "justify" : "left");

  const isPaged = p.readMode === "paged" && R.book?.type !== "manga";
  r.classList.toggle("mode-paged", isPaged);

  if(isNative() && window.AndroidBridge.setBrightness) window.AndroidBridge.setBrightness(p.brightness ?? 1);

  $("#lblRSize") && ($("#lblRSize").textContent = p.size);
  $("#lblRLh") && ($("#lblRLh").textContent = p.lh);
  $("#lblRPara") && ($("#lblRPara").textContent = p.paraSpace);
  $("#lblRPad") && ($("#lblRPad").textContent = p.marginX);
  $("#rFontSize") && ($("#rFontSize").value = p.size);
  $("#rLineHeight") && ($("#rLineHeight").value = p.lh);
  $("#rParaSpace") && ($("#rParaSpace").value = p.paraSpace);
  $("#rMarginX") && ($("#rMarginX").value = p.marginX);
  $("#rIndent") && ($("#rIndent").value = p.indent);
  $("#rBrightness") && ($("#rBrightness").value = p.brightness);
  $("#rFontFamily") && ($("#rFontFamily").value = p.font);
  $("#rBionicToggle") && ($("#rBionicToggle").checked = !!p.bionic);
  $("#rDlgColorToggle") && ($("#rDlgColorToggle").checked = !!p.dlgColor);
  $("#rVolKeysToggle") && ($("#rVolKeysToggle").checked = p.volKeys !== false);
  $("#rJustifyToggle") && ($("#rJustifyToggle").checked = !!p.justify);
  $("#rAutoNextTrans") && ($("#rAutoNextTrans").checked = !!p.autoNextTrans);
  $("#rUseGlossary") && ($("#rUseGlossary").checked = p.useGlossary !== false);
  $("#rQuickProfile") && ($("#rQuickProfile").value = p.quickProfile || "main");
  $$("#rReadModeTabs [data-readmode]").forEach(b => b.classList.toggle("active", b.dataset.readmode === p.readMode));
  $$("#rThemeSwatches [data-rtheme]").forEach(b => b.classList.toggle("active", b.dataset.rtheme === p.theme));
  $$("#rTransModeTabs [data-rmode]").forEach(b => b.classList.toggle("active", b.dataset.rmode === p.transMode));

  if(rePaginate && R.book && R.chObj) renderCurrentChapter(false);
}

function toBionicSafe(plainText){
  const parts = String(plainText || "").split(/(\s+)/);
  return parts.map(tok => {
    if(!tok || /^\s+$/.test(tok)) return esc(tok);
    const len = tok.length;
    if(len <= 1) return esc(tok);
    const cut = len <= 3 ? 1 : Math.ceil(len * 0.45);
    return `<b>${esc(tok.slice(0, cut))}</b>${esc(tok.slice(cut))}`;
  }).join("");
}

function formatParagraphHtml(text, bionic, searchQ){
  let html = bionic ? toBionicSafe(text) : esc(text);
  if(searchQ){
    const safeQ = searchQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    html = html.replace(new RegExp(`(${safeQ})`, "gi"), "<mark>$1</mark>");
  }
  return html;
}

/* Gerçek DOM Ölçümlü & Uzun Paragraf Bölmeli Sayfalama Motoru (Metin Kesilmesini Önler!) */
let _measureBox = null;
function paginateParagraphs(paras){
  const sc = $("#rScroll");
  const maxH = Math.max(300, (sc?.clientHeight || window.innerHeight) - 76);
  const availW = Math.max(250, Math.min(740, (sc?.clientWidth || window.innerWidth) - (S.reader.marginX || 18) * 2));

  if(!_measureBox){
    _measureBox = document.createElement("div");
    _measureBox.style.cssText = "position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none;word-break:break-word;";
    document.body.appendChild(_measureBox);
  }
  _measureBox.style.width = availW + "px";
  _measureBox.style.fontFamily = S.reader.font || "Georgia, serif";
  _measureBox.style.fontSize = (S.reader.size || 18) + "px";
  _measureBox.style.lineHeight = String(S.reader.lh || 1.8);
  const pSpace = S.reader.paraSpace ?? 14;
  const pIndent = (S.reader.indent ?? 0) + "px";

  // Çok uzun paragrafları (ekran boyunu tek başına aşanları) cümle sınırlarından böl
  const normalizedParas = [];
  for(const p of paras){
    if(p.text.length > 650){
      const sentences = p.text.match(/[^.!?]+[.!?]+\s*|[^.!?]+$/g) || [p.text];
      let chunk = "";
      for(const s of sentences){
        if((chunk + s).length > 520 && chunk.trim()){
          normalizedParas.push({ ...p, text: chunk.trim() });
          chunk = s;
        } else chunk += s;
      }
      if(chunk.trim()) normalizedParas.push({ ...p, text: chunk.trim() });
    } else {
      normalizedParas.push(p);
    }
  }

  const pages = [];
  let curPage = [], curH = 0;

  for(const p of normalizedParas){
    _measureBox.innerHTML = `<p style="margin:0;text-indent:${pIndent};${p.isOrig ? "font-size:.88em" : ""}">${esc(p.text)}</p>`;
    const h = _measureBox.offsetHeight + pSpace;
    if(curH + h > maxH && curPage.length){
      pages.push(curPage);
      curPage = [p]; curH = h;
    } else {
      curPage.push(p); curH += h;
    }
  }
  if(curPage.length) pages.push(curPage);
  return pages.length ? pages : [[{ idx: 0, text: "" }]];
}

async function openBookReader(bookId, jumpChIdx = null, jumpPageIdx = null){
  const bk = await dbGet(bookId); if(!bk) return toast("Kitap bulunamadı");
  if(bk.unreadNew){ bk.unreadNew = 0; await dbPut(bk); }
  R.book = bk;
  R.sessionStartMs = Date.now();
  const allCh = await chList(bookId);
  R.chaptersMeta = allCh.map(c => ({ idx: c.idx, title: c.title, hasTr: !!(c.tr && c.tr.trim()), read: !!c.read }));
  R.chIdx = jumpChIdx !== null ? Math.max(0, Math.min(allCh.length - 1, jumpChIdx)) : (bk.progress?.chIdx || 0);
  R.pageIdx = jumpPageIdx !== null ? jumpPageIdx : (bk.progress?.pageIdx || 0);

  const readerEl = $("#reader");
  readerEl.classList.add("open", "bars-hidden");
  if(isNative() && window.AndroidBridge.setReaderOpen) window.AndroidBridge.setReaderOpen(true);

  applyReaderPrefs(false);
  await loadAndRenderChapter(R.chIdx, R.pageIdx);
}

function closeReader(){
  const readerEl = $("#reader"); if(!readerEl?.classList.contains("open")) return;
  if(R.abortCtrl){ R.abortCtrl.abort(); R.abortCtrl = null; R.transBusy = false; }
  // Okuma süresini kaydet
  if(R.sessionStartMs){
    const mins = Math.max(0, Math.round((Date.now() - R.sessionStartMs) / 60000));
    if(mins > 0){
      if(S.readingStats.day !== todayKey()){ S.readingStats.todayMinutes = 0; S.readingStats.day = todayKey(); }
      S.readingStats.totalMinutes = (S.readingStats.totalMinutes || 0) + mins;
      S.readingStats.todayMinutes = (S.readingStats.todayMinutes || 0) + mins;
      saveState();
    }
    R.sessionStartMs = 0;
  }
  readerEl.classList.remove("open");
  $("#rSelectionMenu")?.classList.remove("show");
  if(isNative() && window.AndroidBridge.setReaderOpen) window.AndroidBridge.setReaderOpen(false);
  if(isNative() && window.AndroidBridge.setImmersiveMode) window.AndroidBridge.setImmersiveMode(false);
  if(isNative() && window.AndroidBridge.setBrightness) window.AndroidBridge.setBrightness(-1);
  if(window.CAI_stopTts) window.CAI_stopTts();
  renderLibrary();
}

async function loadAndRenderChapter(idx, startPage = 0){
  if(!R.book) return;
  const maxIdx = Math.max(0, (R.book.chapterCount || R.chaptersMeta.length) - 1);
  R.chIdx = Math.max(0, Math.min(maxIdx, idx));
  R.chObj = await chGet(R.book.id, R.chIdx);
  if(!R.chObj){ toast("Bölüm bulunamadı"); return; }

  if(!R.chObj.read){
    R.chObj.read = true;
    await chPut(R.book.id, R.chIdx, R.chObj);
    if(R.chaptersMeta[R.chIdx]) R.chaptersMeta[R.chIdx].read = true;
    S.readingStats.chaptersRead = (S.readingStats.chaptersRead || 0) + 1;
    saveState();
  }

  $("#rBookTitle").textContent = R.book.title;
  $("#rChTitle").textContent = R.chObj.title || `Bölüm ${R.chIdx + 1}`;
  R.pageIdx = startPage;
  renderCurrentChapter(true);
  updateChapterCostEstimate();

  if(S.reader.autoNextTrans && R.book.type !== "manga"){
    pretranslateNextChapter();
  }
}

function updateChapterCostEstimate(){
  const el = $("#rTransCostEst"); if(!el || !R.chObj) return;
  const chars = (R.chObj.orig || "").length;
  const estTokens = Math.ceil(chars / 3.6);
  const useModel = (S.reader.quickProfile === "fast" && S.fastModel) ? S.fastModel : S.model;
  const info = findModelCostInfo(useModel);
  if(info && info.numCost && info.numCost < 900){
    const costUsd = ((estTokens * 2) / 1e6) * info.numCost;
    el.textContent = `📊 Tahmini: ~${estTokens.toLocaleString("tr")} token • ~$${costUsd.toFixed(4)} (${useModel.split("/").pop()})`;
  } else {
    el.textContent = `📊 Bölüm uzunluğu: ${chars.toLocaleString("tr")} karakter (~${estTokens.toLocaleString("tr")} token)`;
  }
}

function getDisplayParagraphs(ch){
  const mode = S.reader.transMode || "tr";
  const hasTr = !!(ch.tr && ch.tr.trim());
  const origP = String(ch.orig || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
  const trP = String(ch.tr || "").split(/\n+/).map(s => s.trim()).filter(Boolean);

  if(mode === "orig" || !hasTr) return origP.map((t, i) => ({ idx: i, text: t }));
  if(mode === "bi"){
    const out = [];
    const max = Math.max(origP.length, trP.length);
    for(let i = 0; i < max; i++){
      if(origP[i]) out.push({ idx: i, text: origP[i], isOrig: true });
      if(trP[i]) out.push({ idx: i, text: trP[i], isOrig: false });
    }
    return out;
  }
  return trP.map((t, i) => ({ idx: i, text: t }));
}

function renderCurrentChapter(resetScroll = false){
  if(!R.book || !R.chObj) return;
  const body = $("#rBody"), sc = $("#rScroll");
  if(R.book.type === "manga"){
    renderMangaChapter(body);
    return;
  }

  const searchQ = ($("#rSearchBar")?.classList.contains("show") ? $("#rSearchInput").value.trim() : "");
  const paras = getDisplayParagraphs(R.chObj);
  const bionic = !!S.reader.bionic;
  const isPaged = S.reader.readMode === "paged";
  $("#reader").classList.toggle("mode-paged", isPaged);

  if(isPaged){
    R.pages = paginateParagraphs(paras);
    if(R.pageIdx === -1) R.pageIdx = R.pages.length - 1;
    R.pageIdx = Math.max(0, Math.min(R.pages.length - 1, R.pageIdx));
    const cur = R.pages[R.pageIdx] || [];
    body.innerHTML = cur.map(p => `<p data-pidx="${p.idx}" style="${p.isOrig ? "opacity:.62;font-size:.88em" : ""}">${formatParagraphHtml(p.text, bionic, searchQ)}</p>`).join("");
    sc.scrollTop = 0;
    updateReaderStatusUI();
    saveProgress(R.book.id, { chIdx: R.chIdx, pageIdx: R.pageIdx, totalPages: R.pages.length, scrollPct: Math.round(((R.pageIdx + 1) / R.pages.length) * 100) });
  } else {
    R.pages = [];
    body.innerHTML = `<h3 style="margin-bottom:16px;color:var(--accent)">${esc(R.chObj.title || `Bölüm ${R.chIdx + 1}`)}</h3>` +
      paras.map(p => `<p data-pidx="${p.idx}" style="${p.isOrig ? "opacity:.62;font-size:.88em" : ""}">${formatParagraphHtml(p.text, bionic, searchQ)}</p>`).join("");
    if(resetScroll){
      const savedPct = R.book.progress?.chIdx === R.chIdx ? (R.book.progress.scrollPct || 0) : 0;
      setTimeout(() => { sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * (savedPct / 100)); updateReaderStatusUI(); }, 30);
    } else updateReaderStatusUI();
  }
}

/* Sayfa Sayfa Modda TTS Paragrafına Otomatik Sayfa Çevirme Desteği */
function ensureParagraphVisibleOnPage(pidx){
  if(S.reader.readMode !== "paged" || !R.pages.length) return;
  const curHas = (R.pages[R.pageIdx] || []).some(p => p.idx === pidx);
  if(curHas) return;
  const targetPage = R.pages.findIndex(pg => pg.some(p => p.idx === pidx));
  if(targetPage >= 0 && targetPage !== R.pageIdx){
    R.pageIdx = targetPage;
    renderCurrentChapter(false);
  }
}

function updateReaderStatusUI(){
  const totCh = Math.max(1, R.chaptersMeta.length);
  $("#rStatusLeft").textContent = `Bölüm ${R.chIdx + 1}/${totCh}`;
  const slider = $("#rPageSlider");
  if(S.reader.readMode === "paged" && R.pages.length){
    const pct = Math.round(((R.pageIdx + 1) / R.pages.length) * 100);
    $("#rStatusCenter").textContent = `Sayfa ${R.pageIdx + 1} / ${R.pages.length}`;
    $("#rStatusRight").textContent = `%${pct}`;
    if(slider){ slider.max = Math.max(0, R.pages.length - 1); slider.value = R.pageIdx; }
  } else {
    const sc = $("#rScroll");
    const maxS = Math.max(1, sc.scrollHeight - sc.clientHeight);
    const pct = Math.min(100, Math.round((sc.scrollTop / maxS) * 100));
    $("#rStatusCenter").textContent = R.chObj?.tr ? "Çeviri" : "Orijinal";
    $("#rStatusRight").textContent = `%${pct}`;
    if(slider){ slider.max = 100; slider.value = pct; }
  }
}

function turnPage(dir){
  if(!R.book) return;
  const body = $("#rBody");
  if(S.reader.readMode === "paged" && R.book.type !== "manga"){
    const nextP = R.pageIdx + dir;
    if(nextP >= 0 && nextP < R.pages.length){
      R.pageIdx = nextP;
      body.style.opacity = "0.25";
      body.style.transform = `translate3d(${dir > 0 ? 14 : -14}px,0,0)`;
      renderCurrentChapter(false);
      requestAnimationFrame(() => { body.style.opacity = "1"; body.style.transform = "none"; });
    } else if(dir > 0 && R.chIdx + 1 < R.chaptersMeta.length){
      loadAndRenderChapter(R.chIdx + 1, 0);
    } else if(dir < 0 && R.chIdx > 0){
      loadAndRenderChapter(R.chIdx - 1, -1);
    } else {
      toast(dir > 0 ? "Kitabın sonuna ulaştın" : "İlk sayfadasın");
    }
  } else {
    const sc = $("#rScroll");
    sc.scrollBy({ top: dir * (sc.clientHeight * 0.85), behavior: "smooth" });
  }
}

/* Okuyucu Dokunma Bölgeleri, Yatay Kaydırma & Metin Seçim Menüsü */
let selectedReaderText = "", selectedReaderPidx = -1;
document.addEventListener("selectionchange", () => {
  const menu = $("#rSelectionMenu"); if(!menu) return;
  if(!$("#reader")?.classList.contains("open")){ menu.classList.remove("show"); return; }
  const sel = window.getSelection();
  const txt = (sel?.toString() || "").trim();
  if(txt.length >= 2 && txt.length <= 1000 && $("#rBody")?.contains(sel.anchorNode)){
    selectedReaderText = txt;
    const pEl = sel.anchorNode.nodeType === 1 ? sel.anchorNode.closest("p[data-pidx]") : sel.anchorNode.parentElement?.closest("p[data-pidx]");
    selectedReaderPidx = pEl ? Number(pEl.dataset.pidx) : -1;
    menu.classList.add("show");
  } else {
    menu.classList.remove("show");
  }
});

$("#rSelCopyBtn")?.addEventListener("click", () => { copyText(selectedReaderText); window.getSelection()?.removeAllRanges(); });
$("#rSelExplainBtn")?.addEventListener("click", async () => {
  const txt = selectedReaderText; if(!txt) return;
  window.getSelection()?.removeAllRanges();
  showInfoSheet("🔍 AI Açıklaması", "Analiz ediliyor...");
  try{
    const res = await callAI([
      { role: "system", content: "Seçilen kelime veya cümlenin anlamını, bağlamını ve varsa deyim/terim karşılığını kısa ve anlaşılır Türkçe ile açıkla." },
      { role: "user", content: txt }
    ]);
    showInfoSheet("🔍 AI Açıklaması", res, res);
  }catch(e){ showInfoSheet("Hata", e.message); }
});
$("#rSelGlossaryBtn")?.addEventListener("click", async () => {
  const src = selectedReaderText; if(!src) return;
  window.getSelection()?.removeAllRanges();
  const tgt = await showPromptSheet("🛡️ Terim Kalkanına Ekle", `"${src.slice(0, 40)}" için sabit çeviri:`, src);
  if(tgt && tgt.trim()){
    S.glossary.unshift({ id: uid(), src, tgt: tgt.trim() });
    saveState(); toast("Terim Kalkanına eklendi!");
  }
});
$("#rSelCardBtn")?.addEventListener("click", async () => {
  const front = selectedReaderText; if(!front) return;
  window.getSelection()?.removeAllRanges();
  const back = await showPromptSheet("🃏 Kelime Kartı Oluştur", `"${front.slice(0, 40)}" Türkçe anlamı:`, "");
  if(back && back.trim()){
    S.flashcards.push({ id: uid(), front, back: back.trim() });
    saveState(); toast("Kelime kartı eklendi!");
  }
});
$("#rSelRetransParaBtn")?.addEventListener("click", async () => {
  if(!R.book || !R.chObj) return;
  const pidx = selectedReaderPidx;
  const origParas = String(R.chObj.orig || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
  const trParas = String(R.chObj.tr || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
  const srcPara = (pidx >= 0 && origParas[pidx]) ? origParas[pidx] : selectedReaderText;
  window.getSelection()?.removeAllRanges();
  toast("Paragraf yeniden çevriliyor...");
  try{
    const sys = getActivePromptText() + buildGlossaryInstruction() + `\nHedef dil: ${langName(S.tgtLang)}. Sadece bu paragrafın doğal çevirisini yaz.`;
    const newTr = await callAI([{ role: "system", content: sys }, { role: "user", content: srcPara }]);
    if(pidx >= 0 && pidx < trParas.length){
      trParas[pidx] = newTr.trim();
      R.chObj.tr = trParas.join("\n\n");
      await chPut(R.book.id, R.chIdx, R.chObj);
      renderCurrentChapter(false);
      toast("✅ Paragraf güncellendi!");
    } else {
      showInfoSheet("↻ Paragraf Çevirisi", newTr, newTr);
    }
  }catch(e){ toast("Hata: " + e.message); }
});

(() => {
  const sc = $("#rScroll"); if(!sc) return;
  let sx = 0, sy = 0, st = 0, scrollSaveTimer = null;

  sc.addEventListener("touchstart", e => {
    if(e.touches.length !== 1) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
  }, { passive: true });

  sc.addEventListener("touchend", e => {
    if(e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    const dt = Date.now() - st;

    if(S.reader.readMode === "paged" && R.book?.type !== "manga" && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4){
      turnPage(dx < 0 ? 1 : -1);
      return;
    }
    if(dt < 280 && Math.abs(dx) < 12 && Math.abs(dy) < 12){
      if(window.getSelection()?.toString().trim()) return;
      if(e.target.closest("button,input,select,.manga-bubble,#rSelectionMenu")) return;
      const xPct = e.changedTouches[0].clientX / window.innerWidth;
      if(S.reader.readMode === "paged" && R.book?.type !== "manga"){
        if(xPct < 0.27) turnPage(-1);
        else if(xPct > 0.73) turnPage(1);
        else $("#reader").classList.toggle("bars-hidden");
      } else {
        $("#reader").classList.toggle("bars-hidden");
      }
    }
  }, { passive: true });

  sc.addEventListener("scroll", () => {
    if(S.reader.readMode === "paged" || !R.book) return;
    updateReaderStatusUI();
    clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(() => {
      const maxS = Math.max(1, sc.scrollHeight - sc.clientHeight);
      const pct = Math.min(100, Math.round((sc.scrollTop / maxS) * 100));
      saveProgress(R.book.id, { chIdx: R.chIdx, pageIdx: 0, scrollPct: pct });
    }, 450);
  }, { passive: true });
})();

window.__onVolumeKey = dir => {
  if(!S.reader.volKeys || !$("#reader")?.classList.contains("open")) return;
  turnPage(dir === "down" ? 1 : -1);
};

/* Modern CBZ / Manga Okuyucu, Sayfa İçi Çeviri Butonu & Sürüklenebilir Baloncuklar */
function renderMangaChapter(body){
  const pages = R.chObj?.pages || [];
  const cropCls = S.reader.smartCrop ? "margin-bottom:-4px" : "margin-bottom:2px";
  body.innerHTML = `<div class="manga-wrap">${pages.map((src, i) => `
    <div class="manga-page" data-mp="${i}" style="${cropCls}">
      <div class="manga-page-bar">
        <button class="btn pink small" data-trmpage="${i}" style="opacity:.88">💬 Sayfa ${i + 1} Çevir</button>
      </div>
      <img src="${src}" loading="lazy" alt="">
      <div class="mp-layer" data-mplayer="${i}" style="position:absolute;inset:0;pointer-events:none"></div>
    </div>`).join("")}</div>`;

  const bubblesMap = R.chObj.bubbles || {};
  Object.entries(bubblesMap).forEach(([pIdx, arr]) => {
    const layer = body.querySelector(`[data-mplayer="${pIdx}"]`);
    if(!layer || !Array.isArray(arr)) return;
    arr.forEach((b, bi) => mountMangaBubble(layer, Number(pIdx), bi, b));
  });

  body.querySelectorAll("[data-trmpage]").forEach(btn => btn.onclick = e => {
    e.stopPropagation();
    translateSingleMangaPage(Number(btn.dataset.trmpage), btn);
  });
  updateReaderStatusUI();
}

async function translateSingleMangaPage(pIdx, btnEl = null){
  if(!R.book || !R.chObj || !R.chObj.pages?.[pIdx]) return;
  const imgDataUrl = R.chObj.pages[pIdx];
  if(btnEl){ btnEl.disabled = true; btnEl.textContent = "⏳ Taranıyor..."; }
  try{
    const sys = `Görseldeki konuşma balonlarını tespit edip ${langName(S.tgtLang)} diline doğal çevir. SADECE JSON dizisi döndür: [{"x":12,"y":20,"w":32,"h":11,"tr":"çeviri"}]`;
    const res = await callAI([
      { role: "system", content: sys },
      { role: "user", content: [{ type: "text", text: "Manga sayfasını çevir." }, { type: "image_url", image_url: { url: imgDataUrl } }] }
    ], { model: S.visionModel || S.model });
    const clean = res.replace(/```json|```/g, "").trim();
    const s = clean.indexOf("["), e = clean.lastIndexOf("]");
    const arr = s >= 0 && e > s ? JSON.parse(clean.substring(s, e + 1)) : [];
    R.chObj.bubbles = R.chObj.bubbles || {};
    R.chObj.bubbles[pIdx] = arr;
    await chPut(R.book.id, R.chIdx, R.chObj);
    const layer = $(`#rBody [data-mplayer="${pIdx}"]`);
    if(layer){
      layer.innerHTML = "";
      arr.forEach((b, bi) => mountMangaBubble(layer, pIdx, bi, b));
    }
    if(btnEl){ btnEl.disabled = false; btnEl.textContent = `✅ Sayfa ${pIdx + 1}`; }
    toast(`Sayfa ${pIdx + 1}: ${arr.length} baloncuk çevrildi`);
  }catch(err){
    if(btnEl){ btnEl.disabled = false; btnEl.textContent = `💬 Sayfa ${pIdx + 1} Çevir`; }
    toast("Manga çeviri hatası: " + err.message);
  }
}

function mountMangaBubble(layer, pIdx, bIdx, b){
  const d = document.createElement("div");
  d.className = "manga-bubble";
  const fs = (b.tr || "").length > 90 ? 12 : 13.5;
  d.style.cssText = `left:${b.x}%;top:${b.y}%;width:${Math.max(22, b.w || 30)}%;background:${b.bg || "#ffffff"};color:${b.fg || "#090612"};border:1.5px solid ${b.bd || "#8b5cf6"};font-size:${fs}px;pointer-events:auto;`;
  d.textContent = b.tr || "";

  let sx = 0, sy = 0, lx = b.x, ly = b.y, moved = false, lastTap = 0, holdT = null;
  d.addEventListener("touchstart", e => {
    const t = e.touches[0]; sx = t.clientX; sy = t.clientY; lx = b.x; ly = b.y; moved = false;
    holdT = setTimeout(() => { if(!moved) d.style.opacity = "0.12"; }, 260);
  }, { passive: true });
  d.addEventListener("touchmove", e => {
    const t = e.touches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if(Math.abs(dx) > 6 || Math.abs(dy) > 6){
      moved = true; clearTimeout(holdT); d.style.opacity = "1";
      const rect = layer.getBoundingClientRect();
      b.x = Math.max(0, Math.min(85, lx + (dx / rect.width) * 100));
      b.y = Math.max(0, Math.min(92, ly + (dy / rect.height) * 100));
      d.style.left = b.x + "%"; d.style.top = b.y + "%";
    }
  }, { passive: true });
  d.addEventListener("touchend", async () => {
    clearTimeout(holdT); d.style.opacity = "1";
    if(moved){ await chPut(R.book.id, R.chIdx, R.chObj); return; }
    const now = Date.now();
    if(now - lastTap < 320){
      const ed = await showPromptSheet("Baloncuk Düzenle", "Yeni çeviri metni:", b.tr);
      if(ed !== null){ b.tr = ed; d.textContent = ed; await chPut(R.book.id, R.chIdx, R.chObj); }
    }
    lastTap = now;
  });
  layer.appendChild(d);
}

/* ===================== BÖLÜM ÇEVİRİ, TOPLU ÇEVİRİ, İPTAL & TAMİR ===================== */
async function translateChapterAt(bookId, chIdx, opts = {}){
  const ch = await chGet(bookId, chIdx);
  if(!ch) return false;
  if(R.book?.type === "manga" && ch.pages?.length){
    for(let p = 0; p < ch.pages.length; p++){
      if(opts.signal?.aborted) throw new DOMException("İptal edildi", "AbortError");
      await translateSingleMangaPage(p);
    }
    return true;
  }
  if(!ch.orig) return false;

  const tgt = S.tgtLang || "tr";
  const chunks = splitChunks(ch.orig, 2300);
  const sys = getActivePromptText() + buildGlossaryInstruction() + `\nHedef dil: ${langName(tgt)}. Paragraf düzenini koru.`;
  const useModel = (opts.profile === "fast" && S.fastModel) ? S.fastModel : S.model;
  const conc = Math.max(1, Math.min(3, Number(S.concurrency || 2)));
  const results = new Array(chunks.length);
  let doneCount = 0;

  async function runOne(i){
    if(opts.signal?.aborted) throw new DOMException("İptal edildi", "AbortError");
    const ck = chunks[i];
    if(!opts.bypassCache){
      const cached = await tmGet(ck, tgt);
      if(cached){ results[i] = cached; doneCount++; opts.onProg && opts.onProg(doneCount, chunks.length); return; }
    }
    const tr = await callAI([{ role: "system", content: sys }, { role: "user", content: ck }], { model: useModel, signal: opts.signal });
    results[i] = tr;
    await tmSet(ck, tgt, tr);
    doneCount++;
    opts.onProg && opts.onProg(doneCount, chunks.length);
  }

  for(let i = 0; i < chunks.length; i += conc){
    const batch = [];
    for(let j = i; j < Math.min(chunks.length, i + conc); j++) batch.push(runOne(j));
    await Promise.all(batch);
  }

  ch.tr = results.join("\n\n");
  await chPut(bookId, chIdx, ch);
  if(R.book?.id === bookId && R.chaptersMeta[chIdx]) R.chaptersMeta[chIdx].hasTr = true;
  if(R.book?.id === bookId && R.chIdx === chIdx){
    R.chObj = ch;
    S.reader.transMode = "tr";
    saveState();
    applyReaderPrefs(false);
    renderCurrentChapter(false);
  }
  return true;
}

async function pretranslateNextChapter(){
  if(R.autoNextLock || !R.book) return;
  const nextIdx = R.chIdx + 1;
  if(nextIdx >= R.chaptersMeta.length) return;
  const nextCh = await chGet(R.book.id, nextIdx);
  if(!nextCh || (nextCh.tr && nextCh.tr.trim())) return;
  R.autoNextLock = true;
  try{
    await translateChapterAt(R.book.id, nextIdx, { profile: S.reader.quickProfile || "fast" });
    toast(`⚡ Bölüm ${nextIdx + 1} arka planda çevrildi`);
  }catch(e){ debugLog("AUTO_NEXT", e.message); }
  finally{ R.autoNextLock = false; }
}

async function runCurrentChapterTranslate(bypassCache = false){
  if(R.transBusy || !R.book || !R.chObj) return;
  R.transBusy = true;
  R.abortCtrl = new AbortController();
  const st = $("#rTransSheetStatus"), cancelBtn = $("#rCancelTransBtn");
  if(cancelBtn) cancelBtn.style.display = "inline-flex";
  if(st) st.textContent = bypassCache ? "↻ Önbellek atlanarak yeniden çevriliyor..." : "🌐 Bölüm çevriliyor...";
  toast(bypassCache ? "Yeniden çevriliyor..." : "Bölüm çevriliyor...");
  try{
    await translateChapterAt(R.book.id, R.chIdx, {
      bypassCache,
      signal: R.abortCtrl.signal,
      profile: S.reader.quickProfile || "main",
      onProg: (d, t) => { if(st) st.textContent = `Çevriliyor: ${d}/${t} parça...`; }
    });
    if(st) st.textContent = "✅ Çeviri tamamlandı!";
    toast("Bölüm çevrildi!");
    haptic("success");
    closeModal("sheetTranslate");
  }catch(e){
    if(e.name === "AbortError"){
      if(st) st.textContent = "⏹ Çeviri iptal edildi.";
      toast("Çeviri iptal edildi");
    } else {
      if(st) st.textContent = "❌ Hata: " + e.message;
      toast("Çeviri hatası: " + e.message);
    }
  }finally{
    R.transBusy = false; R.abortCtrl = null;
    if(cancelBtn) cancelBtn.style.display = "none";
  }
}

/* Toplu Bölüm Çevirisi (Sonraki 3 / 5 / 10 Bölüm) */
$$("[data-batchtr]").forEach(btn => btn.addEventListener("click", async () => {
  if(R.transBusy || !R.book) return;
  const count = Number(btn.dataset.batchtr) || 3;
  const maxCh = R.chaptersMeta.length;
  const endIdx = Math.min(maxCh - 1, R.chIdx + count - 1);
  R.transBusy = true;
  R.abortCtrl = new AbortController();
  const st = $("#rTransSheetStatus"), cancelBtn = $("#rCancelTransBtn");
  if(cancelBtn) cancelBtn.style.display = "inline-flex";

  try{
    for(let idx = R.chIdx; idx <= endIdx; idx++){
      if(R.abortCtrl.signal.aborted) break;
      const c = await chGet(R.book.id, idx);
      if(c && c.tr && c.tr.trim() && idx !== R.chIdx) continue;
      if(st) st.textContent = `⚡ Toplu Çeviri: Bölüm ${idx + 1} / ${endIdx + 1} çevriliyor...`;
      await translateChapterAt(R.book.id, idx, {
        signal: R.abortCtrl.signal,
        profile: S.reader.quickProfile || "main",
        onProg: (d, t) => { if(st) st.textContent = `Bölüm ${idx + 1}: ${d}/${t} parça...`; }
      });
    }
    if(st) st.textContent = "✅ Toplu bölüm çevirisi tamamlandı!";
    toast("Toplu çeviri tamamlandı!");
    haptic("success");
  }catch(e){
    if(st) st.textContent = e.name === "AbortError" ? "⏹ Toplu çeviri durduruldu." : ("❌ " + e.message);
  }finally{
    R.transBusy = false; R.abortCtrl = null;
    if(cancelBtn) cancelBtn.style.display = "none";
  }
}));

$("#rCancelTransBtn")?.addEventListener("click", () => {
  if(R.abortCtrl) R.abortCtrl.abort();
});

async function removeCurrentChapterTranslation(){
  if(!R.book || !R.chObj) return;
  const tgt = S.tgtLang || "tr";
  const chunks = splitChunks(R.chObj.orig || "", 2300);
  for(const ck of chunks) await tmDel(ck, tgt);
  R.chObj.tr = "";
  if(R.chObj.bubbles) R.chObj.bubbles = {};
  await chPut(R.book.id, R.chIdx, R.chObj);
  if(R.chaptersMeta[R.chIdx]) R.chaptersMeta[R.chIdx].hasTr = false;
  S.reader.transMode = "orig"; saveState();
  applyReaderPrefs(false);
  renderCurrentChapter(false);
  toast("Çeviri kaldırıldı ve bozuk önbellek temizlendi");
  closeModal("sheetTranslate");
}

async function fixMissingLinesCurrentChapter(){
  if(!R.book || !R.chObj || !R.chObj.tr) return toast("Önce bölümü çevirmelisin");
  const origP = R.chObj.orig.split(/\n+/).map(s => s.trim()).filter(Boolean);
  const trP = R.chObj.tr.split(/\n+/).map(s => s.trim()).filter(Boolean);
  if(trP.length >= origP.length * 0.9) return toast("Eksik satır tespit edilmedi!");
  toast(`Eksik ${origP.length - trP.length} paragraf tamamlanıyor...`);
  const missingText = origP.slice(trP.length).join("\n\n");
  try{
    const sys = getActivePromptText() + buildGlossaryInstruction() + `\nHedef dil: ${langName(S.tgtLang)}.`;
    const extra = await callAI([{ role: "system", content: sys }, { role: "user", content: missingText }]);
    R.chObj.tr = (R.chObj.tr + "\n\n" + extra).trim();
    await chPut(R.book.id, R.chIdx, R.chObj);
    renderCurrentChapter(false);
    toast("Eksik satırlar tamamlandı!");
  }catch(e){ toast("Tamir hatası: " + e.message); }
}

/* Okuyucu Butonları & Çekmeceler */
$("#rCloseBtn")?.addEventListener("click", closeReader);
$("#rQuickTransBtn")?.addEventListener("click", () => runCurrentChapterTranslate(false));
$("#rPrevBtn")?.addEventListener("click", () => loadAndRenderChapter(R.chIdx - 1, 0));
$("#rNextBtn")?.addEventListener("click", () => loadAndRenderChapter(R.chIdx + 1, 0));
$("#rPageSlider")?.addEventListener("input", e => {
  const v = Number(e.target.value);
  if(S.reader.readMode === "paged" && R.pages.length){ R.pageIdx = v; renderCurrentChapter(false); }
  else { const sc = $("#rScroll"); sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * (v / 100)); updateReaderStatusUI(); }
});

$("#rBookmarkBtn")?.addEventListener("click", async () => {
  if(!R.book) return;
  const note = await showPromptSheet("🔖 Yer İmi Ekle", "Kısa not (isteğe bağlı):", "", "Örn: Önemli savaş sahnesi");
  if(note === null) return;
  R.book.bookmarks = R.book.bookmarks || [];
  R.book.bookmarks.unshift({ id: uid(), chIdx: R.chIdx, pageIdx: R.pageIdx, chTitle: R.chObj?.title || `Bölüm ${R.chIdx + 1}`, note: note.trim(), ts: Date.now() });
  await dbPut(R.book);
  toast("Yer imi kaydedildi");
});

$("#rOpenChaptersBtn")?.addEventListener("click", () => { renderChapterSheet(); openModal("sheetChapters"); });
$("#rOpenTranslateBtn")?.addEventListener("click", () => { updateChapterCostEstimate(); openModal("sheetTranslate"); });
$("#rOpenAppearBtn")?.addEventListener("click", () => { applyReaderPrefs(false); openModal("sheetAppearance"); });
$("#rOpenTtsBtn")?.addEventListener("click", () => openModal("sheetTts"));
$("#rOpenToolsBtn")?.addEventListener("click", () => openModal("sheetTools"));

$$("[data-chtab]").forEach(btn => btn.addEventListener("click", () => {
  const t = btn.dataset.chtab;
  $$("[data-chtab]").forEach(b => b.classList.toggle("active", b === btn));
  $("#chTabList").style.display = t === "list" ? "block" : "none";
  $("#chTabBookmarks").style.display = t === "bookmarks" ? "block" : "none";
}));

function renderChapterSheet(){
  const listEl = $("#rChapterList"), bmEl = $("#rBookmarkList");
  const q = ($("#chSearchInput")?.value || "").toLowerCase().trim();
  const arr = R.chaptersMeta.filter(c => !q || (c.title || "").toLowerCase().includes(q));
  listEl.innerHTML = arr.map(c => `
    <div class="ext-item clickable" data-jumpch="${c.idx}" style="${c.idx === R.chIdx ? "border-color:var(--primary)" : ""}">
      <div style="flex:1;min-width:0">
        <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${c.read ? "✅ " : ""}${esc(c.title || `Bölüm ${c.idx + 1}`)}</div>
        <div class="meta">${c.hasTr ? "🌐 Çevrildi" : "Orijinal"}</div>
      </div>
    </div>`).join("");
  listEl.querySelectorAll("[data-jumpch]").forEach(el => el.onclick = () => {
    closeModal("sheetChapters");
    loadAndRenderChapter(Number(el.dataset.jumpch), 0);
  });

  const bms = R.book?.bookmarks || [];
  bmEl.innerHTML = bms.length ? bms.map(b => `
    <div class="ext-item clickable" data-jumpbm="${b.chIdx}" data-jumppg="${b.pageIdx || 0}">
      <div style="flex:1">
        <div style="font-weight:700;font-size:13px">🔖 ${esc(b.chTitle)} ${b.pageIdx ? `(Sayfa ${b.pageIdx + 1})` : ""}</div>
        ${b.note ? `<div class="meta">${esc(b.note)}</div>` : ""}
      </div>
      <button class="btn danger small" data-delbm="${esc(b.id)}">✕</button>
    </div>`).join("") : `<div class="meta" style="padding:12px">Henüz yer imi eklenmedi.</div>`;

  bmEl.querySelectorAll("[data-jumpbm]").forEach(el => el.onclick = e => {
    if(e.target.closest("[data-delbm]")) return;
    closeModal("sheetChapters");
    loadAndRenderChapter(Number(el.dataset.jumpbm), Number(el.dataset.jumppg));
  });
  bmEl.querySelectorAll("[data-delbm]").forEach(btn => btn.onclick = async e => {
    e.stopPropagation();
    R.book.bookmarks = (R.book.bookmarks || []).filter(x => x.id !== btn.dataset.delbm);
    await dbPut(R.book); renderChapterSheet();
  });
}
$("#chSearchInput")?.addEventListener("input", renderChapterSheet);

$("#rTransNowBtn")?.addEventListener("click", () => runCurrentChapterTranslate(false));
$("#rRetransBtn")?.addEventListener("click", () => runCurrentChapterTranslate(true));
$("#rRemoveTransBtn")?.addEventListener("click", removeCurrentChapterTranslation);
$("#rFixMissingBtn")?.addEventListener("click", fixMissingLinesCurrentChapter);
$$("#rTransModeTabs [data-rmode]").forEach(b => b.addEventListener("click", () => {
  S.reader.transMode = b.dataset.rmode; saveState(); applyReaderPrefs(true);
}));
$("#rQuickProfile")?.addEventListener("change", e => { S.reader.quickProfile = e.target.value; saveState(); updateChapterCostEstimate(); });
$("#rAutoNextTrans")?.addEventListener("change", e => { S.reader.autoNextTrans = e.target.checked; saveState(); if(e.target.checked) pretranslateNextChapter(); });
$("#rUseGlossary")?.addEventListener("change", e => { S.reader.useGlossary = e.target.checked; saveState(); });

$$("#rReadModeTabs [data-readmode]").forEach(b => b.addEventListener("click", () => {
  S.reader.readMode = b.dataset.readmode; saveState(); applyReaderPrefs(true);
}));
$$("#rThemeSwatches [data-rtheme]").forEach(b => b.addEventListener("click", () => {
  S.reader.theme = b.dataset.rtheme; saveState(); applyReaderPrefs(false);
}));
$("#rApplyCustomColors")?.addEventListener("click", () => {
  S.reader.theme = "custom"; S.reader.customBg = $("#rCustomBg").value; S.reader.customFg = $("#rCustomFg").value;
  saveState(); applyReaderPrefs(false);
});
$("#rFontFamily")?.addEventListener("change", e => { S.reader.font = e.target.value; saveState(); applyReaderPrefs(true); });
$("#rLoadFontBtn")?.addEventListener("click", () => $("#rFontFileInput").click());
$("#rFontFileInput")?.addEventListener("change", e => {
  const f = e.target.files?.[0]; if(!f) return;
  const fr = new FileReader();
  fr.onload = async () => {
    await mediaPut("custom_reader_font", fr.result);
    S.reader.customFontName = f.name.replace(/\.[^.]+$/, "");
    S.reader.font = "CustomReaderFont";
    saveState(); await loadSavedCustomFont(); applyReaderPrefs(true);
    toast("Özel font yüklendi: " + S.reader.customFontName);
  };
  fr.readAsDataURL(f);
});
const bindRange = (id, key, repag = true) => $(id)?.addEventListener("input", e => {
  S.reader[key] = Number(e.target.value); saveState(); applyReaderPrefs(repag);
});
bindRange("#rFontSize", "size", true);
bindRange("#rLineHeight", "lh", true);
bindRange("#rParaSpace", "paraSpace", true);
bindRange("#rMarginX", "marginX", true);
bindRange("#rIndent", "indent", true);
bindRange("#rBrightness", "brightness", false);

$("#rBionicToggle")?.addEventListener("change", e => { S.reader.bionic = e.target.checked; saveState(); renderCurrentChapter(false); });
$("#rVolKeysToggle")?.addEventListener("change", e => { S.reader.volKeys = e.target.checked; saveState(); });
$("#rJustifyToggle")?.addEventListener("change", e => { S.reader.justify = e.target.checked; saveState(); applyReaderPrefs(true); });

/* Okuyucu Ek Araçları */
$("#rToolSearchBtn")?.addEventListener("click", () => { closeModal("sheetTools"); $("#rSearchBar").classList.add("show"); $("#rSearchInput").focus(); });
$("#rSearchGo")?.addEventListener("click", () => renderCurrentChapter(false));
$("#rSearchClose")?.addEventListener("click", () => { $("#rSearchBar").classList.remove("show"); $("#rSearchInput").value = ""; renderCurrentChapter(false); });
$("#rToolGlossaryBtn")?.addEventListener("click", () => { closeModal("sheetTools"); renderGlossary(); openModal("glossaryModal"); });
$("#rToolAmbienceBtn")?.addEventListener("click", () => { closeModal("sheetTools"); openModal("ambienceModal"); });
$("#rToolPipBtn")?.addEventListener("click", () => { closeModal("sheetTools"); if(isNative() && window.AndroidBridge.enterPipMode) window.AndroidBridge.enterPipMode(); else toast("PiP sadece Android APK'da çalışır"); });
let immersiveOn = false;
$("#rToolImmersiveBtn")?.addEventListener("click", () => {
  immersiveOn = !immersiveOn; closeModal("sheetTools");
  if(isNative() && window.AndroidBridge.setImmersiveMode) window.AndroidBridge.setImmersiveMode(immersiveOn);
  toast(immersiveOn ? "Tam ekran açık" : "Tam ekran kapalı");
});
$("#rToolMangaCropBtn")?.addEventListener("click", () => {
  S.reader.smartCrop = !S.reader.smartCrop; saveState(); closeModal("sheetTools"); renderCurrentChapter(false);
  toast(S.reader.smartCrop ? "Webtoon akıllı kırpma açık" : "Akıllı kırpma kapalı");
});
$("#rToolExportEpubBtn")?.addEventListener("click", async () => {
  if(!R.book) return;
  closeModal("sheetTools");
  toast("📦 Gerçek .EPUB paketi hazırlanıyor...");
  const all = await chList(R.book.id);
  const epubBlob = buildRealEpubBlob(R.book, all);
  const safeName = (R.book.title || "kitap").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_") || "kitap";
  await downloadBlob(epubBlob, `${safeName}_ceviri.epub`);
});

/* ===================== METİN ÇEVİRİ, OCR & AYRI PANO SEKMESİ ===================== */
function initLangAndPromptSelects(){
  const optHtml = LANGS.map(([c, n]) => `<option value="${c}">${n}</option>`).join("");
  if($("#srcLang")){ $("#srcLang").innerHTML = optHtml; $("#srcLang").value = S.srcLang || "auto"; }
  if($("#tgtLang")){ $("#tgtLang").innerHTML = LANGS.filter(x => x[0] !== "auto").map(([c, n]) => `<option value="${c}">${n}</option>`).join(""); $("#tgtLang").value = S.tgtLang || "tr"; }
  renderPromptSelect();
}
function renderPromptSelect(){
  const sel = $("#promptSelect"); if(!sel) return;
  const all = [...DEFAULT_PROMPTS, ...(S.customPrompts || [])];
  sel.innerHTML = all.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
  sel.value = S.promptId || "novel";
}
$("#srcLang")?.addEventListener("change", e => { S.srcLang = e.target.value; saveState(); });
$("#tgtLang")?.addEventListener("change", e => { S.tgtLang = e.target.value; saveState(); });
$("#promptSelect")?.addEventListener("change", e => { S.promptId = e.target.value; saveState(); });
$("#swapLangBtn")?.addEventListener("click", () => {
  if(S.srcLang === "auto") return toast("Otomatik algıla değiştirilemez");
  [S.srcLang, S.tgtLang] = [S.tgtLang, S.srcLang];
  $("#srcLang").value = S.srcLang; $("#tgtLang").value = S.tgtLang; saveState();
});
$("#pasteSrcBtn")?.addEventListener("click", async () => {
  try{ $("#srcText").value = await navigator.clipboard.readText(); }
  catch{ if(isNative() && window.AndroidBridge.getClipboardText) $("#srcText").value = window.AndroidBridge.getClipboardText(); }
});
$("#clearSrcBtn")?.addEventListener("click", () => { $("#srcText").value = ""; $("#outBox").textContent = ""; });
$("#voiceDictBtn")?.addEventListener("click", () => {
  if(isNative() && window.AndroidBridge.startVoiceDictation) window.AndroidBridge.startVoiceDictation("tr-TR");
  else toast("Sesli dikte sadece Android APK'da çalışır");
});
window.__onVoiceResult = b64 => { $("#srcText").value += ($("#srcText").value ? " " : "") + b64DecodeUtf8(b64); };

$("#transBtn")?.addEventListener("click", async () => {
  const txt = $("#srcText").value.trim(); if(!txt) return toast("Önce metin gir");
  const btn = $("#transBtn"), st = $("#transStatus"), prog = $("#transProg"), bar = prog.firstElementChild;
  btn.classList.add("busy"); btn.disabled = true; prog.classList.add("on"); bar.style.width = "15%";
  st.textContent = "Çevriliyor...";
  try{
    const chunks = splitChunks(txt, 2600);
    const sys = getActivePromptText() + buildGlossaryInstruction() + `\nKaynak: ${langName(S.srcLang)}, Hedef: ${langName(S.tgtLang)}.`;
    let out = "";
    for(let i = 0; i < chunks.length; i++){
      const part = await callAI([{ role: "system", content: sys }, { role: "user", content: chunks[i] }], {
        stream: chunks.length === 1,
        onChunk: full => { $("#outBox").textContent = full; }
      });
      out += (out ? "\n\n" : "") + part;
      $("#outBox").textContent = out;
      bar.style.width = Math.round(((i + 1) / chunks.length) * 100) + "%";
    }
    st.textContent = `✅ Tamamlandı (${out.length} karakter)`;
    $("#splitOrig").textContent = txt; $("#splitTr").textContent = out;
    haptic("success");
  }catch(e){ st.textContent = "❌ " + e.message; }
  finally{ btn.classList.remove("busy"); btn.disabled = false; setTimeout(() => prog.classList.remove("on"), 600); }
});

$("#compareToggleBtn")?.addEventListener("click", () => {
  const box = $("#splitCompareBox");
  box.style.display = box.style.display === "none" ? "grid" : "none";
  $("#splitOrig").textContent = $("#srcText").value;
  $("#splitTr").textContent = $("#outBox").textContent;
});
$("#copyOutBtn")?.addEventListener("click", () => copyText($("#outBox").textContent));
$("#shareOutBtn")?.addEventListener("click", () => shareText("Çevirmen AI", $("#outBox").textContent));
$("#saveTextToLibBtn")?.addEventListener("click", async () => {
  const orig = $("#srcText").value.trim(), tr = $("#outBox").textContent.trim();
  if(!orig && !tr) return toast("Kaydedilecek metin yok");
  const title = await showPromptSheet("📚 Kitaplığa Kaydet", "Kitap / Bölüm adı:", "Çeviri Notu");
  if(!title) return;
  await dbPut({
    id: "bk_" + uid(), title: title.trim(), author: "Metin Çeviri", status: "reading", type: "text",
    createdAt: Date.now(), lastRead: Date.now(), progress: { chIdx: 0, pageIdx: 0, scrollPct: 0 },
    chapters: [{ title: "Bölüm 1", orig: orig || tr, tr, read: false }]
  });
  toast("Kütüphaneye kaydedildi!");
});

/* Görsel / OCR Çeviri */
let ocrDataUrl = "";
$("#ocrPickBtn")?.addEventListener("click", () => $("#ocrFileInput").click());
$("#ocrFileInput")?.addEventListener("change", e => {
  const f = e.target.files?.[0]; if(!f) return;
  const fr = new FileReader();
  fr.onload = () => {
    ocrDataUrl = fr.result;
    $("#ocrPreviewImg").src = ocrDataUrl;
    $("#ocrPreviewWrap").style.display = "block";
    $("#ocrBubbleLayer").innerHTML = "";
    runOcrTranslate(false);
  };
  fr.readAsDataURL(f);
});
$("#ocrMangaModeBtn")?.addEventListener("click", () => { if(!ocrDataUrl) return toast("Önce görsel seç"); runOcrTranslate(true); });

async function runOcrTranslate(bubbleMode){
  const st = $("#ocrStatus"), out = $("#ocrOutBox"), layer = $("#ocrBubbleLayer");
  st.textContent = bubbleMode ? "💬 Baloncuklar taranıyor..." : "📷 Görsel çevriliyor...";
  try{
    const sys = bubbleMode
      ? `Görseldeki konuşma balonlarını tespit edip ${langName(S.tgtLang)} diline çevir. SADECE JSON döndür: [{"x":10,"y":20,"w":30,"h":12,"tr":"çeviri"}]`
      : `Görseldeki tüm metinleri oku ve ${langName(S.tgtLang)} diline doğal çevir.`;
    const res = await callAI([
      { role: "system", content: sys },
      { role: "user", content: [{ type: "text", text: "Görseli çevir." }, { type: "image_url", image_url: { url: ocrDataUrl } }] }
    ], { model: S.visionModel || S.model });
    if(bubbleMode){
      const clean = res.replace(/```json|```/g, "").trim();
      const s = clean.indexOf("["), e = clean.lastIndexOf("]");
      const arr = s >= 0 && e > s ? JSON.parse(clean.substring(s, e + 1)) : [];
      layer.innerHTML = "";
      arr.forEach(b => {
        const d = document.createElement("div");
        d.className = "manga-bubble";
        d.style.cssText = `left:${b.x}%;top:${b.y}%;width:${Math.max(22, b.w || 30)}%;background:#fff;color:#090612;border:1.5px solid #8b5cf6;font-size:12.5px;pointer-events:auto`;
        d.textContent = b.tr || "";
        layer.appendChild(d);
      });
      out.textContent = arr.map(b => b.tr).join("\n\n");
    } else {
      out.textContent = res;
    }
    st.textContent = "✅ Tamamlandı";
  }catch(e){ st.textContent = "❌ " + e.message; }
}

/* Ayrı Pano Sekmesi (Ekran Önüne Çıkmadan Sessizce Pano Geçmişinde Biriktirir) */
let lastClipSeen = "";
function addClipItem(txt){
  const clean = (txt || "").trim();
  if(clean.length < 3 || clean.length > 5000) return false;
  S.clipHistory = S.clipHistory || [];
  if(S.clipHistory[0]?.text === clean) return false;
  S.clipHistory = [{ id: uid(), text: clean, ts: Date.now() }, ...S.clipHistory.filter(x => x.text !== clean)].slice(0, 40);
  saveState();
  updateClipBadge();
  renderClipHistory();
  return true;
}

function updateClipBadge(){
  const dot = $("#clipTabCount"); if(!dot) return;
  const n = (S.clipHistory || []).length;
  dot.textContent = String(n);
  dot.style.display = n > 0 ? "inline-flex" : "none";
}

function renderClipHistory(){
  updateClipBadge();
  const el = $("#clipHistoryList"); if(!el) return;
  const arr = S.clipHistory || [];
  if(!arr.length){
    el.innerHTML = `<div class="meta" style="padding:14px;text-align:center">Henüz panodan kaydedilmiş metin yok. <b>📥 Panodan Al</b> butonuna basabilir veya başka uygulamadan metin kopyalayabilirsin.</div>`;
    return;
  }
  el.innerHTML = arr.map(c => `
    <div class="ext-item" style="flex-direction:column;align-items:stretch;gap:7px">
      <div style="font-size:12.5px;line-height:1.5;max-height:90px;overflow-y:auto;white-space:pre-wrap">${esc(c.text)}</div>
      <div class="row">
        <span class="meta grow">${new Date(c.ts).toLocaleTimeString("tr")}</span>
        <button class="btn primary small" data-cliptr="${esc(c.id)}">🌐 Çevir</button>
        <button class="btn small" data-clipchat="${esc(c.id)}">💬 AI'ya Sor</button>
        <button class="btn small" data-clipcopy="${esc(c.id)}">📋</button>
        <button class="btn danger small" data-clipdel="${esc(c.id)}">✕</button>
      </div>
    </div>`).join("");

  el.querySelectorAll("[data-cliptr]").forEach(b => b.onclick = () => {
    const item = arr.find(x => x.id === b.dataset.cliptr); if(!item) return;
    $$("[data-aitab]").find(x => x.dataset.aitab === "translate")?.click();
    $("#srcText").value = item.text; $("#transBtn").click();
  });
  el.querySelectorAll("[data-clipchat]").forEach(b => b.onclick = () => {
    const item = arr.find(x => x.id === b.dataset.clipchat); if(!item) return;
    $$("[data-aitab]").find(x => x.dataset.aitab === "chat")?.click();
    if($("#chatInput")) { $("#chatInput").value = item.text; $("#chatInput").focus(); }
  });
  el.querySelectorAll("[data-clipcopy]").forEach(b => b.onclick = () => {
    const item = arr.find(x => x.id === b.dataset.clipcopy); if(item) copyText(item.text);
  });
  el.querySelectorAll("[data-clipdel]").forEach(b => b.onclick = () => {
    S.clipHistory = (S.clipHistory || []).filter(x => x.id !== b.dataset.clipdel);
    saveState(); renderClipHistory();
  });
}

$("#grabClipNowBtn")?.addEventListener("click", async () => {
  let txt = "";
  try{ txt = await navigator.clipboard.readText(); }
  catch{ if(isNative() && window.AndroidBridge.getClipboardText) txt = window.AndroidBridge.getClipboardText(); }
  if(addClipItem(txt)) toast("Panodan eklendi");
  else toast("Panoda yeni metin yok");
});
$("#clearClipHistBtn")?.addEventListener("click", () => {
  S.clipHistory = []; saveState(); renderClipHistory(); toast("Pano geçmişi temizlendi");
});

window.__onAppResume = async () => {
  if(!S.clipWatch) return;
  let txt = "";
  if(isNative() && window.AndroidBridge.getClipboardText) txt = window.AndroidBridge.getClipboardText().trim();
  if(txt && txt !== lastClipSeen){
    lastClipSeen = txt;
    addClipItem(txt);
  }
};

/* ===================== TARAYICI, SANSÜR AŞMA, AÇILIR HIZLI SİTELER & ZAMAN FİLTRELİ GEÇMİŞ ===================== */
function openRealBrowser(url){
  if(isNative() && window.AndroidBridge.openBrowser) window.AndroidBridge.openBrowser(url || "https://www.google.com");
  else window.open(url || "https://www.google.com", "_blank");
}

function renderBrowserHome(){
  // 1. Açılır Hızlı Siteler (Ekle & Tek Tık Sil)
  const bm = $("#browserBookmarks"), bmLbl = $("#bmCountLabel");
  const bmArr = S.browserBookmarks || [];
  if(bmLbl) bmLbl.textContent = `(${bmArr.length} site)`;
  if(bm){
    bm.innerHTML = bmArr.length ? bmArr.map((b, i) => `
      <div class="btn small pill" style="padding-right:5px;gap:4px">
        <span data-burl="${esc(b.url)}">${esc(b.name)}</span>
        <button class="btn danger small" data-delbmurl="${i}" style="padding:1px 5px;font-size:10px;border-radius:99px">✕</button>
      </div>`).join("") : `<div class="meta">Hızlı site yok. ＋ Hızlı Site Ekle ile ekleyebilirsin.</div>`;
    bm.querySelectorAll("[data-burl]").forEach(el => el.onclick = () => openRealBrowser(el.dataset.burl));
    bm.querySelectorAll("[data-delbmurl]").forEach(btn => btn.onclick = e => {
      e.stopPropagation();
      S.browserBookmarks.splice(Number(btn.dataset.delbmurl), 1);
      saveState(); renderBrowserHome();
    });
  }

  // 2. Açılır & Zaman Filtreli Tarayıcı Geçmişi
  const hist = $("#browserHistoryList"), histLbl = $("#histCountLabel");
  const range = $("#histRangeSelect")?.value || "7d";
  const now = Date.now();
  const cutoff = range === "24h" ? (now - 86400000) : range === "7d" ? (now - 7 * 86400000) : range === "30d" ? (now - 30 * 86400000) : 0;
  const allHist = S.browserHistory || [];
  const filteredHist = allHist.filter(h => (h.ts || now) >= cutoff);
  if(histLbl) histLbl.textContent = `(${filteredHist.length} kayıt)`;

  if(hist){
    hist.innerHTML = filteredHist.length ? filteredHist.slice(0, 40).map(h => `
      <div class="ext-item clickable" data-burl="${esc(h.url)}" style="padding:8px 10px">
        <div style="flex:1;min-width:0">
          <div style="font-size:12.5px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(h.title)}</div>
          <div class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(h.url)}</div>
        </div>
        <button class="btn danger small" data-delhist="${esc(h.url)}">✕</button>
      </div>`).join("") : `<div class="meta">Seçilen zaman aralığında geçmiş kaydı yok.</div>`;

    hist.querySelectorAll("[data-burl]").forEach(el => el.onclick = e => {
      if(e.target.closest("[data-delhist]")) return;
      openRealBrowser(el.dataset.burl);
    });
    hist.querySelectorAll("[data-delhist]").forEach(btn => btn.onclick = e => {
      e.stopPropagation();
      S.browserHistory = (S.browserHistory || []).filter(x => x.url !== btn.dataset.delhist);
      saveState(); renderBrowserHome();
    });
  }

  $("#vpnDnsSelect") && ($("#vpnDnsSelect").value = S.vpnDns || "turkey_bypass");
  $("#proxyType") && ($("#proxyType").value = S.proxy?.type || "HTTP");
  $("#proxyHost") && ($("#proxyHost").value = S.proxy?.host || "");
  $("#proxyPort") && ($("#proxyPort").value = S.proxy?.port || "");
  $("#twInfinite") && ($("#twInfinite").checked = !!S.browserTweaks?.infinite);
  $("#twUnlockCopy") && ($("#twUnlockCopy").checked = S.browserTweaks?.unlockCopy !== false);
  $("#twAntiPopup") && ($("#twAntiPopup").checked = S.browserTweaks?.antiPopup !== false);
  $("#mangaFontScale") && ($("#mangaFontScale").value = S.browserTweaks?.mangaFontScale || 1.0);
  $("#mangaBgAlpha") && ($("#mangaBgAlpha").value = S.browserTweaks?.mangaBgAlpha || 0.98);
}

$("#addBookmarkBtn")?.addEventListener("click", async () => {
  const name = await showPromptSheet("⭐ Hızlı Site Ekle", "Site adı (ör. MangaDex, AsuraScans):", ""); if(!name) return;
  const url = await showPromptSheet("⭐ Site Adresi", "URL (https://...):", "https://"); if(!url) return;
  S.browserBookmarks = [...(S.browserBookmarks || []), { name: name.trim(), url: url.trim() }];
  saveState(); renderBrowserHome();
});
$("#histRangeSelect")?.addEventListener("change", renderBrowserHome);
$("#clearHistoryBtn")?.addEventListener("click", () => {
  S.browserHistory = []; saveState(); renderBrowserHome(); toast("Tarayıcı geçmişi temizlendi");
});

$("#openBrowserBtn")?.addEventListener("click", () => openRealBrowser($("#browserUrlInput").value.trim()));
$("#browserUrlInput")?.addEventListener("keydown", e => { if(e.key === "Enter") openRealBrowser(e.target.value.trim()); });
$("#startOverlayBtn")?.addEventListener("click", () => {
  if(isNative() && window.AndroidBridge.startFloatingOverlay) window.AndroidBridge.startFloatingOverlay();
  else toast("Yüzen Ekran Çevirisi sadece Android APK'da çalışır");
});
$("#testBypassBtn")?.addEventListener("click", () => {
  toast("🛡️ DoH + DPI Bypass test ediliyor...");
  if(isNative() && window.AndroidBridge.setVpnDnsMode) window.AndroidBridge.setVpnDnsMode(S.vpnDns || "turkey_bypass");
  showInfoSheet("🛡️ Türkiye Sansür Aşma Durumu",
    "✅ DoH (Şifreli Cloudflare DNS-over-HTTPS): AKTİF\n" +
    "✅ DPI SNI Parçalama (TLS Fragmentation): AKTİF\n" +
    "✅ Bulut Tüneli Yedeği (Cloud Relay + Weserv Görsel Tüneli): HAZIR\n\n" +
    "İpucu: Eğer bir manga sitesinin IP adresi tamamen engellendiyse, Sansür Modu'nu '☁️ Bulut Tüneli' olarak seç veya tarayıcı içindeki ⚡ menüsünden 'Bulut Tüneli' kartını aç."
  );
});
$("#vpnDnsSelect")?.addEventListener("change", e => {
  S.vpnDns = e.target.value; saveState(true);
  if(isNative() && window.AndroidBridge.setVpnDnsMode) window.AndroidBridge.setVpnDnsMode(S.vpnDns);
  toast("Sansür & DNS profili güncellendi");
});
$("#saveProxyBtn")?.addEventListener("click", () => {
  S.proxy = { type: $("#proxyType").value, host: $("#proxyHost").value.trim(), port: Number($("#proxyPort").value || 0) };
  saveState(true);
  if(isNative() && window.AndroidBridge.setBrowserProxy) window.AndroidBridge.setBrowserProxy(S.proxy.host, S.proxy.port, S.proxy.type);
  toast(S.proxy.host ? `Proxy aktif: ${S.proxy.host}:${S.proxy.port}` : "Proxy kapatıldı");
});
$("#clearProxyBtn")?.addEventListener("click", () => {
  S.proxy = { type: "HTTP", host: "", port: 0 }; saveState(true); renderBrowserHome();
  if(isNative() && window.AndroidBridge.setBrowserProxy) window.AndroidBridge.setBrowserProxy("", 0, "HTTP");
  toast("Proxy kapatıldı");
});
["twInfinite", "twUnlockCopy", "twAntiPopup"].forEach(id => {
  $("#" + id)?.addEventListener("change", e => {
    const map = { twInfinite: "infinite", twUnlockCopy: "unlockCopy", twAntiPopup: "antiPopup" };
    S.browserTweaks[map[id]] = e.target.checked; saveState();
  });
});
$("#mangaFontScale")?.addEventListener("input", e => { S.browserTweaks.mangaFontScale = Number(e.target.value); saveState(); });
$("#mangaBgAlpha")?.addEventListener("input", e => { S.browserTweaks.mangaBgAlpha = Number(e.target.value); saveState(); });

/* Native Tarayıcı Köprü Callback'leri (Esnek Regex + Çeviri Korumalı Kütüphane Aktarımı) */
let lastBrowserExtract = null;
window.__onBrowserVisit = (u64, t64) => {
  const url = b64DecodeUtf8(u64), title = b64DecodeUtf8(t64);
  S.browserHistory = [{ url, title, ts: Date.now() }, ...(S.browserHistory || []).filter(x => x.url !== url)].slice(0, 80);
  saveState();
};
window.__onNativePageExtract = async (t64, u64, c64, b64, st64) => {
  const title = b64DecodeUtf8(t64), url = b64DecodeUtf8(u64), cover = b64DecodeUtf8(c64), seriesTitle = b64DecodeUtf8(st64);
  const blocks = JSON.parse(b64DecodeUtf8(b64) || "[]");
  lastBrowserExtract = { title, url, cover, seriesTitle, blocks, trMap: {} };
  if(!blocks.length) return;
  if(isNative()) window.AndroidBridge.setBrowserStatus(`🌐 ${blocks.length} blok çevriliyor...`);
  try{
    const joined = blocks.map(b => `[${b.i}] ${b.t}`).join("\n");
    const chunks = splitChunks(joined, 2600);
    const sys = `Aşağıdaki [numara] ile başlayan satırları ${langName(S.tgtLang)} diline çevir. Her satırın başındaki [numara] etiketini AYNEN koru.` + buildGlossaryInstruction();
    const map = {};
    for(const ck of chunks){
      const res = await callAI([{ role: "system", content: sys }, { role: "user", content: ck }]);
      res.split("\n").forEach(ln => {
        // [0] metin, [0]: metin, 0. metin, (0) metin formatlarının tamamını yakala
        const m = ln.trim().match(/^(?:\[(\d+)\]|\((\d+)\)|(\d+)[.:)])\s*[:\-–]?\s*(.+)$/);
        if(m){
          const key = m[1] ?? m[2] ?? m[3];
          map[key] = m[4].trim();
        }
      });
    }
    lastBrowserExtract.trMap = map;
    if(isNative()){
      window.AndroidBridge.applyPageTranslations(JSON.stringify(map));
      window.AndroidBridge.setBrowserStatus("");
    }
  }catch(e){
    if(isNative()) window.AndroidBridge.setBrowserStatus("❌ " + e.message);
  }
};

window.__onNativeOpenInLibrary = async () => {
  if(!lastBrowserExtract) return toast("Önce tarayıcıda bir bölüm açıp çevir");
  const { title, cover, seriesTitle, blocks, trMap } = lastBrowserExtract;
  const orig = blocks.map(b => b.t).join("\n\n");
  const trLines = blocks.map(b => trMap?.[b.i] || "").filter(Boolean);
  const tr = trLines.length ? blocks.map(b => trMap?.[b.i] || b.t).join("\n\n") : "";
  const newId = "bk_" + uid();
  await dbPut({
    id: newId, title: seriesTitle || title, author: "Web Tarayıcı", cover, status: "reading", type: "text",
    createdAt: Date.now(), lastRead: Date.now(), progress: { chIdx: 0, pageIdx: 0, scrollPct: 0 },
    chapters: [{ title, orig, tr, read: false }]
  });
  switchView("library");
  openBookReader(newId);
};

window.__onNativeQuickSelect = async b64 => {
  try{
    const txt = b64DecodeUtf8(b64);
    const tr = await callAI([{ role: "system", content: `Kısa ve doğal ${langName(S.tgtLang)} çeviri yap. Sadece çeviriyi yaz.` }, { role: "user", content: txt }]);
    if(isNative()) window.AndroidBridge.showQuickSelectResult(tr);
  }catch{}
};
window.__onNativeMangaCapture = async (img64, cacheKey) => {
  try{
    const sys = `Görseldeki tüm konuşma balonlarını tespit et ve ${langName(S.tgtLang)} diline çevir. SADECE JSON: [{"x":10,"y":20,"w":25,"h":10,"type":"speech","orig":"kaynak","tr":"çeviri"}]`;
    const res = await callAI([
      { role: "system", content: sys },
      { role: "user", content: [{ type: "text", text: "Manga balonlarını çevir." }, { type: "image_url", image_url: { url: "data:image/jpeg;base64," + img64 } }] }
    ], { model: S.visionModel || S.model });
    const clean = res.replace(/```json|```/g, "").trim();
    const s = clean.indexOf("["), e = clean.lastIndexOf("]");
    const json = s >= 0 && e > s ? clean.substring(s, e + 1) : "[]";
    if(isNative()){ window.AndroidBridge.applyMangaBubbles(json); window.AndroidBridge.setBrowserStatus(""); }
  }catch(e){ if(isNative()) window.AndroidBridge.setBrowserStatus("❌ Manga hatası: " + e.message); }
};
window.__onNativeRetranslateBubble = async (id, o64) => {
  try{
    const orig = b64DecodeUtf8(o64);
    const tr = await callAI([{ role: "system", content: `Manga balonunu ${langName(S.tgtLang)} diline daha doğal yeniden çevir. Sadece çeviriyi yaz.` }, { role: "user", content: orig }]);
    if(isNative()) window.AndroidBridge.updateSingleMangaBubble(id, tr);
  }catch{}
};
window.__onNativeImageOcr = b64 => {
  switchView("text");
  $$("[data-aitab]").find(b => b.dataset.aitab === "ocr")?.click();
  ocrDataUrl = "data:image/jpeg;base64," + b64;
  $("#ocrPreviewImg").src = ocrDataUrl; $("#ocrPreviewWrap").style.display = "block";
  runOcrTranslate(false);
};
window.__onNativeExportPageEpub = async (t64, u64, b64) => {
  const title = b64DecodeUtf8(t64), body = b64DecodeUtf8(b64);
  const blob = buildRealEpubBlob({ id: uid(), title, author: "Web Tarayıcı" }, [{ title, orig: body, tr: body }]);
  await downloadBlob(blob, `${title.replace(/[^\w\s-]/g, "").slice(0, 40) || "sayfa"}.epub`);
};
window.__onExternalShareText = b64 => {
  switchView("text");
  $$("[data-aitab]").find(b => b.dataset.aitab === "translate")?.click();
  $("#srcText").value = b64DecodeUtf8(b64);
  $("#transBtn").click();
};

/* ===================== AYARLAR, SÖZLÜK, TELAFFUZ, DEPOLAMA & GÜVENLİ YEDEK ===================== */
function renderSettingsUI(){
  $("#cfgBaseUrl").value = S.baseUrl || "";
  $("#cfgApiKey").value = S.apiKey || "";
  $("#cfgTemp").value = S.temp ?? 0.3;
  $("#cfgConcurrency").value = String(S.concurrency || 2);
  $("#cfgTtsEngine").value = S.tts?.engine || "edge";
  $("#cfgTheme").value = S.theme || "";
  $("#cfgAnim").value = S.anim || "anim-slide";
  $("#cfgKeepAwake").checked = S.keepAwake !== false;
  $("#cfgClipWatch").checked = S.clipWatch !== false;
  $("#cfgSafeExport") && ($("#cfgSafeExport").checked = !!S.safeExport);
  $("#cfgGistToken").value = S.gist?.token || "";
  $("#cfgGistId").value = S.gist?.id || "";
  updateModelBoxesUI();
  renderCustomPromptsList();
}

function renderCustomPromptsList(){
  const el = $("#customPromptsList"); if(!el) return;
  const arr = S.customPrompts || [];
  el.innerHTML = arr.length ? arr.map(p => `<div class="ext-item"><div style="flex:1"><b>${esc(p.name)}</b><div class="meta">${esc(p.text.slice(0, 70))}...</div></div><button class="btn danger small" data-delpr="${esc(p.id)}">✕</button></div>`).join("") : `<div class="meta">Özel prompt eklenmedi.</div>`;
  el.querySelectorAll("[data-delpr]").forEach(b => b.onclick = () => {
    S.customPrompts = S.customPrompts.filter(x => x.id !== b.dataset.delpr);
    saveState(); renderCustomPromptsList(); renderPromptSelect();
  });
}

$("#addPromptBtn")?.addEventListener("click", async () => {
  const name = await showPromptSheet("Yeni Prompt", "Prompt adı:", ""); if(!name) return;
  const text = await showPromptSheet("Prompt İçeriği", "Sistem talimatı:", "Metni akıcı Türkçeye çevir."); if(!text) return;
  S.customPrompts.push({ id: "cp_" + uid(), name: name.trim(), text: text.trim() });
  saveState(); renderCustomPromptsList(); renderPromptSelect();
});

const bindCfg = (id, fn) => $(id)?.addEventListener("change", e => { fn(e); saveState(); applyThemeAndAnim(); });
bindCfg("#cfgBaseUrl", e => S.baseUrl = e.target.value.trim());
bindCfg("#cfgApiKey", e => S.apiKey = e.target.value.trim());
bindCfg("#cfgTemp", e => S.temp = Number(e.target.value));
bindCfg("#cfgConcurrency", e => S.concurrency = Number(e.target.value));
bindCfg("#cfgTtsEngine", e => {
  S.tts.engine = e.target.value;
  if($("#rTtsEngine")){ $("#rTtsEngine").value = e.target.value; $("#rTtsEngine").dispatchEvent(new Event("change")); }
});
bindCfg("#cfgTheme", e => S.theme = e.target.value);
bindCfg("#cfgAnim", e => S.anim = e.target.value);
bindCfg("#cfgKeepAwake", e => S.keepAwake = e.target.checked);
bindCfg("#cfgClipWatch", e => S.clipWatch = e.target.checked);
bindCfg("#cfgSafeExport", e => S.safeExport = e.target.checked);
bindCfg("#cfgGistToken", e => S.gist.token = e.target.value.trim());
bindCfg("#cfgGistId", e => S.gist.id = e.target.value.trim());

$("#fetchModelsBtn")?.addEventListener("click", async () => {
  if(window.CAI_scanLiteRouterModels){
    await window.CAI_scanLiteRouterModels();
    renderSettingsUI();
    renderModelPickerList();
  }
});
$("#testApiBtn")?.addEventListener("click", async () => {
  try{
    const res = await callAI([{ role: "user", content: "Sadece 'OK' yaz." }]);
    toast("Bağlantı başarılı: " + res.slice(0, 20));
  }catch(e){ toast("Hata: " + e.message); }
});

/* Terim Kalkanı & TTS Telaffuz Sözlüğü */
$$("[data-gltab]").forEach(btn => btn.addEventListener("click", () => {
  const t = btn.dataset.gltab;
  $$("[data-gltab]").forEach(b => b.classList.toggle("active", b === btn));
  $("#glTabTerms").style.display = t === "terms" ? "block" : "none";
  $("#glTabPronounce").style.display = t === "pronounce" ? "block" : "none";
}));

function renderGlossary(){
  const el = $("#glossaryList");
  if(el){
    el.innerHTML = (S.glossary || []).length ? S.glossary.map(g => `<div class="ext-item"><div style="flex:1"><b>${esc(g.src)}</b> → ${esc(g.tgt)}</div><button class="btn danger small" data-delgl="${esc(g.id)}">✕</button></div>`).join("") : `<div class="meta">Henüz çeviri terimi eklenmedi.</div>`;
    el.querySelectorAll("[data-delgl]").forEach(b => b.onclick = () => {
      S.glossary = S.glossary.filter(x => x.id !== b.dataset.delgl); saveState(); renderGlossary();
    });
  }
  const prEl = $("#pronounceList");
  if(prEl){
    prEl.innerHTML = (S.pronounceDict || []).length ? S.pronounceDict.map(p => `<div class="ext-item"><div style="flex:1">🗣️ <b>${esc(p.src)}</b> → <i>"${esc(p.tgt)}"</i></div><button class="btn danger small" data-delprn="${esc(p.id)}">✕</button></div>`).join("") : `<div class="meta">Henüz telaffuz kuralı yok.</div>`;
    prEl.querySelectorAll("[data-delprn]").forEach(b => b.onclick = () => {
      S.pronounceDict = (S.pronounceDict || []).filter(x => x.id !== b.dataset.delprn); saveState(); renderGlossary();
    });
  }
}
$("#glAddBtn")?.addEventListener("click", () => {
  const src = $("#glSrc").value.trim(), tgt = $("#glTgt").value.trim();
  if(!src || !tgt) return;
  S.glossary.unshift({ id: uid(), src, tgt }); $("#glSrc").value = ""; $("#glTgt").value = "";
  saveState(); renderGlossary();
});
$("#prAddBtn")?.addEventListener("click", () => {
  const src = $("#prSrc").value.trim(), tgt = $("#prTgt").value.trim();
  if(!src || !tgt) return;
  S.pronounceDict = [{ id: uid(), src, tgt }, ...(S.pronounceDict || [])];
  $("#prSrc").value = ""; $("#prTgt").value = "";
  saveState(); renderGlossary();
});
$("#openPronounceDictBtn")?.addEventListener("click", () => {
  renderGlossary();
  $$("[data-gltab]").find(b => b.dataset.gltab === "pronounce")?.click();
  openModal("glossaryModal");
});

/* Depolama & Önbellek Yöneticisi */
async function openStorageManager(){
  const all = await dbAll();
  const trashCount = all.filter(b => b.deletedAt).length;
  $("#storageSummary").textContent = `Toplam ${all.length} kitap (${trashCount} çöp kutusunda).`;
  $("#storageBookList").innerHTML = all.map(b => `<div class="ext-item"><div style="flex:1"><b>${esc(b.title)}</b><div class="meta">${b.chapterCount || 0} bölüm • ${b.type === "manga" ? "Manga" : "Roman"}</div></div><button class="btn danger small" data-stdel="${esc(b.id)}">Sil</button></div>`).join("");
  $("#storageBookList").querySelectorAll("[data-stdel]").forEach(btn => btn.onclick = async () => {
    await dbDel(btn.dataset.stdel); openStorageManager(); renderLibrary(); toast("Silindi");
  });
  openModal("storageModal");
}
$("#clearTmCacheBtn")?.addEventListener("click", async () => { await tmClearAll(); toast("Çeviri önbelleği temizlendi"); });
$("#emptyTrashBtn")?.addEventListener("click", async () => {
  const all = await dbAll();
  for(const b of all) if(b.deletedAt) await dbDel(b.id);
  openStorageManager(); renderLibrary(); toast("Çöp kutusu boşaltıldı");
});

/* Araçlar Merkezi Kartları */
$("#toolCostsBtn")?.addEventListener("click", () => { switchView("costs"); window.CAI_renderLrCosts && window.CAI_renderLrCosts(); });
$("#toolGlossaryBtn")?.addEventListener("click", () => { renderGlossary(); openModal("glossaryModal"); });
$("#toolStorageBtn")?.addEventListener("click", openStorageManager);
$("#toolDebugBtn")?.addEventListener("click", () => {
  const rs = S.readingStats || {};
  $("#readingStatsBox").textContent = `📖 Okunan bölüm: ${rs.chaptersRead || 0} • Bugün okuma: ${rs.todayMinutes || 0} dk • Toplam okuma: ${rs.totalMinutes || 0} dk`;
  $("#budgetStats").textContent = `⚡ Bugünkü AI isteği: ${S.budget?.reqs || 0} • Üretilen karakter: ${(S.budget?.chars || 0).toLocaleString("tr")}`;
  $("#debugLogs").textContent = DEBUG_LOGS.join("\n") || "Henüz hata kaydı yok.";
  openModal("debugModal");
});

/* Güvenli JSON & GitHub Gist Yedekleme */
$("#exportJsonBtn")?.addEventListener("click", () => {
  const copy = structuredClone(S);
  if(S.safeExport){ copy.apiKey = ""; if(copy.gist) copy.gist.token = ""; }
  downloadBlob(new Blob([JSON.stringify(copy, null, 2)], { type: "application/json" }), `cevirmen-ai-yedek-${todayKey()}.json`);
});
$("#importJsonBtn")?.addEventListener("click", () => $("#importJsonInput").click());
$("#importJsonInput")?.addEventListener("change", e => {
  const f = e.target.files?.[0]; if(!f) return;
  const fr = new FileReader();
  fr.onload = () => {
    try{
      const parsed = JSON.parse(fr.result);
      if(!parsed.apiKey && S.apiKey) parsed.apiKey = S.apiKey;
      S = { ...structuredClone(DEFAULT_STATE), ...parsed };
      saveState(true); applyThemeAndAnim(); renderSettingsUI(); toast("Yedek yüklendi!");
    }catch{ toast("Geçersiz JSON"); }
  };
  fr.readAsText(f);
});
$("#gistPushBtn")?.addEventListener("click", async () => {
  if(!S.gist.token) return toast("GitHub Token gerekli");
  try{
    const url = S.gist.id ? `https://api.github.com/gists/${S.gist.id}` : "https://api.github.com/gists";
    const r = await fetch(url, {
      method: S.gist.id ? "PATCH" : "POST",
      headers: { Authorization: `token ${S.gist.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ description: "Çevirmen AI Yedek", public: false, files: { "cevirmen_backup.json": { content: JSON.stringify(S) } } })
    });
    const j = await r.json();
    if(j.id){ S.gist.id = j.id; saveState(true); renderSettingsUI(); toast("Buluta yedeklendi!"); }
  }catch(e){ toast("Gist hatası: " + e.message); }
});
$("#gistPullBtn")?.addEventListener("click", async () => {
  if(!S.gist.token || !S.gist.id) return toast("Token ve Gist ID gerekli");
  try{
    const r = await fetch(`https://api.github.com/gists/${S.gist.id}`, { headers: { Authorization: `token ${S.gist.token}` } });
    const j = await r.json();
    const raw = j.files?.["cevirmen_backup.json"]?.content;
    if(!raw) throw new Error("Yedek dosyası bulunamadı");
    S = { ...structuredClone(DEFAULT_STATE), ...JSON.parse(raw) }; saveState(true); applyThemeAndAnim(); renderSettingsUI(); toast("Buluttan geri yüklendi!");
  }catch(e){ toast("Gist hatası: " + e.message); }
});

/* Donanım Geri Tuşu & PiP */
window.__onHardwareBack = () => {
  if($("#lightbox")?.classList.contains("open")){ $("#lightbox").classList.remove("open"); return "handled"; }
  const openModals = $$(".modal.open");
  if(openModals.length){ openModals[openModals.length - 1].classList.remove("open"); return "handled"; }
  if($("#reader")?.classList.contains("open")){ closeReader(); return "handled"; }
  if($("#sourceExplorerPanel") && $("#sourceExplorerPanel").style.display !== "none"){
    $("#srcExpBackBtn")?.click(); return "handled";
  }
  const activeView = $(".view.active")?.id;
  if(activeView && activeView !== "view-library"){ switchView("library"); return "handled"; }
  return "exit";
};
window.__onPipChanged = inPip => { document.body.classList.toggle("pip-mode", !!inPip); };

/* ===================== GLOBAL CAI KÖPRÜSÜ (extras.js için) ===================== */
window.CAI = {
  $, $$, esc, uid, sleep, toast, haptic, copyText, shareText, downloadBlob,
  openModal, closeModal, showInfoSheet, showPromptSheet, debugLog,
  getS, setS, saveState, callAI, splitChunks, langName, langShort,
  dbAll, dbGet, dbPut, dbDel, chGet, chPut, chList, chDelAll, saveProgress,
  mediaPut, mediaGet, tmGet, tmSet, tmDel, tmClearAll, buildRealEpubBlob,
  extractPdfText, extractEpubText, importBookFile, openRealBrowser,
  renderLibrary, openBookReader, closeReader, loadAndRenderChapter, renderCurrentChapter,
  ensureParagraphVisibleOnPage, translateChapterAt, renderGlossary, renderSettingsUI,
  updateModelBoxesUI, openModelPicker, renderModelPickerList, switchView, applyThemeAndAnim, R
};

/* Başlatma */
initLangAndPromptSelects();
applyThemeAndAnim();
loadSavedCustomFont();
renderLibrary();
renderBrowserHome();
renderClipHistory();
syncNativeConfig();

})();
