(() => {
"use strict";

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, m => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const todayKey = (d=new Date()) => d.toISOString().slice(0,10);
const isNative = () => !!(window.AndroidBridge && window.AndroidBridge.isNative && window.AndroidBridge.isNative());
const haptic = (type="light") => { if(isNative() && window.AndroidBridge.vibrate) try{window.AndroidBridge.vibrate(type);}catch{} };

function u8ToBase64(u8){
  let bin = "";
  const chunk = 8192;
  for(let i=0; i<u8.length; i+=chunk) bin += String.fromCharCode.apply(null, u8.subarray(i, i+chunk));
  return btoa(bin);
}
function fastHash(str){
  let h = 2166136261;
  for(let i=0;i<str.length;i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + "_" + str.length;
}

/* ===================== DEBUG & TOAST ===================== */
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
  const el=$("#toast"); if(!el) return;
  el.textContent=msg; el.classList.add("show");
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove("show"), 2600);
}
async function copyText(txt){
  if(!txt) return toast("Metin yok");
  try{ await navigator.clipboard.writeText(txt); haptic("light"); toast("Kopyalandı"); }
  catch{ const t=document.createElement("textarea"); t.value=txt; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); toast("Kopyalandı"); }
}
async function shareText(title, text){
  if(!text) return toast("Metin yok");
  if(navigator.share){ try{ await navigator.share({title,text}); return; }catch{} }
  copyText(text);
}
async function downloadBlob(blob, filename){
  if(isNative() && window.AndroidBridge.saveFile){
    const fr=new FileReader();
    fr.onload=()=>window.AndroidBridge.saveFile(filename, String(fr.result).split(",")[1]||"", blob.type||"application/octet-stream");
    fr.readAsDataURL(blob); return;
  }
  const u=URL.createObjectURL(blob), a=document.createElement("a");
  a.href=u; a.download=filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(u), 4000);
}

/* ===================== MODALLAR & PROMPT KİLİTLENME FİX ===================== */
let activePromptCancel = null;
function openModal(id){ $("#"+id)?.classList.add("open"); }
function closeModal(id){
  $("#"+id)?.classList.remove("open");
  if(id === "promptSheetModal" && activePromptCancel){ const fn=activePromptCancel; activePromptCancel=null; fn(); }
}
$$("[data-close]").forEach(b => b.onclick = () => closeModal(b.dataset.close));
$$(".modal").forEach(m => m.addEventListener("click", e => { if(e.target === m) closeModal(m.id); }));
$("#lightbox")?.addEventListener("click", () => $("#lightbox").classList.remove("open"));

function showInfoSheet(title, content, copyVal=null, isHtml=false, extraBtn=null){
  $("#infoSheetTitle").textContent = title;
  const body = $("#infoSheetBody");
  if(isHtml) body.innerHTML = content; else body.textContent = content;
  const cbtn = $("#infoSheetCopyBtn");
  if(copyVal !== null){ cbtn.style.display="inline-flex"; cbtn.onclick=()=>copyText(copyVal); } else cbtn.style.display="none";
  const ebtn = $("#infoSheetExtraBtn");
  if(extraBtn && extraBtn.label){ ebtn.style.display="inline-flex"; ebtn.textContent=extraBtn.label; ebtn.onclick=extraBtn.onClick; }
  else ebtn.style.display="none";
  openModal("infoSheetModal");
}

function showPromptSheet(title, label, defaultVal="", placeholder=""){
  return new Promise(resolve => {
    let settled = false;
    const inp = $("#promptSheetInput");
    const done = val => {
      if(settled) return; settled = true; activePromptCancel = null;
      $("#promptSheetModal")?.classList.remove("open");
      $("#promptSheetOk").onclick = null; $("#promptSheetCancel").onclick = null;
      $("#promptSheetCloseX").onclick = null; inp.onkeydown = null;
      resolve(val);
    };
    activePromptCancel = () => done(null);
    $("#promptSheetTitle").textContent = title;
    $("#promptSheetLabel").textContent = label || "";
    inp.value = defaultVal ?? ""; inp.placeholder = placeholder || "";
    $("#promptSheetOk").onclick = () => done(inp.value);
    $("#promptSheetCancel").onclick = () => done(null);
    $("#promptSheetCloseX").onclick = () => done(null);
    inp.onkeydown = e => { if(e.key === "Enter"){ e.preventDefault(); done(inp.value); } };
    openModal("promptSheetModal");
    setTimeout(()=>{ inp.focus(); inp.select(); }, 50);
  });
}

window.__onHardwareBack = () => {
  if($("#lightbox")?.classList.contains("open")){ $("#lightbox").classList.remove("open"); return "handled"; }
  const openModals = $$(".modal.open");
  if(openModals.length){ closeModal(openModals[openModals.length-1].id); return "handled"; }
  if($("#reader")?.classList.contains("open")){ closeReader(); return "handled"; }
  const activeView = $(".view.active")?.id;
  if(activeView && activeView !== "view-text"){ switchView("text"); return "handled"; }
  return "exit";
};
window.__onPipChanged = inPip => { document.body.classList.toggle("pip-mode", !!inPip); };

/* ===================== DİLLER & PROMPTLAR ===================== */
const LANGS = [
  ["auto","Otomatik Algıla"],["tr","Türkçe"],["en","İngilizce"],["ja","Japonca"],["ko","Korece"],
  ["zh-CN","Çince (Basitleştirilmiş)"],["zh-TW","Çince (Geleneksel)"],["de","Almanca"],
  ["fr","Fransızca"],["es","İspanyolca"],["it","İtalyanca"],["pt","Portekizce"],
  ["ru","Rusça"],["uk","Ukraynaca"],["ar","Arapça"],["fa","Farsça"],["az","Azerbaycan Türkçesi"]
];
const langName = c => (LANGS.find(l=>l[0]===c)||[c,c])[1];

const DEFAULT_PROMPTS = [
  {id:"def", name:"Varsayılan (Profesyonel)", builtIn:true, text:"Sen uzman bir çevirmensin. Metni anlamı, tonu ve paragraf düzenini koruyarak doğal, akıcı ve hatasız şekilde hedef dile çevir. Sadece çeviriyi yaz."},
  {id:"novel", name:"Web Novel / LitRPG (Stat Korumalı)", builtIn:true, text:"Sen deneyimli bir web novel ve LitRPG çevirmenisin. Hikayeyi akıcı çevir. Sistem mesajlarını, stat/seviye kutularını ve özel isimleri koru. Sadece çeviriyi yaz."},
  {id:"lit", name:"Edebi Roman (Akıcı & Doğal)", builtIn:true, text:"Sen edebi bir çevirmensin. Metnin duygusunu, ritmini ve karakter seslerini koruyarak doğal Türkçeye çevir. Sadece çeviriyi yaz."},
  {id:"manga", name:"Manga / Manhwa Diyalog", builtIn:true, text:"Sen manga çevirmenisin. Konuşma baloncuklarını kısa, doğal, günlük konuşma diline uygun çevir. Sadece çeviriyi yaz."}
];

const ALL_TABS = [
  {id:"text", ic:"✨", label:"Çeviri"},
  {id:"library", ic:"📚", label:"Kitaplık"},
  {id:"chat", ic:"💬", label:"Sohbet"},
  {id:"browser", ic:"🧭", label:"Tarayıcı"},
  {id:"glossary", ic:"📖", label:"Sözlük"},
  {id:"costs", ic:"💰", label:"Maliyet"},
  {id:"settings", ic:"⚙️", label:"Ayarlar"}
];

/* ===================== INDEXEDDB v2 (META / İÇERİK / BLOB / KV) ===================== */
const DB_NAME = "CevirmenAI_v10";
const DB_VER = 2;
let dbPromise = null;
function openDB(){
  if(dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if(!db.objectStoreNames.contains("books_meta")) db.createObjectStore("books_meta", {keyPath:"id"});
      if(!db.objectStoreNames.contains("books_content")) db.createObjectStore("books_content", {keyPath:"id"});
      if(!db.objectStoreNames.contains("media")) db.createObjectStore("media");
      if(!db.objectStoreNames.contains("tm_cache")) db.createObjectStore("tm_cache");
      if(!db.objectStoreNames.contains("app_kv")) db.createObjectStore("app_kv");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
async function idbTx(store, mode, fn){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const res = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(res?.result !== undefined ? res.result : res);
    tx.onerror = () => reject(tx.error);
  });
}
async function dbAllMeta(){
  const db = await openDB();
  return new Promise((res,rej)=>{ const r=db.transaction("books_meta","readonly").objectStore("books_meta").getAll(); r.onsuccess=()=>res(r.result||[]); r.onerror=()=>rej(r.error); });
}
async function dbGetBook(id){
  const db = await openDB();
  return new Promise((res,rej)=>{
    const tx = db.transaction(["books_meta","books_content"],"readonly");
    const r1 = tx.objectStore("books_meta").get(id);
    const r2 = tx.objectStore("books_content").get(id);
    tx.oncomplete = () => {
      if(!r1.result) return res(null);
      res({...r1.result, chapters: r2.result?.chapters || [], notes: r2.result?.notes || [], highlights: r2.result?.highlights || []});
    };
    tx.onerror = () => rej(tx.error);
  });
}
async function dbPutBook(book){
  const meta = {
    id: book.id, title: book.title, type: book.type || "novel", cover: book.cover || "",
    lastRead: book.lastRead || Date.now(), createdAt: book.createdAt || Date.now(),
    curCh: book.curCh || 0, chapterCount: (book.chapters||[]).length,
    seriesKey: book.seriesKey || "", deletedAt: book.deletedAt || null,
    isReadLater: !!book.isReadLater, sourceUrl: book.sourceUrl || ""
  };
  const content = { id: book.id, chapters: book.chapters || [], notes: book.notes || [], highlights: book.highlights || [] };
  const db = await openDB();
  return new Promise((res,rej)=>{
    const tx = db.transaction(["books_meta","books_content"],"readwrite");
    tx.objectStore("books_meta").put(meta);
    tx.objectStore("books_content").put(content);
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
  });
}
async function dbDelBook(id){
  const db = await openDB();
  return new Promise((res,rej)=>{
    const tx = db.transaction(["books_meta","books_content"],"readwrite");
    tx.objectStore("books_meta").delete(id);
    tx.objectStore("books_content").delete(id);
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
  });
}
async function mediaPut(key, blob){ return idbTx("media","readwrite", s => s.put(blob, key)); }
async function mediaGet(key){
  const db = await openDB();
  return new Promise((res,rej)=>{ const r=db.transaction("media","readonly").objectStore("media").get(key); r.onsuccess=()=>res(r.result||null); r.onerror=()=>rej(r.error); });
}
async function tmGet(key){
  const db = await openDB();
  return new Promise(res=>{ const r=db.transaction("tm_cache","readonly").objectStore("tm_cache").get(key); r.onsuccess=()=>res(r.result||null); r.onerror=()=>res(null); });
}
async function tmPut(key, val){ return idbTx("tm_cache","readwrite", s => s.put(val, key)).catch(()=>{}); }
async function tmCount(){
  const db = await openDB();
  return new Promise(res=>{ const r=db.transaction("tm_cache","readonly").objectStore("tm_cache").count(); r.onsuccess=()=>res(r.result||0); r.onerror=()=>res(0); });
}
async function tmClear(){ return idbTx("tm_cache","readwrite", s => s.clear()).catch(()=>{}); }
async function kvGet(key){
  const db = await openDB();
  return new Promise(res=>{ const r=db.transaction("app_kv","readonly").objectStore("app_kv").get(key); r.onsuccess=()=>res(r.result); r.onerror=()=>res(null); });
}
async function kvPut(key, val){ return idbTx("app_kv","readwrite", s => s.put(val, key)).catch(()=>{}); }

/* ===================== STATE YÖNETİMİ (5MB LİMİT KORUMALI) ===================== */
const LS_KEY = "cevirmen_ai_v10_state";
function defaultState(){
  return {
    baseUrl: "https://api.literouter.com/v1", apiKey: "", model: "google/gemini-2.5-flash",
    fallbackModel: "", singleModel: true, taskModels: {text:"", vision:"", chat:""},
    apiProfiles: [{id:"lr", name:"LiteRouter", baseUrl:"https://api.literouter.com/v1", apiKey:""}],
    activeProfileId: "lr", cachedModels: [], favModels: [], lrCosts: [], lrLastScan: 0,
    srcLang: "auto", tgtLang: "tr", temp: 0.3, chunkSize: 6000, turboMode: false,
    stream: true, slidingContext: true, tnEnabled: false, tmEnabled: true, honorificMode: "keep",
    prompts: JSON.parse(JSON.stringify(DEFAULT_PROMPTS)), activePromptId: "def",
    appTheme: "purple", animStyle: "fade", perfMode: false, bioLock: false,
    keepScreen: true, immersiveReader: false, clipWatch: true, autoWatch: false,
    navTabs: ["text","library","chat","browser","glossary","settings"],
    reader: {theme:"dark", fontSize:17, lineHeight:1.85, bionic:false, dlgColor:true, dual:false, horiz:false, webtoon:false, customFontName:""},
    mangaStyle: {dir:"rtl", dualPage:true, font:"sans", scale:1.0, alpha:1.0, border:"solid"},
    priceIn: 0.15, priceOut: 0.60,
    budget: {dailyUsd:0.5, dailyTok:250000, todayKey:todayKey(), todayUsd:0, todayTok:0, cheapModel:"", autoCheap:false},
    usage: {reqs:0, inTok:0, outTok:0},
    stats: {totalSecs:0, totalWords:0, streak:0, lastDay:""}, dailyActivity: {}, weeklyWords: {},
    gist: {token:"", id:"", autoGist:false, lastAutoSync:0}, lastBackup: 0,
    siteRules: {}, siteSelectors: {}, browserHistory: [], notifs: [],
    glossary: [], characters: [], flashcards: [], history: [], chatSessions: [], activeChatId: ""
  };
}

let S = defaultState();
try{
  const raw = localStorage.getItem(LS_KEY);
  if(raw) S = {...defaultState(), ...JSON.parse(raw)};
}catch(e){ debugLog("ERR", "State yükleme: "+e.message); }

// Ağır verileri IndexedDB app_kv'den yükle (localStorage 5MB taşmasını önler)
async function hydrateHeavyState(){
  const heavy = await kvGet("heavy_state");
  if(heavy){
    if(Array.isArray(heavy.history)) S.history = heavy.history;
    if(Array.isArray(heavy.chatSessions)) S.chatSessions = heavy.chatSessions;
    if(Array.isArray(heavy.glossary)) S.glossary = heavy.glossary;
    if(Array.isArray(heavy.characters)) S.characters = heavy.characters;
    if(Array.isArray(heavy.flashcards)) S.flashcards = heavy.flashcards;
    renderHistory(); renderGlossary(); renderChatUI();
  }
}

let saveTimer = null;
function saveState(syncNative=false){
  const doSave = () => {
    const heavy = {
      history: S.history.slice(0, 80),
      chatSessions: S.chatSessions.slice(0, 30),
      glossary: S.glossary, characters: S.characters, flashcards: S.flashcards
    };
    kvPut("heavy_state", heavy);
    const lite = {...S, history: [], chatSessions: []};
    try{ localStorage.setItem(LS_KEY, JSON.stringify(lite)); }
    catch(e){ debugLog("WARN", "localStorage dolu: "+e.message); }
    if(syncNative && isNative() && window.AndroidBridge.syncConfig){
      try{
        const firstKey = (S.apiKey||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean)[0] || "";
        window.AndroidBridge.syncConfig(JSON.stringify({
          baseUrl: S.baseUrl, apiKey: firstKey, model: getModelForTask("vision"),
          tgtLang: langName(S.tgtLang), mangaStyle: S.mangaStyle
        }));
      }catch{}
    }
  };
  clearTimeout(saveTimer);
  if(syncNative) doSave(); else saveTimer = setTimeout(doSave, 220);
}

/* ===================== TEMA, 120HZ PERFORMANS & BİYOMETRİK KİLİT ===================== */
function applyThemeAndAnim(){
  const b = document.body;
  const keepPip = b.classList.contains("pip-mode");
  b.classList.remove("th-purple","th-pink","th-blue","th-emerald","th-amoled","anim-fade","anim-slide","anim-zoom","anim-none","perf-mode");
  if(S.appTheme && S.appTheme !== "purple") b.classList.add("th-"+S.appTheme);
  b.classList.add("anim-"+(S.animStyle || "fade"));
  if(S.perfMode) b.classList.add("perf-mode");
  if(keepPip) b.classList.add("pip-mode");

  $("#hdrModelBtn").textContent = "🤖 " + (S.model ? S.model.split("/").pop() : "Model Seç");
  if(isNative() && window.AndroidBridge.setKeepScreenOn) window.AndroidBridge.setKeepScreenOn(!!S.keepScreen);
  if(window.CAI_updateLrBadge) window.CAI_updateLrBadge();
}

function checkBioLock(){
  if(!S.bioLock || !isNative() || !window.AndroidBridge.authenticateBiometric) return;
  $("#lockScreen").classList.add("open");
  window.AndroidBridge.authenticateBiometric();
}
$("#unlockBioBtn").onclick = () => {
  if(isNative() && window.AndroidBridge.authenticateBiometric) window.AndroidBridge.authenticateBiometric();
  else $("#lockScreen").classList.remove("open");
};
window.__onBiometricResult = ok => {
  if(ok){ $("#lockScreen").classList.remove("open"); haptic("light"); }
  else toast("Parmak izi doğrulanamadı");
};

/* ===================== NAVİGASYON ===================== */
function renderBottomNav(){
  const nav = $("#bottomNav");
  const tabs = ALL_TABS.filter(t => S.navTabs.includes(t.id));
  const cur = $(".view.active")?.id?.replace("view-","") || "text";
  nav.innerHTML = tabs.map(t => `<button class="bnav-btn ${t.id===cur?"active":""}" data-tab="${t.id}"><span class="ic">${t.ic}</span><span>${t.label}</span></button>`).join("");
  $$(".bnav-btn").forEach(b => b.onclick = () => { haptic("light"); switchView(b.dataset.tab); });
}
function switchView(id){
  $$(".view").forEach(v => v.classList.toggle("active", v.id === "view-"+id));
  $$(".bnav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === id));
  if(id === "library") renderLibrary();
  else if(id === "glossary"){ renderGlossary(); renderWrapped(); }
  else if(id === "settings"){ renderPromptUI(); renderSettingsUI(); }
  else if(id === "chat") renderChatUI();
  else if(id === "browser") renderBrowserHistory();
}

/* ===================== ÇOKLU API ANAHTARI HAVUZU & AI MOTORU ===================== */
let keyIdx = 0;
function getApiKeys(){ return (S.apiKey || "").split(/\r?\n/).map(k=>k.trim()).filter(Boolean); }
function getModelForTask(task="text"){
  if(S.budget.todayKey !== todayKey()){ S.budget.todayKey=todayKey(); S.budget.todayUsd=0; S.budget.todayTok=0; }
  if(S.budget.autoCheap && S.budget.cheapModel && (S.budget.todayUsd >= S.budget.dailyUsd || S.budget.todayTok >= S.budget.dailyTok)){
    return S.budget.cheapModel;
  }
  if(S.singleModel) return S.model;
  return S.taskModels[task] || S.model;
}

function buildSystemPrompt(basePrompt){
  let sys = basePrompt || (S.prompts.find(p=>p.id===S.activePromptId)?.text || DEFAULT_PROMPTS[0].text);
  sys += `\nHedef dil: ${langName(S.tgtLang)}.`;
  if(S.honorificMode === "keep") sys += " Japonca/Korece onorifikleri (-san, -kun, hyung, noona vb.) koru.";
  else if(S.honorificMode === "adapt") sys += " Onorifikleri doğal Türkçe hitaplara (Abi, Abla, Bey, Hanım) uyarla.";
  else if(S.honorificMode === "drop") sys += " Onorifik ekleri kaldır, doğal Türkçe kullan.";
  if(S.tnEnabled) sys += " Kültürel terimler için kısa [TN: ...] notu ekle.";
  if(S.glossary.length){
    sys += "\nSözlük kuralları (kesinlikle uy):\n" + S.glossary.slice(0,80).map(g=>`- ${g.src} => ${g.tgt}`).join("\n");
  }
  if(S.characters.length){
    sys += "\nKarakter Ses & Hitap Hafızası:\n" + S.characters.slice(0,40).map(c=>`- ${c.name} (${c.gender||"?"}, hitap/ton: ${c.tone||"normal"})`).join("\n");
  }
  return sys;
}

async function callAI(messages, {task="text", streamCb=null, modelOverride=null, temperature=null} = {}){
  const keys = getApiKeys();
  if(!keys.length) throw new Error("Ayarlar'dan API Anahtarı girin");
  const model = modelOverride || getModelForTask(task);
  const base = S.baseUrl.replace(/\/+$/, "");
  const temp = temperature ?? S.temp;

  let lastErr = null;
  for(let attempt = 0; attempt < keys.length + 1; attempt++){
    const activeKey = keys[keyIdx % keys.length];
    const useModel = (attempt === keys.length && S.fallbackModel) ? S.fallbackModel : model;
    try{
      const wantStream = !!(S.stream && streamCb);
      const res = await fetch(base + "/chat/completions", {
        method: "POST",
        headers: {"Content-Type":"application/json", "Authorization":"Bearer " + activeKey},
        body: JSON.stringify({model: useModel, messages, temperature: temp, stream: wantStream})
      });
      if(res.status === 429 || res.status === 401){
        keyIdx = (keyIdx + 1) % keys.length;
        debugLog("WARN", `API ${res.status} — sıradaki anahtara/modele geçiliyor`);
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }
      if(!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0,140)}`);

      let out = "";
      if(wantStream && res.body){
        const reader = res.body.getReader(), dec = new TextDecoder();
        let buf = "", rafPending = false;
        const flush = () => { rafPending = false; streamCb(out); };
        while(true){
          const {done, value} = await reader.read();
          if(done) break;
          buf += dec.decode(value, {stream:true});
          const lines = buf.split("\n"); buf = lines.pop();
          for(const l of lines){
            const t = l.trim();
            if(!t.startsWith("data:") || t === "data: [DONE]") continue;
            try{
              const j = JSON.parse(t.slice(5));
              const d = j.choices?.[0]?.delta?.content;
              if(d){ out += d; if(!rafPending){ rafPending = true; requestAnimationFrame(flush); } }
            }catch{}
          }
        }
        streamCb(out);
      } else {
        const j = await res.json();
        out = j.choices?.[0]?.message?.content || "";
        if(streamCb) streamCb(out);
      }

      // Kullanım ve bütçe kaydı (Bug #14 fix)
      const inChars = messages.reduce((a,m)=>a+(typeof m.content==="string"?m.content.length:300), 0);
      const inTok = Math.ceil(inChars / 3.8), outTok = Math.ceil(out.length / 3.8);
      const cost = (inTok/1e6)*(S.priceIn||0) + (outTok/1e6)*(S.priceOut||0);
      S.usage.reqs++; S.usage.inTok += inTok; S.usage.outTok += outTok;
      S.budget.todayTok += (inTok + outTok); S.budget.todayUsd += cost;
      const wCount = out.trim().split(/\s+/).filter(Boolean).length;
      S.stats.totalWords = (S.stats.totalWords||0) + wCount;
      S.weeklyWords[todayKey()] = (S.weeklyWords[todayKey()]||0) + wCount;
      saveState();
      return out.trim();
    }catch(e){
      lastErr = e;
      if(attempt < keys.length - 1){ keyIdx = (keyIdx + 1) % keys.length; continue; }
    }
  }
  throw lastErr || new Error("AI isteği başarısız");
}

function splitChunks(text, maxLen){
  const limit = maxLen || S.chunkSize || 6000;
  if(text.length <= limit) return [text];
  const paras = text.split(/\n{2,}/), chunks = [];
  let cur = "";
  for(const p of paras){
    if((cur + "\n\n" + p).length > limit && cur){ chunks.push(cur.trim()); cur = p; }
    else cur = cur ? cur + "\n\n" + p : p;
  }
  if(cur.trim()) chunks.push(cur.trim());
  return chunks;
}

/* ===================== 1. METİN ÇEVİRİ & AI DIFF (A4) ===================== */
function initLangSelects(){
  const opts = LANGS.map(([c,n])=>`<option value="${c}">${n}</option>`).join("");
  $("#srcLang").innerHTML = opts;
  $("#tgtLang").innerHTML = LANGS.filter(l=>l[0]!=="auto").map(([c,n])=>`<option value="${c}">${n}</option>`).join("");
  $("#srcLang").value = S.srcLang; $("#tgtLang").value = S.tgtLang;
}
$("#srcLang").onchange = e => { S.srcLang=e.target.value; saveState(); };
$("#tgtLang").onchange = e => { S.tgtLang=e.target.value; saveState(true); };
$("#swapLangBtn").onclick = () => {
  if(S.srcLang === "auto") return toast("Otomatik dil değiştirilemez");
  [S.srcLang, S.tgtLang] = [S.tgtLang, S.srcLang];
  $("#srcLang").value=S.srcLang; $("#tgtLang").value=S.tgtLang; saveState(true);
};
function updateSrcCostHint(){
  const len = ($("#srcText").value || "").length;
  const tok = Math.ceil(len / 3.8);
  const est = ((tok/1e6)*(S.priceIn + S.priceOut)).toFixed(4);
  $("#srcCostHint").textContent = `${len.toLocaleString("tr")} krk (~${tok} tok · $${est})`;
}
$("#srcText").oninput = updateSrcCostHint;
$("#pasteSrcBtn").onclick = async () => { try{ $("#srcText").value = await navigator.clipboard.readText(); updateSrcCostHint(); }catch{ toast("Pano okunamadı"); } };
$("#clearSrcBtn").onclick = () => { $("#srcText").value=""; $("#outText").textContent=""; updateSrcCostHint(); };
$("#copyOutBtn").onclick = () => copyText($("#outText").textContent);
$("#shareOutBtn").onclick = () => shareText("Çevirmen AI", $("#outText").textContent);
$("#splitCompareBtn").onclick = () => {
  const box = $("#splitCompareBox");
  const show = box.style.display === "none";
  box.style.display = show ? "grid" : "none";
  if(show){ $("#splitSrc").textContent = $("#srcText").value; $("#splitTgt").textContent = $("#outText").textContent; }
};

async function doTranslate(){
  const src = $("#srcText").value.trim();
  if(!src) return toast("Çevrilecek metin girin");
  const btn = $("#translateBtn"), prog = $("#trProg"), bar = $("#trProg > div"), st = $("#trStatus");
  btn.classList.add("busy"); btn.disabled = true; prog.classList.add("on"); bar.style.transform = "scaleX(0.08)";
  st.textContent = "Çevriliyor..."; st.className = "status";
  try{
    const tmKey = fastHash(S.tgtLang + "|" + S.activePromptId + "|" + src);
    if(S.tmEnabled){
      const cached = await tmGet(tmKey);
      if(cached){
        $("#outText").textContent = cached; bar.style.transform = "scaleX(1)";
        st.textContent = "⚡ TM Önbellekten anında yüklendi!"; st.className = "status ok";
        return;
      }
    }
    const chunks = splitChunks(src);
    const sys = buildSystemPrompt();
    let full = "", prevTail = "";
    for(let i=0; i<chunks.length; i++){
      const ctx = (S.slidingContext && prevTail) ? `\n[Önceki bağlam: ${prevTail}]\n` : "";
      const part = await callAI([
        {role:"system", content: sys},
        {role:"user", content: ctx + chunks[i]}
      ], {task:"text", streamCb: chunks.length===1 ? t => { $("#outText").textContent = t; } : null});
      full += (full ? "\n\n" : "") + part;
      prevTail = part.slice(-260);
      $("#outText").textContent = full;
      bar.style.transform = `scaleX(${(i+1)/chunks.length})`;
    }
    if(S.tmEnabled) await tmPut(tmKey, full);
    S.history.unshift({id:uid(), src:src.slice(0,400), tgt:full.slice(0,600), ts:Date.now()});
    if(S.history.length > 60) S.history.length = 60;
    saveState(); renderHistory();
    st.textContent = "✅ Çeviri tamamlandı"; st.className = "status ok";
  }catch(e){
    st.textContent = "Hata: " + e.message; st.className = "status error";
  }finally{
    btn.classList.remove("busy"); btn.disabled = false;
    setTimeout(()=>prog.classList.remove("on"), 600);
  }
}
$("#translateBtn").onclick = doTranslate;

function renderHistory(){
  const el = $("#histList"); if(!el) return;
  el.innerHTML = S.history.length ? S.history.slice(0,15).map(h=>`
    <div class="item">
      <div class="item-body" data-hload="${h.id}" style="cursor:pointer">
        <div class="item-title">${esc(h.tgt)}</div>
        <div class="item-sub">${esc(h.src)}</div>
      </div>
      <button class="btn small" data-hcopy="${h.id}">📋</button>
    </div>`).join("") : `<div class="meta">Henüz çeviri geçmişi yok.</div>`;
  $$("[data-hload]").forEach(el=>el.onclick=()=>{ const h=S.history.find(x=>x.id===el.dataset.hload); if(h){ $("#srcText").value=h.src; $("#outText").textContent=h.tgt; updateSrcCostHint(); } });
  $$("[data-hcopy]").forEach(b=>b.onclick=()=>{ const h=S.history.find(x=>x.id===b.dataset.hcopy); if(h) copyText(h.tgt); });
}
$("#clearHistBtn").onclick = () => { S.history=[]; saveState(); renderHistory(); toast("Geçmiş temizlendi"); };

// AI Editör Fark (Diff) Görünümü (A4)
function buildWordDiffHtml(oldStr, newStr){
  const a = oldStr.split(/(\s+)/), b = newStr.split(/(\s+)/);
  let html = "", i = 0, j = 0;
  while(i < a.length || j < b.length){
    if(i < a.length && j < b.length && a[i] === b[j]){ html += esc(a[i]); i++; j++; }
    else if(j < b.length && a.slice(i, i+6).indexOf(b[j]) === -1){ html += `<span class="diff-add">${esc(b[j])}</span>`; j++; }
    else if(i < a.length){ html += `<span class="diff-del">${esc(a[i])}</span>`; i++; }
  }
  return html;
}
$("#aiEditOutBtn").onclick = async () => {
  const cur = $("#outText").textContent.trim();
  if(!cur) return toast("Önce çeviri yapın");
  toast("🪄 AI Editör inceliyor...");
  try{
    const edited = await callAI([
      {role:"system", content:"Sen profesyonel bir Türkçe editörsün. Metindeki anlatım bozukluklarını ve çeviri kokan ifadeleri doğal Türkçeye düzelt. Sadece düzeltilmiş metni yaz."},
      {role:"user", content: cur}
    ], {task:"text"});
    $("#diffBody").innerHTML = buildWordDiffHtml(cur, edited);
    $("#diffApplyBtn").onclick = () => { $("#outText").textContent = edited; closeModal("diffModal"); toast("✅ Düzeltme uygulandı"); };
    openModal("diffModal");
  }catch(e){ toast("Editör hatası: "+e.message); }
};

/* ===================== 2. KÜTÜPHANE & EPUB/PDF/CBZ İMPORT ===================== */
let libFilter = "all";
$$("#libFilterChips .chip").forEach(c => c.onclick = () => {
  libFilter = c.dataset.lf;
  $$("#libFilterChips .chip").forEach(x => x.classList.toggle("active", x === c));
  renderLibrary();
});
$("#libSearch").oninput = () => renderLibrary();
$("#importBookBtn").onclick = () => $("#bookFileInput").click();
$("#bookFileInput").onchange = async e => {
  const f = e.target.files?.[0]; e.target.value = "";
  if(f) await importBookFile(f);
};

async function renderLibrary(){
  const grid = $("#libGrid"); if(!grid) return;
  const q = ($("#libSearch")?.value || "").toLowerCase().trim();
  let books = (await dbAllMeta()).filter(b => !b.deletedAt);
  if(libFilter === "novel") books = books.filter(b => b.type !== "manga" && !b.isReadLater);
  else if(libFilter === "manga") books = books.filter(b => b.type === "manga");
  else if(libFilter === "readlater") books = books.filter(b => b.isReadLater);
  if(q) books = books.filter(b => b.title.toLowerCase().includes(q));
  books.sort((a,b) => (b.lastRead||0) - (a.lastRead||0));

  grid.innerHTML = books.length ? books.map(b => {
    const pct = b.chapterCount ? Math.round(((b.curCh||0)+1)/b.chapterCount*100) : 0;
    const badge = b.type==="manga" ? "🫧 Manga" : (b.isReadLater ? "🔖 Makale" : `📖 ${b.chapterCount} Blm`);
    return `<div class="book-card" data-openb="${b.id}">
      <div class="book-cover">${b.cover?`<img src="${b.cover}" loading="lazy">`:(b.type==="manga"?"🫧":"📖")}<span class="book-badge">${badge}</span><div class="book-prog"><div style="width:${pct}%"></div></div></div>
      <div class="book-info">
        <div class="book-title">${esc(b.title)}</div>
        <div class="row" style="justify-content:space-between;margin-top:auto">
          <span class="meta">%${pct}</span>
          <button class="btn small danger" data-delb="${b.id}" style="padding:2px 6px">🗑️</button>
        </div>
      </div>
    </div>`;
  }).join("") : `<div class="meta" style="grid-column:1/-1;padding:12px">Kütüphanede kitap yok. Yukarıdan EPUB, PDF, CBZ veya TXT ekleyebilirsin.</div>`;

  $$("[data-openb]").forEach(el => el.onclick = e => { if(e.target.closest("[data-delb]")) return; openBookReader(el.dataset.openb); });
  $$("[data-delb]").forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const bk = await dbGetBook(b.dataset.delb);
    if(bk){ bk.deletedAt = Date.now(); await dbPutBook(bk); renderLibrary(); toast("Çöp kutusuna taşındı"); }
  });
}

// Hafif ZIP Okuyucu (EPUB & CBZ için)
async function readZipEntries(arrayBuffer){
  const u8 = new Uint8Array(arrayBuffer), dv = new DataView(arrayBuffer), entries = {};
  let eocd = -1;
  for(let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--){
    if(dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
  }
  if(eocd < 0) return entries;
  let off = dv.getUint32(eocd + 16, true), count = dv.getUint16(eocd + 10, true);
  const td = new TextDecoder();
  for(let i=0; i<count; i++){
    if(dv.getUint32(off, true) !== 0x02014b50) break;
    const comp = dv.getUint16(off + 10, true), cSize = dv.getUint32(off + 20, true);
    const nLen = dv.getUint16(off + 28, true), exLen = dv.getUint16(off + 30, true), cmLen = dv.getUint16(off + 32, true);
    const lOff = dv.getUint32(off + 42, true);
    const name = td.decode(u8.subarray(off + 46, off + 46 + nLen));
    const lNLen = dv.getUint16(lOff + 26, true), lExLen = dv.getUint16(lOff + 28, true);
    const dataStart = lOff + 30 + lNLen + lExLen;
    const raw = u8.subarray(dataStart, dataStart + cSize);
    if(comp === 0) entries[name] = raw;
    else if(comp === 8 && typeof DecompressionStream !== "undefined"){
      try{
        const ds = new DecompressionStream("deflate-raw");
        const w = ds.writable.getWriter(); w.write(raw); w.close();
        entries[name] = new Uint8Array(await new Response(ds.readable).arrayBuffer());
      }catch{}
    }
    off += 46 + nLen + exLen + cmLen;
  }
  return entries;
}

// EPUB Gerçek <spine> + İllüstrasyon + TOC desteği (Bug #11 & B2)
async function extractEpubText(file){
  const entries = await readZipEntries(await file.arrayBuffer());
  const td = new TextDecoder();
  const opfKey = Object.keys(entries).find(k => k.endsWith(".opf"));
  let orderedPaths = [], baseDir = "";
  const mediaMap = {};

  if(opfKey){
    baseDir = opfKey.includes("/") ? opfKey.slice(0, opfKey.lastIndexOf("/")+1) : "";
    const doc = new DOMParser().parseFromString(td.decode(entries[opfKey]), "application/xml");
    const manifest = {};
    doc.querySelectorAll("manifest item").forEach(it => { manifest[it.getAttribute("id")] = it.getAttribute("href"); });
    doc.querySelectorAll("spine itemref").forEach(ref => {
      const href = manifest[ref.getAttribute("idref")];
      if(href) orderedPaths.push(baseDir + decodeURIComponent(href));
    });
  }
  if(!orderedPaths.length){
    orderedPaths = Object.keys(entries).filter(k => /\.(x?html?|htm)$/i.test(k)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  }
  // İllüstrasyonları Blob olarak IndexedDB media'ya kaydet
  for(const k of Object.keys(entries)){
    if(/\.(jpe?g|png|webp|gif)$/i.test(k)){
      const mKey = "epub_" + uid();
      await mediaPut(mKey, new Blob([entries[k]], {type:"image/jpeg"}));
      mediaMap[k.split("/").pop()] = mKey;
    }
  }
  const chapters = [];
  for(let i=0; i<orderedPaths.length; i++){
    const raw = entries[orderedPaths[i]]; if(!raw) continue;
    const hdoc = new DOMParser().parseFromString(td.decode(raw), "text/html");
    const imgs = [...hdoc.querySelectorAll("img, image")].map(im => {
      const src = (im.getAttribute("src") || im.getAttribute("xlink:href") || "").split("/").pop();
      return mediaMap[src] ? `[[IMG:${mediaMap[src]}]]` : "";
    }).filter(Boolean);
    const title = hdoc.querySelector("h1,h2,h3,title")?.textContent?.trim() || `Bölüm ${i+1}`;
    const txt = (hdoc.body?.innerText || hdoc.body?.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
    const combined = [txt, ...imgs].filter(Boolean).join("\n\n");
    if(combined.length > 15) chapters.push({id:uid(), title, text:combined, translated:""});
  }
  return chapters;
}

async function extractPdfText(file){
  if(!window.pdfjsLib) throw new Error("pdf.min.js yüklenemedi");
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = "pdf.worker.min.js";
  const pdf = await window.pdfjsLib.getDocument({data: await file.arrayBuffer()}).promise;
  const chapters = [];
  for(let p=1; p<=pdf.numPages; p++){
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const txt = tc.items.map(it=>it.str).join(" ").trim();
    if(txt) chapters.push({id:uid(), title:`Sayfa ${p}`, text:txt, translated:""});
  }
  return chapters;
}

async function importBookFile(file){
  toast("📥 Dosya işleniyor...");
  const name = file.name.replace(/\.[^.]+$/, "");
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  try{
    if(ext === "cbz"){
      const entries = await readZipEntries(await file.arrayBuffer());
      const imgKeys = Object.keys(entries).filter(k=>/\.(jpe?g|png|webp)$/i.test(k)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
      if(!imgKeys.length) return toast("CBZ içinde görsel bulunamadı");
      const pages = [];
      for(const k of imgKeys){
        const mKey = "manga_" + uid();
        await mediaPut(mKey, new Blob([entries[k]], {type:"image/jpeg"}));
        pages.push({mediaKey: mKey, bubbles: []});
      }
      await dbPutBook({id:uid(), title:name, type:"manga", chapters:[{id:uid(), title:"Bölüm 1", pages}], curCh:0});
    } else if(ext === "epub"){
      const chapters = await extractEpubText(file);
      if(!chapters.length) return toast("EPUB okunamadı");
      await dbPutBook({id:uid(), title:name, type:"novel", chapters, curCh:0});
    } else if(ext === "pdf"){
      const chapters = await extractPdfText(file);
      await dbPutBook({id:uid(), title:name, type:"novel", chapters, curCh:0});
    } else {
      const txt = await file.text();
      await dbPutBook({id:uid(), title:name, type:"novel", chapters:[{id:uid(), title:name, text:txt, translated:""}], curCh:0});
    }
    renderLibrary(); toast("✅ Kütüphaneye eklendi!");
  }catch(e){ toast("İçe aktarma hatası: "+e.message); debugLog("ERR", e.message); }
}

/* ===================== 3. TAM EKRAN OKUYUCU (120HZ, TTS, MANGA ZOOM, CBZ) ===================== */
const R = { book:null, chIdx:0, batchStop:false, ttsActive:false, objUrls:[], readStartTs:0, zoom:1 };

function revokeReaderUrls(){ R.objUrls.forEach(u => URL.revokeObjectURL(u)); R.objUrls = []; }

async function openBookReader(bookId){
  const book = await dbGetBook(bookId);
  if(!book) return toast("Kitap bulunamadı");
  R.book = book; R.chIdx = Math.min(book.curCh || 0, Math.max(0, book.chapters.length - 1));
  R.batchStop = false; R.readStartTs = Date.now();
  const el = $("#reader");
  el.classList.add("open");
  applyReaderStyle();
  if(isNative() && window.AndroidBridge.setImmersiveMode && S.immersiveReader) window.AndroidBridge.setImmersiveMode(true);
  await renderCurrentChapter();

  // Akıllı Önceki Bölüm Özeti (A5) — 24 saatten uzun ara verildiyse
  const slot = $("#rRecapSlot"); slot.innerHTML = "";
  if(book.type !== "manga" && R.chIdx > 0 && book.lastRead && (Date.now() - book.lastRead > 86400000)){
    slot.innerHTML = `<div class="recap-card"><div class="row" style="justify-content:space-between"><b>🧠 Önceki Bölüm Hatırlatıcısı</b><button class="btn small primary" id="genRecapBtn">3 Cümlede Özetle</button></div><div id="recapTxt" class="meta" style="margin-top:4px">Uzun süre ara verdin, kaldığın yeri hızlıca hatırlamak ister misin?</div></div>`;
    $("#genRecapBtn").onclick = async () => {
      $("#recapTxt").textContent = "Özet hazırlanıyor...";
      const prev = book.chapters[R.chIdx - 1];
      const txt = (prev.translated || prev.text || "").slice(-3500);
      try{
        $("#recapTxt").textContent = await callAI([{role:"user", content:"Şu bölümün sonunu 3 kısa cümlede spoiler vermeden Türkçe özetle:\n"+txt}], {task:"text"});
      }catch(e){ $("#recapTxt").textContent = "Özet alınamadı: "+e.message; }
    };
  }
  book.lastRead = Date.now(); await dbPutBook(book);
}

function closeReader(){
  R.batchStop = true;
  stopTts();
  revokeReaderUrls();
  if(R.readStartTs){
    const secs = Math.round((Date.now() - R.readStartTs)/1000);
    S.stats.totalSecs = (S.stats.totalSecs||0) + secs;
    S.dailyActivity[todayKey()] = (S.dailyActivity[todayKey()]||0) + secs;
    saveState();
  }
  $("#reader").classList.remove("open","hud-hidden");
  if(isNative() && window.AndroidBridge.setImmersiveMode) window.AndroidBridge.setImmersiveMode(false);
  renderLibrary();
}
$("#rBackBtn").onclick = closeReader;

function applyReaderStyle(){
  const el = $("#reader"), body = $("#rBody");
  el.classList.remove("r-dark","r-amoled","r-sepia","r-light","horiz-mode","webtoon-mode");
  el.classList.add("r-" + (S.reader.theme || "dark"));
  if(S.reader.horiz) el.classList.add("horiz-mode");
  if(S.reader.webtoon) el.classList.add("webtoon-mode");
  body.style.fontSize = (S.reader.fontSize || 17) + "px";
  body.style.lineHeight = S.reader.lineHeight || 1.85;
  if(S.reader.customFontName) body.style.fontFamily = `"${S.reader.customFontName}", sans-serif`;
  else body.style.fontFamily = "";
  // Android durum çubuğu açık/koyu ikon desteği (Bug #16)
  if(isNative() && window.AndroidBridge.setStatusBarLight){
    window.AndroidBridge.setStatusBarLight(S.reader.theme === "light" || S.reader.theme === "sepia");
  }
}

async function renderCurrentChapter(){
  if(!R.book) return;
  revokeReaderUrls();
  const ch = R.book.chapters[R.chIdx]; if(!ch) return;
  $("#rTitle").textContent = R.book.title;
  $("#rSub").textContent = `${R.chIdx+1}/${R.book.chapters.length} · ${ch.title || "Bölüm"}`;
  R.book.curCh = R.chIdx; R.book.lastRead = Date.now(); dbPutBook(R.book);

  const body = $("#rBody"), mView = $("#rMangaViewport"), cbzBtn = $("#rExportCbzBtn");
  if(R.book.type === "manga"){
    body.style.display = "none"; mView.style.display = "block"; cbzBtn.style.display = "inline-flex";
    $("#rTimeLeft").textContent = `${(ch.pages||[]).length} sayfa`;
    await renderMangaChapter(ch);
  } else {
    body.style.display = "block"; mView.style.display = "none"; cbzBtn.style.display = "none";
    const text = S.reader.dual && ch.translated ? `${ch.text}\n\n——— ÇEVİRİ ———\n\n${ch.translated}` : (ch.translated || ch.text || "");
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    const mins = Math.max(1, Math.round(words / 220));
    $("#rTimeLeft").textContent = `~${mins} dk kaldı`;

    // Metni paragraflara ve EPUB illüstrasyonlarına böl
    body.innerHTML = "";
    const parts = text.split(/\n{2,}/);
    for(const p of parts){
      const imgM = p.trim().match(/^\[\[IMG:([^\]]+)\]\]$/);
      if(imgM){
        const blob = await mediaGet(imgM[1]);
        if(blob){
          const u = URL.createObjectURL(blob); R.objUrls.push(u);
          const im = document.createElement("img"); im.src = u; im.className = "epub-illus"; im.loading = "lazy";
          body.appendChild(im);
        }
      } else if(p.trim()){
        const pe = document.createElement("p");
        pe.textContent = p.trim();
        body.appendChild(pe);
      }
    }
    applyHighlightsAndNotes();
    if(S.reader.bionic) applyBionicReading(body);
    $("#rScroll").scrollTop = 0;
    $("#rProgBar").style.transform = "scaleX(0)";
  }
}

// Bionic Reading (Diyalog renklendirme ile çakışmayan güvenli DOM gezgini)
function applyBionicReading(root){
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), nodes = [];
  let n; while((n = walker.nextNode())) if(n.nodeValue.trim().length > 2) nodes.push(n);
  for(const tn of nodes){
    const span = document.createElement("span");
    span.innerHTML = esc(tn.nodeValue).replace(/\b([A-Za-zÇĞİÖŞÜçğıöşü]{3,})\b/g, w => {
      const k = Math.ceil(w.length * 0.45);
      return `<b>${w.slice(0,k)}</b>${w.slice(k)}`;
    });
    tn.replaceWith(...span.childNodes);
  }
}

// Vurgulama & Paragraf Notları (HTML bozmayan güvenli sürüm - Bug #10 & B5)
function applyHighlightsAndNotes(){
  const list = (R.book?.highlights || []).filter(h => h.chIdx === R.chIdx);
  if(!list.length) return;
  const body = $("#rBody");
  for(const h of list){
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, null);
    let n;
    while((n = walker.nextNode())){
      const idx = n.nodeValue.indexOf(h.text);
      if(idx >= 0){
        const range = document.createRange();
        range.setStart(n, idx); range.setEnd(n, idx + h.text.length);
        const mk = document.createElement("mark");
        mk.className = "hl-mark" + (h.note ? " has-note" : "");
        mk.onclick = e => { e.stopPropagation(); showInfoSheet("📝 Vurgu & Not", h.note || h.text, h.text); };
        try{ range.surroundContents(mk); }catch{}
        break;
      }
    }
  }
}
$("#rBody").addEventListener("dblclick", async () => {
  const sel = window.getSelection()?.toString().trim();
  if(!sel || sel.length < 3 || !R.book) return;
  const note = await showPromptSheet("📝 Vurgu & Not Ekle", `"${sel.slice(0,50)}" için notun (boş bırakılabilir):`);
  if(note === null) return;
  R.book.highlights = R.book.highlights || [];
  R.book.highlights.push({id:uid(), chIdx:R.chIdx, text:sel, note:note.trim(), ts:Date.now()});
  await dbPutBook(R.book);
  renderCurrentChapter(); toast("📝 Not kaydedildi");
});

// 120Hz rAF Scroll & Kalan Süre Güncelleme
let scrollRaf = false;
$("#rScroll").addEventListener("scroll", () => {
  if(scrollRaf) return; scrollRaf = true;
  requestAnimationFrame(() => {
    scrollRaf = false;
    const el = $("#rScroll");
    const max = el.scrollHeight - el.clientHeight;
    const ratio = max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0;
    $("#rProgBar").style.transform = `scaleX(${ratio})`;
  });
}, {passive:true});

// Manga Render + Pinch-to-Zoom + Kalıcı Sürükle/Boyutlandır Baloncuklar (C1, C2, C4)
async function renderMangaChapter(ch){
  const inner = $("#rMangaInner"); inner.innerHTML = ""; R.zoom = 1; inner.style.transform = "scale(1)";
  const pages = ch.pages || [];
  for(let pi=0; pi<pages.length; pi++){
    const pg = pages[pi];
    const wrap = document.createElement("div"); wrap.className = "manga-page-wrap";
    const img = document.createElement("img"); img.loading = "lazy";
    if(pg.mediaKey){
      const blob = await mediaGet(pg.mediaKey);
      if(blob){ const u = URL.createObjectURL(blob); R.objUrls.push(u); img.src = u; }
    } else if(pg.src) img.src = pg.src;
    wrap.appendChild(img);

    (pg.bubbles || []).forEach((b, bi) => {
      const div = document.createElement("div"); div.className = "m-bubble";
      div.style.left = (b.x ?? 10) + "%"; div.style.top = (b.y ?? 10) + "%";
      div.style.width = (b.w ?? 26) + "%"; div.style.height = (b.h ?? 12) + "%";
      div.style.opacity = S.mangaStyle.alpha ?? 1;
      div.style.fontSize = Math.round(12 * (S.mangaStyle.scale || 1)) + "px";
      div.textContent = b.text || "";
      const rh = document.createElement("div"); rh.className = "m-resize"; div.appendChild(rh);

      // Sürükleme & Boyutlandırma (Yüzde olarak kitaba kalıcı kaydedilir - Bug #15 & C4)
      let mode = null, sx = 0, sy = 0, ox = 0, oy = 0, ow = 0, oh = 0;
      div.onpointerdown = e => {
        e.stopPropagation(); div.setPointerCapture(e.pointerId);
        mode = e.target === rh ? "resize" : "drag";
        sx = e.clientX; sy = e.clientY; ox = b.x; oy = b.y; ow = b.w; oh = b.h;
      };
      div.onpointermove = e => {
        if(!mode) return;
        const rect = wrap.getBoundingClientRect();
        const dx = ((e.clientX - sx) / rect.width) * 100, dy = ((e.clientY - sy) / rect.height) * 100;
        if(mode === "drag"){ b.x = Math.max(0, Math.min(95, ox + dx)); b.y = Math.max(0, Math.min(95, oy + dy)); div.style.left=b.x+"%"; div.style.top=b.y+"%"; }
        else { b.w = Math.max(8, Math.min(90, ow + dx)); b.h = Math.max(5, Math.min(60, oh + dy)); div.style.width=b.w+"%"; div.style.height=b.h+"%"; }
      };
      div.onpointerup = () => { if(mode){ mode = null; dbPutBook(R.book); } };
      wrap.appendChild(div);
    });
    inner.appendChild(wrap);
  }
}

// Çift tıkla Manga Yakınlaştırma (C1)
$("#rMangaViewport").addEventListener("dblclick", () => {
  R.zoom = R.zoom > 1 ? 1 : 1.85;
  $("#rMangaInner").style.transform = `scale(${R.zoom})`;
});

// Çevrilmiş Mangayı Türkçe CBZ Olarak Dışa Aktar (C3)
$("#rExportCbzBtn").onclick = async () => {
  if(!R.book || R.book.type !== "manga") return;
  toast("📦 Çevrilmiş CBZ hazırlanıyor...");
  const ch = R.book.chapters[R.chIdx];
  const files = [];
  for(let i=0; i<(ch.pages||[]).length; i++){
    const pg = ch.pages[i];
    const blob = pg.mediaKey ? await mediaGet(pg.mediaKey) : null;
    if(!blob) continue;
    const bmp = await createImageBitmap(blob);
    const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
    const ctx = cv.getContext("2d"); ctx.drawImage(bmp, 0, 0);
    for(const b of (pg.bubbles || [])){
      const x = (b.x/100)*cv.width, y = (b.y/100)*cv.height, w = (b.w/100)*cv.width, h = (b.h/100)*cv.height;
      ctx.fillStyle = "#fff"; ctx.strokeStyle = "#111"; ctx.lineWidth = Math.max(2, cv.width*0.003);
      ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = "#111"; ctx.font = `bold ${Math.max(14, Math.round(cv.width*0.022))}px sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(b.text || "", x + w/2, y + h/2, w - 8);
    }
    const outBlob = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.9));
    files.push({name: `page_${String(i+1).padStart(3,"0")}.jpg`, data: new Uint8Array(await outBlob.arrayBuffer())});
  }
  const zipBlob = buildStoreZip(files);
  await downloadBlob(zipBlob, `${R.book.title}_TR.cbz`);
  toast("✅ Türkçe CBZ indirildi!");
};

function buildStoreZip(files){
  const parts = [], central = []; let offset = 0;
  const te = new TextEncoder();
  for(const f of files){
    const nameB = te.encode(f.name), d = f.data;
    const lh = new ArrayBuffer(30), dv = new DataView(lh);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint32(18, d.length, true); dv.setUint32(22, d.length, true); dv.setUint16(26, nameB.length, true);
    parts.push(new Uint8Array(lh), nameB, d);
    const ch = new ArrayBuffer(46), cdv = new DataView(ch);
    cdv.setUint32(0, 0x02014b50, true); cdv.setUint16(4, 20, true); cdv.setUint16(6, 20, true);
    cdv.setUint32(20, d.length, true); cdv.setUint32(24, d.length, true); cdv.setUint16(28, nameB.length, true); cdv.setUint32(42, offset, true);
    central.push(new Uint8Array(ch), nameB);
    offset += 30 + nameB.length + d.length;
  }
  const cSize = central.reduce((a,b)=>a+b.length, 0);
  const eocd = new ArrayBuffer(22), edv = new DataView(eocd);
  edv.setUint32(0, 0x06054b50, true); edv.setUint16(8, files.length, true); edv.setUint16(10, files.length, true);
  edv.setUint32(12, cSize, true); edv.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(eocd)], {type:"application/zip"});
}

// Bölüm Çeviri + Turbo Paralel Mod (A3)
async function translateChapter(idx){
  const ch = R.book?.chapters[idx]; if(!ch || R.book.type === "manga") return;
  toast(`✨ Bölüm ${idx+1} çevriliyor...`);
  const chunks = splitChunks(ch.text || "");
  const sys = buildSystemPrompt();
  if(S.turboMode && chunks.length > 1){
    const results = new Array(chunks.length);
    for(let i=0; i<chunks.length; i+=3){
      const batch = chunks.slice(i, i+3).map((c, j) => callAI([{role:"system",content:sys},{role:"user",content:c}], {task:"text"}).then(r => { results[i+j] = r; }));
      await Promise.all(batch);
    }
    ch.translated = results.join("\n\n");
  } else {
    let out = "";
    for(const c of chunks){
      const r = await callAI([{role:"system",content:sys},{role:"user",content:c}], {task:"text"});
      out += (out ? "\n\n" : "") + r;
    }
    ch.translated = out;
  }
  await dbPutBook(R.book);
  if(idx === R.chIdx) renderCurrentChapter();
  toast(`✅ Bölüm ${idx+1} çevrildi!`);
}
$("#rTranslateChBtn").onclick = () => translateChapter(R.chIdx);
$("#rPrevChBtn").onclick = () => { if(R.chIdx > 0){ R.chIdx--; renderCurrentChapter(); } };
$("#rNextChBtn").onclick = () => { if(R.book && R.chIdx < R.book.chapters.length - 1){ R.chIdx++; renderCurrentChapter(); } };
$("#rTocBtn").onclick = () => {
  if(!R.book) return;
  $("#tocList").innerHTML = R.book.chapters.map((c,i)=>`
    <div class="item" style="${i===R.chIdx?"border-color:var(--primary)":""}" data-gotoch="${i}">
      <div class="item-body"><div class="item-title">${i+1}. ${esc(c.title||"Bölüm")}</div></div>
      ${c.translated?`<span class="pill-tag ok">TR</span>`:""}
    </div>`).join("");
  $$("[data-gotoch]").forEach(el => el.onclick = () => { R.chIdx = Number(el.dataset.gotoch); closeModal("tocModal"); renderCurrentChapter(); });
  openModal("tocModal");
};

// Native Android TTS (Ekran kilitli dinleme - B1)
function stopTts(){
  R.ttsActive = false;
  if(isNative() && window.AndroidBridge.stopTts) window.AndroidBridge.stopTts();
  else if(window.speechSynthesis) window.speechSynthesis.cancel();
  $("#rTtsBtn").textContent = "🔊";
}
$("#rTtsBtn").onclick = () => {
  if(R.ttsActive){ stopTts(); return; }
  const txt = $("#rBody").innerText.trim();
  if(!txt) return toast("Okunacak metin yok");
  R.ttsActive = true; $("#rTtsBtn").textContent = "⏹️";
  if(isNative() && window.AndroidBridge.speakTts) window.AndroidBridge.speakTts(txt, S.tgtLang || "tr");
  else if(window.speechSynthesis){
    const u = new SpeechSynthesisUtterance(txt); u.lang = S.tgtLang || "tr-TR";
    u.onend = () => stopTts(); window.speechSynthesis.speak(u);
  }
};

// Okuyucu Ayarları & Özel Font Yükleme (B3, B4)
$("#rSettingsBtn").onclick = () => {
  $("#rFontRange").value = S.reader.fontSize; $("#rFontVal").textContent = S.reader.fontSize;
  $("#rLineRange").value = S.reader.lineHeight; $("#rLineVal").textContent = S.reader.lineHeight;
  $("#rHorizToggle").checked = !!S.reader.horiz; $("#rWebtoonToggle").checked = !!S.reader.webtoon;
  $("#rBionicToggle").checked = !!S.reader.bionic; $("#rDlgColorToggle").checked = !!S.reader.dlgColor;
  $("#rDualToggle").checked = !!S.reader.dual;
  openModal("rSettingsModal");
};
$$("[data-rth]").forEach(b => b.onclick = () => { S.reader.theme = b.dataset.rth; saveState(); applyReaderStyle(); });
$("#rFontRange").oninput = e => { S.reader.fontSize = Number(e.target.value); $("#rFontVal").textContent = e.target.value; saveState(); applyReaderStyle(); };
$("#rLineRange").oninput = e => { S.reader.lineHeight = Number(e.target.value); $("#rLineVal").textContent = e.target.value; saveState(); applyReaderStyle(); };
$("#rHorizToggle").onchange = e => { S.reader.horiz = e.target.checked; saveState(); applyReaderStyle(); };
$("#rWebtoonToggle").onchange = e => { S.reader.webtoon = e.target.checked; saveState(); applyReaderStyle(); };
$("#rBionicToggle").onchange = e => { S.reader.bionic = e.target.checked; saveState(); renderCurrentChapter(); };
$("#rDualToggle").onchange = e => { S.reader.dual = e.target.checked; saveState(); renderCurrentChapter(); };
$("#uploadFontBtn").onclick = () => $("#customFontInput").click();
$("#customFontInput").onchange = async e => {
  const f = e.target.files?.[0]; e.target.value = ""; if(!f) return;
  const buf = await f.arrayBuffer();
  const fname = "UserCustomFont";
  const ff = new FontFace(fname, buf); await ff.load(); document.fonts.add(ff);
  await kvPut("custom_font", buf);
  S.reader.customFontName = fname; saveState(); applyReaderStyle(); toast("🔤 Özel font uygulandı!");
};
$("#resetFontBtn").onclick = () => { S.reader.customFontName = ""; saveState(); applyReaderStyle(); toast("Font sıfırlandı"); };
$("#rSearchOpenBtn").onclick = () => { closeModal("rSettingsModal"); $("#rSearchBar").style.display="flex"; $("#rSearchInput").focus(); };
$("#rSearchClose").onclick = () => { $("#rSearchBar").style.display="none"; };
$("#rNotesListBtn").onclick = () => {
  closeModal("rSettingsModal");
  const list = R.book?.highlights || [];
  showInfoSheet("📝 Kitap Notları", list.length ? list.map(h=>`• [Blm ${h.chIdx+1}] "${h.text}"\n  Not: ${h.note||"-"}`).join("\n\n") : "Henüz not yok.");
};
$("#rBatchTrBtn").onclick = async () => {
  closeModal("rSettingsModal");
  const n = Number(await showPromptSheet("⚡ Toplu Çeviri", "Şu anki bölümden itibaren kaç bölüm çevrilsin?", "3"));
  if(!n || n < 1) return;
  R.batchStop = false;
  for(let i = R.chIdx; i < Math.min(R.book.chapters.length, R.chIdx + n); i++){
    if(R.batchStop) break;
    await translateChapter(i);
  }
};

/* ===================== 4. AI SOHBET & SESLİ SOHBET (E1) ===================== */
function ensureChatSession(){
  if(!S.chatSessions.length){ const id=uid(); S.chatSessions.push({id, title:"Yeni Sohbet", msgs:[]}); S.activeChatId=id; }
  if(!S.chatSessions.find(c=>c.id===S.activeChatId)) S.activeChatId = S.chatSessions[0].id;
}
function renderChatUI(){
  ensureChatSession();
  const sel = $("#chatSessionSel");
  sel.innerHTML = S.chatSessions.map(c=>`<option value="${c.id}">${esc(c.title)}</option>`).join("");
  sel.value = S.activeChatId;
  const cur = S.chatSessions.find(c=>c.id===S.activeChatId);
  const box = $("#chatBox");
  box.innerHTML = cur.msgs.length ? cur.msgs.map(m=>`<div class="msg ${m.role==="user"?"user":"ai"}">${esc(m.content)}</div>`).join("") : `<div class="meta" style="text-align:center;margin-top:24px">Bir soru sor veya 🎙️ Sesli Sohbet'i başlat!</div>`;
  box.scrollTop = box.scrollHeight;
}
$("#chatSessionSel").onchange = e => { S.activeChatId=e.target.value; saveState(); renderChatUI(); };
$("#newChatBtn").onclick = () => { const id=uid(); S.chatSessions.unshift({id, title:"Sohbet "+(S.chatSessions.length+1), msgs:[]}); S.activeChatId=id; saveState(); renderChatUI(); };
$("#delChatBtn").onclick = () => { S.chatSessions=S.chatSessions.filter(c=>c.id!==S.activeChatId); saveState(); renderChatUI(); };

async function sendChat(textOverride=null){
  ensureChatSession();
  const inp = $("#chatInput"), txt = (textOverride ?? inp.value).trim();
  if(!txt) return;
  inp.value = "";
  const cur = S.chatSessions.find(c=>c.id===S.activeChatId);
  if(!cur.msgs.length) cur.title = txt.slice(0,28);
  cur.msgs.push({role:"user", content:txt});
  const aiMsg = {role:"assistant", content:"..."};
  cur.msgs.push(aiMsg);
  renderChatUI();
  const btn = $("#chatSendBtn"); btn.classList.add("busy"); btn.disabled = true;
  try{
    const reply = await callAI(cur.msgs.slice(-14, -1), {
      task:"chat",
      streamCb: t => { aiMsg.content = t; const last = $("#chatBox").lastElementChild; if(last) last.textContent = t; $("#chatBox").scrollTop = $("#chatBox").scrollHeight; }
    });
    aiMsg.content = reply; saveState(); renderChatUI();
    if($("#chatAutoTts").checked){
      if(isNative() && window.AndroidBridge.speakTts) window.AndroidBridge.speakTts(reply, "tr");
      else if(window.speechSynthesis) window.speechSynthesis.speak(new SpeechSynthesisUtterance(reply));
    }
  }catch(e){ aiMsg.content = "Hata: "+e.message; renderChatUI(); }
  finally{ btn.classList.remove("busy"); btn.disabled = false; }
}
$("#chatSendBtn").onclick = () => sendChat();
$("#voiceChatBtn").onclick = () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SR) return toast("Bu cihazda ses tanıma desteklenmiyor");
  const rec = new SR(); rec.lang = "tr-TR"; toast("🎙️ Dinliyorum...");
  rec.onresult = e => { const t = e.results[0][0].transcript; $("#chatAutoTts").checked = true; sendChat(t); };
  rec.onerror = () => toast("Ses algılanamadı");
  rec.start();
};

/* ===================== 5. SÖZLÜK, KARAKTERLER, FLASHCARD & İSTATİSTİK ===================== */
function renderGlossary(){
  const gl = $("#glossList"), cl = $("#charList");
  if(gl){
    gl.innerHTML = S.glossary.length ? S.glossary.map(g=>`
      <div class="item"><div class="item-body"><div class="item-title">${esc(g.src)} → ${esc(g.tgt)}</div></div><button class="btn small danger" data-dg="${g.id}">✕</button></div>`).join("") : `<div class="meta">Henüz sözlük terimi yok.</div>`;
    $$("[data-dg]").forEach(b=>b.onclick=()=>{ S.glossary=S.glossary.filter(x=>x.id!==b.dataset.dg); saveState(); renderGlossary(); });
  }
  if(cl){
    cl.innerHTML = S.characters.length ? `<div class="meta" style="margin:6px 0">🎭 Karakter Ses & Hitap Hafızası:</div>` + S.characters.map(c=>`
      <div class="item"><div class="item-body"><div class="item-title">${esc(c.name)} (${esc(c.gender)})</div><div class="item-sub">Ton: ${esc(c.tone)}</div></div><button class="btn small danger" data-dc="${c.id}">✕</button></div>`).join("") : "";
    $$("[data-dc]").forEach(b=>b.onclick=()=>{ S.characters=S.characters.filter(x=>x.id!==b.dataset.dc); saveState(); renderGlossary(); });
  }
  renderFlashcards();
}
$("#addGlossBtn").onclick = async () => {
  const src = await showPromptSheet("📖 Yeni Terim", "Orijinal terim:"); if(!src) return;
  const tgt = await showPromptSheet("📖 Yeni Terim", `"${src}" karşılığı:`); if(!tgt) return;
  S.glossary.push({id:uid(), src:src.trim(), tgt:tgt.trim()}); saveState(); renderGlossary();
};
$("#addCharBtn").onclick = async () => {
  const name = await showPromptSheet("🎭 Karakter Ekle", "Karakter adı:"); if(!name) return;
  const gender = await showPromptSheet("🎭 Cinsiyet", "Erkek / Kadın / Diğer:", "Erkek") || "?";
  const tone = await showPromptSheet("🎭 Konuşma Tonu", "Ör: Kaba, senli-benli, eski Türkçe, kibar:", "Doğal") || "Doğal";
  S.characters.push({id:uid(), name:name.trim(), gender:gender.trim(), tone:tone.trim()}); saveState(); renderGlossary();
};

function renderFlashcards(){
  const box = $("#flashcardBox"); if(!box) return;
  box.innerHTML = S.flashcards.length ? S.flashcards.slice(0,20).map(c=>`
    <div class="item">
      <div class="item-body"><div class="item-title">${esc(c.front)}</div><div class="item-sub">${esc(c.back)}</div></div>
      <button class="btn small" data-fcsay="${esc(c.front)}">🔊</button>
      <button class="btn small danger" data-fcdel="${c.id}">✕</button>
    </div>`).join("") : `<div class="meta">Henüz kelime kartı yok.</div>`;
  $$("[data-fcsay]").forEach(b=>b.onclick=()=>{
    if(isNative() && window.AndroidBridge.speakTts) window.AndroidBridge.speakTts(b.dataset.fcsay, "en");
    else if(window.speechSynthesis) window.speechSynthesis.speak(new SpeechSynthesisUtterance(b.dataset.fcsay));
  });
  $$("[data-fcdel]").forEach(b=>b.onclick=()=>{ S.flashcards=S.flashcards.filter(x=>x.id!==b.dataset.fcdel); saveState(); renderFlashcards(); });
}
$("#addCardBtn").onclick = async () => {
  const front = await showPromptSheet("🧠 Yeni Kart", "Ön yüz (Kelime):"); if(!front) return;
  const back = await showPromptSheet("🧠 Yeni Kart", "Arka yüz (Anlamı):"); if(!back) return;
  S.flashcards.push({id:uid(), front:front.trim(), back:back.trim(), iv:1, ef:2.5, due:Date.now()}); saveState(); renderFlashcards();
};
$("#exportAnkiBtn").onclick = () => {
  if(!S.flashcards.length) return toast("Dışa aktarılacak kart yok");
  const csv = S.flashcards.map(c => `"${c.front.replace(/"/g,'""')}","${c.back.replace(/"/g,'""')}"`).join("\n");
  downloadBlob(new Blob([csv], {type:"text/csv;charset=utf-8"}), `cevirmen-anki-${todayKey()}.csv`);
  toast("📤 Anki CSV indirildi!");
};

function renderWrapped(){
  const mins = Math.round((S.stats.totalSecs||0)/60);
  $("#wrappedStats").innerHTML = `
    <span class="pill-tag">⏱ ${mins} dk</span>
    <span class="pill-tag">📖 ${(S.stats.totalWords||0).toLocaleString("tr")} kelime</span>
    <span class="pill-tag warn">🔤 ${Math.round((S.usage.inTok+S.usage.outTok)/1000)}K tok</span>`;
  // Haftalık kelime grafiği (E3)
  const wc = $("#weeklyChart");
  if(wc){
    const days = []; let maxW = 10;
    for(let i=6; i>=0; i--){
      const d = todayKey(new Date(Date.now()-i*86400000));
      const v = S.weeklyWords[d] || 0; if(v > maxW) maxW = v;
      days.push({lbl: d.slice(5), v});
    }
    wc.innerHTML = days.map(d=>`<div class="bar-col"><div class="bar-fill" style="height:${Math.max(5, Math.round(d.v/maxW*100))}%"></div><span class="bar-lbl">${d.lbl}</span></div>`).join("");
  }
  const hm = $("#heatmapGrid"); if(!hm) return;
  let cells = "";
  for(let i=27; i>=0; i--){
    const d = todayKey(new Date(Date.now()-i*86400000)), sec = S.dailyActivity[d] || 0;
    const lv = sec>1800?"hm-4":sec>900?"hm-3":sec>300?"hm-2":sec>0?"hm-1":"";
    cells += `<div class="hm-cell ${lv}" title="${d}: ${Math.round(sec/60)} dk"></div>`;
  }
  hm.innerHTML = cells;
}

/* ===================== 6. TARAYICI KÖPRÜSÜ ===================== */
function openRealBrowser(url){
  let u = (url || "").trim();
  if(!u) return;
  if(!/^https?:\/\//i.test(u)) u = u.includes(".") ? "https://"+u : "https://www.google.com/search?q="+encodeURIComponent(u);
  addBrowserHistory(u);
  if(isNative() && window.AndroidBridge.openBrowser) window.AndroidBridge.openBrowser(u);
  else window.open(u, "_blank");
}
function addBrowserHistory(url){
  S.browserHistory = [{url, ts:Date.now()}, ...S.browserHistory.filter(x=>x.url!==url)].slice(0,30);
  saveState(); renderBrowserHistory();
}
function renderBrowserHistory(){
  const el = $("#browserHistList"); if(!el) return;
  el.innerHTML = S.browserHistory.length ? S.browserHistory.map(h=>`
    <div class="item"><div class="item-body" data-bopen="${esc(h.url)}" style="cursor:pointer"><div class="item-title">${esc(h.url)}</div></div></div>`).join("") : `<div class="meta">Henüz tarayıcı geçmişi yok.</div>`;
  $$("[data-bopen]").forEach(el=>el.onclick=()=>openRealBrowser(el.dataset.bopen));
}
$("#openBrowserBtn").onclick = () => openRealBrowser($("#browserUrlInput").value);
$("#clearBrowserHistBtn").onclick = () => { S.browserHistory=[]; saveState(); renderBrowserHistory(); };

/* ===================== 7. AYARLAR, PROMPT, YEDEK & BAŞLATMA ===================== */
function renderPromptUI(){
  const sel = $("#promptSel"); if(!sel) return;
  sel.innerHTML = S.prompts.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("");
  sel.value = S.activePromptId;
  const cur = S.prompts.find(p=>p.id===S.activePromptId) || S.prompts[0];
  $("#promptEdit").value = cur.text;
  $("#setHonorificMode").value = S.honorificMode || "keep";
}
$("#setHonorificMode").onchange = e => { S.honorificMode=e.target.value; saveState(); toast("Onorifik modu güncellendi"); };
$("#promptSel").onchange = e => { S.activePromptId=e.target.value; saveState(); renderPromptUI(); };
$("#savePromptBtn").onclick = () => { const cur=S.prompts.find(p=>p.id===S.activePromptId); if(cur){ cur.text=$("#promptEdit").value; saveState(); toast("Şablon kaydedildi"); } };
$("#addPromptBtn").onclick = async () => {
  const n = await showPromptSheet("🎭 Yeni Prompt", "Şablon adı:"); if(!n||!n.trim()) return;
  const id=uid(); S.prompts.push({id, name:n.trim(), text:"Metni hedef dile çevir."}); S.activePromptId=id; saveState(); renderPromptUI();
};
$("#delPromptBtn").onclick = () => {
  const cur=S.prompts.find(p=>p.id===S.activePromptId); if(!cur||cur.builtIn) return toast("Varsayılan şablon silinemez");
  S.prompts=S.prompts.filter(p=>p.id!==cur.id); S.activePromptId=S.prompts[0].id; saveState(); renderPromptUI();
};

async function renderSettingsUI(){
  const ps = $("#apiProfileSel");
  ps.innerHTML = S.apiProfiles.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("");
  ps.value = S.activeProfileId;
  $("#setBaseUrl").value = S.baseUrl; $("#setApiKey").value = S.apiKey;
  $("#setFallbackModel").value = S.fallbackModel || "";
  $("#setSingleModel").checked = !!S.singleModel;
  $("#taskModelBox").style.display = S.singleModel ? "none" : "block";
  $("#setModelText").value = S.taskModels.text || ""; $("#setModelVision").value = S.taskModels.vision || ""; $("#setModelChat").value = S.taskModels.chat || "";
  $("#cachedModelDatalist").innerHTML = S.cachedModels.map(m=>`<option value="${esc(m.id||m)}">`).join("");
  $("#setBudgetUsd").value = S.budget.dailyUsd ?? 0.5; $("#setBudgetTok").value = S.budget.dailyTok ?? 250000;
  $("#setCheapModel").value = S.budget.cheapModel || ""; $("#setAutoCheap").checked = !!S.budget.autoCheap;
  $("#budgetStatusTxt").textContent = `Bugün: $${(S.budget.todayUsd||0).toFixed(4)} / $${S.budget.dailyUsd||0} | ${Math.round((S.budget.todayTok||0)/1000)}K / ${Math.round((S.budget.dailyTok||0)/1000)}K tok`;
  $("#setTemp").value = S.temp; $("#tempVal").textContent = S.temp;
  $("#setChunk").value = S.chunkSize; $("#setPriceIn").value = S.priceIn; $("#setPriceOut").value = S.priceOut;
  $("#setTurboMode").checked = !!S.turboMode; $("#setSlidingCtx").checked = S.slidingContext !== false;
  $("#setTmCache").checked = S.tmEnabled !== false; $("#tmStatTxt").textContent = `TM Önbellek: ${await tmCount()} kayıt`;
  $("#setStream").checked = !!S.stream; $("#setTn").checked = !!S.tnEnabled;
  $("#setPerfMode").checked = !!S.perfMode; $("#setBioLock").checked = !!S.bioLock;
  $("#setKeepScreen").checked = !!S.keepScreen; $("#setImmersive").checked = !!S.immersiveReader;
  $("#setClipWatch").checked = !!S.clipWatch; $("#setAutoWatch").checked = !!S.autoWatch;
  $("#setTheme").value = S.appTheme; $("#setAnim").value = S.animStyle;
  $("#setGistToken").value = S.gist.token || ""; $("#setGistId").value = S.gist.id || ""; $("#setAutoGist").checked = !!S.gist.autoGist;
  const est = ((S.usage.inTok/1e6)*(S.priceIn||0) + (S.usage.outTok/1e6)*(S.priceOut||0)).toFixed(4);
  $("#usageSummary").textContent = `Toplam: ${S.usage.reqs} istek | ~${Math.round(S.usage.inTok/1000)}K giriş, ~${Math.round(S.usage.outTok/1000)}K çıkış | $${est}`;
  $("#lastBackupTxt").textContent = S.lastBackup ? `Son yedek: ${new Date(S.lastBackup).toLocaleString("tr")}` : "Henüz yedek alınmadı.";
  $("#navCustChips").innerHTML = ALL_TABS.map(t=>`<span class="chip ${S.navTabs.includes(t.id)?"active":""}" data-nt="${t.id}">${t.ic} ${t.label}</span>`).join("");
  $$("#navCustChips [data-nt]").forEach(c=>c.onclick=()=>{
    const id = c.dataset.nt;
    if(S.navTabs.includes(id)){ if(S.navTabs.length<=3) return toast("En az 3 sekme olmalı"); S.navTabs=S.navTabs.filter(x=>x!==id); }
    else S.navTabs.push(id);
    saveState(); renderBottomNav(); renderSettingsUI();
  });
}

$("#apiProfileSel").onchange = e => { S.activeProfileId=e.target.value; const p=S.apiProfiles.find(x=>x.id===S.activeProfileId); if(p){ S.baseUrl=p.baseUrl; S.apiKey=p.apiKey; saveState(true); renderSettingsUI(); } };
$("#saveProfileBtn").onclick = async () => { const n=await showPromptSheet("🔌 Yeni API Profili","Profil adı:"); if(!n||!n.trim())return; const id=uid(); S.apiProfiles.push({id,name:n.trim(),baseUrl:$("#setBaseUrl").value.trim(),apiKey:$("#setApiKey").value.trim()}); S.activeProfileId=id; saveState(true); renderSettingsUI(); };
$("#delProfileBtn").onclick = () => { if(S.apiProfiles.length<=1)return toast("Son profil silinemez"); S.apiProfiles=S.apiProfiles.filter(x=>x.id!==S.activeProfileId); S.activeProfileId=S.apiProfiles[0].id; S.baseUrl=S.apiProfiles[0].baseUrl; S.apiKey=S.apiProfiles[0].apiKey; saveState(true); renderSettingsUI(); };
$("#setBaseUrl").onchange = e => { S.baseUrl=e.target.value.trim(); const p=S.apiProfiles.find(x=>x.id===S.activeProfileId); if(p)p.baseUrl=S.baseUrl; saveState(true); };
$("#setApiKey").onchange = e => { S.apiKey=e.target.value.trim(); const p=S.apiProfiles.find(x=>x.id===S.activeProfileId); if(p)p.apiKey=S.apiKey; saveState(true); };
$("#setFallbackModel").onchange = e => { S.fallbackModel=e.target.value.trim(); saveState(); };
$("#setSingleModel").onchange = e => { S.singleModel=e.target.checked; saveState(true); renderSettingsUI(); };
$("#setModelText").onchange = e => { S.taskModels.text=e.target.value.trim(); saveState(true); };
$("#setModelVision").onchange = e => { S.taskModels.vision=e.target.value.trim(); saveState(true); };
$("#setModelChat").onchange = e => { S.taskModels.chat=e.target.value.trim(); saveState(true); };
$("#setBudgetUsd").onchange = e => { S.budget.dailyUsd=Number(e.target.value)||0; saveState(); renderSettingsUI(); };
$("#setBudgetTok").onchange = e => { S.budget.dailyTok=Number(e.target.value)||0; saveState(); renderSettingsUI(); };
$("#setCheapModel").onchange = e => { S.budget.cheapModel=e.target.value.trim(); saveState(); };
$("#setAutoCheap").onchange = e => { S.budget.autoCheap=e.target.checked; saveState(); };
$("#setTemp").oninput = e => { S.temp=Number(e.target.value); $("#tempVal").textContent=S.temp; saveState(); };
$("#setChunk").onchange = e => { S.chunkSize=Number(e.target.value)||6000; saveState(); };
$("#setPriceIn").onchange = e => { S.priceIn=Number(e.target.value)||0; saveState(); renderSettingsUI(); updateSrcCostHint(); };
$("#setPriceOut").onchange = e => { S.priceOut=Number(e.target.value)||0; saveState(); renderSettingsUI(); updateSrcCostHint(); };
$("#setTurboMode").onchange = e => { S.turboMode=e.target.checked; saveState(); };
$("#setSlidingCtx").onchange = e => { S.slidingContext=e.target.checked; saveState(); };
$("#setTmCache").onchange = e => { S.tmEnabled=e.target.checked; saveState(); };
$("#clearTmBtn").onclick = async () => { await tmClear(); $("#tmStatTxt").textContent="TM Önbellek: 0 kayıt"; toast("TM temizlendi"); };
$("#setStream").onchange = e => { S.stream=e.target.checked; saveState(); };
$("#setTn").onchange = e => { S.tnEnabled=e.target.checked; saveState(); };
$("#setPerfMode").onchange = e => { S.perfMode=e.target.checked; saveState(); applyThemeAndAnim(); };
$("#setBioLock").onchange = e => { S.bioLock=e.target.checked; saveState(); toast(S.bioLock?"🔒 Parmak izi kilidi açıldı":"Kilit kapatıldı"); };
$("#setKeepScreen").onchange = e => { S.keepScreen=e.target.checked; saveState(); applyThemeAndAnim(); };
$("#setImmersive").onchange = e => { S.immersiveReader=e.target.checked; saveState(); };
$("#setClipWatch").onchange = e => { S.clipWatch=e.target.checked; saveState(); };
$("#setAutoWatch").onchange = e => { S.autoWatch=e.target.checked; saveState(); };
$("#setTheme").onchange = e => { S.appTheme=e.target.value; saveState(); applyThemeAndAnim(); };
$("#setAnim").onchange = e => { S.animStyle=e.target.value; saveState(); applyThemeAndAnim(); };
$("#setGistToken").onchange = e => { S.gist.token=e.target.value.trim(); saveState(); };
$("#setGistId").onchange = e => { S.gist.id=e.target.value.trim(); saveState(); };
$("#setAutoGist").onchange = e => { S.gist.autoGist=e.target.checked; saveState(); };

async function fetchModels(){
  const key = getApiKeys()[0]; if(!key) return toast("Önce API Anahtarını gir");
  toast("Modeller çekiliyor...");
  try{
    const r = await fetch(S.baseUrl.replace(/\/+$/,"")+"/models", {headers:{"Authorization":"Bearer "+key}});
    const j = await r.json();
    S.cachedModels = (j.data || []).map(m=>({id:m.id, pricing:m.pricing||null}));
    if(!S.model && S.cachedModels.length) S.model = S.cachedModels[0].id;
    saveState(true); applyThemeAndAnim(); renderSettingsUI(); toast(`${S.cachedModels.length} model yüklendi!`);
  }catch(e){ toast("Model hatası: "+e.message); }
}
$("#fetchModelsBtn").onclick = fetchModels;
function openModelPicker(){
  const renderM = () => {
    const q = ($("#modelSearch").value||"").toLowerCase();
    const list = S.cachedModels.map(m=>m.id||m).filter(id=>id.toLowerCase().includes(q));
    list.sort((a,b)=>(S.favModels.includes(b)?1:0)-(S.favModels.includes(a)?1:0));
    $("#modelList").innerHTML = list.length ? list.slice(0,120).map(id=>`
      <div class="item" style="${id===S.model?"border-color:var(--primary)":""}">
        <div class="item-body" data-msel="${esc(id)}" style="cursor:pointer"><div class="item-title">${esc(id)}</div></div>
        <button class="btn small" data-mfav="${esc(id)}">${S.favModels.includes(id)?"⭐":"☆"}</button>
      </div>`).join("") : `<div class="meta">Model bulunamadı. Ayarlar'dan "Modelleri Çek"e bas.</div>`;
    $$("[data-msel]").forEach(el=>el.onclick=()=>{ S.model=el.dataset.msel; saveState(true); applyThemeAndAnim(); closeModal("modelModal"); haptic("light"); toast("Model: "+S.model); });
    $$("[data-mfav]").forEach(b=>b.onclick=()=>{ const id=b.dataset.mfav; S.favModels=S.favModels.includes(id)?S.favModels.filter(x=>x!==id):[...S.favModels,id]; saveState(); renderM(); });
  };
  $("#modelSearch").oninput = renderM; renderM(); openModal("modelModal");
}
$("#hdrModelBtn").onclick = openModelPicker;
$("#openModelModalBtn").onclick = openModelPicker;

$("#backupLiteBtn").onclick = () => { S.lastBackup=Date.now(); saveState(); renderSettingsUI(); downloadBlob(new Blob([JSON.stringify({type:"lite",state:S},null,2)],{type:"application/json"}), `cevirmen-ayarlar-${todayKey()}.json`); };
$("#backupFullBtn").onclick = async () => {
  S.lastBackup=Date.now(); saveState(); renderSettingsUI();
  const metas = await dbAllMeta(), books = [];
  for(const m of metas) books.push(await dbGetBook(m.id));
  downloadBlob(new Blob([JSON.stringify({type:"full",state:S,books})],{type:"application/json"}), `cevirmen-tam-yedek-${todayKey()}.json`);
};
$("#restoreBtn").onclick = () => $("#restoreInput").click();
$("#restoreInput").onchange = async e => {
  const f=e.target.files?.[0]; e.target.value=""; if(!f) return;
  try{
    const d = JSON.parse(await f.text());
    if(d.state){ S={...defaultState(),...d.state}; saveState(true); }
    if(Array.isArray(d.books)) for(const b of d.books) await dbPutBook(b);
    applyThemeAndAnim(); renderBottomNav(); renderLibrary(); renderSettingsUI(); toast("✅ Yedek geri yüklendi!");
  }catch(err){ toast("Yedek hatası: "+err.message); }
};

$("#startOverlayBtn").onclick = () => isNative() ? window.AndroidBridge.startFloatingOverlay() : toast("Sadece Android APK'da çalışır");
$("#stopOverlayBtn").onclick = () => isNative() && window.AndroidBridge.stopFloatingOverlay();
$("#hdrOverlayBtn").onclick = () => isNative() ? window.AndroidBridge.startFloatingOverlay() : toast("Sadece Android APK'da çalışır");
$("#openMangaBrowserBtn").onclick = () => openRealBrowser("https://mangadex.org");
$("#mDir").value = S.mangaStyle.dir; $("#mDualPage").checked = S.mangaStyle.dualPage !== false;
$("#mFont").value = S.mangaStyle.font; $("#mScale").value = S.mangaStyle.scale; $("#mScaleVal").textContent = S.mangaStyle.scale;
$("#mAlpha").value = S.mangaStyle.alpha ?? 1.0; $("#mAlphaVal").textContent = Math.round((S.mangaStyle.alpha ?? 1.0)*100);
$("#mBorder").value = S.mangaStyle.border;
$("#mDir").onchange = e => { S.mangaStyle.dir=e.target.value; saveState(true); };
$("#mDualPage").onchange = e => { S.mangaStyle.dualPage=e.target.checked; saveState(); };
$("#mFont").onchange = e => { S.mangaStyle.font=e.target.value; saveState(true); };
$("#mScale").oninput = e => { S.mangaStyle.scale=Number(e.target.value); $("#mScaleVal").textContent=e.target.value; saveState(true); };
$("#mAlpha").oninput = e => { S.mangaStyle.alpha=Number(e.target.value); $("#mAlphaVal").textContent=Math.round(S.mangaStyle.alpha*100); saveState(true); };
$("#mBorder").onchange = e => { S.mangaStyle.border=e.target.value; saveState(true); };

let lastClipSeen = "";
window.__onAppResume = () => {
  if(window.CAI_updateVpnBtn) window.CAI_updateVpnBtn();
  if(!S.clipWatch || !isNative() || !window.AndroidBridge.getClipboardText) return;
  const c = (window.AndroidBridge.getClipboardText()||"").trim();
  if(c.length>3 && c.length<2500 && c!==lastClipSeen){
    lastClipSeen = c; $("#clipBannerTxt").textContent = "📋 Pano: " + c.slice(0,70); $("#clipBanner").classList.add("show");
  }
};
$("#clipBannerGo").onclick = () => { $("#clipBanner").classList.remove("show"); switchView("text"); $("#srcText").value=lastClipSeen; updateSrcCostHint(); doTranslate(); };
$("#clipBannerClose").onclick = () => $("#clipBanner").classList.remove("show");
$("#hdrDebugBtn").onclick = () => { $("#debugLogs").textContent = DEBUG_LOGS.join("\n") || "Henüz hata kaydı yok."; openModal("debugModal"); };
$("#copyDebugBtn").onclick = () => copyText(DEBUG_LOGS.join("\n"));

$("#trashBtn").onclick = async () => {
  const now = Date.now(), all = await dbAllMeta(), trashed = [];
  for(const b of all){ if(!b.deletedAt) continue; if(now - b.deletedAt > 7*86400000) await dbDelBook(b.id); else trashed.push(b); }
  $("#trashList").innerHTML = trashed.length ? trashed.map(b=>`<div class="item"><div class="item-body"><div class="item-title">${esc(b.title)}</div></div><button class="btn small ok" data-resb="${b.id}">Geri Al</button><button class="btn small danger" data-purb="${b.id}">Sil</button></div>`).join("") : `<div class="meta">Çöp kutusu boş.</div>`;
  $$("[data-resb]").forEach(b=>b.onclick=async()=>{ const bk=await dbGetBook(b.dataset.resb); delete bk.deletedAt; await dbPutBook(bk); closeModal("trashModal"); renderLibrary(); });
  $$("[data-purb]").forEach(b=>b.onclick=async()=>{ await dbDelBook(b.dataset.purb); closeModal("trashModal"); toast("Kalıcı olarak silindi"); });
  openModal("trashModal");
};

$("#mergeSeriesBtn").onclick = async () => {
  const metas = (await dbAllMeta()).filter(b=>!b.deletedAt);
  if(metas.length < 2) return toast("Birleştirmek için en az 2 kitap olmalı");
  const groups = new Map();
  metas.forEach(b => {
    const key = b.seriesKey || b.title.toLowerCase().replace(/(bölüm|chapter|ch\.?|cilt|vol\.?)\s*\d+.*/i,"").trim();
    if(!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  });
  let merged = 0;
  for(const [,arr] of groups){
    if(arr.length < 2) continue;
    arr.sort((a,b)=>a.title.localeCompare(b.title,undefined,{numeric:true}));
    const main = await dbGetBook(arr[0].id);
    for(let i=1; i<arr.length; i++){
      const sub = await dbGetBook(arr[i].id);
      main.chapters.push(...sub.chapters);
      await dbDelBook(sub.id); merged++;
    }
    await dbPutBook(main);
  }
  renderLibrary(); toast(merged ? `🧩 ${merged} kitap birleştirildi!` : "Benzer seri bulunamadı");
};

// Başlatma
(async () => {
  initLangSelects(); applyThemeAndAnim(); renderBottomNav(); updateSrcCostHint();
  await hydrateHeavyState();
  const savedFont = await kvGet("custom_font");
  if(savedFont && S.reader.customFontName){
    try{ const ff = new FontFace(S.reader.customFontName, savedFont); await ff.load(); document.fonts.add(ff); }catch{}
  }
  renderLibrary(); renderBrowserHistory(); saveState(true); checkBioLock();
})();

window.CAI = {
  $, $$, esc, uid, todayKey, toast, haptic, copyText, downloadBlob, openModal, closeModal, showInfoSheet, showPromptSheet,
  debugLog, DEBUG_LOGS, getS:()=>S, setS:ns=>{ S={...defaultState(),...ns}; }, saveState, callAI, splitChunks, getModelForTask,
  dbAll:dbAllMeta, dbGet:dbGetBook, dbPut:dbPutBook, dbDel:dbDelBook, mediaPut, mediaGet, extractPdfText, extractEpubText,
  openRealBrowser, addBrowserHistory, renderBrowserHistory, renderLibrary, openBookReader, renderCurrentChapter,
  renderPromptUI, renderGlossary, renderSettingsUI, switchView, importBookFile, applyThemeAndAnim, R
};
})();
