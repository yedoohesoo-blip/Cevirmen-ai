(() => {
"use strict";

const C = window.CAI;
if(!C) return;

const {
  $, $$, esc, uid, sleep, toast, haptic, copyText, downloadBlob,
  openModal, closeModal, showInfoSheet, showPromptSheet, debugLog,
  getS, setS, saveState, callAI, splitChunks, langName,
  dbAll, dbGet, dbPut, dbDel, chGet, chPut, chList, mediaPut, mediaGet,
  openRealBrowser, renderLibrary, openBookReader, loadAndRenderChapter,
  renderCurrentChapter, ensureParagraphVisibleOnPage, translateChapterAt,
  renderGlossary, renderSettingsUI, updateModelBoxesUI, renderModelPickerList, switchView, R
} = C;

const isNative = () => !!(window.AndroidBridge && window.AndroidBridge.isNative && window.AndroidBridge.isNative());
const b64Dec = b64 => {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};

/* ===================== NATIVE FETCH KÖPRÜSÜ ===================== */
const fetchInfoCbs = new Map();
const fetchTextCbs = new Map();

window.__onNativeFetchInfoDone = (reqId, b64) => {
  const cb = fetchInfoCbs.get(reqId);
  if(cb){
    fetchInfoCbs.delete(reqId);
    try{ cb(JSON.parse(b64Dec(b64))); }catch{ cb({ status: 0, html: "", protected: false }); }
  }
};
window.__onNativeFetchDone = (reqId, b64) => {
  const cb = fetchTextCbs.get(reqId);
  if(cb){ fetchTextCbs.delete(reqId); cb(b64Dec(b64)); }
};

function fetchUrlInfo(url){
  return new Promise(async resolve => {
    if(isNative() && window.AndroidBridge.fetchUrlInfo){
      const id = "fi_" + uid();
      const t = setTimeout(() => {
        if(fetchInfoCbs.has(id)){ fetchInfoCbs.delete(id); resolve({ status: 0, html: "", protected: false, error: "Zaman aşımı" }); }
      }, 18000);
      fetchInfoCbs.set(id, info => { clearTimeout(t); resolve(info || { status: 0, html: "" }); });
      window.AndroidBridge.fetchUrlInfo(id, url);
      return;
    }
    try{
      const r = await fetch("https://api.allorigins.win/raw?url=" + encodeURIComponent(url));
      const html = r.ok ? await r.text() : "";
      resolve({ status: r.status, finalUrl: url, html, protected: r.status === 403 || r.status === 503 || /Just a moment|cf-browser/i.test(html) });
    }catch(e){ resolve({ status: 0, html: "", protected: false, error: e.message }); }
  });
}

function fetchUrlText(url){
  return new Promise(async resolve => {
    if(isNative() && window.AndroidBridge.fetchUrlText){
      const id = "ft_" + uid();
      const t = setTimeout(() => { if(fetchTextCbs.has(id)){ fetchTextCbs.delete(id); resolve(""); } }, 16000);
      fetchTextCbs.set(id, txt => { clearTimeout(t); resolve(txt || ""); });
      window.AndroidBridge.fetchUrlText(id, url);
      return;
    }
    try{
      const r = await fetch(url);
      if(r.ok) return resolve(await r.text());
    }catch{}
    const info = await fetchUrlInfo(url);
    resolve(info.html || "");
  });
}

function resolveAbsUrl(href, base){
  if(!href) return "";
  try{ return new URL(href, base).href; }catch{ return href || ""; }
}

function getFaviconUrl(siteUrl){
  try{
    const host = new URL(siteUrl).hostname;
    return `https://www.google.com/s2/favicons?domain=${host}&sz=128`;
  }catch{
    return "https://www.google.com/s2/favicons?domain=novelbin.com&sz=128";
  }
}

function renderSiteLogoHtml(ext, sizePx = 40){
  const logo = ext.iconUrl || getFaviconUrl(ext.baseUrl || ext.site || "https://novelbin.com");
  const fb = getFaviconUrl(ext.baseUrl || ext.site || "https://novelbin.com");
  return `<img src="${esc(logo)}" loading="lazy" alt="" style="width:100%;height:100%;object-fit:contain;padding:4px" onerror="if(this.src!=='${esc(fb)}'){this.src='${esc(fb)}';}else{this.style.display='none';this.parentElement.textContent='📘';}">`;
}

function timeAgoTr(ts){
  const diff = Math.max(0, Math.floor((Date.now() - (ts || Date.now())) / 1000));
  if(diff < 60) return "az önce";
  if(diff < 3600) return `${Math.floor(diff / 60)} dk önce`;
  if(diff < 86400) return `${Math.floor(diff / 3600)} sa önce`;
  return `${Math.floor(diff / 86400)} gün önce`;
}

/* ===================== 1. SANSÜR KALKANI (VPN/DPI) & UYGULAMA KISAYOLLARI ===================== */
function updateVpnBtn(forcedState = null){
  const btn = $("#vpnToggleBtn"); if(!btn) return;
  const on = forcedState !== null ? !!forcedState : (isNative() && window.AndroidBridge.isVpnRunning && window.AndroidBridge.isVpnRunning());
  btn.textContent = on ? "🛡️ Sansür Kalkanı Açık" : "🛡️ Sansür Kalkanını Aç";
  btn.classList.toggle("primary", !!on);
  btn.classList.toggle("ok", !on);
}
window.CAI_updateVpnBtn = () => updateVpnBtn(null);
window.__onVpnStateChanged = running => updateVpnBtn(!!running);

$("#vpnToggleBtn")?.addEventListener("click", () => {
  if(!isNative() || !window.AndroidBridge.toggleAdVpn) return toast("Sansür Kalkanı sadece Android APK içinde çalışır!");
  window.AndroidBridge.toggleAdVpn();
  setTimeout(() => updateVpnBtn(null), 500);
});

window.__onAppShortcut = async sc => {
  if(sc === "overlay"){ if(isNative() && window.AndroidBridge.startFloatingOverlay) window.AndroidBridge.startFloatingOverlay(); }
  else if(sc === "chat"){ switchView("text"); $$("[data-aitab]").find(b => b.dataset.aitab === "chat")?.click(); }
  else if(sc === "browser"){ switchView("browser"); }
  else if(sc === "notifs"){ openNotifModal(); }
  else if(sc === "resume_book"){
    const books = (await dbAll()).filter(b => !b.deletedAt).sort((a, b) => (b.lastRead || 0) - (a.lastRead || 0));
    if(books.length){ switchView("library"); openBookReader(books[0].id); }
    else { switchView("library"); toast("Henüz okunmuş kitap yok"); }
  }
};

/* ===================== 2. BIONIC-UYUMLU DİYALOG RENKLENDİRME ===================== */
function colorizeDialoguesInBody(){
  const S = getS(), body = $("#rBody"); if(!body) return;
  if(!S.reader.dlgColor){
    body.querySelectorAll(".dlg-span").forEach(sp => sp.replaceWith(...sp.childNodes));
    body.normalize(); return;
  }
  body.querySelectorAll("p").forEach(p => {
    if(p.dataset.dlgDone === "1") return;
    const html = p.innerHTML;
    if(!/[“"«]/.test(html)) return;
    const replaced = html.replace(/([“"«])((?:[^”"»]|<[^>]+>){2,}?)([”"»])/g, '<span class="dlg-span">$1$2$3</span>');
    if(replaced !== html){ p.innerHTML = replaced; p.dataset.dlgDone = "1"; }
  });
}

const rBodyEl = $("#rBody");
if(rBodyEl){
  let dlgLock = false;
  new MutationObserver(() => {
    if(dlgLock || !getS().reader.dlgColor) return;
    dlgLock = true;
    try{ colorizeDialoguesInBody(); }finally{ setTimeout(() => { dlgLock = false; }, 30); }
  }).observe(rBodyEl, { childList: true });
}
$("#rDlgColorToggle")?.addEventListener("change", e => {
  const S = getS(); S.reader.dlgColor = e.target.checked; saveState();
  renderCurrentChapter(false);
  setTimeout(colorizeDialoguesInBody, 20);
});

/* ===================== 3. ÇİFT KAYNAKLI GERÇEK LITEROUTER MALİYET TARAYICISI ===================== */
/* API fiyat döndürmediğinde "Ücretsiz" yazma hatasını önleyen gerçek piyasa referans tablosu */
const REFERENCE_MODEL_PRICES = [
  { match: /gemini-2\.5-flash-lite/i, inP: 0.075, outP: 0.30 },
  { match: /gemini-2\.5-flash/i, inP: 0.15, outP: 0.60 },
  { match: /gemini-2\.5-pro/i, inP: 1.25, outP: 10.00 },
  { match: /gemini-2\.0-flash-lite/i, inP: 0.075, outP: 0.30 },
  { match: /gemini-2\.0-flash/i, inP: 0.10, outP: 0.40 },
  { match: /gemini-1\.5-flash/i, inP: 0.075, outP: 0.30 },
  { match: /gemini-1\.5-pro/i, inP: 1.25, outP: 5.00 },
  { match: /deepseek-chat|deepseek-v3/i, inP: 0.27, outP: 1.10 },
  { match: /deepseek-r1|deepseek-reasoner/i, inP: 0.55, outP: 2.19 },
  { match: /claude-3[-.]5-haiku/i, inP: 0.80, outP: 4.00 },
  { match: /claude-3[-.]5-sonnet|claude-3[-.]7-sonnet|claude-sonnet-4/i, inP: 3.00, outP: 15.00 },
  { match: /claude-3-opus|claude-opus-4/i, inP: 15.00, outP: 75.00 },
  { match: /gpt-4o-mini|gpt-4\.1-mini/i, inP: 0.15, outP: 0.60 },
  { match: /gpt-4\.1-nano/i, inP: 0.10, outP: 0.40 },
  { match: /gpt-4o|gpt-4\.1/i, inP: 2.50, outP: 10.00 },
  { match: /o3-mini|o1-mini|o4-mini/i, inP: 1.10, outP: 4.40 },
  { match: /qwen.*72b|qwen-max|qwen-plus/i, inP: 0.35, outP: 1.20 },
  { match: /qwen.*32b|qwen.*14b|qwen-turbo/i, inP: 0.10, outP: 0.30 },
  { match: /llama-3\.3-70b|llama-3\.1-70b/i, inP: 0.23, outP: 0.40 },
  { match: /llama-3\.1-8b|mistral-7b|gemma-2-9b/i, inP: 0.05, outP: 0.10 },
  { match: /grok-2|grok-3/i, inP: 2.00, outP: 10.00 },
  { match: /grok-3-mini/i, inP: 0.30, outP: 0.50 }
];

function extractModelPricing(x){
  const id = String(x.id || "");
  // 1. Açıkça ücretsiz olan modeller
  if(/:free\b|-free\b/i.test(id) || x.is_free === true || x.free === true){
    return { id, price: "Ücretsiz ($0.00)", mult: "Ücretsiz", numCost: 0 };
  }

  // 2. API yanıtındaki tüm olası fiyat alanlarını kontrol et
  const rawIn = x.pricing?.prompt ?? x.pricing?.input ?? x.input_price ?? x.cost?.input ?? x.price_in ?? null;
  const rawOut = x.pricing?.completion ?? x.pricing?.output ?? x.output_price ?? x.cost?.output ?? x.price_out ?? null;

  if(rawIn !== null && rawIn !== undefined && rawIn !== ""){
    let pIn = Number(rawIn);
    let pOut = Number(rawOut ?? rawIn);
    // Token başına küçük sayı geldiyse (ör. 0.00000015) 1M ile çarp
    if(pIn > 0 && pIn < 0.01) pIn *= 1e6;
    if(pOut > 0 && pOut < 0.01) pOut *= 1e6;
    if(pIn === 0 && pOut === 0){
      return { id, price: "Ücretsiz ($0.00)", mult: "Ücretsiz", numCost: 0 };
    }
    return {
      id,
      price: `$${pIn.toFixed(2)} / $${pOut.toFixed(2)} (1M)`,
      mult: `$${pIn.toFixed(2)}/1M`,
      numCost: pIn
    };
  }

  // 3. Çarpan (Multiplier / Rate) alanı varsa
  const multVal = x.multiplier ?? x.rate ?? x.credit_multiplier ?? x.pricing?.multiplier ?? null;
  if(multVal !== null && multVal !== undefined){
    const m = Number(multVal);
    if(m === 0) return { id, price: "Ücretsiz (0x)", mult: "Ücretsiz", numCost: 0 };
    return { id, price: `${m}x Кredi Çarpanı`, mult: `${m}x`, numCost: m };
  }

  // 4. API fiyat göndermediyse gerçek piyasa referans tablosundan eşleştir
  for(const ref of REFERENCE_MODEL_PRICES){
    if(ref.match.test(id)){
      return {
        id,
        price: `~$${ref.inP.toFixed(2)} / $${ref.outP.toFixed(2)} (1M)`,
        mult: `~$${ref.inP.toFixed(2)}/1M`,
        numCost: ref.inP
      };
    }
  }

  // 5. Hiçbiri yoksa sahte "Ücretsiz" YAZMA, "Değişken / Standart" yaz
  return { id, price: "Değişken / Standart Tarife", mult: "Standart", numCost: 50 };
}

function updateLrBadge(){
  const S = getS(), badge = $("#lrCostBadge"); if(!badge) return;
  const active = (S.model || "").toLowerCase();
  const match = (S.lrCosts || []).find(x =>
    x.id.toLowerCase() === active ||
    active.includes(x.id.toLowerCase()) ||
    x.id.toLowerCase().includes(active.split("/").pop() || "___")
  );
  if(match){
    badge.textContent = `💰 ${match.mult || match.price || "Standart"}`;
    badge.title = `${match.id}: ${match.price || ""}`;
  } else {
    badge.textContent = S.lrCosts?.length ? `💰 ${S.lrCosts.length} model` : "💰 Tara";
  }
}
window.CAI_updateLrBadge = updateLrBadge;

function renderLrCosts(){
  const S = getS(), listEl = $("#lrCostList"), st = $("#lrStatus"); if(!listEl) return;
  const q = ($("#lrSearch")?.value || "").toLowerCase().trim();
  const sort = $("#lrSort")?.value || "cheap";
  let arr = [...(S.lrCosts || [])];
  if(q) arr = arr.filter(x => `${x.id} ${x.mult || ""} ${x.price || ""}`.toLowerCase().includes(q));
  if(sort === "cheap") arr.sort((a, b) => (a.numCost ?? 999) - (b.numCost ?? 999));
  else if(sort === "exp") arr.sort((a, b) => (b.numCost ?? -1) - (a.numCost ?? -1));
  else arr.sort((a, b) => a.id.localeCompare(b.id));

  if(S.lrLastScan && st && !st.textContent.includes("Taranıyor")){
    st.textContent = `Son tarama: ${new Date(S.lrLastScan).toLocaleTimeString("tr")} (${S.lrCosts.length} model)`;
  }
  if(!arr.length){
    listEl.innerHTML = `<div class="card"><div class="meta">Henüz LiteRouter maliyet verisi yok. Yukarıdaki <b>🔄 Canlı Tara</b> butonuna bas.</div></div>`;
    return;
  }
  listEl.innerHTML = arr.map(m => {
    const isAct = (S.model || "").toLowerCase() === m.id.toLowerCase();
    return `<div class="ext-item" style="${isAct ? "border-color:var(--primary)" : ""}">
      <div style="flex:1;min-width:0">
        <div style="font-weight:750;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(m.id)}</div>
        <div class="meta" style="color:${m.numCost === 0 ? "var(--ok)" : "#fde68a"};font-weight:650">${esc(m.price || m.mult || "Standart")}</div>
      </div>
      <button class="btn small ${isAct ? "ok" : "primary"}" data-picklr="${esc(m.id)}">${isAct ? "Aktif" : "Seç"}</button>
      <button class="btn small" data-pickfast="${esc(m.id)}" title="Hızlı / Yedek Model Yap">⚡</button>
    </div>`;
  }).join("");

  listEl.querySelectorAll("[data-picklr]").forEach(b => b.onclick = () => {
    const S = getS(); S.model = b.dataset.picklr; saveState(true);
    renderSettingsUI(); updateLrBadge(); renderLrCosts();
    toast("Ana model seçildi: " + S.model.split("/").pop());
  });
  listEl.querySelectorAll("[data-pickfast]").forEach(b => b.onclick = () => {
    const S = getS(); S.fastModel = b.dataset.pickfast; saveState(true);
    renderSettingsUI(); toast("Hızlı/Yedek model seçildi: " + S.fastModel.split("/").pop());
  });
}
window.CAI_renderLrCosts = renderLrCosts;

async function scanLiteRouterModels(){
  const S = getS(), st = $("#lrStatus");
  if(st) st.textContent = "🔄 LiteRouter modelleri ve anlık fiyatları taranıyor...";
  toast("Modeller ve maliyetler taranıyor...");
  try{
    const base = (S.baseUrl || "https://api.literouter.com/v1").replace(/\/+$/, "");
    const r = await fetch(`${base}/models`, {
      headers: S.apiKey ? { Authorization: `Bearer ${S.apiKey}` } : {}
    });
    const j = await r.json();
    const rawArr = Array.isArray(j.data) ? j.data : (Array.isArray(j.models) ? j.models : []);
    const list = rawArr.map(extractModelPricing);
    S.lrCosts = list;
    S.lrLastScan = Date.now();
    if(list.length){
      S.models = list.map(x => x.id).sort();
      if(!S.model) S.model = S.models.find(m => /gemini-2\.5-flash|deepseek-chat|gpt-4o-mini/i.test(m)) || S.models[0];
    }
    saveState(true);
    updateLrBadge();
    updateModelBoxesUI();
    renderLrCosts();
    toast(`✅ ${list.length} model ve fiyat bilgisi güncellendi!`);
  }catch(e){
    if(st) st.textContent = "❌ Tarama hatası: " + e.message;
    toast("Model tarama hatası: " + e.message);
  }
}
window.CAI_scanLiteRouterModels = scanLiteRouterModels;

$("#lrCostBadge")?.addEventListener("click", () => { haptic("light"); switchView("costs"); renderLrCosts(); });
$("#lrSearch")?.addEventListener("input", renderLrCosts);
$("#lrSort")?.addEventListener("change", renderLrCosts);
$("#lrScanBtn")?.addEventListener("click", scanLiteRouterModels);

/* ===================== 4. TAM LNREADER / KELIVO TARZI REPO & KAYNAK GEZGİNİ SİSTEMİ ===================== */
const BUILTIN_EXTENSIONS = [
  {
    id: "novelbin", name: "NovelBin", lang: "EN", baseUrl: "https://novelbin.com",
    iconUrl: "https://www.google.com/s2/favicons?domain=novelbin.com&sz=128",
    popularUrl: "https://novelbin.com/sort/top-hot-novel",
    latestUrl: "https://novelbin.com/sort/latest",
    searchUrl: "https://novelbin.com/search?keyword={q}",
    searchItem: ".list-novel .row, .archive .row",
    searchTitle: ".novel-title a, h3 a",
    searchCover: "img",
    detailTitle: "h3.title, h1",
    detailAuthor: ".info a[href*='author'], .author",
    detailSummary: ".desc-text, .summary",
    detailCover: ".book img, .books img",
    chapterLink: "#list-chapter a, .list-chapter a, ul.list-chapter li a",
    contentSel: "#chr-content, .chr-c, .chapter-content",
    builtIn: true
  },
  {
    id: "royalroad", name: "RoyalRoad", lang: "EN", baseUrl: "https://www.royalroad.com",
    iconUrl: "https://www.google.com/s2/favicons?domain=royalroad.com&sz=128",
    popularUrl: "https://www.royalroad.com/fictions/best-rated",
    latestUrl: "https://www.royalroad.com/fictions/latest-updates",
    searchUrl: "https://www.royalroad.com/fictions/search?title={q}",
    searchItem: ".fiction-list-item",
    searchTitle: "h2.fiction-title a",
    searchCover: "img",
    detailTitle: "h1",
    detailAuthor: "h4 a",
    detailSummary: ".description",
    detailCover: ".cover-art-container img",
    chapterLink: "table#chapters tbody tr td:first-child a",
    contentSel: ".chapter-inner, .chapter-content",
    builtIn: true
  },
  {
    id: "novelfull", name: "NovelFull", lang: "EN", baseUrl: "https://novelfull.com",
    iconUrl: "https://www.google.com/s2/favicons?domain=novelfull.com&sz=128",
    popularUrl: "https://novelfull.com/most-popular",
    latestUrl: "https://novelfull.com/latest-release-novel",
    searchUrl: "https://novelfull.com/search?keyword={q}",
    searchItem: ".list-truyen .row",
    searchTitle: ".truyen-title a, h3 a",
    searchCover: "img",
    detailTitle: "h3.title, h1",
    detailAuthor: ".info a[href*='author']",
    detailSummary: ".desc-text",
    detailCover: ".book img",
    chapterLink: ".list-chapter li a",
    contentSel: "#chapter-content, .chapter-c",
    builtIn: true
  },
  {
    id: "freewebnovel", name: "FreeWebNovel", lang: "EN", baseUrl: "https://freewebnovel.com",
    iconUrl: "https://www.google.com/s2/favicons?domain=freewebnovel.com&sz=128",
    popularUrl: "https://freewebnovel.com/most-popular/",
    latestUrl: "https://freewebnovel.com/latest-release-novel/",
    searchUrl: "https://freewebnovel.com/search/?searchkey={q}",
    searchItem: ".li-row, .ul-list1 li",
    searchTitle: ".tit a, h3 a",
    searchCover: "img",
    detailTitle: "h1.tit",
    detailAuthor: ".glyphicon-user ~ a, .right a",
    detailSummary: ".inner",
    detailCover: ".pic img",
    chapterLink: "#idData li a, .ul-list5 li a",
    contentSel: "#article, .txt",
    builtIn: true
  },
  {
    id: "readnovelfull", name: "ReadNovelFull", lang: "EN", baseUrl: "https://readnovelfull.com",
    iconUrl: "https://www.google.com/s2/favicons?domain=readnovelfull.com&sz=128",
    popularUrl: "https://readnovelfull.com/most-popular-novels",
    latestUrl: "https://readnovelfull.com/latest-release-novel",
    searchUrl: "https://readnovelfull.com/novel-list/search?keyword={q}",
    searchItem: ".list-novel .row",
    searchTitle: ".novel-title a, h3 a",
    searchCover: "img",
    detailTitle: "h3.title, h1",
    detailAuthor: ".info-meta a",
    detailSummary: ".desc-text",
    detailCover: ".book img",
    chapterLink: "#list-chapter a, .list-chapter a",
    contentSel: "#chr-content, .chr-c",
    builtIn: true
  },
  {
    id: "scribblehub", name: "ScribbleHub", lang: "EN", baseUrl: "https://www.scribblehub.com",
    iconUrl: "https://www.google.com/s2/favicons?domain=scribblehub.com&sz=128",
    popularUrl: "https://www.scribblehub.com/series-ranking/",
    latestUrl: "https://www.scribblehub.com/latest-series/",
    searchUrl: "https://www.scribblehub.com/?s={q}&post_type=fictionposts",
    searchItem: ".search_main_box",
    searchTitle: ".search_title a",
    searchCover: "img",
    detailTitle: ".fic_title",
    detailAuthor: ".auth_name_fic",
    detailSummary: ".wi_fic_desc",
    detailCover: ".fic_image img",
    chapterLink: ".toc_ol a.toc_a",
    contentSel: "#chp_raw, .chp_raw",
    builtIn: true
  },
  {
    id: "epiknovel_tr", name: "EpikNovel (TR)", lang: "TR", baseUrl: "https://www.epiknovel.com",
    iconUrl: "https://www.google.com/s2/favicons?domain=epiknovel.com&sz=128",
    popularUrl: "https://www.epiknovel.com/seri-listesi?sort=views",
    latestUrl: "https://www.epiknovel.com/seri-listesi",
    searchUrl: "https://www.epiknovel.com/seri-listesi?q={q}",
    searchItem: ".col-lg-12, .media, .novel-item, article",
    searchTitle: "h4 a, h3 a, a[href*='seri']",
    searchCover: "img",
    detailTitle: "h1, h2",
    detailAuthor: ".author, p strong",
    detailSummary: "#Description, .description, .summary",
    detailCover: "img.img-responsive, .cover img",
    chapterLink: "table a, .chapter-list a, ul li a[href*='bolum']",
    contentSel: "#icerik, .chapter-content, article",
    builtIn: true
  },
  {
    id: "trnovel_tr", name: "Türkçe Light Novel", lang: "TR", baseUrl: "https://trnovel.com",
    iconUrl: "https://www.google.com/s2/favicons?domain=trnovel.com&sz=128",
    popularUrl: "https://trnovel.com/novel/?m_orderby=views",
    latestUrl: "https://trnovel.com/novel/?m_orderby=latest",
    searchUrl: "https://trnovel.com/?s={q}&post_type=wp-manga",
    searchItem: ".page-item-detail, .c-tabs-item__content",
    searchTitle: ".post-title a, h3 a, h4 a",
    searchCover: "img",
    detailTitle: ".post-title h1, h1",
    detailAuthor: ".author-content a",
    detailSummary: ".summary__content",
    detailCover: ".summary_image img",
    chapterLink: ".wp-manga-chapter a",
    contentSel: ".reading-content, .text-left, .entry-content",
    builtIn: true
  }
];

/* Türkçe & Global Hazır Paketler (Tek Tıkla Mağazaya Eklenir) */
const PRESET_PACKS = {
  tr_pack: {
    name: "🇹🇷 Türkçe Novel & Manga Paketi",
    url: "preset://tr_pack",
    items: [
      { id: "epiknovel_tr", name: "EpikNovel", lang: "TR", site: "https://www.epiknovel.com" },
      { id: "trnovel_tr", name: "TRNovel", lang: "TR", site: "https://trnovel.com" },
      { id: "novelturk_tr", name: "NovelTürk", lang: "TR", site: "https://novelturk.com" },
      { id: "lightnoveltr", name: "LightNovelTR", lang: "TR", site: "https://lightnoveltr.com" },
      { id: "webnoveltr", name: "WebNovelTR", lang: "TR", site: "https://webnoveltr.com" },
      { id: "korenovel_tr", name: "KoreNovel TR", lang: "TR", site: "https://korenovel.com" },
      { id: "mangadenizi_tr", name: "MangaDenizi", lang: "TR", site: "https://mangadenizi.net" },
      { id: "ruyamanga_tr", name: "RüyaManga", lang: "TR", site: "https://www.ruyamanga.com" },
      { id: "asuratr", name: "AsuraScans TR", lang: "TR", site: "https://asurascanstr.com" },
      { id: "sadscans_tr", name: "SadScans TR", lang: "TR", site: "https://sadscans.com" },
      { id: "tortuga_tr", name: "Tortuga Çeviri", lang: "TR", site: "https://tortuga-ceviri.com" },
      { id: "mangatr", name: "Manga-TR", lang: "TR", site: "https://manga-tr.com" }
    ]
  },
  global_pack: {
    name: "🌍 Global WebNovel & Manga Paketi",
    url: "preset://global_pack",
    items: [
      { id: "novelbin", name: "NovelBin", lang: "EN", site: "https://novelbin.com" },
      { id: "royalroad", name: "RoyalRoad", lang: "EN", site: "https://www.royalroad.com" },
      { id: "novelfull", name: "NovelFull", lang: "EN", site: "https://novelfull.com" },
      { id: "freewebnovel", name: "FreeWebNovel", lang: "EN", site: "https://freewebnovel.com" },
      { id: "readnovelfull", name: "ReadNovelFull", lang: "EN", site: "https://readnovelfull.com" },
      { id: "scribblehub", name: "ScribbleHub", lang: "EN", site: "https://www.scribblehub.com" },
      { id: "wuxiaworld", name: "WuxiaWorld", lang: "EN", site: "https://www.wuxiaworld.com" },
      { id: "lightnovelworld", name: "LightNovelWorld", lang: "EN", site: "https://www.lightnovelworld.co" },
      { id: "boxnovel", name: "BoxNovel", lang: "EN", site: "https://boxnovel.com" },
      { id: "novelhi", name: "NovelHi", lang: "EN", site: "https://novelhi.com" },
      { id: "allnovel", name: "AllNovel", lang: "EN", site: "https://allnovel.org" },
      { id: "ranobes", name: "Ranobes", lang: "EN", site: "https://ranobes.top" },
      { id: "mtlnovel", name: "MTLNovel", lang: "EN", site: "https://www.mtlnovel.com" },
      { id: "novelupdates", name: "NovelUpdates", lang: "EN", site: "https://www.novelupdates.com" },
      { id: "webnovel_com", name: "WebNovel", lang: "EN", site: "https://www.webnovel.com" },
      { id: "mangadex", name: "MangaDex", lang: "MULTI", site: "https://mangadex.org" },
      { id: "asuracomic", name: "AsuraScans (EN)", lang: "EN", site: "https://asuracomic.net" },
      { id: "manganato", name: "Manganato", lang: "EN", site: "https://manganato.com" }
    ]
  }
};

function normalizeLangCode(raw){
  const s = String(raw || "EN").toLowerCase().trim();
  if(s.includes("turk") || s.includes("türk") || s === "tr") return "TR";
  if(s.includes("eng") || s === "en") return "EN";
  if(s.includes("jap") || s === "ja" || s === "jp") return "JA";
  if(s.includes("kor") || s === "ko" || s === "kr") return "KO";
  if(s.includes("chin") || s === "zh" || s === "cn") return "ZH";
  if(s.includes("span") || s.includes("esp") || s === "es") return "ES";
  if(s.includes("rus") || s === "ru") return "RU";
  if(s.includes("ind") || s === "id") return "ID";
  if(s.includes("port") || s === "pt") return "PT";
  if(s.includes("arab") || s === "ar") return "AR";
  if(s.includes("fren") || s === "fr") return "FR";
  if(s.includes("germ") || s === "de") return "DE";
  if(s.includes("multi") || s.includes("all")) return "MULTI";
  return s.toUpperCase().slice(0, 5) || "EN";
}

function normalizeExtensionItem(item, repoUrl = ""){
  const base = (item.baseUrl || item.site || item.url || item.sourceSite || "").replace(/\/+$/, "");
  const builtInMatch = BUILTIN_EXTENSIONS.find(b => b.id === item.id || (base && b.baseUrl === base));
  let iconUrl = item.iconUrl || item.icon || item.logo || builtInMatch?.iconUrl || "";
  if(iconUrl && !iconUrl.startsWith("http") && !iconUrl.startsWith("data:")){
    if(repoUrl && repoUrl.startsWith("http")){
      try{
        const repoBase = repoUrl.slice(0, repoUrl.lastIndexOf("/") + 1);
        iconUrl = new URL(iconUrl, repoBase).href;
      }catch{ iconUrl = getFaviconUrl(base); }
    } else {
      iconUrl = getFaviconUrl(base);
    }
  }
  if(!iconUrl || iconUrl.length <= 4) iconUrl = getFaviconUrl(base);

  return {
    id: String(item.id || item.name || "ext_" + uid()).replace(/\s+/g, "_").toLowerCase(),
    name: item.name || item.title || item.id || "Kaynak",
    lang: normalizeLangCode(item.lang || item.language || builtInMatch?.lang || "EN"),
    baseUrl: base || builtInMatch?.baseUrl || "https://novelbin.com",
    iconUrl,
    version: item.version || "1.0",
    popularUrl: item.popularUrl || builtInMatch?.popularUrl || (base + "/novel/?m_orderby=views"),
    latestUrl: item.latestUrl || builtInMatch?.latestUrl || (base + "/novel/?m_orderby=latest"),
    searchUrl: item.searchUrl || builtInMatch?.searchUrl || (base + "/?s={q}&post_type=wp-manga"),
    searchItem: item.searchItem || builtInMatch?.searchItem || ".page-item-detail, .c-tabs-item__content, .list-novel .row, .list-truyen .row, .fiction-list-item, .bs, article",
    searchTitle: item.searchTitle || builtInMatch?.searchTitle || ".post-title a, .novel-title a, .truyen-title a, h2 a, h3 a, h4 a",
    searchCover: item.searchCover || builtInMatch?.searchCover || "img",
    detailTitle: item.detailTitle || builtInMatch?.detailTitle || "h1, .post-title h1, h3.title",
    detailAuthor: item.detailAuthor || builtInMatch?.detailAuthor || ".author-content a, .info a[href*='author'], .author",
    detailSummary: item.detailSummary || builtInMatch?.detailSummary || ".summary__content, .desc-text, .description, .entry-content p",
    detailCover: item.detailCover || builtInMatch?.detailCover || ".summary_image img, .book img, .cover img, meta[property='og:image']",
    chapterLink: item.chapterLink || builtInMatch?.chapterLink || ".wp-manga-chapter a, #list-chapter a, .list-chapter a, .eplister ul li a, table#chapters a, a[href*='chapter'], a[href*='bolum']",
    contentSel: item.contentSel || builtInMatch?.contentSel || ".reading-content, #chr-content, #chapter-content, .chapter-inner, .chapter-content, .entry-content, article",
    repoUrl: repoUrl || item.repoUrl || ""
  };
}

function getInstalledExtensions(){
  const S = getS();
  const map = new Map();
  BUILTIN_EXTENSIONS.forEach(e => map.set(e.id, normalizeExtensionItem(e)));
  (S.installedExts || []).forEach(e => map.set(e.id, normalizeExtensionItem(e)));
  return [...map.values()];
}

function getStoreCatalog(){
  const S = getS();
  const map = new Map();
  BUILTIN_EXTENSIONS.forEach(e => map.set(e.id, normalizeExtensionItem(e)));
  PRESET_PACKS.tr_pack.items.forEach(e => map.set(e.id, normalizeExtensionItem(e, "preset://tr_pack")));
  PRESET_PACKS.global_pack.items.forEach(e => map.set(e.id, normalizeExtensionItem(e, "preset://global_pack")));
  (S.repoCatalog || []).forEach(e => map.set(e.id, normalizeExtensionItem(e, e.repoUrl)));
  (S.installedExts || []).forEach(e => map.set(e.id, normalizeExtensionItem(e, e.repoUrl)));
  return [...map.values()];
}

function renderExtensionUI(){
  const S = getS();
  const installed = getInstalledExtensions();
  const installedIds = new Set(installed.map(e => e.id));
  const catalog = getStoreCatalog();

  // 1. Toplu Arama Select Kutusu
  const sel = $("#extSearchSource");
  if(sel){
    const prev = sel.value;
    sel.innerHTML = `<option value="__ALL__">🌐 Tüm Kurulu Sitelerde Ara (${installed.length})</option>` +
      installed.map(e => `<option value="${esc(e.id)}">[${esc(e.lang)}] ${esc(e.name)}</option>`).join("");
    if(prev && (prev === "__ALL__" || installedIds.has(prev))) sel.value = prev;
  }

  // 2. Kurulu Siteler Sekmesi (#installedSourcesList)
  const instListEl = $("#installedSourcesList");
  if(instListEl){
    const q = ($("#installedSourceFilter")?.value || "").toLowerCase().trim();
    const lf = $("#installedLangFilter")?.value || "all";
    const filtered = installed.filter(e => {
      if(lf !== "all" && e.lang !== lf) return false;
      if(q && !`${e.name} ${e.baseUrl} ${e.lang}`.toLowerCase().includes(q)) return false;
      return true;
    });

    instListEl.innerHTML = filtered.length ? filtered.map(e => `
      <div class="ext-item clickable" data-opensrc="${esc(e.id)}">
        <div class="ext-ico">${renderSiteLogoHtml(e)}</div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:750;font-size:13.5px;display:flex;align-items:center;gap:6px">
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(e.name)}</span>
            <span class="lang-pill">${esc(e.lang)}</span>
          </div>
          <div class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(e.baseUrl)}</div>
        </div>
        <button class="btn small ok" data-websrc="${esc(e.baseUrl)}" title="Tarayıcıda Aç">🌐</button>
        <button class="btn primary small">Keşfet ›</button>
      </div>`).join("") : `<div class="card"><div class="meta">Eşleşen kurulu kaynak yok. <b>🧩 Repo & Mağaza</b> sekmesinden yeni kaynaklar kurabilirsin.</div></div>`;

    instListEl.querySelectorAll("[data-websrc]").forEach(btn => btn.onclick = ev => {
      ev.stopPropagation();
      openRealBrowser(btn.dataset.websrc);
    });
    instListEl.querySelectorAll("[data-opensrc]").forEach(row => row.onclick = () => {
      const ext = installed.find(x => x.id === row.dataset.opensrc);
      if(ext) openSourceExplorer(ext);
    });
  }

  // 3. Ekli Repolar Listesi (#repoList)
  const repoList = $("#repoList");
  if(repoList){
    const repos = S.repos || [];
    repoList.innerHTML = repos.length ? repos.map(r => `
      <div class="ext-item">
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:12.5px">${esc(r.name || "LNReader / Kelivo Repo")}</div>
          <div class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.url)} • <b>${r.count || 0} site</b></div>
        </div>
        <button class="btn danger small" data-delrepo="${esc(r.url)}">✕</button>
      </div>`).join("") : `<div class="meta">Yukarıdaki hazır paketlere tıklayabilir veya herhangi bir LNReader / Kelivo JSON repo linki yapıştırabilirsin.</div>`;

    repoList.querySelectorAll("[data-delrepo]").forEach(b => b.onclick = () => {
      const targetUrl = b.dataset.delrepo;
      S.repos = (S.repos || []).filter(x => x.url !== targetUrl);
      S.repoCatalog = (S.repoCatalog || []).filter(x => x.repoUrl !== targetUrl);
      saveState(); renderExtensionUI(); toast("Repo kaldırıldı");
    });
  }

  // 4. Eklenti Mağazası Dil Seçenekleri & Sınırsız Liste (#extStoreList)
  const storeLangSel = $("#storeLangSelect");
  if(storeLangSel){
    const curL = storeLangSel.value || "all";
    const langs = [...new Set(catalog.map(x => x.lang))].sort();
    storeLangSel.innerHTML = `<option value="all">Tüm Diller (${catalog.length})</option>` +
      langs.map(l => `<option value="${esc(l)}">${esc(l)} (${catalog.filter(x => x.lang === l).length})</option>`).join("");
    if(langs.includes(curL)) storeLangSel.value = curL;
  }

  const storeListEl = $("#extStoreList");
  if(storeListEl){
    const sq = ($("#storeSearchInput")?.value || "").toLowerCase().trim();
    const sl = $("#storeLangSelect")?.value || "all";
    const filteredStore = catalog.filter(e => {
      if(sl !== "all" && e.lang !== sl) return false;
      if(sq && !`${e.name} ${e.baseUrl} ${e.id} ${e.lang}`.toLowerCase().includes(sq)) return false;
      return true;
    });

    if($("#storeTotalCount")) $("#storeTotalCount").textContent = String(filteredStore.length);

    storeListEl.innerHTML = filteredStore.slice(0, 400).map(e => {
      const isInst = installedIds.has(e.id);
      const isBuiltIn = BUILTIN_EXTENSIONS.some(b => b.id === e.id);
      return `<div class="ext-item">
        <div class="ext-ico">${renderSiteLogoHtml(e)}</div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:750;font-size:13px;display:flex;align-items:center;gap:6px">
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(e.name)}</span>
            <span class="lang-pill">${esc(e.lang)}</span>
          </div>
          <div class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(e.baseUrl)}</div>
        </div>
        <button class="btn small" data-storeweb="${esc(e.baseUrl)}" title="Siteyi Tarayıcıda Aç">🌐 Aç</button>
        ${isBuiltIn
          ? `<button class="btn ok small" data-storeexp="${esc(e.id)}">Keşfet</button>`
          : (isInst
              ? `<button class="btn danger small" data-uninstext="${esc(e.id)}">Kaldır</button>`
              : `<button class="btn primary small" data-instext="${esc(e.id)}">＋ Kur</button>`)
        }
      </div>`;
    }).join("");

    storeListEl.querySelectorAll("[data-storeweb]").forEach(b => b.onclick = () => openRealBrowser(b.dataset.storeweb));
    storeListEl.querySelectorAll("[data-storeexp]").forEach(b => b.onclick = () => {
      const ext = installed.find(x => x.id === b.dataset.storeexp);
      if(ext){
        $$("[data-disc]").find(x => x.dataset.disc === "sources")?.click();
        openSourceExplorer(ext);
      }
    });
    storeListEl.querySelectorAll("[data-instext]").forEach(b => b.onclick = () => {
      const item = catalog.find(x => x.id === b.dataset.instext);
      if(!item) return;
      S.installedExts = [item, ...(S.installedExts || []).filter(x => x.id !== item.id)];
      saveState(); renderExtensionUI(); toast(`✅ Kuruldu: ${item.name}`);
    });
    storeListEl.querySelectorAll("[data-uninstext]").forEach(b => b.onclick = () => {
      S.installedExts = (S.installedExts || []).filter(x => x.id !== b.dataset.uninstext);
      saveState(); renderExtensionUI(); toast("Kaynak kaldırıldı");
    });
  }
}

$("#installedSourceFilter")?.addEventListener("input", renderExtensionUI);
$("#installedLangFilter")?.addEventListener("change", renderExtensionUI);
$("#storeSearchInput")?.addEventListener("input", renderExtensionUI);
$("#storeLangSelect")?.addEventListener("change", renderExtensionUI);
$("#goToRepoStoreBtn")?.addEventListener("click", () => {
  $$("[data-disc]").find(b => b.dataset.disc === "repos")?.click();
});

$("#installAllFilteredBtn")?.addEventListener("click", () => {
  const S = getS();
  const sq = ($("#storeSearchInput")?.value || "").toLowerCase().trim();
  const sl = $("#storeLangSelect")?.value || "all";
  const catalog = getStoreCatalog().filter(e => {
    if(sl !== "all" && e.lang !== sl) return false;
    if(sq && !`${e.name} ${e.baseUrl} ${e.id} ${e.lang}`.toLowerCase().includes(sq)) return false;
    return true;
  });
  const map = new Map((S.installedExts || []).map(x => [x.id, x]));
  catalog.forEach(item => map.set(item.id, item));
  S.installedExts = [...map.values()];
  saveState(); renderExtensionUI();
  toast(`✅ ${catalog.length} kaynak kurulu sitelere eklendi!`);
});

/* Sınırsız LNReader / Kelivo JSON Repo İçe Aktarıcı */
async function importRepoFromUrl(url){
  const cleanUrl = (url || "").trim();
  const S = getS();

  if(cleanUrl.startsWith("preset://")){
    const key = cleanUrl.replace("preset://", "");
    const pack = PRESET_PACKS[key];
    if(!pack) return;
    const normalized = pack.items.map(it => normalizeExtensionItem(it, cleanUrl));
    const catMap = new Map((S.repoCatalog || []).map(x => [x.id, x]));
    const instMap = new Map((S.installedExts || []).map(x => [x.id, x]));
    normalized.forEach(ext => { catMap.set(ext.id, ext); instMap.set(ext.id, ext); });
    S.repoCatalog = [...catMap.values()];
    S.installedExts = [...instMap.values()];
    S.repos = [{ url: cleanUrl, name: pack.name, count: normalized.length, ts: Date.now() }, ...(S.repos || []).filter(r => r.url !== cleanUrl)];
    saveState(); renderExtensionUI();
    toast(`✅ ${pack.name} (${normalized.length} site) eklendi ve kuruldu!`);
    return;
  }

  if(!cleanUrl.startsWith("http")) return toast("Geçerli bir https:// JSON repo URL'si gir");
  toast("Repo kataloğu indiriliyor...");
  try{
    const txt = await fetchUrlText(cleanUrl);
    if(!txt || !txt.trim()) throw new Error("Repo yanıtı boş geldi");
    const data = JSON.parse(txt);
    const arr = Array.isArray(data) ? data : (data.plugins || data.extensions || data.sources || data.list || []);
    if(!arr.length) throw new Error("Repo içinde geçerli kaynak listesi bulunamadı");

    // 60 sınırı YOK! Repodaki TÜM siteleri (300+ dahil) logolarıyla birlikte kataloğa ekler
    const catMap = new Map((S.repoCatalog || []).filter(x => x.repoUrl !== cleanUrl).map(x => [x.id, x]));
    let added = 0;
    for(const item of arr){
      if(!item || (!item.name && !item.id && !item.site)) continue;
      const extObj = normalizeExtensionItem(item, cleanUrl);
      catMap.set(extObj.id, extObj);
      added++;
    }
    S.repoCatalog = [...catMap.values()];
    let hostName = "LNReader Repo";
    try{ hostName = data.name || new URL(cleanUrl).hostname; }catch{}
    S.repos = [{ url: cleanUrl, name: hostName, count: added, ts: Date.now() }, ...(S.repos || []).filter(r => r.url !== cleanUrl)];
    saveState(); renderExtensionUI();
    toast(`✅ ${added} site logolarıyla birlikte mağazaya yüklendi!`);
  }catch(e){
    toast("Repo hatası: " + e.message);
  }
}

$("#addRepoBtn")?.addEventListener("click", () => {
  importRepoFromUrl($("#repoUrlInput").value);
  $("#repoUrlInput").value = "";
});

$$("[data-presetrepo]").forEach(btn => btn.addEventListener("click", () => {
  const type = btn.dataset.presetrepo;
  if(type === "lnreader"){
    importRepoFromUrl("https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json");
  } else if(type === "tr_pack"){
    importRepoFromUrl("preset://tr_pack");
  } else if(type === "global_pack"){
    importRepoFromUrl("preset://global_pack");
  }
}));

$("#extRefreshAllBtn")?.addEventListener("click", async () => {
  const repos = [...(getS().repos || [])];
  if(!repos.length) return toast("Yenilenecek repo yok");
  for(const r of repos) await importRepoFromUrl(r.url);
});

/* ===================== EVRENSEL ÇOKLU MOTOR SCRAPER & KAYNAK GEZGİNİ ===================== */
let activeExplorerExt = null;
let activeExplorerFeed = "popular";

function parseNovelsFromHtml(html, baseUrl, ext){
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const seen = new Set();
  const results = [];

  const pushNovel = (title, href, cover) => {
    const cleanT = (title || "").replace(/\s+/g, " ").trim();
    const absUrl = resolveAbsUrl(href, baseUrl);
    if(!cleanT || cleanT.length < 2 || !absUrl.startsWith("http") || seen.has(absUrl)) return;
    if(/login|register|genre|tag|author|contact|privacy|dmca|discord/i.test(absUrl) && !/novel|book|series|fiction|manga|seri/i.test(absUrl)) return;
    seen.add(absUrl);
    results.push({ title: cleanT, url: absUrl, cover: cover ? resolveAbsUrl(cover, baseUrl) : "", ext });
  };

  // 1. Eklentiye özel seçicilerle dene
  if(ext.searchItem){
    doc.querySelectorAll(ext.searchItem).forEach(el => {
      const a = (ext.searchTitle ? el.querySelector(ext.searchTitle) : null) || el.querySelector("h2 a, h3 a, h4 a, .novel-title a, .post-title a, a[title], a[href]");
      if(!a) return;
      const title = a.getAttribute("title") || a.textContent || "";
      const img = el.querySelector("img");
      const cov = img ? (img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("src") || "") : "";
      pushNovel(title, a.getAttribute("href"), cov);
    });
  }

  // 2. Özel seçici sonuç vermediyse Evrensel Akıllı Sezgisel Tarayıcı (Universal Heuristic) devreye girsin!
  if(results.length < 3){
    doc.querySelectorAll(".page-item-detail, .c-tabs-item__content, .list-novel .row, .list-truyen .row, .fiction-list-item, .bs, .book-item, .novel-item, .li-row, .search_main_box, article, .media").forEach(el => {
      const a = el.querySelector("h2 a, h3 a, h4 a, .post-title a, .novel-title a, a[title], a[href]");
      if(!a) return;
      const img = el.querySelector("img");
      const cov = img ? (img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("src") || "") : "";
      pushNovel(a.getAttribute("title") || a.textContent, a.getAttribute("href"), cov);
    });
  }

  // 3. Yine az sonuç varsa kapak resmi içeren veya /novel/, /book/, /series/, /seri/, /manga/ linklerini yakala
  if(results.length < 3){
    doc.querySelectorAll("a[href]").forEach(a => {
      const href = a.getAttribute("href") || "";
      if(!/\/(novel|book|series|fiction|seri|manga|kitap)\/[^/]+/i.test(href)) return;
      const card = a.closest("div,li,article") || a;
      const img = card.querySelector("img");
      const cov = img ? (img.getAttribute("data-src") || img.getAttribute("src") || "") : "";
      const title = a.getAttribute("title") || a.textContent || img?.getAttribute("alt") || "";
      if(title.trim().length > 2) pushNovel(title, href, cov);
    });
  }

  return results.slice(0, 48);
}

async function openSourceExplorer(ext){
  activeExplorerExt = ext;
  activeExplorerFeed = "popular";
  $("#sourceListPanel").style.display = "none";
  $("#sourceExplorerPanel").style.display = "block";
  $("#srcExpLogo").innerHTML = renderSiteLogoHtml(ext);
  $("#srcExpTitle").textContent = `${ext.name} (${ext.lang})`;
  $("#srcExpUrl").textContent = ext.baseUrl;
  $("#srcExpSearchInput").value = "";
  $$("[data-expfeed]").forEach(b => b.classList.toggle("active", b.dataset.expfeed === "popular"));
  await loadSourceExplorerFeed("popular");
}

$("#srcExpBackBtn")?.addEventListener("click", () => {
  $("#sourceExplorerPanel").style.display = "none";
  $("#sourceListPanel").style.display = "block";
});
$("#srcExpOpenWebBtn")?.addEventListener("click", () => {
  if(activeExplorerExt) openRealBrowser(activeExplorerExt.baseUrl);
});

$$("[data-expfeed]").forEach(btn => btn.addEventListener("click", () => {
  activeExplorerFeed = btn.dataset.expfeed;
  $$("[data-expfeed]").forEach(b => b.classList.toggle("active", b === btn));
  if(activeExplorerFeed === "search"){
    $("#srcExpSearchInput")?.focus();
    const q = ($("#srcExpSearchInput")?.value || "").trim();
    if(q) loadSourceExplorerFeed("search", q);
  } else {
    loadSourceExplorerFeed(activeExplorerFeed);
  }
}));

$("#srcExpSearchBtn")?.addEventListener("click", () => {
  const q = ($("#srcExpSearchInput")?.value || "").trim();
  if(!q) return toast("Aranacak seri adını yaz");
  activeExplorerFeed = "search";
  $$("[data-expfeed]").forEach(b => b.classList.toggle("active", b.dataset.expfeed === "search"));
  loadSourceExplorerFeed("search", q);
});
$("#srcExpSearchInput")?.addEventListener("keydown", e => { if(e.key === "Enter") $("#srcExpSearchBtn")?.click(); });

async function loadSourceExplorerFeed(mode, query = ""){
  if(!activeExplorerExt) return;
  const ext = activeExplorerExt;
  const st = $("#srcExpStatus"), grid = $("#srcExpGrid");
  grid.innerHTML = "";
  st.textContent = mode === "search" ? `🔍 ${ext.name} üzerinde "${query}" aranıyor...` : `⏳ ${ext.name} vitrini yükleniyor...`;

  const candidateUrls = [];
  if(mode === "search"){
    const encQ = encodeURIComponent(query);
    if(ext.searchUrl) candidateUrls.push(ext.searchUrl.replace("{q}", encQ));
    candidateUrls.push(`${ext.baseUrl}/?s=${encQ}&post_type=wp-manga`);
    candidateUrls.push(`${ext.baseUrl}/search?keyword=${encQ}`);
    candidateUrls.push(`${ext.baseUrl}/?s=${encQ}`);
  } else if(mode === "latest"){
    if(ext.latestUrl) candidateUrls.push(ext.latestUrl);
    candidateUrls.push(ext.baseUrl);
  } else {
    if(ext.popularUrl) candidateUrls.push(ext.popularUrl);
    candidateUrls.push(ext.baseUrl);
  }

  let novels = [], cfProtected = false;
  for(const targetUrl of [...new Set(candidateUrls)]){
    const info = await fetchUrlInfo(targetUrl);
    if(info.protected) cfProtected = true;
    if(info.html){
      novels = parseNovelsFromHtml(info.html, info.finalUrl || targetUrl, ext);
      if(novels.length >= 2) break;
    }
  }

  if(!novels.length){
    st.innerHTML = cfProtected
      ? `⚠️ Bu site Cloudflare doğrulaması istiyor. <button class="btn small primary" id="cfBypassOpenBtn" style="margin-left:6px">🔓 Tarayıcıda Doğrula & Aç</button>`
      : `Sonuç bulunamadı. İstersen sağ üstteki <b>🌐 Sitede Aç</b> butonuyla doğrudan siteye girebilirsin.`;
    $("#cfBypassOpenBtn")?.addEventListener("click", () => openRealBrowser(ext.baseUrl));
    return;
  }

  st.textContent = `✅ ${novels.length} seri listelendi (${ext.name})`;
  grid.innerHTML = novels.map((r, i) => `
    <div class="book-card" data-expnov="${i}">
      <div class="book-cover">${r.cover ? `<img src="${esc(r.cover)}" loading="lazy" alt="">` : "📘"}</div>
      <div class="book-meta"><div class="book-title">${esc(r.title)}</div><div class="book-sub"><span>${esc(ext.name)}</span><span>${esc(ext.lang)}</span></div></div>
    </div>`).join("");
  grid.querySelectorAll("[data-expnov]").forEach(c => c.onclick = () => openNovelDetail(novels[Number(c.dataset.expnov)]));
}

/* Toplu Arama Sekmesi (Tek Sitede veya Tüm Kurulu Sitelerde Aynı Anda Arama!) */
$("#extSearchBtn")?.addEventListener("click", runExtensionSearch);
$("#extSearchInput")?.addEventListener("keydown", e => { if(e.key === "Enter") runExtensionSearch(); });

async function runExtensionSearch(){
  const q = ($("#extSearchInput")?.value || "").trim();
  if(!q) return toast("Aranacak roman adını yaz");
  const extId = $("#extSearchSource")?.value || "__ALL__";
  const installed = getInstalledExtensions();
  const targets = extId === "__ALL__" ? installed.slice(0, 6) : [installed.find(e => e.id === extId) || BUILTIN_EXTENSIONS[0]];
  const st = $("#extSearchStatus"), grid = $("#extSearchResults");
  st.textContent = `🔍 ${targets.length > 1 ? `${targets.length} kaynakta paralel` : targets[0].name + " üzerinde"} aranıyor...`;
  grid.innerHTML = "";

  const allResults = [];
  await Promise.all(targets.map(async ext => {
    try{
      const url = (ext.searchUrl || `${ext.baseUrl}/?s={q}`).replace("{q}", encodeURIComponent(q));
      const info = await fetchUrlInfo(url);
      if(info.html && !info.protected){
        const items = parseNovelsFromHtml(info.html, info.finalUrl || ext.baseUrl, ext);
        allResults.push(...items.slice(0, 12));
      }
    }catch{}
  }));

  if(!allResults.length){
    st.textContent = "Sonuç bulunamadı. Kaynaklar sekmesinden doğrudan siteyi açabilirsin.";
    return;
  }
  st.textContent = `✅ Toplam ${allResults.length} seri bulundu`;
  grid.innerHTML = allResults.map((r, i) => `
    <div class="book-card" data-novidx="${i}">
      <div class="book-cover">${r.cover ? `<img src="${esc(r.cover)}" loading="lazy" alt="">` : "📘"}</div>
      <div class="book-meta"><div class="book-title">${esc(r.title)}</div><div class="book-sub"><span>${esc(r.ext.name)}</span><span>${esc(r.ext.lang)}</span></div></div>
    </div>`).join("");
  grid.querySelectorAll("[data-novidx]").forEach(c => c.onclick = () => openNovelDetail(allResults[Number(c.dataset.novidx)]));
}

/* Seri Detay Çekmecesi, Bölüm Sıralama, "Hemen Oku" ve "Kütüphaneye Kaydet" */
let activeNovelDetail = null;

async function openNovelDetail(item){
  $("#ndTitle").textContent = item.title;
  $("#ndCover").src = item.cover || getFaviconUrl(item.url);
  $("#ndAuthor").textContent = "Yükleniyor...";
  $("#ndSummary").textContent = "Bölüm listesi ve özet çekiliyor...";
  $("#ndChapterList").innerHTML = "";
  $("#ndChaptersMeta").textContent = "";
  openModal("novelDetailModal");

  try{
    const info = await fetchUrlInfo(item.url);
    const baseUrl = info.finalUrl || item.url;
    const doc = new DOMParser().parseFromString(info.html || "", "text/html");
    const ext = item.ext || BUILTIN_EXTENSIONS[0];
    const title = doc.querySelector(ext.detailTitle)?.textContent?.trim() || item.title;
    const author = doc.querySelector(ext.detailAuthor)?.textContent?.trim() || ext.name;
    const summary = doc.querySelector(ext.detailSummary)?.textContent?.replace(/\s+/g, " ").trim() || "Özet bulunamadı.";
    const covEl = doc.querySelector(ext.detailCover);
    const cover = covEl ? resolveAbsUrl(covEl.getAttribute("content") || covEl.getAttribute("data-src") || covEl.getAttribute("src") || "", baseUrl) : item.cover;

    const seen = new Set();
    let chapters = [];
    const collectLinks = rootDoc => {
      rootDoc.querySelectorAll(ext.chapterLink).forEach(a => {
        const href = resolveAbsUrl(a.getAttribute("href"), baseUrl);
        const t = (a.textContent || a.getAttribute("title") || "").replace(/\s+/g, " ").trim();
        if(href.startsWith("http") && t && !seen.has(href)){ seen.add(href); chapters.push({ title: t, url: href }); }
      });
    };
    collectLinks(doc);

    // NovelBin / ReadNovelFull AJAX Bölüm Listesi Desteği
    if(chapters.length < 2){
      const novelId = doc.querySelector("#rating[data-novel-id], [data-novel-id]")?.getAttribute("data-novel-id");
      if(novelId){
        const ajaxUrl = new URL(`/ajax/chapter-archive?novelId=${encodeURIComponent(novelId)}`, baseUrl).href;
        const ajaxHtml = await fetchUrlText(ajaxUrl);
        if(ajaxHtml) collectLinks(new DOMParser().parseFromString(ajaxHtml, "text/html"));
      }
    }

    // Evrensel bölüm linki yedeği
    if(!chapters.length){
      extractRealChapterLinks(info.html || "", baseUrl).forEach(c => {
        if(!seen.has(c.url)){ seen.add(c.url); chapters.push(c); }
      });
    }

    // Eğer liste son bölümden 1. bölüme doğruysa otomatik 1. bölümden başlayacak şekilde düzelt
    if(chapters.length >= 2){
      const firstNum = Number((chapters[0].title.match(/\d+/) || [0])[0]);
      const lastNum = Number((chapters[chapters.length - 1].title.match(/\d+/) || [0])[0]);
      if(firstNum > lastNum && lastNum > 0) chapters.reverse();
    }

    activeNovelDetail = { title, author, summary, cover, url: baseUrl, ext, chapters };
    $("#ndTitle").textContent = title;
    if(cover) $("#ndCover").src = cover;
    $("#ndAuthor").textContent = `Yazar: ${author} • ${ext.name}`;
    $("#ndSummary").textContent = summary.slice(0, 700);
    renderNovelDetailChapters();
  }catch(e){
    $("#ndSummary").textContent = "Detay alınamadı: " + e.message;
  }
}

function renderNovelDetailChapters(){
  if(!activeNovelDetail) return;
  const chapters = activeNovelDetail.chapters || [];
  $("#ndChaptersMeta").textContent = `Toplam ${chapters.length} bölüm bulundu (Okumak için bölüme dokun)`;
  const listEl = $("#ndChapterList");
  listEl.innerHTML = chapters.slice(0, 250).map((c, i) => `
    <div class="ext-item clickable" data-readchidx="${i}" style="padding:7px 10px">
      <div style="flex:1;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(c.title)}</div>
      <span class="meta" style="color:var(--accent)">Oku ›</span>
    </div>`).join("");

  listEl.querySelectorAll("[data-readchidx]").forEach(row => row.onclick = () => {
    readNovelImmediately(Number(row.dataset.readchidx));
  });
}

$("#ndSortChaptersBtn")?.addEventListener("click", () => {
  if(!activeNovelDetail || !activeNovelDetail.chapters?.length) return;
  activeNovelDetail.chapters.reverse();
  renderNovelDetailChapters();
});

$("#ndOpenBrowserBtn")?.addEventListener("click", () => {
  if(!activeNovelDetail) return;
  closeModal("novelDetailModal");
  openRealBrowser(activeNovelDetail.url);
});

async function fetchSingleChapterText(chUrl, ext){
  const info = await fetchUrlInfo(chUrl);
  const doc = new DOMParser().parseFromString(info.html || "", "text/html");
  const root = (ext?.contentSel ? doc.querySelector(ext.contentSel) : null) ||
               doc.querySelector("#chr-content, #chapter-content, .reading-content, .chapter-inner, .chapter-content, .entry-content, article, main") ||
               doc.body;
  root.querySelectorAll("script,style,nav,aside,header,footer,.ads,.sharedaddy").forEach(e => e.remove());
  const paras = [...root.querySelectorAll("p")].map(p => p.textContent.replace(/\s+/g, " ").trim()).filter(s => s.length > 1);
  return paras.length >= 2 ? paras.join("\n\n") : (root.innerText || "").trim();
}

/* 📖 Hemen Oku: Seçilen bölümü anında indirir, kütüphaneye kaydeder ve Kelivo okuyucuyu açar */
async function readNovelImmediately(startChIdx = 0){
  if(!activeNovelDetail) return;
  if(!activeNovelDetail.chapters.length){
    closeModal("novelDetailModal");
    openRealBrowser(activeNovelDetail.url);
    return;
  }
  const targetCh = activeNovelDetail.chapters[startChIdx] || activeNovelDetail.chapters[0];
  toast(`📖 "${targetCh.title}" hazırlanıyor...`);
  try{
    const orig = await fetchSingleChapterText(targetCh.url, activeNovelDetail.ext);
    if(orig.length < 30){
      toast("Bölüm korumalı, tarayıcıda açılıyor...");
      closeModal("novelDetailModal");
      openRealBrowser(targetCh.url);
      return;
    }
    const bookId = "bk_" + uid();
    await dbPut({
      id: bookId, title: activeNovelDetail.title, author: activeNovelDetail.author,
      cover: activeNovelDetail.cover, sourceUrl: activeNovelDetail.url, status: "reading",
      tags: [activeNovelDetail.ext.name], type: "text", createdAt: Date.now(), lastRead: Date.now(),
      progress: { chIdx: 0, pageIdx: 0, scrollPct: 0 },
      chapters: [{ title: targetCh.title, orig, tr: "", read: false }]
    });
    closeModal("novelDetailModal");
    switchView("library");
    openBookReader(bookId, 0, 0);
  }catch(e){
    toast("Okuma hatası: " + e.message);
  }
}

$("#ndReadNowBtn")?.addEventListener("click", () => readNovelImmediately(0));

/* Akıllı İndirme Kuyruğu (Duraklat / Devam / İptal) */
const DLQ = { active: false, paused: false, cancelled: false };

function updateDlQueueUI(text, show = true){
  const bar = $("#dlQueueBar"); if(!bar) return;
  bar.classList.toggle("show", !!show);
  if(text) $("#dlQueueText").textContent = text;
  $("#dlQueuePauseBtn").textContent = DLQ.paused ? "▶" : "⏸";
}
$("#dlQueuePauseBtn")?.addEventListener("click", () => {
  DLQ.paused = !DLQ.paused;
  updateDlQueueUI(DLQ.paused ? "İndirme duraklatıldı" : "Devam ediyor...", true);
});
$("#dlQueueCancelBtn")?.addEventListener("click", () => {
  DLQ.cancelled = true; DLQ.paused = false;
  updateDlQueueUI("", false); toast("İndirme iptal edildi");
});

$("#ndAddLibBtn")?.addEventListener("click", async () => {
  if(!activeNovelDetail || !activeNovelDetail.chapters.length) return toast("İndirilecek bölüm bulunamadı");
  const totalAvail = activeNovelDetail.chapters.length;
  const countStr = await showPromptSheet("📥 Kütüphaneye Kaydet", `Kaç bölüm indirilsin? (Toplam ${totalAvail} bölüm mevcut)`, String(Math.min(25, totalAvail)));
  if(!countStr) return;
  const count = Math.max(1, Math.min(totalAvail, Number(countStr) || 15));
  const detailCopy = { ...activeNovelDetail, chapters: activeNovelDetail.chapters.slice(0, count) };
  closeModal("novelDetailModal");
  switchView("library");

  DLQ.active = true; DLQ.paused = false; DLQ.cancelled = false;
  const bookId = "bk_" + uid();
  const downloaded = [];
  const targets = detailCopy.chapters;

  for(let i = 0; i < targets.length; i++){
    while(DLQ.paused && !DLQ.cancelled) await sleep(250);
    if(DLQ.cancelled) break;
    updateDlQueueUI(`İndiriliyor (${i + 1}/${targets.length}): ${detailCopy.title}`, true);
    try{
      const orig = await fetchSingleChapterText(targets[i].url, detailCopy.ext);
      if(orig.length > 30) downloaded.push({ title: targets[i].title, orig, tr: "", read: false });
    }catch{}
    await sleep(280);
  }

  DLQ.active = false; updateDlQueueUI("", false);
  if(downloaded.length){
    await dbPut({
      id: bookId, title: detailCopy.title, author: detailCopy.author,
      cover: detailCopy.cover, sourceUrl: detailCopy.url, status: "reading",
      tags: [detailCopy.ext.name], type: "text", createdAt: Date.now(), lastRead: Date.now(),
      progress: { chIdx: 0, pageIdx: 0, scrollPct: 0 }, chapters: downloaded
    });
    renderLibrary();
    toast(`✅ ${detailCopy.title} (${downloaded.length} bölüm) kütüphaneye kaydedildi!`);
  } else toast("Bölümler indirilemedi");
});

$("#ndWatchBtn")?.addEventListener("click", () => {
  if(!activeNovelDetail) return;
  addSeriesToWatchlist(activeNovelDetail.title, activeNovelDetail.url, activeNovelDetail.cover, activeNovelDetail.chapters);
  toast("🔔 Yeni bölüm takibine eklendi!");
});

/* ===================== 5. YENİ BÖLÜMLER KUTUCUĞU & BİLDİRİMLER ===================== */
function extractRealChapterLinks(html, baseUrl){
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const seen = new Set(), list = [];
  doc.querySelectorAll("a[href]").forEach(a => {
    const href = resolveAbsUrl(a.getAttribute("href"), baseUrl);
    const txt = (a.textContent || "").replace(/\s+/g, " ").trim();
    if(!href.startsWith("http") || seen.has(href) || txt.length < 2 || txt.length > 130) return;
    const isCh = /chap|bölüm|bolum|ch\.?\s*\d|episode|ep\.?\s*\d|vol\.?\s*\d/i.test(txt + " " + href);
    const isNoise = /login|register|privacy|terms|contact|comment|discord|patreon|facebook|twitter|share/i.test(txt + " " + href);
    if(isCh && !isNoise){ seen.add(href); list.push({ title: txt, url: href }); }
  });
  return list;
}

function addSeriesToWatchlist(title, url, cover = "", knownChapters = []){
  const S = getS();
  const cleanUrl = (url || "").trim();
  if(!cleanUrl) return;
  const knownKeys = knownChapters.map(c => c.url || c.title);
  const item = {
    id: "w_" + uid(), title: (title || cleanUrl).trim(), url: cleanUrl, cover,
    knownKeys, latestTitle: knownChapters[knownChapters.length - 1]?.title || "",
    newChapters: [], lastCheck: Date.now()
  };
  S.watchlist = [item, ...(S.watchlist || []).filter(w => w.url !== cleanUrl)];
  saveState(); renderWatchlistAndNewBox();
}

window.__onAddWatchFromBrowser = (t64, u64) => {
  addSeriesToWatchlist(b64Dec(t64), b64Dec(u64));
};

function renderWatchlistAndNewBox(){
  const S = getS();
  const wl = S.watchlist || [];

  const box = $("#newChaptersBox"), listEl = $("#newChaptersList");
  const withNew = wl.filter(w => (w.newChapters || []).length > 0);
  if(box && listEl){
    if(withNew.length){
      box.style.display = "block";
      listEl.innerHTML = withNew.slice(0, 4).map(w => {
        const nc = w.newChapters;
        const rangeTxt = nc.length === 1 ? nc[0].title : `${nc[0].title} … ${nc[nc.length - 1].title}`;
        return `<div class="update-row">
          <div class="update-thumb">${w.cover ? `<img src="${esc(w.cover)}" style="width:100%;height:100%;object-fit:cover">` : "📖"}</div>
          <div style="flex:1;min-width:0">
            <div style="font-weight:750;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(w.title)}</div>
            <div class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(rangeTxt)} • ${timeAgoTr(w.lastNewAt || w.lastCheck)}</div>
          </div>
          <span class="update-badge">+${nc.length}</span>
          <button class="btn primary small" data-openupd="${esc(w.id)}">Oku</button>
        </div>`;
      }).join("");
      listEl.querySelectorAll("[data-openupd]").forEach(b => b.onclick = () => {
        const w = wl.find(x => x.id === b.dataset.openupd);
        if(!w) return;
        const targetUrl = w.newChapters?.[0]?.url || w.url;
        w.newChapters = []; saveState(); renderWatchlistAndNewBox();
        openRealBrowser(targetUrl);
      });
    } else box.style.display = "none";
  }

  const cont = $("#watchlistContainer");
  if(cont){
    cont.innerHTML = wl.length ? wl.map(w => `
      <div class="ext-item">
        <div class="ext-ico">${w.cover ? `<img src="${esc(w.cover)}" style="width:100%;height:100%;object-fit:cover">` : "🔔"}</div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:750;font-size:13px">${esc(w.title)} ${(w.newChapters?.length) ? `<span class="update-badge">+${w.newChapters.length} yeni</span>` : ""}</div>
          <div class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(w.latestTitle || w.url)} • ${timeAgoTr(w.lastCheck)}</div>
        </div>
        <button class="btn small" data-wopen="${esc(w.url)}">Aç</button>
        <button class="btn danger small" data-wdel="${esc(w.id)}">✕</button>
      </div>`).join("") : `<div class="meta">Takip edilen seri yok. Yukarıdan URL ekleyebilir veya Keşfet'ten bir romanı takibe alabilirsin.</div>`;
    cont.querySelectorAll("[data-wopen]").forEach(b => b.onclick = () => openRealBrowser(b.dataset.wopen));
    cont.querySelectorAll("[data-wdel]").forEach(b => b.onclick = () => {
      S.watchlist = S.watchlist.filter(x => x.id !== b.dataset.wdel);
      saveState(); renderWatchlistAndNewBox();
    });
  }

  const unread = (S.notifs || []).filter(n => !n.read).length;
  const badge = $("#notifBadge");
  if(badge){ badge.textContent = unread > 9 ? "9+" : String(unread); badge.classList.toggle("show", unread > 0); }
}

async function runWatchlistCheck(silent = false){
  const S = getS(), wl = S.watchlist || [];
  if(!wl.length){ if(!silent) toast("Takip edilen seri yok"); return; }
  const st = $("#watchlistStatus");
  if(st) st.textContent = `🔄 ${wl.length} seri kontrol ediliyor...`;
  let totalNew = 0;

  for(const w of wl){
    try{
      const info = await fetchUrlInfo(w.url);
      if(!info.html || info.protected) continue;
      const chapters = extractRealChapterLinks(info.html, info.finalUrl || w.url);
      if(!chapters.length) continue;

      if(!w.knownKeys || !w.knownKeys.length){
        w.knownKeys = chapters.map(c => c.url);
        w.latestTitle = chapters[chapters.length - 1].title;
      } else {
        const knownSet = new Set(w.knownKeys);
        const fresh = chapters.filter(c => !knownSet.has(c.url));
        if(fresh.length){
          w.knownKeys = [...w.knownKeys, ...fresh.map(c => c.url)].slice(-1500);
          w.newChapters = [...fresh, ...(w.newChapters || [])].slice(0, 30);
          w.latestTitle = fresh[fresh.length - 1].title;
          w.lastNewAt = Date.now();
          totalNew += fresh.length;
          const msg = `${w.title}: +${fresh.length} yeni bölüm (${fresh[0].title})`;
          S.notifs = [{ id: uid(), title: w.title, body: msg, url: fresh[0].url, ts: Date.now(), read: false }, ...(S.notifs || [])].slice(0, 50);
          if(isNative() && window.AndroidBridge.showNotification){
            window.AndroidBridge.showNotification(`✨ ${w.title} (+${fresh.length} Yeni Bölüm)`, fresh.map(f => f.title).slice(0, 3).join(", "), "notifs");
          }
        }
      }
      w.lastCheck = Date.now();
    }catch{}
  }

  saveState(); renderWatchlistAndNewBox();
  if(st) st.textContent = totalNew ? `✨ ${totalNew} yeni bölüm bulundu!` : "✅ Tüm seriler güncel.";
  if(!silent) toast(totalNew ? `${totalNew} yeni bölüm bulundu!` : "Yeni bölüm yok, her şey güncel");
}

$("#addWatchBtn")?.addEventListener("click", () => {
  const t = $("#watchTitleInput").value.trim(), u = $("#watchUrlInput").value.trim();
  if(!u.startsWith("http")) return toast("Geçerli bir URL gir");
  addSeriesToWatchlist(t || u, u);
  $("#watchTitleInput").value = ""; $("#watchUrlInput").value = "";
  toast("Takibe eklendi");
});
$("#checkWatchlistBtn")?.addEventListener("click", () => runWatchlistCheck(false));
$("#checkUpdatesQuickBtn")?.addEventListener("click", () => runWatchlistCheck(false));
$("#openAllUpdatesBtn")?.addEventListener("click", () => {
  switchView("discover");
  $$("[data-disc]").find(b => b.dataset.disc === "updates")?.click();
});

function openNotifModal(){
  const S = getS(), el = $("#notifList");
  (S.notifs || []).forEach(n => n.read = true);
  saveState(); renderWatchlistAndNewBox();
  el.innerHTML = (S.notifs || []).length ? S.notifs.map(n => `
    <div class="ext-item clickable" data-nurl="${esc(n.url || "")}">
      <div style="flex:1"><div style="font-weight:750;font-size:13px">${esc(n.title)}</div><div class="meta">${esc(n.body)} • ${timeAgoTr(n.ts)}</div></div>
    </div>`).join("") : `<div class="meta" style="padding:14px;text-align:center">Henüz bildirim yok.</div>`;
  el.querySelectorAll("[data-nurl]").forEach(item => item.onclick = () => {
    if(item.dataset.nurl){ closeModal("notifModal"); openRealBrowser(item.dataset.nurl); }
  });
  openModal("notifModal");
}
$("#notifBtn")?.addEventListener("click", openNotifModal);
$("#clearNotifsBtn")?.addEventListener("click", () => { const S = getS(); S.notifs = []; saveState(); openNotifModal(); });

/* ===================== 6. SERİ BÖLÜM İNDİRİCİ (SCRAPER) ===================== */
let scrStopFlag = false;
$("#openScraperBtn")?.addEventListener("click", () => openModal("scraperModal"));
window.__onOpenScraperFromBrowser = (t64, u64) => {
  $("#scrTitle").value = b64Dec(t64);
  $("#scrUrl").value = b64Dec(u64);
  openModal("scraperModal");
};
$("#scrStopBtn")?.addEventListener("click", () => { scrStopFlag = true; });
$("#scrStartBtn")?.addEventListener("click", async () => {
  const title = $("#scrTitle").value.trim() || "Web Romanı";
  let curUrl = $("#scrUrl").value.trim();
  const count = Math.max(1, Math.min(200, Number($("#scrCount").value) || 10));
  if(!curUrl.startsWith("http")) return toast("Geçerli bir başlangıç URL'si gir");

  scrStopFlag = false;
  $("#scrStartBtn").disabled = true; $("#scrStopBtn").style.display = "inline-flex";
  const st = $("#scrStatus"), chapters = [], visited = new Set();

  for(let i = 0; i < count && curUrl && !scrStopFlag; i++){
    if(visited.has(curUrl)) break;
    visited.add(curUrl);
    st.textContent = `⚡ İndiriliyor: ${i + 1}/${count}...`;
    const info = await fetchUrlInfo(curUrl);
    if(!info.html || info.protected){ st.textContent = "⚠️ Site korumalı veya erişilemedi."; break; }
    const doc = new DOMParser().parseFromString(info.html, "text/html");
    const root = doc.querySelector("article,main,.chapter-content,#chr-content,.entry-content,.reading-content") || doc.body;
    const chTitle = doc.querySelector("h1,.chapter-title,.chr-title")?.textContent?.trim() || `Bölüm ${i + 1}`;
    root.querySelectorAll("script,style,nav,aside,.ads").forEach(e => e.remove());
    const paras = [...root.querySelectorAll("p")].map(p => p.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
    const orig = paras.length ? paras.join("\n\n") : (root.innerText || "").trim();
    if(orig.length > 40) chapters.push({ title: chTitle, orig, tr: "", read: false });

    let nextUrl = "";
    doc.querySelectorAll("a[href]").forEach(a => {
      if(nextUrl) return;
      const t = (a.textContent || "").trim().toLowerCase(), cls = `${a.className} ${a.id} ${a.getAttribute("rel") || ""}`.toLowerCase();
      if(a.getAttribute("rel") === "next" || /next\s*chap|sonraki\s*bölüm|^(next|sonraki|›|»|→)$/i.test(t) || /next[-_]?chap|btn[-_]?next/i.test(cls)){
        const abs = resolveAbsUrl(a.getAttribute("href"), info.finalUrl || curUrl);
        if(abs.startsWith("http") && !visited.has(abs)) nextUrl = abs;
      }
    });
    curUrl = nextUrl;
    await sleep(320);
  }

  $("#scrStartBtn").disabled = false; $("#scrStopBtn").style.display = "none";
  if(chapters.length){
    await dbPut({
      id: "bk_" + uid(), title, author: "Seri İndirici", status: "reading", type: "text",
      createdAt: Date.now(), lastRead: Date.now(), progress: { chIdx: 0, pageIdx: 0, scrollPct: 0 }, chapters
    });
    st.textContent = `✅ ${chapters.length} bölüm kütüphaneye kaydedildi!`;
    renderLibrary(); toast(`${chapters.length} bölüm eklendi`);
  } else st.textContent = "Hiç bölüm çekilemedi.";
});

/* ===================== 7. MICROSOFT EDGE NEURAL TÜRKÇE TTS + TELAFFUZ SÖZLÜĞÜ + ÖN-TAMPONLAMA ===================== */
const TTS_VOICES = {
  edge: [
    { id: "tr-TR-EmelNeural", name: "🎙️ Emel Neural (Doğal Türkçe Kadın + İngilizce İsim Uyumlu)" },
    { id: "tr-TR-AhmetNeural", name: "🎙️ Ahmet Neural (Doğal Türkçe Erkek + İngilizce İsim Uyumlu)" },
    { id: "en-US-AvaMultilingualNeural", name: "🌍 Ava Multilingual (Çok Dilli Kadın — TR & EN)" },
    { id: "en-US-AndrewMultilingualNeural", name: "🌍 Andrew Multilingual (Çok Dilli Erkek — TR & EN)" },
    { id: "en-US-AriaNeural", name: "🇬🇧 Aria Neural (İngilizce Kadın)" },
    { id: "ja-JP-NanamiNeural", name: "🇯🇵 Nanami Neural (Japonca)" },
    { id: "ko-KR-SunHiNeural", name: "🇰🇷 SunHi Neural (Korece)" }
  ],
  google_tr: [
    { id: "tr", name: "🇹🇷 Türkçe (Hızlı Akış)" },
    { id: "en", name: "🇬🇧 İngilizce" },
    { id: "ja", name: "🇯🇵 Japonca" },
    { id: "ko", name: "🇰🇷 Korece" },
    { id: "de", name: "🇩🇪 Almanca" }
  ],
  tiktok: [
    { id: "en_us_001", name: "🎵 TikTok Jessie (EN Kadın)" },
    { id: "en_us_006", name: "🎵 TikTok Joey (EN Erkek)" },
    { id: "en_us_009", name: "🎵 TikTok Anlatıcı (EN Erkek)" },
    { id: "en_uk_001", name: "🎵 TikTok İngiliz (UK Erkek)" },
    { id: "jp_001", name: "🎵 TikTok Japonca (JP Kadın)" },
    { id: "kr_002", name: "🎵 TikTok Korece (KR Erkek)" }
  ],
  openai: [
    { id: "nova", name: "✨ Nova (Doğal Kadın — Türkçe Uyumlu)" },
    { id: "alloy", name: "✨ Alloy (Dengeli)" },
    { id: "onyx", name: "✨ Onyx (Kalın Erkek)" },
    { id: "shimmer", name: "✨ Shimmer (Yumuşak)" }
  ],
  system: []
};

const TTS = { playing: false, paused: false, mode: "reader", queue: [], idx: 0, uttId: "", sleepTimer: null };

function applyPronunciationRules(rawText){
  let t = String(rawText || "")
    .replace(/[*_~`#|<>{}[\]]+/g, " ")
    .replace(/[-—–]{2,}/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
  const dict = getS().pronounceDict || [];
  for(const rule of dict){
    if(!rule.src || !rule.tgt) continue;
    const safe = rule.src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`\\b${safe}\\b`, "gi"), rule.tgt);
  }
  return t;
}

function populateTtsVoices(){
  const S = getS(), eng = S.tts?.engine || "edge", sel = $("#rTtsVoice");
  if(!sel) return;
  let list = TTS_VOICES[eng] || TTS_VOICES.edge;
  if(eng === "system"){
    if(isNative() && window.AndroidBridge.getNativeTtsVoices){
      try{
        const arr = JSON.parse(window.AndroidBridge.getNativeTtsVoices() || "[]");
        list = arr.map(v => ({ id: v.name, name: `📱 ${v.lang} — ${v.name.slice(-18)}` }));
      }catch{}
    } else if(window.speechSynthesis){
      list = speechSynthesis.getVoices().filter(v => /tr|en/i.test(v.lang)).map(v => ({ id: v.name, name: `📱 ${v.lang} — ${v.name}` }));
    }
    if(!list.length) list = [{ id: "", name: "📱 Varsayılan Cihaz Sesi (TR)" }];
  }
  sel.innerHTML = list.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join("");
  if(S.tts.voice && list.some(v => v.id === S.tts.voice)) sel.value = S.tts.voice;
  else if(list[0]){ S.tts.voice = list[0].id; sel.value = list[0].id; }

  $("#rTtsEngine") && ($("#rTtsEngine").value = eng);
  $("#cfgTtsEngine") && ($("#cfgTtsEngine").value = eng);
  $("#rTtsRate") && ($("#rTtsRate").value = S.tts.rate || 1.0);
  $("#lblTtsRate") && ($("#lblTtsRate").textContent = (S.tts.rate || 1.0).toFixed(2));
  $("#rTtsPitch") && ($("#rTtsPitch").value = S.tts.pitch || 1.0);
  $("#lblTtsPitch") && ($("#lblTtsPitch").textContent = (S.tts.pitch || 1.0).toFixed(2));
  $("#rTtsAutoNext") && ($("#rTtsAutoNext").checked = S.tts.autoNext !== false);
}

function updateTtsControlsUI(){
  const btn = $("#ttsPlayPauseBtn");
  if(btn) btn.textContent = TTS.playing ? (TTS.paused ? "▶ Devam" : "⏸ Duraklat") : "▶ Başlat";
  const spkBtn = $("#speakOutBtn");
  if(spkBtn) spkBtn.textContent = (TTS.playing && TTS.mode === "text") ? "⏹ Durdur" : "🔊 Dinle";

  if(isNative() && window.AndroidBridge.updateMediaNotif){
    if(TTS.playing){
      const title = TTS.mode === "reader" ? (R.book?.title || "Çevirmen AI") : "Çevirmen AI Sesli Okuma";
      const sub = TTS.mode === "reader" ? `${R.chObj?.title || "Bölüm"} (${TTS.idx + 1}/${TTS.queue.length})` : `Cümle ${TTS.idx + 1}/${TTS.queue.length}`;
      window.AndroidBridge.updateMediaNotif(true, title, sub, !TTS.paused);
    } else {
      window.AndroidBridge.updateMediaNotif(false, "", "", false);
    }
  }
}

function highlightTtsParagraph(idx){
  if(TTS.mode !== "reader") return;
  ensureParagraphVisibleOnPage(idx);
  $$("#rBody p.tts-active").forEach(p => p.classList.remove("tts-active"));
  const p = $(`#rBody p[data-pidx="${idx}"]`);
  if(p){
    p.classList.add("tts-active");
    if(getS().reader.readMode !== "paged") p.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

function stopTts(){
  TTS.playing = false; TTS.paused = false; TTS.uttId = "";
  clearTimeout(TTS.sleepTimer);
  if(isNative() && window.AndroidBridge.stopNativeTts) window.AndroidBridge.stopNativeTts();
  if(window.speechSynthesis) try{ speechSynthesis.cancel(); }catch{}
  $$("#rBody p.tts-active").forEach(p => p.classList.remove("tts-active"));
  if($("#rTtsStatus")) $("#rTtsStatus").textContent = "Durduruldu";
  updateTtsControlsUI();
}
window.CAI_stopTts = stopTts;

function speakQueueIndex(i){
  if(!TTS.playing) return;
  if(i < 0 || i >= TTS.queue.length){
    if(TTS.mode === "reader" && getS().tts.autoNext && R.book && R.chIdx + 1 < R.chaptersMeta.length){
      loadAndRenderChapter(R.chIdx + 1, 0).then(() => setTimeout(() => startReaderTts(0), 500));
    } else stopTts();
    return;
  }
  TTS.idx = i;
  const item = TTS.queue[i];
  highlightTtsParagraph(item.pidx);
  const S = getS(), eng = S.tts.engine || "edge", voice = S.tts.voice || "tr-TR-EmelNeural", rate = Number(S.tts.rate || 1.0), pitch = Number(S.tts.pitch || 1.0);
  if($("#rTtsStatus")) $("#rTtsStatus").textContent = `🔊 Okunuyor (${i + 1}/${TTS.queue.length})`;
  updateTtsControlsUI();

  const uttId = "u_" + uid();
  TTS.uttId = uttId;

  if(isNative() && window.AndroidBridge.speakNativeTts){
    window.AndroidBridge.speakNativeTts(uttId, item.text, eng, voice, rate, pitch);
    // Sıradaki 2 cümleyi arka planda önceden indirip RAM'e tamponla (0ms bekleme)
    if(window.AndroidBridge.prefetchNativeTts){
      if(TTS.queue[i + 1]) window.AndroidBridge.prefetchNativeTts(TTS.queue[i + 1].text, eng, voice, rate, pitch);
      if(TTS.queue[i + 2]) window.AndroidBridge.prefetchNativeTts(TTS.queue[i + 2].text, eng, voice, rate, pitch);
    }
    return;
  }
  if(window.speechSynthesis){
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(item.text);
    u.lang = "tr-TR"; u.rate = rate; u.pitch = pitch;
    u.onend = () => { if(TTS.playing && TTS.uttId === uttId && !TTS.paused) speakQueueIndex(TTS.idx + 1); };
    u.onerror = () => { if(TTS.playing && TTS.uttId === uttId) speakQueueIndex(TTS.idx + 1); };
    speechSynthesis.speak(u);
  }
}

window.__onNativeTtsEvent = (ev, uttId, m64) => {
  if(uttId !== TTS.uttId || !TTS.playing) return;
  if(ev === "done"){
    if(!TTS.paused) speakQueueIndex(TTS.idx + 1);
  } else if(ev === "error"){
    const err = b64Dec(m64);
    debugLog("TTS", err);
    if($("#rTtsStatus")) $("#rTtsStatus").textContent = `⚠️ ${err} (Yedek sese geçiliyor...)`;
    const S = getS();
    if(S.tts.engine !== "system"){
      window.AndroidBridge.speakNativeTts(uttId, TTS.queue[TTS.idx]?.text || "", "system", "", Number(S.tts.rate || 1), Number(S.tts.pitch || 1));
    } else speakQueueIndex(TTS.idx + 1);
  }
};

window.__onMediaAction = act => {
  if(act === "stop") stopTts();
  else if(act === "toggle") $("#ttsPlayPauseBtn")?.click();
  else if(act === "next" && TTS.playing) speakQueueIndex(TTS.idx + 1);
  else if(act === "prev" && TTS.playing) speakQueueIndex(Math.max(0, TTS.idx - 1));
};

function buildTtsQueueFromParagraphs(paras, maxLen = 280){
  const q = [];
  paras.forEach((p, pidx) => {
    const cleanP = applyPronunciationRules(p);
    if(!cleanP) return;
    const sentences = cleanP.match(/[^.!?]+[.!?]*/g) || [cleanP];
    let buf = "";
    for(const s of sentences){
      if((buf + " " + s).length > maxLen && buf){
        q.push({ pidx, text: buf.trim() });
        buf = s;
      } else buf += (buf ? " " : "") + s;
    }
    if(buf.trim()) q.push({ pidx, text: buf.trim() });
  });
  return q;
}

function startReaderTts(startIdx = 0){
  if(!R.chObj) return toast("Okunacak bölüm yok");
  const raw = (getS().reader.transMode !== "orig" && R.chObj.tr) ? R.chObj.tr : R.chObj.orig;
  const paras = String(raw || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
  if(!paras.length) return toast("Seslendirilecek metin yok");

  TTS.mode = "reader";
  TTS.queue = buildTtsQueueFromParagraphs(paras, getS().tts.engine === "edge" ? 360 : 210);
  if(!TTS.queue.length) return toast("Seslendirilecek metin yok");
  TTS.playing = true; TTS.paused = false;
  speakQueueIndex(startIdx);
}

function speakArbitraryText(txt){
  const clean = (txt || "").trim();
  if(!clean) return toast("Dinlenecek metin yok");
  if(TTS.playing){ stopTts(); return; }
  TTS.mode = "text";
  TTS.queue = buildTtsQueueFromParagraphs([clean], getS().tts.engine === "edge" ? 360 : 210);
  TTS.playing = true; TTS.paused = false;
  speakQueueIndex(0);
}

$("#ttsPlayPauseBtn")?.addEventListener("click", () => {
  if(!TTS.playing){ startReaderTts(0); return; }
  TTS.paused = !TTS.paused;
  if(isNative()){
    if(TTS.paused) window.AndroidBridge.pauseNativeTts && window.AndroidBridge.pauseNativeTts();
    else window.AndroidBridge.resumeNativeTts && window.AndroidBridge.resumeNativeTts();
  } else if(window.speechSynthesis){
    if(TTS.paused) speechSynthesis.pause(); else speechSynthesis.resume();
  }
  updateTtsControlsUI();
});
$("#ttsStopBtn")?.addEventListener("click", stopTts);
$("#ttsPrevBtn")?.addEventListener("click", () => { if(TTS.playing) speakQueueIndex(Math.max(0, TTS.idx - 1)); });
$("#ttsNextBtn")?.addEventListener("click", () => { if(TTS.playing) speakQueueIndex(TTS.idx + 1); });

$("#rTtsEngine")?.addEventListener("change", e => { const S = getS(); S.tts.engine = e.target.value; saveState(); populateTtsVoices(); });
$("#rTtsVoice")?.addEventListener("change", e => { const S = getS(); S.tts.voice = e.target.value; saveState(); });
$("#rTtsRate")?.addEventListener("input", e => { const S = getS(); S.tts.rate = Number(e.target.value); $("#lblTtsRate").textContent = S.tts.rate.toFixed(2); saveState(); });
$("#rTtsPitch")?.addEventListener("input", e => { const S = getS(); S.tts.pitch = Number(e.target.value); $("#lblTtsPitch").textContent = S.tts.pitch.toFixed(2); saveState(); });
$("#rTtsAutoNext")?.addEventListener("change", e => { const S = getS(); S.tts.autoNext = e.target.checked; saveState(); });
$("#rTtsSleep")?.addEventListener("change", e => {
  clearTimeout(TTS.sleepTimer);
  const mins = Number(e.target.value);
  if(mins > 0){
    TTS.sleepTimer = setTimeout(() => { stopTts(); toast("Uyku zamanlayıcısı: Sesli okuma durduruldu"); }, mins * 60000);
    toast(`Uyku zamanlayıcısı: ${mins} dk`);
  }
});

$("#speakOutBtn")?.addEventListener("click", () => speakArbitraryText($("#outBox")?.textContent));

/* ===================== 8. MODERN CHATBOX TARZI AI SOHBET ===================== */
const CHAT_ROLE_PROMPTS = {
  assistant: "Sen Çevirmen AI'sın. Türkçe konuşan, net, pratik ve akıcı bir yapay zeka asistanısın.",
  translator: "Sen uzman bir edebi çevirmensin. Kullanıcının gönderdiği metinleri en doğal, akıcı ve bağlama uygun Türkçeye çevirir, gerektiğinde nüansları açıklarsın.",
  novelist: "Sen bir web novel, light novel ve manga lore analistisin. Karakter gelişimlerini, güç sistemlerini ve bölüm özetlerini derinlemesine incelersin.",
  teacher: "Sen sabırlı bir yabancı dil ve gramer öğretmenisin. Cümle yapılarını, kelimelerin köklerini ve deyimleri anlaşılır örneklerle açıklarsın."
};

let activeChatId = null, pendingChatImg = "", chatAbortCtrl = null;

function ensureChatSession(){
  const S = getS();
  if(!S.chats || !S.chats.length){
    S.chats = [{ id: "ch_" + uid(), title: "Yeni Sohbet", role: "assistant", msgs: [] }];
    saveState();
  }
  if(!activeChatId || !S.chats.some(c => c.id === activeChatId)) activeChatId = S.chats[0].id;
  return S.chats.find(c => c.id === activeChatId);
}

/* Güvenli ve Zarif Markdown + Kopyalanabilir Kod Bloğu Dönüştürücü */
function renderMarkdownSafe(raw){
  const codeBlocks = [];
  let text = String(raw || "").replace(/```([\w-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang: lang || "kod", code: code.trim() });
    return `@@CODEBLOCK_${idx}@@`;
  });

  text = esc(text);
  // Başlıklar (kompakt boyutlu)
  text = text.replace(/^###\s+(.+)$/gm, "<h3>$1</h3>");
  text = text.replace(/^##\s+(.+)$/gm, "<h2>$1</h2>");
  text = text.replace(/^#\s+(.+)$/gm, "<h1>$1</h1>");
  // Kalın, İtalik, Satır İçi Kod
  text = text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/\*(.+?)\*/g, "<em>$1</em>");
  text = text.replace(/`([^`\n]+)`/g, "<code>$1</code>");

  // Paragraflar ve listeler
  const blocks = text.split(/\n{2,}/).map(blk => {
    const lines = blk.trim().split("\n");
    if(lines.every(l => /^[-*•]\s+/.test(l.trim()))){
      return `<ul>${lines.map(l => `<li>${l.trim().replace(/^[-*•]\s+/, "")}</li>`).join("")}</ul>`;
    }
    return `<p>${blk.replace(/\n/g, "<br>")}</p>`;
  });

  let finalHtml = blocks.join("");
  finalHtml = finalHtml.replace(/@@CODEBLOCK_(\d+)@@/g, (_, i) => {
    const cb = codeBlocks[Number(i)];
    if(!cb) return "";
    const encCode = btoa(unescape(encodeURIComponent(cb.code)));
    return `<div class="cb-code-wrap">
      <div class="cb-code-head"><span>${esc(cb.lang)}</span><button class="cb-act-btn" data-copycode="${encCode}">📋 Kopyala</button></div>
      <pre>${esc(cb.code)}</pre>
    </div>`;
  });
  return finalHtml;
}

function bindChatBubbleEvents(container){
  container.querySelectorAll("[data-copycode]").forEach(btn => btn.onclick = () => {
    try{ copyText(decodeURIComponent(escape(atob(btn.dataset.copycode)))); }catch{}
  });
}

function renderChatSessionsModal(){
  const S = getS(), listEl = $("#chatSessionsList"); if(!listEl) return;
  ensureChatSession();
  listEl.innerHTML = S.chats.map(c => `
    <div class="ext-item clickable" data-selchat="${esc(c.id)}" style="${c.id === activeChatId ? "border-color:var(--primary)" : ""}">
      <div style="flex:1;min-width:0">
        <div style="font-weight:750;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.title)}</div>
        <div class="meta">${c.msgs?.length || 0} mesaj</div>
      </div>
      <button class="btn small" data-renchat="${esc(c.id)}" title="Adını Değiştir">✎</button>
      <button class="btn danger small" data-delchat="${esc(c.id)}" title="Sil">🗑️</button>
    </div>`).join("");

  listEl.querySelectorAll("[data-selchat]").forEach(row => row.onclick = e => {
    if(e.target.closest("button")) return;
    activeChatId = row.dataset.selchat;
    closeModal("chatSessionsModal");
    renderChatFull();
  });
  listEl.querySelectorAll("[data-renchat]").forEach(btn => btn.onclick = async e => {
    e.stopPropagation();
    const chat = S.chats.find(x => x.id === btn.dataset.renchat); if(!chat) return;
    const nw = await showPromptSheet("Sohbet Adı", "Yeni başlık:", chat.title);
    if(nw && nw.trim()){ chat.title = nw.trim(); saveState(); renderChatSessionsModal(); }
  });
  listEl.querySelectorAll("[data-delchat]").forEach(btn => btn.onclick = e => {
    e.stopPropagation();
    S.chats = S.chats.filter(x => x.id !== btn.dataset.delchat);
    if(activeChatId === btn.dataset.delchat) activeChatId = null;
    saveState(); renderChatSessionsModal(); renderChatFull();
  });
}

function renderChatFull(){
  const sess = ensureChatSession(), box = $("#chatBox"); if(!box) return;
  if($("#cbRoleSelect")) $("#cbRoleSelect").value = sess.role || "assistant";
  updateModelBoxesUI();

  if(!sess.msgs.length){
    box.innerHTML = `<div class="cb-empty">
      <div class="cb-empty-ico">💬</div>
      <div style="font-weight:750;font-size:13.5px;color:var(--text);margin-bottom:4px">Çevirmen AI Sohbet</div>
      <div class="meta">Çeviri, gramer analizi, roman karakterleri veya herhangi bir konuda sorabilirsin. Alttaki hazır çiplere de dokunabilirsin.</div>
    </div>`;
    return;
  }

  box.innerHTML = sess.msgs.map((m, idx) => `
    <div class="cb-row ${m.role === "user" ? "user" : "ai"}" data-msgidx="${idx}">
      <div class="cb-bubble">
        ${m.img ? `<img src="${m.img}" class="chat-img-prev">` : ""}
        ${m.role === "user" ? esc(m.content) : renderMarkdownSafe(m.content)}
      </div>
      <div class="cb-actions">
        <button class="cb-act-btn" data-mcopy="${idx}">📋 Kopyala</button>
        <button class="cb-act-btn" data-mspeak="${idx}">🔊 Dinle</button>
        ${m.role === "assistant"
          ? `<button class="cb-act-btn" data-mregen="${idx}">↻ Yeniden</button>`
          : `<button class="cb-act-btn" data-medit="${idx}">✎ Düzenle</button>`
        }
        <button class="cb-act-btn" data-mdel="${idx}">✕</button>
      </div>
    </div>`).join("");

  bindChatBubbleEvents(box);
  box.querySelectorAll("[data-mcopy]").forEach(b => b.onclick = () => copyText(sess.msgs[Number(b.dataset.mcopy)]?.content));
  box.querySelectorAll("[data-mspeak]").forEach(b => b.onclick = () => speakArbitraryText(sess.msgs[Number(b.dataset.mspeak)]?.content));
  box.querySelectorAll("[data-mdel]").forEach(b => b.onclick = () => {
    sess.msgs.splice(Number(b.dataset.mdel), 1);
    saveState(); renderChatFull();
  });
  box.querySelectorAll("[data-medit]").forEach(b => b.onclick = async () => {
    const i = Number(b.dataset.medit), msg = sess.msgs[i]; if(!msg) return;
    const edited = await showPromptSheet("Mesajı Düzenle", "Mesajın:", msg.content);
    if(edited !== null && edited.trim()){
      sess.msgs = sess.msgs.slice(0, i);
      $("#chatInput").value = edited.trim();
      sendChatMessage();
    }
  });
  box.querySelectorAll("[data-mregen]").forEach(b => b.onclick = () => {
    const i = Number(b.dataset.mregen);
    sess.msgs = sess.msgs.slice(0, i);
    saveState(); renderChatFull();
    streamAiReplyForSession(sess);
  });

  box.scrollTop = box.scrollHeight;
}

$("#cbSessionsBtn")?.addEventListener("click", () => { renderChatSessionsModal(); openModal("chatSessionsModal"); });
$("#cbRoleSelect")?.addEventListener("change", e => {
  const sess = ensureChatSession();
  sess.role = e.target.value;
  saveState();
  toast("Asistan rolü değiştirildi");
});

function createNewChat(){
  const S = getS(), id = "ch_" + uid();
  S.chats.unshift({ id, title: "Yeni Sohbet", role: $("#cbRoleSelect")?.value || "assistant", msgs: [] });
  activeChatId = id; saveState(); renderChatFull();
}
$("#newChatBtn")?.addEventListener("click", createNewChat);
$("#modalNewChatBtn")?.addEventListener("click", () => { createNewChat(); closeModal("chatSessionsModal"); });

$$("[data-cchip]").forEach(chip => chip.addEventListener("click", () => {
  const inp = $("#chatInput"); if(!inp) return;
  inp.value = chip.dataset.cchip.replace(/\\n/g, "\n") + inp.value;
  inp.focus();
}));

$("#chatImgBtn")?.addEventListener("click", () => $("#chatImgInput").click());
$("#chatImgInput")?.addEventListener("change", e => {
  const f = e.target.files?.[0]; if(!f) return;
  const fr = new FileReader();
  fr.onload = () => {
    pendingChatImg = fr.result;
    $("#chatAttachPrev").style.display = "block";
    $("#chatAttachPrev").innerHTML = `<div class="row"><img src="${pendingChatImg}" class="chat-img-prev"><button id="rmChatImgBtn" class="btn danger small">✕ Kaldır</button></div>`;
    $("#rmChatImgBtn").onclick = () => { pendingChatImg = ""; $("#chatAttachPrev").style.display = "none"; $("#chatAttachPrev").innerHTML = ""; };
  };
  fr.readAsDataURL(f);
});

$("#chatInput")?.addEventListener("input", e => {
  e.target.style.height = "auto";
  e.target.style.height = Math.min(110, e.target.scrollHeight) + "px";
});

$("#chatStopBtn")?.addEventListener("click", () => {
  if(chatAbortCtrl) chatAbortCtrl.abort();
});

async function streamAiReplyForSession(sess){
  const box = $("#chatBox");
  const emptyEl = box.querySelector(".cb-empty"); if(emptyEl) emptyEl.remove();

  const rowEl = document.createElement("div");
  rowEl.className = "cb-row ai";
  const bubbleEl = document.createElement("div");
  bubbleEl.className = "cb-bubble";
  bubbleEl.textContent = "⏳ Düşünüyor...";
  rowEl.appendChild(bubbleEl);
  box.appendChild(rowEl);
  box.scrollTop = box.scrollHeight;

  const sysPrompt = CHAT_ROLE_PROMPTS[sess.role || "assistant"] || CHAT_ROLE_PROMPTS.assistant;
  const apiMsgs = [{ role: "system", content: sysPrompt }];
  let hasImage = false;
  sess.msgs.slice(-14).forEach(m => {
    if(m.img){
      hasImage = true;
      apiMsgs.push({ role: m.role, content: [{ type: "text", text: m.content }, { type: "image_url", image_url: { url: m.img } }] });
    } else {
      apiMsgs.push({ role: m.role, content: m.content });
    }
  });

  chatAbortCtrl = new AbortController();
  $("#chatStopBtn").style.display = "inline-flex";
  $("#chatSendBtn").disabled = true;

  let accText = "";
  try{
    const full = await callAI(apiMsgs, {
      model: hasImage ? (getS().visionModel || getS().model) : getS().model,
      stream: true,
      signal: chatAbortCtrl.signal,
      onChunk: acc => {
        accText = acc;
        bubbleEl.innerHTML = renderMarkdownSafe(acc);
        box.scrollTop = box.scrollHeight;
      }
    });
    sess.msgs.push({ role: "assistant", content: full || accText });
    saveState();
    renderChatFull();
  }catch(e){
    if(e.name === "AbortError"){
      if(accText.trim()){
        sess.msgs.push({ role: "assistant", content: accText.trim() + " *(durduruldu)*" });
        saveState(); renderChatFull();
      } else bubbleEl.textContent = "⏹ Durduruldu.";
    } else {
      bubbleEl.textContent = "❌ Hata: " + e.message;
    }
  }finally{
    chatAbortCtrl = null;
    $("#chatStopBtn").style.display = "none";
    $("#chatSendBtn").disabled = false;
  }
}

async function sendChatMessage(){
  const inp = $("#chatInput"), txt = (inp?.value || "").trim();
  if(!txt && !pendingChatImg) return;
  const sess = ensureChatSession();
  if(!sess.msgs.length && txt) sess.title = txt.slice(0, 32);

  sess.msgs.push({ role: "user", content: txt || "Bu görseli incele.", img: pendingChatImg });
  inp.value = ""; inp.style.height = "auto";
  pendingChatImg = ""; $("#chatAttachPrev").style.display = "none"; $("#chatAttachPrev").innerHTML = "";
  saveState(); renderChatFull();
  await streamAiReplyForSession(sess);
}
$("#chatSendBtn")?.addEventListener("click", sendChatMessage);
$("#chatInput")?.addEventListener("keydown", e => {
  if(e.key === "Enter" && !e.shiftKey){ e.preventDefault(); sendChatMessage(); }
});

/* ===================== 9. GERÇEKÇİ ÇOK KATMANLI AMBİYANS MİKSERİ ===================== */
let ambCtx = null;
const activeAmbTracks = new Map();
let customAmbAudioEl = null;

function ensureAmbCtx(){
  const AC = window.AudioContext || window.webkitAudioContext;
  if(!ambCtx) ambCtx = new AC();
  if(ambCtx.state === "suspended") ambCtx.resume();
  return ambCtx;
}

/* Her ortam sesi için fiziksel çok katmanlı akustik sentezleyici (Düz gürültü değil, gerçekçi doku!) */
function createRealisticTrackBuffer(ctx, type){
  const sr = ctx.sampleRate;
  const seconds = 6;
  const len = sr * seconds;
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0), Rch = buf.getChannelData(1);

  let b0 = 0, b1 = 0, b2 = 0, lfoPhase = 0;
  let dropletEnv = 0, crackleEnv = 0, rumbleEnv = 0;

  for(let i = 0; i < len; i++){
    const wL = Math.random() * 2 - 1;
    const wR = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + wL * 0.028;
    b1 = 0.982 * b1 + wL * 0.036;
    b2 = 0.940 * b2 + wR * 0.052;
    const pink = (b0 + b1 + b2) * 0.35;

    let sampleL = 0, sampleR = 0;

    if(type === "rain"){
      // Yumuşak yağmur tabanı + gerçekçi su damlası mikro vuruşları
      if(Math.random() > 0.9965) dropletEnv = 0.45 + Math.random() * 0.45;
      dropletEnv *= 0.965;
      const drop = Math.sin(i * 0.19) * dropletEnv * 0.35;
      sampleL = pink * 0.55 + wL * 0.07 + drop;
      sampleR = pink * 0.52 + wR * 0.07 + drop * 0.8;
    } else if(type === "thunder"){
      // Derin uzak gök gürültüsü dalgalanması (Sub-bass swell)
      if(Math.random() > 0.99965) rumbleEnv = 1.0;
      rumbleEnv *= 0.99982;
      const swell = Math.sin((i / len) * Math.PI * 2) * 0.4 + 0.6;
      sampleL = b0 * (0.45 + rumbleEnv * 1.4) * swell;
      sampleR = b0 * (0.42 + rumbleEnv * 1.3) * swell;
    } else if(type === "fire"){
      // Sıcak şömine alevi + odun çıtırtısı (crackle impulses)
      if(Math.random() > 0.9972) crackleEnv = 0.6 + Math.random() * 0.4;
      crackleEnv *= 0.93;
      const pop = (wL * crackleEnv * 0.65);
      sampleL = b0 * 0.6 + pop;
      sampleR = b0 * 0.58 + pop * 0.85;
    } else if(type === "waves"){
      // Kıyıya vuran deniz dalgası ritmi (0.16 Hz yavaş dalga kabarması)
      lfoPhase += (2 * Math.PI * 0.166) / sr;
      const wave Crest = 0.25 + 0.75 * Math.pow((Math.sin(lfoPhase) + 1) * 0.5, 1.8);
      sampleL = (pink * 0.7 + wL * 0.05) * waveCrest;
      sampleR = (pink * 0.68 + wR * 0.05) * (0.3 + 0.7 * Math.pow((Math.sin(lfoPhase - 0.4) + 1) * 0.5, 1.8));
    } else if(type === "cafe"){
      // Sıcak mekan akustiği ve yumuşak uğultu modülasyonu
      const murmurMod = 0.65 + 0.35 * Math.sin(i * 0.0004) * Math.cos(i * 0.00017);
      sampleL = (b0 * 0.7 + b1 * 0.4) * murmurMod;
      sampleR = (b0 * 0.68 + b2 * 0.4) * murmurMod;
    } else {
      // Gece Ormanı & Yaprak Hışırtısı
      const windMod = 0.4 + 0.6 * Math.pow((Math.sin(i * 0.00018) + 1) * 0.5, 1.5);
      const cricket = (Math.sin(i * 0.62) * ((Math.sin(i * 0.0035) > 0.7) ? 0.04 : 0));
      sampleL = pink * windMod * 0.65 + cricket;
      sampleR = pink * windMod * 0.62 + cricket * 0.8;
    }

    // Sıfır tık sesi için 6000 örneklik pürüzsüz loop crossfade
    const fade = Math.min(1, i / 6000, (len - i) / 6000);
    L[i] = sampleL * fade;
    Rch[i] = sampleR * fade;
  }
  return buf;
}

async function toggleAmbTrack(type){
  const rowEl = $(`[data-ambtrack="${type}"]`);
  const volInput = $(`[data-ambvol="${type}"]`);
  const vol = Number(volInput?.value || 0.5);

  if(type === "custom"){
    if(customAmbAudioEl && !customAmbAudioEl.paused){
      customAmbAudioEl.pause();
      rowEl?.classList.remove("on");
      return;
    }
    const savedAudio = await mediaGet("custom_ambience_audio");
    if(!savedAudio){
      $("#ambFileInput")?.click();
      return;
    }
    if(!customAmbAudioEl){
      customAmbAudioEl = new Audio(savedAudio);
      customAmbAudioEl.loop = true;
    }
    customAmbAudioEl.volume = vol;
    customAmbAudioEl.play().catch(e => toast("Ses hatası: " + e.message));
    rowEl?.classList.add("on");
    return;
  }

  if(activeAmbTracks.has(type)){
    const tr = activeAmbTracks.get(type);
    try{ tr.src.stop(); tr.src.disconnect(); tr.gain.disconnect(); }catch{}
    activeAmbTracks.delete(type);
    rowEl?.classList.remove("on");
    if(!activeAmbTracks.size && ambCtx && ambCtx.state === "running"){
      ambCtx.suspend().catch(() => {});
    }
    return;
  }

  try{
    const ctx = ensureAmbCtx();
    const src = ctx.createBufferSource();
    src.buffer = createRealisticTrackBuffer(ctx, type);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    const freqMap = { rain: 1850, thunder: 160, fire: 1350, cafe: 540, waves: 920, forest: 1400 };
    filter.frequency.value = freqMap[type] || 1000;

    const gain = ctx.createGain();
    gain.gain.value = vol;

    src.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
    src.start();
    activeAmbTracks.set(type, { src, gain });
    rowEl?.classList.add("on");
  }catch(e){ toast("Ambiyans hatası: " + e.message); }
}

function stopAllAmbience(){
  for(const [k, tr] of activeAmbTracks.entries()){
    try{ tr.src.stop(); tr.src.disconnect(); }catch{}
  }
  activeAmbTracks.clear();
  if(customAmbAudioEl){ try{ customAmbAudioEl.pause(); }catch{} }
  if(ambCtx && ambCtx.state === "running") ambCtx.suspend().catch(() => {});
  $$(".amb-track").forEach(r => r.classList.remove("on"));
  toast("Tüm ambiyans sesleri kapatıldı");
}

$("#toolAmbienceBtn")?.addEventListener("click", () => openModal("ambienceModal"));
$("#ambStopAllBtn")?.addEventListener("click", stopAllAmbience);

$$("[data-ambbtn]").forEach(btn => btn.addEventListener("click", () => toggleAmbTrack(btn.dataset.ambbtn)));
$$("[data-ambvol]").forEach(inp => inp.addEventListener("input", e => {
  const type = inp.dataset.ambvol;
  const v = Number(e.target.value);
  if(type === "custom" && customAmbAudioEl) customAmbAudioEl.volume = v;
  const tr = activeAmbTracks.get(type);
  if(tr && tr.gain) tr.gain.gain.value = v;
}));

$("#ambUploadBtn")?.addEventListener("click", () => $("#ambFileInput")?.click());
$("#ambFileInput")?.addEventListener("change", e => {
  const f = e.target.files?.[0]; if(!f) return;
  const fr = new FileReader();
  fr.onload = async () => {
    await mediaPut("custom_ambience_audio", fr.result);
    if(customAmbAudioEl){ try{ customAmbAudioEl.pause(); }catch{} }
    customAmbAudioEl = new Audio(fr.result);
    customAmbAudioEl.loop = true;
    $("#ambCustomPlayBtn").textContent = "🎵 " + f.name.slice(0, 14);
    toggleAmbTrack("custom");
    toast("Özel ambiyans sesi kaydedildi ve başlatıldı!");
  };
  fr.readAsDataURL(f);
});

/* ===================== 10. KELİME KARTLARI (FLASHCARDS) ===================== */
let fcIdx = 0, fcFlipped = false;

function renderFlashcards(){
  const S = getS(), body = $("#fcBody"); if(!body) return;
  const cards = S.flashcards || [];
  if(!cards.length){
    body.innerHTML = `<div class="meta" style="margin-bottom:10px">Henüz kelime kartın yok. Okuyucuda metin seçerek veya aşağıdaki butonlarla ekleyebilirsin.</div>
      <div class="row">
        <button id="fcAddOne" class="btn primary grow">＋ Yeni Kart Ekle</button>
        <button id="fcImportGl" class="btn ok grow">🛡️ Sözlükten Aktar</button>
      </div>`;
  } else {
    fcIdx = ((fcIdx % cards.length) + cards.length) % cards.length;
    const c = cards[fcIdx];
    body.innerHTML = `
      <div id="fcCardBox" class="card" style="text-align:center;padding:28px 16px;cursor:pointer;background:var(--surface2)">
        <div class="meta">${fcIdx + 1} / ${cards.length} • Çevirmek için dokun</div>
        <div style="font-size:19px;font-weight:800;margin-top:10px;color:${fcFlipped ? "var(--ok)" : "var(--text)"}">${esc(fcFlipped ? c.back : c.front)}</div>
      </div>
      <div class="row">
        <button id="fcPrev" class="btn small">◀</button>
        <button id="fcSpeak" class="btn small">🔊</button>
        <button id="fcAddOne" class="btn primary small grow">＋ Ekle</button>
        <button id="fcDelOne" class="btn danger small">🗑️</button>
        <button id="fcNext" class="btn small">▶</button>
      </div>`;
    $("#fcCardBox").onclick = () => { fcFlipped = !fcFlipped; renderFlashcards(); };
    $("#fcPrev").onclick = () => { fcIdx--; fcFlipped = false; renderFlashcards(); };
    $("#fcNext").onclick = () => { fcIdx++; fcFlipped = false; renderFlashcards(); };
    $("#fcSpeak").onclick = () => speakArbitraryText(fcFlipped ? c.back : c.front);
    $("#fcDelOne").onclick = () => { S.flashcards.splice(fcIdx, 1); saveState(); renderFlashcards(); };
  }
  $("#fcAddOne") && ($("#fcAddOne").onclick = async () => {
    const f = await showPromptSheet("Yeni Kart", "Ön yüz (Yabancı kelime/terim):", ""); if(!f) return;
    const b = await showPromptSheet("Yeni Kart", "Arka yüz (Türkçe anlamı):", ""); if(!b) return;
    S.flashcards.push({ id: uid(), front: f.trim(), back: b.trim() }); saveState(); renderFlashcards();
  });
  $("#fcImportGl") && ($("#fcImportGl").onclick = () => {
    const gl = S.glossary || [];
    if(!gl.length) return toast("Terim Kalkanı sözlüğü boş");
    gl.forEach(g => S.flashcards.push({ id: uid(), front: g.src, back: g.tgt }));
    saveState(); renderFlashcards(); toast(`${gl.length} kart eklendi`);
  });
}
$("#toolFlashcardsBtn")?.addEventListener("click", () => { fcFlipped = false; renderFlashcards(); openModal("flashcardModal"); });

/* ===================== 11. SERİ WİKİ & KARAKTER ANALİZİ ===================== */
$("#rToolWikiBtn")?.addEventListener("click", async () => {
  closeModal("sheetTools");
  if(!R.chObj) return toast("Önce bir bölüm aç");
  const sample = (R.chObj.tr || R.chObj.orig || "").slice(0, 4500);
  showInfoSheet("🧠 Seri Wiki Analizi", "Karakterler, mekanlar ve özel terimler analiz ediliyor...");
  try{
    const res = await callAI([
      { role: "system", content: "Bu roman bölümündeki karakterleri, mekanları, güç/sistem terimlerini ve 3 cümlelik kısa özeti düzenli Türkçe maddeler halinde çıkar." },
      { role: "user", content: sample }
    ]);
    showInfoSheet(`🧠 Wiki — ${R.chObj.title || "Bölüm"}`, res, res);
  }catch(e){
    showInfoSheet("🧠 Wiki Hatası", e.message);
  }
});

/* ===================== BAŞLATMA ===================== */
updateVpnBtn(null);
updateLrBadge();
renderExtensionUI();
renderWatchlistAndNewBox();
populateTtsVoices();
renderChatFull();

setTimeout(() => { if((getS().watchlist || []).length) runWatchlistCheck(true); }, 6000);

})();
