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
  vpnDns: "adguard",
  proxy: { type: "HTTP", host: "", port: 0 },
  browserTweaks: { infinite: false, unlockCopy: true, antiPopup: true, mangaFontScale: 1.0, mangaBgAlpha: 0.98 },
  browserBookmarks: [
    { name: "NovelBin", url: "https://novelbin.com" },
    { name: "RoyalRoad", url: "https://www.royalroad.com" },
    { name: "WuxiaWorld", url: "https://www.wuxiaworld.com" },
    { name: "MangaDex", url: "https://mangadex.org" }
  ],
  browserHistory: [],
  glossary: [],
  flashcards: [],
  watchlist: [],
  notifs: [],
  repos: [],
  installedExts: [],
  lrCosts: [],
  lrLastScan: 0,
  gist: { token: "", id: "" },
  tts: { engine: "google_tr", voice: "tr", rate: 1.0, pitch: 1.0, autoNext: true, customUrl: "" },
  budget: { reqs: 0, chars: 0, day: todayKey() },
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

const STATE_KEY = "cevirmen_ai_v10_state";
function loadState(){
  try{
    const raw = localStorage.getItem(STATE_KEY) || localStorage.getItem("cevirmen_ai_v9_state") || localStorage.getItem("cevirmen_ai_state");
    if(!raw) return structuredClone(DEFAULT_STATE);
    const p = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE), ...p,
      proxy: { ...DEFAULT_STATE.proxy, ...(p.proxy || {}) },
      browserTweaks: { ...DEFAULT_STATE.browserTweaks, ...(p.browserTweaks || {}) },
      gist: { ...DEFAULT_STATE.gist, ...(p.gist || {}) },
      tts: { ...DEFAULT_STATE.tts, ...(p.tts || {}) },
      budget: { ...DEFAULT_STATE.budget, ...(p.budget || {}) },
      reader: { ...DEFAULT_STATE.reader, ...(p.reader || {}) }
    };
  }catch{ return structuredClone(DEFAULT_STATE); }
}

let S = loadState();
const getS = () => S;
const setS = ns => { S = ns; saveState(); };

function saveState(){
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
      dnsMode: S.vpnDns || "adguard",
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
    req.onsuccess = () => {
      const arr = (req.result || []).sort((a, b) => a.idx - b.idx);
      res(arr);
    };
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
  if(!book || !book.id) return;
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

/* TM Çeviri Önbelleği (Hatalı çeviri temizleme destekli) */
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

/* ===================== AI ÇAĞRI & PARÇALAMA MOTORU ===================== */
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

async function callAI(messages, opts = {}){
  const apiKey = (S.apiKey || "").trim();
  const baseUrl = (S.baseUrl || "https://api.literouter.com/v1").replace(/\/+$/, "");
  const model = (opts.model || S.model || "").trim();
  if(!apiKey || !model) throw new Error("Ayarlardan API Key ve Model seçmelisin!");

  const body = {
    model,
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
    throw new Error(`API ${res.status}: ${errTxt.slice(0, 140)}`);
  }

  // Bütçe sayacı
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

/* ===================== TEMA, ANİMASYON VE SEKMELER ===================== */
function applyThemeAndAnim(){
  document.body.classList.remove("th-pink", "th-blue", "th-emerald", "th-amoled", "anim-slide", "anim-fade", "anim-zoom", "anim-none");
  if(S.theme) document.body.classList.add(S.theme);
  document.body.classList.add(S.anim || "anim-slide");
  const bg = S.theme === "th-amoled" ? "#000000" : (S.theme === "th-blue" ? "#040712" : (S.theme === "th-emerald" ? "#030a08" : "#06040b"));
  if(isNative() && window.AndroidBridge.setSystemBarsColor) window.AndroidBridge.setSystemBarsColor(bg);
  if(isNative() && window.AndroidBridge.setKeepScreenOn) window.AndroidBridge.setKeepScreenOn(!!S.keepAwake);
  const hm = $("#hdrModel");
  if(hm) hm.textContent = S.model ? `⚡ ${S.model.split("/").pop()}` : "⚡ Model seçilmedi";
}

function switchView(name){
  $$(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + name));
  $$("nav.bnav button").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  if(name === "library") renderLibrary();
  if(name === "settings") renderSettingsUI();
  if(name === "browser") renderBrowserHome();
}
$$("nav.bnav button").forEach(b => b.addEventListener("click", () => { haptic("light"); switchView(b.dataset.view); }));
$("#hdrModel")?.addEventListener("click", () => switchView("settings"));
$("#lrBackBtn")?.addEventListener("click", () => switchView("settings"));
$("#hdrOverlayBtn")?.addEventListener("click", () => {
  if(isNative() && window.AndroidBridge.startFloatingOverlay) window.AndroidBridge.startFloatingOverlay();
  else toast("Yüzen Ekran Çevirisi sadece Android APK'da çalışır");
});

/* Çeviri & AI alt sekmeleri */
$$("[data-aitab]").forEach(btn => btn.addEventListener("click", () => {
  const t = btn.dataset.aitab;
  $$("[data-aitab]").forEach(b => b.classList.toggle("active", b === btn));
  ["translate", "chat", "ocr"].forEach(k => { const el = $("#aitab-" + k); if(el) el.style.display = k === t ? "block" : "none"; });
}));

/* Keşfet alt sekmeleri */
$$("[data-disc]").forEach(btn => btn.addEventListener("click", () => {
  const t = btn.dataset.disc;
  $$("[data-disc]").forEach(b => b.classList.toggle("active", b === btn));
  ["search", "repos", "updates"].forEach(k => { const el = $("#disc-" + k); if(el) el.style.display = k === t ? "block" : "none"; });
}));

/* ===================== SAF JS ZIP / EPUB / CBZ / PDF / DOCX OKUYUCU ===================== */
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

  // 1. META-INF/container.xml -> content.opf yolunu bul (Bölüm sırası düzeltmesi!)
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
    const baseDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
    const opfDoc = parser.parseFromString(dec.decode(files.get(opfPath)), "application/xml");
    title = opfDoc.querySelector("title")?.textContent?.trim() || "";
    author = opfDoc.querySelector("creator")?.textContent?.trim() || "";
    const manifest = new Map();
    opfDoc.querySelectorAll("manifest item").forEach(it => {
      const id = it.getAttribute("id"), href = it.getAttribute("href"), mt = it.getAttribute("media-type") || "";
      if(id && href) manifest.set(id, { path: decodeURIComponent(baseDir + href), mt, props: it.getAttribute("properties") || "" });
    });
    // Kapak bul
    const covItem = [...manifest.values()].find(v => v.props.includes("cover-image") || (v.mt.startsWith("image/") && /cover/i.test(v.path)));
    if(covItem && files.has(covItem.path)){
      coverData = `data:${covItem.mt};base64,${u8ToBase64(files.get(covItem.path))}`;
    }
    // Spine sırasını takip et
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
      // Her 30 sayfayı 1 bölüm yap (RAM dostu)
      for(let i = 0; i < pages.length; i += 30){
        book.chapters.push({ title: `Sayfa ${i + 1}–${Math.min(pages.length, i + 30)}`, pages: pages.slice(i, i + 30), bubbles: {}, read: false });
      }
    } else if(ext === "docx"){
      const files = await unzipBuffer(buf);
      const xml = files.get("word/document.xml");
      if(!xml) throw new Error("DOCX içeriği okunamadı");
      const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), "application/xml");
      const paras = [...doc.getElementsByTagName("w:p")].map(p => p.textContent.trim()).filter(Boolean);
      const full = paras.join("\n\n");
      book.chapters = splitTextIntoChapters(full, baseTitle);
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

/* Android Parçalı (Chunked) Dosya Aktarım Köprüsü */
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
  const blob = new Blob(parts);
  const file = new File([blob], fname);
  await importBookFile(file, !!openNow);
};
window.__onNativeFileImport = async (fn64, b64, openNow) => {
  const fname = b64DecodeUtf8(fn64);
  const bin = atob(b64), u8 = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  await importBookFile(new File([u8], fname), !!openNow);
};

/* ===================== KÜTÜPHANE & KALDIĞIN YERDEN DEVAM ET ===================== */
let activeLibFilter = "all";
$$("#libStatusPills [data-libfilter]").forEach(btn => btn.addEventListener("click", () => {
  activeLibFilter = btn.dataset.libfilter;
  $$("#libStatusPills [data-libfilter]").forEach(b => b.classList.toggle("active", b === btn));
  renderLibrary();
}));

async function renderLibrary(){
  const grid = $("#libGrid"); if(!grid) return;
  const all = await dbAll();
  const now = Date.now();
  // 7 günden eski çöp kutusu öğelerini otomatik temizle
  for(const b of all){
    if(b.deletedAt && (now - b.deletedAt > 7 * 86400000)) await dbDel(b.id);
  }

  const activeBooks = all.filter(b => !b.deletedAt);
  // "Kaldığın Yerden Devam Et" kartı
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
        <div class="book-sub"><span>${b.type === "manga" ? "Manga" : "Roman"}</span><span>%${pct}</span></div>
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

/* ===================== KELIVO TARZI OKUYUCU & SAYFALAMA MOTORU ===================== */
const R = {
  book: null,
  chaptersMeta: [],
  chIdx: 0,
  chObj: null,
  pages: [],
  pageIdx: 0,
  transBusy: false,
  autoNextLock: false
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

  // bars-hidden sınıfını EZMEDEN sadece okuma modunu güncelle
  const isPaged = p.readMode === "paged" && R.book?.type !== "manga";
  r.classList.toggle("mode-paged", isPaged);

  if(isNative() && window.AndroidBridge.setBrightness) window.AndroidBridge.setBrightness(p.brightness ?? 1);

  // Arayüz kontrollerini senkronla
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

/* HTML-entity güvenli Bionic Reading (bozuk &amp; hatasını önler) */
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

/* Sayfa Sayfa Bölme Motoru (Viewport boyutuna göre akıllı sayfalama) */
function paginateParagraphs(paras){
  const sc = $("#rScroll");
  const h = Math.max(320, (sc?.clientHeight || window.innerHeight) - 70);
  const w = Math.max(260, Math.min(740, (sc?.clientWidth || window.innerWidth) - (S.reader.marginX || 18) * 2));
  const fs = S.reader.size || 18;
  const lh = (S.reader.lh || 1.8) * fs;
  const pSpace = S.reader.paraSpace ?? 14;
  const charsPerLine = Math.max(22, Math.floor(w / (fs * 0.54)));

  const pages = [];
  let curPage = [], curH = 0;

  for(let i = 0; i < paras.length; i++){
    const p = paras[i];
    const lines = Math.max(1, Math.ceil((p.text.length + (S.reader.indent ? 4 : 0)) / charsPerLine));
    const estH = lines * lh + pSpace;
    if(curH + estH > h && curPage.length){
      pages.push(curPage);
      curPage = [p]; curH = estH;
    } else {
      curPage.push(p); curH += estH;
    }
  }
  if(curPage.length) pages.push(curPage);
  return pages.length ? pages : [[{ idx: 0, text: "" }]];
}

async function openBookReader(bookId, jumpChIdx = null, jumpPageIdx = null){
  const bk = await dbGet(bookId); if(!bk) return toast("Kitap bulunamadı");
  if(bk.unreadNew){ bk.unreadNew = 0; await dbPut(bk); }
  R.book = bk;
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
  readerEl.classList.remove("open");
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

  // Okundu işaretle
  if(!R.chObj.read){
    R.chObj.read = true;
    await chPut(R.book.id, R.chIdx, R.chObj);
    if(R.chaptersMeta[R.chIdx]) R.chaptersMeta[R.chIdx].read = true;
  }

  $("#rBookTitle").textContent = R.book.title;
  $("#rChTitle").textContent = R.chObj.title || `Bölüm ${R.chIdx + 1}`;
  R.pageIdx = startPage;
  renderCurrentChapter(true);

  // Otomatik Sonraki Bölümü Arka Planda Çevir
  if(S.reader.autoNextTrans && R.book.type !== "manga"){
    pretranslateNextChapter();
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

/* Okuyucu Dokunma Bölgeleri & Yatay Kaydırma (Swipe) */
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

    // Yatay kaydırma ile sayfa çevir
    if(S.reader.readMode === "paged" && R.book?.type !== "manga" && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4){
      turnPage(dx < 0 ? 1 : -1);
      return;
    }
    // Kısa dokunma -> Sol/Sağ sayfa çevir, Orta barları aç/kapat
    if(dt < 280 && Math.abs(dx) < 12 && Math.abs(dy) < 12){
      if(window.getSelection()?.toString().trim()) return;
      if(e.target.closest("button,input,select,.manga-bubble")) return;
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

/* Modern Manga Okuyucu & Sürüklenebilir Baloncuklar */
function renderMangaChapter(body){
  const pages = R.chObj?.pages || [];
  const cropCls = S.reader.smartCrop ? "margin-bottom:-4px" : "margin-bottom:2px";
  body.innerHTML = `<div class="manga-wrap">${pages.map((src, i) => `
    <div class="manga-page" data-mp="${i}" style="${cropCls}">
      <img src="${src}" loading="lazy" alt="">
      <div class="mp-layer" data-mplayer="${i}" style="position:absolute;inset:0"></div>
    </div>`).join("")}</div>`;

  // Kayıtlı baloncukları yerleştir
  const bubblesMap = R.chObj.bubbles || {};
  Object.entries(bubblesMap).forEach(([pIdx, arr]) => {
    const layer = body.querySelector(`[data-mplayer="${pIdx}"]`);
    if(!layer || !Array.isArray(arr)) return;
    arr.forEach((b, bi) => mountMangaBubble(layer, Number(pIdx), bi, b));
  });
  updateReaderStatusUI();
}

function mountMangaBubble(layer, pIdx, bIdx, b){
  const d = document.createElement("div");
  d.className = "manga-bubble";
  const fs = (b.tr || "").length > 90 ? 12 : 13.5;
  d.style.cssText = `left:${b.x}%;top:${b.y}%;width:${Math.max(22, b.w || 30)}%;background:${b.bg || "#ffffff"};color:${b.fg || "#090612"};border:1.5px solid ${b.bd || "#8b5cf6"};font-size:${fs}px;`;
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

/* ===================== BÖLÜM ÇEVİRİ, OTO-SONRAKİ, KALDIR & TAMİR ===================== */
async function translateChapterAt(bookId, chIdx, opts = {}){
  const ch = await chGet(bookId, chIdx);
  if(!ch || !ch.orig) return false;
  const tgt = S.tgtLang || "tr";
  const chunks = splitChunks(ch.orig, 2300);
  const sys = getActivePromptText() + buildGlossaryInstruction() + `\nHedef dil: ${langName(tgt)}. Paragraf düzenini koru.`;
  const useModel = (opts.profile === "fast" && S.fastModel) ? S.fastModel : S.model;
  const conc = Math.max(1, Math.min(3, Number(S.concurrency || 2)));
  const results = new Array(chunks.length);
  let doneCount = 0;

  async function runOne(i){
    const ck = chunks[i];
    if(!opts.bypassCache){
      const cached = await tmGet(ck, tgt);
      if(cached){ results[i] = cached; doneCount++; opts.onProg && opts.onProg(doneCount, chunks.length); return; }
    }
    const tr = await callAI([{ role: "system", content: sys }, { role: "user", content: ck }], { model: useModel });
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
  const st = $("#rTransSheetStatus");
  if(st) st.textContent = bypassCache ? "↻ Önbellek atlanarak yeniden çevriliyor..." : "🌐 Bölüm çevriliyor...";
  toast(bypassCache ? "Yeniden çevriliyor..." : "Bölüm çevriliyor...");
  try{
    await translateChapterAt(R.book.id, R.chIdx, {
      bypassCache,
      profile: S.reader.quickProfile || "main",
      onProg: (d, t) => { if(st) st.textContent = `Çevriliyor: ${d}/${t} parça...`; }
    });
    if(st) st.textContent = "✅ Çeviri tamamlandı!";
    toast("Bölüm çevrildi!");
    haptic("success");
    closeModal("sheetTranslate");
  }catch(e){
    if(st) st.textContent = "❌ Hata: " + e.message;
    toast("Çeviri hatası: " + e.message);
  }finally{ R.transBusy = false; }
}

async function removeCurrentChapterTranslation(){
  if(!R.book || !R.chObj) return;
  const tgt = S.tgtLang || "tr";
  const chunks = splitChunks(R.chObj.orig || "", 2300);
  for(const ck of chunks) await tmDel(ck, tgt);
  R.chObj.tr = "";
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
$("#rOpenTranslateBtn")?.addEventListener("click", () => openModal("sheetTranslate"));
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
    <div class="ext-item" data-jumpch="${c.idx}" style="cursor:pointer;${c.idx === R.chIdx ? "border-color:var(--primary)" : ""}">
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
    <div class="ext-item" data-jumpbm="${b.chIdx}" data-jumppg="${b.pageIdx || 0}" style="cursor:pointer">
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

/* Çeviri Çekmecesi Bağlantıları */
$("#rTransNowBtn")?.addEventListener("click", () => runCurrentChapterTranslate(false));
$("#rRetransBtn")?.addEventListener("click", () => runCurrentChapterTranslate(true));
$("#rRemoveTransBtn")?.addEventListener("click", removeCurrentChapterTranslation);
$("#rFixMissingBtn")?.addEventListener("click", fixMissingLinesCurrentChapter);
$$("#rTransModeTabs [data-rmode]").forEach(b => b.addEventListener("click", () => {
  S.reader.transMode = b.dataset.rmode; saveState(); applyReaderPrefs(true);
}));
$("#rQuickProfile")?.addEventListener("change", e => { S.reader.quickProfile = e.target.value; saveState(); });
$("#rAutoNextTrans")?.addEventListener("change", e => { S.reader.autoNextTrans = e.target.checked; saveState(); if(e.target.checked) pretranslateNextChapter(); });
$("#rUseGlossary")?.addEventListener("change", e => { S.reader.useGlossary = e.target.checked; saveState(); });

/* Görünüm & Font Çekmecesi Bağlantıları */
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
  const all = await chList(R.book.id);
  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${esc(R.book.title)}</title></head><body><h1>${esc(R.book.title)}</h1>` +
    all.map(c => `<section><h2>${esc(c.title)}</h2>${(c.tr || c.orig || "").split(/\n+/).map(p => `<p>${esc(p)}</p>`).join("")}</section>`).join("") + `</body></html>`;
  await downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), `${R.book.title.replace(/[^\w\s-]/g, "")}_ceviri.html`);
});

/* ===================== METİN ÇEVİRİ & OCR ===================== */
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

/* ===================== TARAYICI, VPN/DNS & PROXY ===================== */
function openRealBrowser(url){
  if(isNative() && window.AndroidBridge.openBrowser) window.AndroidBridge.openBrowser(url || "https://www.google.com");
  else window.open(url || "https://www.google.com", "_blank");
}
function renderBrowserHome(){
  const bm = $("#browserBookmarks"), hist = $("#browserHistoryList");
  if(bm) bm.innerHTML = (S.browserBookmarks || []).map(b => `<button class="btn small pill" data-burl="${esc(b.url)}">${esc(b.name)}</button>`).join("");
  bm?.querySelectorAll("[data-burl]").forEach(b => b.onclick = () => openRealBrowser(b.dataset.burl));
  if(hist){
    const arr = (S.browserHistory || []).slice(0, 10);
    hist.innerHTML = arr.length ? arr.map(h => `<div class="ext-item" data-burl="${esc(h.url)}" style="cursor:pointer"><div style="flex:1;min-width:0"><div style="font-size:12.5px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(h.title)}</div><div class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(h.url)}</div></div></div>`).join("") : `<div class="meta">Henüz tarayıcı geçmişi yok.</div>`;
    hist.querySelectorAll("[data-burl]").forEach(el => el.onclick = () => openRealBrowser(el.dataset.burl));
  }
  $("#vpnDnsSelect") && ($("#vpnDnsSelect").value = S.vpnDns || "adguard");
  $("#proxyType") && ($("#proxyType").value = S.proxy?.type || "HTTP");
  $("#proxyHost") && ($("#proxyHost").value = S.proxy?.host || "");
  $("#proxyPort") && ($("#proxyPort").value = S.proxy?.port || "");
  $("#twInfinite") && ($("#twInfinite").checked = !!S.browserTweaks?.infinite);
  $("#twUnlockCopy") && ($("#twUnlockCopy").checked = S.browserTweaks?.unlockCopy !== false);
  $("#twAntiPopup") && ($("#twAntiPopup").checked = S.browserTweaks?.antiPopup !== false);
  $("#mangaFontScale") && ($("#mangaFontScale").value = S.browserTweaks?.mangaFontScale || 1.0);
  $("#mangaBgAlpha") && ($("#mangaBgAlpha").value = S.browserTweaks?.mangaBgAlpha || 0.98);
}

$("#openBrowserBtn")?.addEventListener("click", () => openRealBrowser($("#browserUrlInput").value.trim()));
$("#browserUrlInput")?.addEventListener("keydown", e => { if(e.key === "Enter") openRealBrowser(e.target.value.trim()); });
$("#startOverlayBtn")?.addEventListener("click", () => {
  if(isNative() && window.AndroidBridge.startFloatingOverlay) window.AndroidBridge.startFloatingOverlay();
  else toast("Yüzen Ekran Çevirisi sadece Android APK'da çalışır");
});
$("#vpnDnsSelect")?.addEventListener("change", e => {
  S.vpnDns = e.target.value; saveState();
  if(isNative() && window.AndroidBridge.setVpnDnsMode) window.AndroidBridge.setVpnDnsMode(S.vpnDns);
  toast("DNS profili güncellendi");
});
$("#saveProxyBtn")?.addEventListener("click", () => {
  S.proxy = { type: $("#proxyType").value, host: $("#proxyHost").value.trim(), port: Number($("#proxyPort").value || 0) };
  saveState();
  if(isNative() && window.AndroidBridge.setBrowserProxy) window.AndroidBridge.setBrowserProxy(S.proxy.host, S.proxy.port, S.proxy.type);
  toast(S.proxy.host ? `Proxy aktif: ${S.proxy.host}:${S.proxy.port}` : "Proxy kapatıldı");
});
$("#clearProxyBtn")?.addEventListener("click", () => {
  S.proxy = { type: "HTTP", host: "", port: 0 }; saveState(); renderBrowserHome();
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

/* Native Tarayıcı Köprü Callback'leri */
let lastBrowserExtract = null;
window.__onBrowserVisit = (u64, t64) => {
  const url = b64DecodeUtf8(u64), title = b64DecodeUtf8(t64);
  S.browserHistory = [{ url, title, ts: Date.now() }, ...(S.browserHistory || []).filter(x => x.url !== url)].slice(0, 30);
  saveState();
};
window.__onNativePageExtract = async (t64, u64, c64, b64, st64) => {
  const title = b64DecodeUtf8(t64), url = b64DecodeUtf8(u64), cover = b64DecodeUtf8(c64), seriesTitle = b64DecodeUtf8(st64);
  const blocks = JSON.parse(b64DecodeUtf8(b64) || "[]");
  lastBrowserExtract = { title, url, cover, seriesTitle, blocks };
  if(!blocks.length) return;
  if(isNative()) window.AndroidBridge.setBrowserStatus(`🌐 ${blocks.length} blok çevriliyor...`);
  try{
    const joined = blocks.map(b => `[${b.i}] ${b.t}`).join("\n");
    const chunks = splitChunks(joined, 2600);
    const sys = `Aşağıdaki [numara] ile başlayan satırları ${langName(S.tgtLang)} diline çevir. Numaraları aynen koru.` + buildGlossaryInstruction();
    const map = {};
    for(const ck of chunks){
      const res = await callAI([{ role: "system", content: sys }, { role: "user", content: ck }]);
      res.split("\n").forEach(ln => {
        const m = ln.match(/^\[(\d+)\]\s*(.+)$/);
        if(m) map[m[1]] = m[2].trim();
      });
    }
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
  const { title, cover, seriesTitle, blocks } = lastBrowserExtract;
  const orig = blocks.map(b => b.t).join("\n\n");
  const bk = await dbPut({
    id: "bk_" + uid(), title: seriesTitle || title, author: "Web Tarayıcı", cover, status: "reading", type: "text",
    createdAt: Date.now(), lastRead: Date.now(), progress: { chIdx: 0, pageIdx: 0, scrollPct: 0 },
    chapters: [{ title, orig, tr: "", read: false }]
  });
  const all = await dbAll();
  const newest = all.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  if(newest){ switchView("library"); openBookReader(newest.id); }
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
  await downloadBlob(new Blob([`<!DOCTYPE html><meta charset="utf-8"><h1>${esc(title)}</h1><pre style="white-space:pre-wrap">${esc(body)}</pre>`], { type: "text/html" }), `${title.slice(0, 40)}.html`);
};
window.__onExternalShareText = b64 => {
  switchView("text");
  $$("[data-aitab]").find(b => b.dataset.aitab === "translate")?.click();
  $("#srcText").value = b64DecodeUtf8(b64);
  $("#transBtn").click();
};

/* Pano İzleme */
let lastClipSeen = "";
window.__onAppResume = async () => {
  if(!S.clipWatch) return;
  let txt = "";
  if(isNative() && window.AndroidBridge.getClipboardText) txt = window.AndroidBridge.getClipboardText().trim();
  if(txt.length >= 6 && txt.length <= 1200 && txt !== lastClipSeen){
    lastClipSeen = txt;
    $("#clipBannerText").textContent = "📋 " + txt.slice(0, 60);
    $("#clipBanner").classList.add("show");
  }
};
$("#clipBannerGo")?.addEventListener("click", () => {
  $("#clipBanner").classList.remove("show");
  switchView("text"); $("#srcText").value = lastClipSeen; $("#transBtn").click();
});
$("#clipBannerClose")?.addEventListener("click", () => $("#clipBanner").classList.remove("show"));

/* ===================== AYARLAR, SÖZLÜK, DEPOLAMA & YEDEK ===================== */
function renderSettingsUI(){
  $("#cfgBaseUrl").value = S.baseUrl || "";
  $("#cfgApiKey").value = S.apiKey || "";
  $("#cfgModel").value = S.model || "";
  $("#cfgFastModel").value = S.fastModel || "";
  $("#cfgVisionModel").value = S.visionModel || "";
  $("#cfgTemp").value = S.temp ?? 0.3;
  $("#cfgConcurrency").value = String(S.concurrency || 2);
  $("#cfgTtsEngine").value = S.tts?.engine || "google_tr";
  $("#cfgCustomTtsUrl").value = S.tts?.customUrl || "";
  $("#cfgTheme").value = S.theme || "";
  $("#cfgAnim").value = S.anim || "anim-slide";
  $("#cfgKeepAwake").checked = S.keepAwake !== false;
  $("#cfgClipWatch").checked = S.clipWatch !== false;
  $("#cfgGistToken").value = S.gist?.token || "";
  $("#cfgGistId").value = S.gist?.id || "";
  $("#modelDataList").innerHTML = (S.models || []).map(m => `<option value="${esc(m)}">`).join("");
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
bindCfg("#cfgModel", e => S.model = e.target.value.trim());
bindCfg("#cfgFastModel", e => S.fastModel = e.target.value.trim());
bindCfg("#cfgVisionModel", e => S.visionModel = e.target.value.trim());
bindCfg("#cfgTemp", e => S.temp = Number(e.target.value));
bindCfg("#cfgConcurrency", e => S.concurrency = Number(e.target.value));
bindCfg("#cfgTtsEngine", e => { S.tts.engine = e.target.value; if($("#rTtsEngine")) $("#rTtsEngine").value = e.target.value; });
bindCfg("#cfgCustomTtsUrl", e => S.tts.customUrl = e.target.value.trim());
bindCfg("#cfgTheme", e => S.theme = e.target.value);
bindCfg("#cfgAnim", e => S.anim = e.target.value);
bindCfg("#cfgKeepAwake", e => S.keepAwake = e.target.checked);
bindCfg("#cfgClipWatch", e => S.clipWatch = e.target.checked);
bindCfg("#cfgGistToken", e => S.gist.token = e.target.value.trim());
bindCfg("#cfgGistId", e => S.gist.id = e.target.value.trim());

$("#fetchModelsBtn")?.addEventListener("click", async () => {
  try{
    const r = await fetch(`${S.baseUrl.replace(/\/+$/, "")}/models`, { headers: { Authorization: `Bearer ${S.apiKey}` } });
    const j = await r.json();
    S.models = (j.data || []).map(x => x.id).sort();
    saveState(); renderSettingsUI();
    toast(`${S.models.length} model listelendi!`);
  }catch(e){ toast("Model listesi alınamadı: " + e.message); }
});
$("#testApiBtn")?.addEventListener("click", async () => {
  try{
    const res = await callAI([{ role: "user", content: "Sadece 'OK' yaz." }]);
    toast("Bağlantı başarılı: " + res.slice(0, 20));
  }catch(e){ toast("Hata: " + e.message); }
});

/* Terim Kalkanı (Sözlük) */
function renderGlossary(){
  const el = $("#glossaryList"); if(!el) return;
  el.innerHTML = (S.glossary || []).length ? S.glossary.map(g => `<div class="ext-item"><div style="flex:1"><b>${esc(g.src)}</b> → ${esc(g.tgt)}</div><button class="btn danger small" data-delgl="${esc(g.id)}">✕</button></div>`).join("") : `<div class="meta">Henüz terim eklenmedi.</div>`;
  el.querySelectorAll("[data-delgl]").forEach(b => b.onclick = () => {
    S.glossary = S.glossary.filter(x => x.id !== b.dataset.delgl); saveState(); renderGlossary();
  });
}
$("#glAddBtn")?.addEventListener("click", () => {
  const src = $("#glSrc").value.trim(), tgt = $("#glTgt").value.trim();
  if(!src || !tgt) return;
  S.glossary.unshift({ id: uid(), src, tgt }); $("#glSrc").value = ""; $("#glTgt").value = "";
  saveState(); renderGlossary();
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
  $("#budgetStats").textContent = `Bugünkü istek: ${S.budget?.reqs || 0} • Üretilen karakter: ${(S.budget?.chars || 0).toLocaleString("tr")}`;
  $("#debugLogs").textContent = DEBUG_LOGS.join("\n") || "Henüz hata kaydı yok.";
  openModal("debugModal");
});

/* JSON & GitHub Gist Yedekleme */
$("#exportJsonBtn")?.addEventListener("click", () => {
  downloadBlob(new Blob([JSON.stringify(S, null, 2)], { type: "application/json" }), `cevirmen-ai-yedek-${todayKey()}.json`);
});
$("#importJsonBtn")?.addEventListener("click", () => $("#importJsonInput").click());
$("#importJsonInput")?.addEventListener("change", e => {
  const f = e.target.files?.[0]; if(!f) return;
  const fr = new FileReader();
  fr.onload = () => { try{ S = { ...structuredClone(DEFAULT_STATE), ...JSON.parse(fr.result) }; saveState(); applyThemeAndAnim(); renderSettingsUI(); toast("Yedek yüklendi!"); }catch{ toast("Geçersiz JSON"); } };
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
    if(j.id){ S.gist.id = j.id; saveState(); renderSettingsUI(); toast("Buluta yedeklendi!"); }
  }catch(e){ toast("Gist hatası: " + e.message); }
});
$("#gistPullBtn")?.addEventListener("click", async () => {
  if(!S.gist.token || !S.gist.id) return toast("Token ve Gist ID gerekli");
  try{
    const r = await fetch(`https://api.github.com/gists/${S.gist.id}`, { headers: { Authorization: `token ${S.gist.token}` } });
    const j = await r.json();
    const raw = j.files?.["cevirmen_backup.json"]?.content;
    if(!raw) throw new Error("Yedek dosyası bulunamadı");
    S = { ...structuredClone(DEFAULT_STATE), ...JSON.parse(raw) }; saveState(); applyThemeAndAnim(); renderSettingsUI(); toast("Buluttan geri yüklendi!");
  }catch(e){ toast("Gist hatası: " + e.message); }
});

/* Donanım Geri Tuşu & PiP */
window.__onHardwareBack = () => {
  if($("#lightbox")?.classList.contains("open")){ $("#lightbox").classList.remove("open"); return "handled"; }
  const openModals = $$(".modal.open");
  if(openModals.length){ openModals[openModals.length - 1].classList.remove("open"); return "handled"; }
  if($("#reader")?.classList.contains("open")){ closeReader(); return "handled"; }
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
  mediaPut, mediaGet, tmGet, tmSet, tmDel, tmClearAll,
  extractPdfText, extractEpubText, importBookFile, openRealBrowser,
  renderLibrary, openBookReader, closeReader, loadAndRenderChapter, renderCurrentChapter,
  translateChapterAt, renderGlossary, renderSettingsUI, switchView, applyThemeAndAnim, R
};

/* Başlatma */
initLangAndPromptSelects();
applyThemeAndAnim();
loadSavedCustomFont();
renderLibrary();
renderBrowserHome();
syncNativeConfig();

})();
