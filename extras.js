(() => {
"use strict";

const C = window.CAI;
if(!C) return;

const {
  $, $$, esc, uid, sleep, toast, haptic, copyText, downloadBlob,
  openModal, closeModal, showInfoSheet, showPromptSheet, debugLog,
  getS, setS, saveState, callAI, splitChunks, langName,
  dbAll, dbGet, dbPut, dbDel, chGet, chPut, chList,
  openRealBrowser, renderLibrary, openBookReader, loadAndRenderChapter,
  renderCurrentChapter, renderGlossary, renderSettingsUI, switchView, R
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
  try{ return new URL(href, base).href; }catch{ return href || ""; }
}

function timeAgoTr(ts){
  const diff = Math.max(0, Math.floor((Date.now() - (ts || Date.now())) / 1000));
  if(diff < 60) return "az önce";
  if(diff < 3600) return `${Math.floor(diff / 60)} dk önce`;
  if(diff < 86400) return `${Math.floor(diff / 3600)} sa önce`;
  return `${Math.floor(diff / 86400)} gün önce`;
}

/* ===================== 1. ADGUARD VPN & UYGULAMA KISAYOLLARI ===================== */
function updateVpnBtn(forcedState = null){
  const btn = $("#vpnToggleBtn"); if(!btn) return;
  const on = forcedState !== null ? !!forcedState : (isNative() && window.AndroidBridge.isVpnRunning && window.AndroidBridge.isVpnRunning());
  btn.textContent = on ? "🛡️ VPN Açık" : "🛡️ AdGuard VPN";
  btn.classList.toggle("primary", !!on);
  btn.classList.toggle("ok", !on);
}
window.CAI_updateVpnBtn = () => updateVpnBtn(null);
window.__onVpnStateChanged = running => updateVpnBtn(!!running);

$("#vpnToggleBtn")?.addEventListener("click", () => {
  if(!isNative() || !window.AndroidBridge.toggleAdVpn) return toast("AdGuard VPN sadece Android APK içinde çalışır!");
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
    // Bionic <b> etiketlerini koruyarak tırnak içlerini renklendir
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

/* ===================== 3. LITEROUTER CANLI MALİYET TARAYICISI ===================== */
function updateLrBadge(){
  const S = getS(), badge = $("#lrCostBadge"); if(!badge) return;
  const active = (S.model || "").toLowerCase();
  const match = (S.lrCosts || []).find(x =>
    x.id.toLowerCase() === active ||
    active.includes(x.id.toLowerCase()) ||
    x.id.toLowerCase().includes(active.split("/").pop() || "___")
  );
  if(match){
    badge.textContent = `💰 ${match.mult || match.price || "?"}`;
    badge.title = `${match.id}: ${match.mult || ""} ${match.price || ""}`;
  } else {
    badge.textContent = S.lrCosts?.length ? `💰 ${S.lrCosts.length} model` : "💰 Tara";
  }
}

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
        <div class="meta">${esc(m.price || m.mult || "Fiyat bilgisi")}</div>
      </div>
      <button class="btn small ${isAct ? "ok" : "primary"}" data-picklr="${esc(m.id)}">${isAct ? "Aktif" : "Seç"}</button>
      <button class="btn small" data-pickfast="${esc(m.id)}" title="Hızlı Model Yap">⚡</button>
    </div>`;
  }).join("");

  listEl.querySelectorAll("[data-picklr]").forEach(b => b.onclick = () => {
    const S = getS(); S.model = b.dataset.picklr; saveState();
    renderSettingsUI(); updateLrBadge(); renderLrCosts();
    toast("Ana model seçildi: " + S.model);
  });
  listEl.querySelectorAll("[data-pickfast]").forEach(b => b.onclick = () => {
    const S = getS(); S.fastModel = b.dataset.pickfast; saveState();
    renderSettingsUI(); toast("Hızlı model seçildi: " + S.fastModel);
  });
}
window.CAI_renderLrCosts = renderLrCosts;
$("#lrCostBadge")?.addEventListener("click", () => { haptic("light"); switchView("costs"); renderLrCosts(); });
$("#lrSearch")?.addEventListener("input", renderLrCosts);
$("#lrSort")?.addEventListener("change", renderLrCosts);

$("#lrScanBtn")?.addEventListener("click", async () => {
  const S = getS(), st = $("#lrStatus");
  st.textContent = "🔄 LiteRouter modelleri taranıyor...";
  try{
    const r = await fetch(`${(S.baseUrl || "https://api.literouter.com/v1").replace(/\/+$/, "")}/models`, {
      headers: S.apiKey ? { Authorization: `Bearer ${S.apiKey}` } : {}
    });
    const j = await r.json();
    const list = (j.data || []).map(x => {
      const pIn = x.pricing?.prompt ? Number(x.pricing.prompt) * 1e6 : null;
      const pOut = x.pricing?.completion ? Number(x.pricing.completion) * 1e6 : null;
      const numCost = pIn !== null ? pIn : (x.multiplier ?? 999);
      const price = pIn !== null ? `$${pIn.toFixed(2)} / $${(pOut || 0).toFixed(2)} (1M)` : (x.multiplier ? `${x.multiplier}x` : "Ücretsiz / Standart");
      return { id: x.id, price, mult: x.multiplier ? `${x.multiplier}x` : (pIn === 0 ? "Ücretsiz" : ""), numCost };
    });
    S.lrCosts = list; S.lrLastScan = Date.now();
    if(list.length) S.models = list.map(x => x.id).sort();
    saveState(); updateLrBadge(); renderLrCosts();
    toast(`${list.length} model tarandı!`);
  }catch(e){ st.textContent = "❌ Tarama hatası: " + e.message; }
});

/* ===================== 4. KELIVO / LNREADER NOVEL EXTENSION REPO SİSTEMİ ===================== */
const BUILTIN_EXTENSIONS = [
  {
    id: "novelbin", name: "NovelBin", lang: "EN", icon: "📘", baseUrl: "https://novelbin.com",
    searchUrl: "https://novelbin.com/search?keyword={q}",
    searchItem: ".list-novel .row, .archive .row",
    searchTitle: ".novel-title a, h3 a",
    searchCover: "img",
    detailTitle: "h3.title, h1",
    detailAuthor: ".info a[href*='author'], .author",
    detailSummary: ".desc-text, .summary",
    detailCover: ".book img, .books img",
    chapterLink: "#list-chapter a, .list-chapter a, ul.list-chapter li a",
    contentSel: "#chr-content, .chr-c, .chapter-content"
  },
  {
    id: "royalroad", name: "RoyalRoad", lang: "EN", icon: "👑", baseUrl: "https://www.royalroad.com",
    searchUrl: "https://www.royalroad.com/fictions/search?title={q}",
    searchItem: ".fiction-list-item",
    searchTitle: "h2.fiction-title a",
    searchCover: "img",
    detailTitle: "h1",
    detailAuthor: "h4 a",
    detailSummary: ".description",
    detailCover: ".cover-art-container img",
    chapterLink: "table#chapters tbody tr td:first-child a",
    contentSel: ".chapter-inner, .chapter-content"
  },
  {
    id: "novelfull", name: "NovelFull", lang: "EN", icon: "📗", baseUrl: "https://novelfull.com",
    searchUrl: "https://novelfull.com/search?keyword={q}",
    searchItem: ".list-truyen .row",
    searchTitle: ".truyen-title a, h3 a",
    searchCover: "img",
    detailTitle: "h3.title, h1",
    detailAuthor: ".info a[href*='author']",
    detailSummary: ".desc-text",
    detailCover: ".book img",
    chapterLink: ".list-chapter li a",
    contentSel: "#chapter-content, .chapter-c"
  },
  {
    id: "tr_novel_genel", name: "Genel Web Novel (TR/EN)", lang: "TR/EN", icon: "🌐", baseUrl: "https://www.google.com",
    searchUrl: "https://www.google.com/search?q={q}+web+novel+chapter+1",
    searchItem: "div.g, article",
    searchTitle: "a h3, h2 a, a",
    searchCover: "img",
    detailTitle: "h1, .post-title",
    detailAuthor: ".author-content, .author",
    detailSummary: ".summary__content, .description, .entry-content p",
    detailCover: ".summary_image img, meta[property='og:image']",
    chapterLink: ".wp-manga-chapter a, .chapter-list a, a[href*='chapter'], a[href*='bolum']",
    contentSel: ".reading-content, .chapter-content, .entry-content, article"
  }
];

function getAllExtensions(){
  const S = getS();
  const custom = S.installedExts || [];
  const map = new Map();
  BUILTIN_EXTENSIONS.forEach(e => map.set(e.id, { ...e, builtIn: true }));
  custom.forEach(e => map.set(e.id, e));
  return [...map.values()];
}

function renderExtensionUI(){
  const S = getS(), exts = getAllExtensions();
  const sel = $("#extSearchSource");
  if(sel){
    const prev = sel.value;
    sel.innerHTML = exts.map(e => `<option value="${esc(e.id)}">${esc(e.icon || "📚")} ${esc(e.name)} (${esc(e.lang || "EN")})</option>`).join("");
    if(prev && exts.some(e => e.id === prev)) sel.value = prev;
  }

  const repoList = $("#repoList");
  if(repoList){
    const repos = S.repos || [];
    repoList.innerHTML = repos.length ? repos.map(r => `
      <div class="ext-item">
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:12.5px">${esc(r.name || "Özel Repo")}</div>
          <div class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.url)} (${r.count || 0} kaynak)</div>
        </div>
        <button class="btn danger small" data-delrepo="${esc(r.url)}">✕</button>
      </div>`).join("") : `<div class="meta">Dahili Kelivo/LNReader kaynakları aktif. İstersen dışarıdan JSON repo URL'si ekleyebilirsin.</div>`;
    repoList.querySelectorAll("[data-delrepo]").forEach(b => b.onclick = () => {
      S.repos = (S.repos || []).filter(x => x.url !== b.dataset.delrepo);
      saveState(); renderExtensionUI(); toast("Repo kaldırıldı");
    });
  }

  const extList = $("#extList");
  if(extList){
    extList.innerHTML = exts.map(e => `
      <div class="ext-item">
        <div class="ext-ico">${esc(e.icon || "📖")}</div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:750;font-size:13px">${esc(e.name)} <span class="meta">[${esc(e.lang || "EN")}]</span></div>
          <div class="meta">${esc(e.baseUrl || e.repoUrl || "")}</div>
        </div>
        ${e.builtIn
          ? `<span class="update-badge">Dahili</span>`
          : `<button class="btn danger small" data-delext="${esc(e.id)}">Kaldır</button>`
        }
      </div>`).join("");
    extList.querySelectorAll("[data-delext]").forEach(b => b.onclick = () => {
      S.installedExts = (S.installedExts || []).filter(x => x.id !== b.dataset.delext);
      saveState(); renderExtensionUI(); toast("Eklenti kaldırıldı");
    });
  }
}

async function importRepoFromUrl(url){
  const cleanUrl = (url || "").trim();
  if(!cleanUrl.startsWith("http")) return toast("Geçerli bir https:// JSON repo URL'si gir");
  toast("Repo indiriliyor...");
  try{
    const txt = await fetchUrlText(cleanUrl);
    const data = JSON.parse(txt);
    const arr = Array.isArray(data) ? data : (data.extensions || data.plugins || data.sources || []);
    if(!arr.length) throw new Error("Repo içinde geçerli kaynak listesi bulunamadı");
    const S = getS();
    let added = 0;
    for(const item of arr.slice(0, 60)){
      if(!item.name && !item.id) continue;
      const extObj = {
        id: item.id || "ext_" + uid(),
        name: item.name || item.id,
        lang: item.lang || "EN",
        icon: item.icon && item.icon.length <= 4 ? item.icon : "🧩",
        baseUrl: item.baseUrl || item.site || "",
        searchUrl: item.searchUrl || ((item.site || "").replace(/\/+$/, "") + "/?s={q}&post_type=wp-manga"),
        searchItem: item.searchItem || ".c-tabs-item__content, .list-novel .row, article",
        searchTitle: item.searchTitle || "h3 a, h2 a, .post-title a",
        searchCover: item.searchCover || "img",
        detailTitle: item.detailTitle || "h1, .post-title",
        detailAuthor: item.detailAuthor || ".author-content, .author",
        detailSummary: item.detailSummary || ".summary__content, .desc-text, .description",
        detailCover: item.detailCover || ".summary_image img, .book img",
        chapterLink: item.chapterLink || ".wp-manga-chapter a, .list-chapter a, a[href*='chapter']",
        contentSel: item.contentSel || ".reading-content, .chapter-content, #chr-content, article",
        repoUrl: cleanUrl
      };
      S.installedExts = [extObj, ...(S.installedExts || []).filter(x => x.id !== extObj.id)];
      added++;
    }
    S.repos = [{ url: cleanUrl, name: data.name || new URL(cleanUrl).hostname, count: added, ts: Date.now() }, ...(S.repos || []).filter(r => r.url !== cleanUrl)];
    saveState(); renderExtensionUI();
    toast(`${added} kaynak eklendi!`);
  }catch(e){ toast("Repo hatası: " + e.message); }
}

$("#addRepoBtn")?.addEventListener("click", () => {
  importRepoFromUrl($("#repoUrlInput").value);
  $("#repoUrlInput").value = "";
});
$("#extRefreshAllBtn")?.addEventListener("click", async () => {
  const repos = [...(getS().repos || [])];
  if(!repos.length) return toast("Yenilenecek özel repo yok");
  for(const r of repos) await importRepoFromUrl(r.url);
});

/* Roman Arama & Detay */
let activeNovelDetail = null;

$("#extSearchBtn")?.addEventListener("click", runExtensionSearch);
$("#extSearchInput")?.addEventListener("keydown", e => { if(e.key === "Enter") runExtensionSearch(); });

async function runExtensionSearch(){
  const q = ($("#extSearchInput")?.value || "").trim();
  if(!q) return toast("Aranacak roman adını yaz");
  const extId = $("#extSearchSource")?.value;
  const ext = getAllExtensions().find(e => e.id === extId) || BUILTIN_EXTENSIONS[0];
  const st = $("#extSearchStatus"), grid = $("#extSearchResults");
  st.textContent = `🔍 ${ext.name} üzerinde aranıyor...`;
  grid.innerHTML = "";

  try{
    const url = ext.searchUrl.replace("{q}", encodeURIComponent(q));
    const info = await fetchUrlInfo(url);
    if(info.protected){
      st.textContent = "⚠️ Site Cloudflare korumalı. Tarayıcıda açıp doğruladıktan sonra tekrar dene.";
      return;
    }
    const doc = new DOMParser().parseFromString(info.html || "", "text/html");
    const items = [...doc.querySelectorAll(ext.searchItem)].slice(0, 24);
    const results = [];
    for(const el of items){
      const a = el.querySelector(ext.searchTitle) || el.querySelector("a[href]");
      if(!a) continue;
      const href = resolveAbsUrl(a.getAttribute("href"), info.finalUrl || ext.baseUrl);
      const title = (a.textContent || a.getAttribute("title") || "").replace(/\s+/g, " ").trim();
      const img = el.querySelector(ext.searchCover);
      const cover = img ? resolveAbsUrl(img.getAttribute("data-src") || img.getAttribute("src") || "", info.finalUrl || ext.baseUrl) : "";
      if(title && href.startsWith("http")) results.push({ title, url: href, cover, ext });
    }
    if(!results.length){
      st.textContent = "Sonuç bulunamadı. Farklı bir kaynak seçebilir veya Tarayıcıdan açabilirsin.";
      return;
    }
    st.textContent = `✅ ${results.length} roman bulundu (${ext.name})`;
    grid.innerHTML = results.map((r, i) => `
      <div class="book-card" data-novidx="${i}">
        <div class="book-cover">${r.cover ? `<img src="${esc(r.cover)}" loading="lazy" alt="">` : "📘"}</div>
        <div class="book-meta"><div class="book-title">${esc(r.title)}</div><div class="book-sub"><span>${esc(ext.name)}</span></div></div>
      </div>`).join("");
    grid.querySelectorAll("[data-novidx]").forEach(c => c.onclick = () => openNovelDetail(results[Number(c.dataset.novidx)]));
  }catch(e){ st.textContent = "❌ Arama hatası: " + e.message; }
}

async function openNovelDetail(item){
  $("#ndTitle").textContent = item.title;
  $("#ndCover").src = item.cover || "";
  $("#ndAuthor").textContent = "Yükleniyor...";
  $("#ndSummary").textContent = "Bölüm listesi ve özet çekiliyor...";
  $("#ndChapterList").innerHTML = "";
  $("#ndChaptersMeta").textContent = "";
  openModal("novelDetailModal");

  try{
    const info = await fetchUrlInfo(item.url);
    const doc = new DOMParser().parseFromString(info.html || "", "text/html");
    const ext = item.ext;
    const title = doc.querySelector(ext.detailTitle)?.textContent?.trim() || item.title;
    const author = doc.querySelector(ext.detailAuthor)?.textContent?.trim() || ext.name;
    const summary = doc.querySelector(ext.detailSummary)?.textContent?.replace(/\s+/g, " ").trim() || "Özet bulunamadı.";
    const covEl = doc.querySelector(ext.detailCover);
    const cover = covEl ? resolveAbsUrl(covEl.getAttribute("content") || covEl.getAttribute("data-src") || covEl.getAttribute("src") || "", info.finalUrl || item.url) : item.cover;

    const seen = new Set(), chapters = [];
    doc.querySelectorAll(ext.chapterLink).forEach(a => {
      const href = resolveAbsUrl(a.getAttribute("href"), info.finalUrl || item.url);
      const t = (a.textContent || "").replace(/\s+/g, " ").trim();
      if(href.startsWith("http") && t && !seen.has(href)){ seen.add(href); chapters.push({ title: t, url: href }); }
    });

    activeNovelDetail = { title, author, summary, cover, url: item.url, ext, chapters };
    $("#ndTitle").textContent = title;
    if(cover) $("#ndCover").src = cover;
    $("#ndAuthor").textContent = `Yazar: ${author} • ${ext.name}`;
    $("#ndSummary").textContent = summary.slice(0, 600);
    $("#ndChaptersMeta").textContent = `Toplam ${chapters.length} bölüm bulundu`;
    $("#ndChapterList").innerHTML = chapters.slice(0, 120).map((c, i) => `
      <div class="ext-item" style="padding:7px 10px"><div style="flex:1;font-size:12px">${i + 1}. ${esc(c.title)}</div></div>`).join("");
  }catch(e){ $("#ndSummary").textContent = "Detay alınamadı: " + e.message; }
}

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
  const countStr = await showPromptSheet("Kütüphaneye İndir", `Kaç bölüm indirilsin? (Toplam ${activeNovelDetail.chapters.length})`, String(Math.min(20, activeNovelDetail.chapters.length)));
  if(!countStr) return;
  const count = Math.max(1, Math.min(activeNovelDetail.chapters.length, Number(countStr) || 10));
  closeModal("novelDetailModal");
  switchView("library");

  DLQ.active = true; DLQ.paused = false; DLQ.cancelled = false;
  const bookId = "bk_" + uid();
  const downloaded = [];
  const targets = activeNovelDetail.chapters.slice(0, count);

  for(let i = 0; i < targets.length; i++){
    while(DLQ.paused && !DLQ.cancelled) await sleep(250);
    if(DLQ.cancelled) break;
    updateDlQueueUI(`İndiriliyor (${i + 1}/${targets.length}): ${activeNovelDetail.title}`, true);
    try{
      const info = await fetchUrlInfo(targets[i].url);
      const doc = new DOMParser().parseFromString(info.html || "", "text/html");
      const root = doc.querySelector(activeNovelDetail.ext.contentSel) || doc.querySelector("article,main,.chapter-content,.entry-content") || doc.body;
      root.querySelectorAll("script,style,nav,aside,.ads").forEach(e => e.remove());
      const paras = [...root.querySelectorAll("p")].map(p => p.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
      const orig = paras.length ? paras.join("\n\n") : (root.innerText || "").trim();
      if(orig.length > 30) downloaded.push({ title: targets[i].title, orig, tr: "", read: false });
    }catch{}
    await sleep(320);
  }

  DLQ.active = false; updateDlQueueUI("", false);
  if(downloaded.length){
    await dbPut({
      id: bookId, title: activeNovelDetail.title, author: activeNovelDetail.author,
      cover: activeNovelDetail.cover, sourceUrl: activeNovelDetail.url, status: "reading",
      tags: [activeNovelDetail.ext.name], type: "text", createdAt: Date.now(), lastRead: Date.now(),
      progress: { chIdx: 0, pageIdx: 0, scrollPct: 0 }, chapters: downloaded
    });
    renderLibrary();
    toast(`✅ ${activeNovelDetail.title} (${downloaded.length} bölüm) eklendi!`);
  } else toast("Bölümler indirilemedi");
});

$("#ndWatchBtn")?.addEventListener("click", () => {
  if(!activeNovelDetail) return;
  addSeriesToWatchlist(activeNovelDetail.title, activeNovelDetail.url, activeNovelDetail.cover, activeNovelDetail.chapters);
  toast("🔔 Yeni bölüm takibine eklendi!");
});

/* ===================== 5. GELİŞMİŞ YENİ BÖLÜMLER KUTUCUĞU & BİLDİRİMLER ===================== */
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

  // Kütüphane üstündeki "Yeni Bölümler" kutucuğu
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

  // Keşfet -> Güncellemeler sekmesi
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

  // Bildirim rozeti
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
    <div class="ext-item" data-nurl="${esc(n.url || "")}" style="cursor:pointer">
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

    // Sonraki bölüm linkini bul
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
    await sleep(350);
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

/* ===================== 7. HİBRİT TTS YÖNETİCİSİ (TR + TIKTOK + CAPCUT + OPENAI + CİHAZ) ===================== */
const TTS_VOICES = {
  google_tr: [
    { id: "tr", name: "🇹🇷 Türkçe (Doğal Kadın — Önerilen)" },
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
    { id: "kr_002", name: "🎵 TikTok Korece (KR Erkek)" },
    { id: "de_001", name: "🎵 TikTok Almanca (DE Kadın)" }
  ],
  openai: [
    { id: "nova", name: "✨ Nova (Doğal Kadın — Türkçe Uyumlu)" },
    { id: "alloy", name: "✨ Alloy (Dengeli)" },
    { id: "onyx", name: "✨ Onyx (Kalın Erkek)" },
    { id: "shimmer", name: "✨ Shimmer (Yumuşak)" }
  ],
  custom: [
    { id: "tr_female", name: "🔧 Özel Sunucu — Türkçe Kadın" },
    { id: "tr_male", name: "🔧 Özel Sunucu — Türkçe Erkek" },
    { id: "default", name: "🔧 Sunucu Varsayılanı" }
  ],
  system: []
};

const TTS = { playing: false, paused: false, queue: [], idx: 0, uttId: "", sleepTimer: null };

function populateTtsVoices(){
  const S = getS(), eng = S.tts?.engine || "google_tr", sel = $("#rTtsVoice");
  if(!sel) return;
  let list = TTS_VOICES[eng] || [];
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
  $("#rTtsRate") && ($("#rTtsRate").value = S.tts.rate || 1.0);
  $("#lblTtsRate") && ($("#lblTtsRate").textContent = (S.tts.rate || 1.0).toFixed(2));
  $("#rTtsPitch") && ($("#rTtsPitch").value = S.tts.pitch || 1.0);
  $("#lblTtsPitch") && ($("#lblTtsPitch").textContent = (S.tts.pitch || 1.0).toFixed(2));
  $("#rTtsAutoNext") && ($("#rTtsAutoNext").checked = S.tts.autoNext !== false);
}

function updateTtsControlsUI(){
  const btn = $("#ttsPlayPauseBtn");
  if(btn) btn.textContent = TTS.playing ? (TTS.paused ? "▶ Devam" : "⏸ Duraklat") : "▶ Başlat";
  if(isNative() && window.AndroidBridge.updateMediaNotif){
    if(TTS.playing){
      window.AndroidBridge.updateMediaNotif(true, R.book?.title || "Çevirmen AI", `${R.chObj?.title || "Sesli Okuma"} (${TTS.idx + 1}/${TTS.queue.length})`, !TTS.paused);
    } else {
      window.AndroidBridge.updateMediaNotif(false, "", "", false);
    }
  }
}

function highlightTtsParagraph(idx){
  $$("#rBody p.tts-active").forEach(p => p.classList.remove("tts-active"));
  const p = $(`#rBody p[data-pidx="${idx}"]`);
  if(p){ p.classList.add("tts-active"); p.scrollIntoView({ behavior: "smooth", block: "center" }); }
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
    if(getS().tts.autoNext && R.book && R.chIdx + 1 < R.chaptersMeta.length){
      loadAndRenderChapter(R.chIdx + 1, 0).then(() => setTimeout(() => startReaderTts(0), 500));
    } else stopTts();
    return;
  }
  TTS.idx = i;
  const item = TTS.queue[i];
  highlightTtsParagraph(item.pidx);
  const S = getS(), eng = S.tts.engine || "google_tr", voice = S.tts.voice || "", rate = Number(S.tts.rate || 1.0), pitch = Number(S.tts.pitch || 1.0);
  if($("#rTtsStatus")) $("#rTtsStatus").textContent = `🔊 Okunuyor (${i + 1}/${TTS.queue.length})`;
  updateTtsControlsUI();

  const uttId = "u_" + uid();
  TTS.uttId = uttId;

  if(isNative() && window.AndroidBridge.speakNativeTts){
    window.AndroidBridge.speakNativeTts(uttId, item.text, eng, voice, rate, pitch);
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
    // Hata olursa cihaz TTS'ine otomatik yedekle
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

function startReaderTts(startIdx = 0){
  if(!R.chObj) return toast("Okunacak bölüm yok");
  const raw = (S_text => S_text)(getS().reader.transMode !== "orig" && R.chObj.tr ? R.chObj.tr : R.chObj.orig);
  const paras = String(raw || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
  if(!paras.length) return toast("Seslendirilecek metin yok");

  TTS.queue = [];
  paras.forEach((p, pidx) => {
    // Uzun paragrafları cümlelere böl (TikTok/Google TTS 240 karakter sınırı için)
    const sentences = p.match(/[^.!?]+[.!?]*/g) || [p];
    let buf = "";
    for(const s of sentences){
      if((buf + " " + s).length > 210 && buf){ TTS.queue.push({ pidx, text: buf.trim() }); buf = s; }
      else buf += (buf ? " " : "") + s;
    }
    if(buf.trim()) TTS.queue.push({ pidx, text: buf.trim() });
  });

  TTS.playing = true; TTS.paused = false;
  speakQueueIndex(startIdx);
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

/* Metin Çeviri sekmesindeki "🔊 Dinle" butonu */
$("#speakOutBtn")?.addEventListener("click", () => {
  const txt = $("#outBox")?.textContent?.trim();
  if(!txt) return toast("Dinlenecek çeviri yok");
  if(TTS.playing){ stopTts(); return; }
  TTS.queue = splitChunks(txt, 210).map((t, i) => ({ pidx: i, text: t }));
  TTS.playing = true; TTS.paused = false;
  speakQueueIndex(0);
});

/* ===================== 8. TİTREMESİZ AI SOHBET ===================== */
let activeChatId = null, pendingChatImg = "";

function ensureChatSession(){
  const S = getS();
  if(!S.chats || !S.chats.length){
    S.chats = [{ id: "ch_" + uid(), title: "Yeni Sohbet", msgs: [] }];
    saveState();
  }
  if(!activeChatId || !S.chats.some(c => c.id === activeChatId)) activeChatId = S.chats[0].id;
  return S.chats.find(c => c.id === activeChatId);
}

function renderChatSessions(){
  const S = getS(), sel = $("#chatSessionSelect"); if(!sel) return;
  ensureChatSession();
  sel.innerHTML = S.chats.map(c => `<option value="${esc(c.id)}">${esc(c.title)}</option>`).join("");
  sel.value = activeChatId;
}

function renderChatFull(){
  const sess = ensureChatSession(), box = $("#chatBox"); if(!box) return;
  renderChatSessions();
  if(!sess.msgs.length){
    box.innerHTML = `<div class="meta" style="text-align:center;margin:auto;padding:24px">Merhaba! Çeviri, dilbilgisi, roman analizi veya herhangi bir konuda sorabilirsin.</div>`;
    return;
  }
  box.innerHTML = sess.msgs.map(m => `
    <div class="msg ${m.role === "user" ? "user" : "ai"}">
      ${m.img ? `<img src="${m.img}" class="chat-img-prev">` : ""}
      <div>${esc(m.content)}</div>
    </div>`).join("");
  box.scrollTop = box.scrollHeight;
}

$("#chatSessionSelect")?.addEventListener("change", e => { activeChatId = e.target.value; renderChatFull(); });
$("#newChatBtn")?.addEventListener("click", () => {
  const S = getS(), id = "ch_" + uid();
  S.chats.unshift({ id, title: "Sohbet " + (S.chats.length + 1), msgs: [] });
  activeChatId = id; saveState(); renderChatFull();
});
$("#delChatBtn")?.addEventListener("click", () => {
  const S = getS();
  S.chats = S.chats.filter(c => c.id !== activeChatId);
  activeChatId = null; saveState(); renderChatFull();
});
$("#chatImgBtn")?.addEventListener("click", () => $("#chatImgInput").click());
$("#chatImgInput")?.addEventListener("change", e => {
  const f = e.target.files?.[0]; if(!f) return;
  const fr = new FileReader();
  fr.onload = () => {
    pendingChatImg = fr.result;
    $("#chatAttachPrev").style.display = "block";
    $("#chatAttachPrev").innerHTML = `<img src="${pendingChatImg}" class="chat-img-prev">`;
  };
  fr.readAsDataURL(f);
});

async function sendChatMessage(){
  const inp = $("#chatInput"), txt = (inp?.value || "").trim();
  if(!txt && !pendingChatImg) return;
  const sess = ensureChatSession(), box = $("#chatBox");
  if(!sess.msgs.length && txt) sess.title = txt.slice(0, 26);

  const userMsg = { role: "user", content: txt || "Bu görseli incele.", img: pendingChatImg };
  sess.msgs.push(userMsg);
  inp.value = ""; pendingChatImg = ""; $("#chatAttachPrev").style.display = "none"; $("#chatAttachPrev").innerHTML = "";
  saveState(); renderChatFull();

  // Titremesiz canlı akış balonu (tüm sohbeti yeniden çizmez!)
  const aiEl = document.createElement("div");
  aiEl.className = "msg ai";
  aiEl.textContent = "⏳ Düşünüyor...";
  box.appendChild(aiEl);
  box.scrollTop = box.scrollHeight;

  const apiMsgs = [{ role: "system", content: "Sen Çevirmen AI'sın. Türkçe konuşan, yardımsever, net ve akıcı bir yapay zeka asistanısın." }];
  sess.msgs.slice(-12).forEach(m => {
    if(m.img){
      apiMsgs.push({ role: m.role, content: [{ type: "text", text: m.content }, { type: "image_url", image_url: { url: m.img } }] });
    } else {
      apiMsgs.push({ role: m.role, content: m.content });
    }
  });

  try{
    const full = await callAI(apiMsgs, {
      model: userMsg.img ? (getS().visionModel || getS().model) : getS().model,
      stream: true,
      onChunk: acc => { aiEl.textContent = acc; box.scrollTop = box.scrollHeight; }
    });
    aiEl.textContent = full;
    sess.msgs.push({ role: "assistant", content: full });
    saveState();
  }catch(e){
    aiEl.textContent = "❌ Hata: " + e.message;
  }
}
$("#chatSendBtn")?.addEventListener("click", sendChatMessage);
$("#chatInput")?.addEventListener("keydown", e => { if(e.key === "Enter"){ e.preventDefault(); sendChatMessage(); } });

/* ===================== 9. PÜRÜZSÜZ AMBİYANS SESLERİ (CROSSFADE + SUSPEND) ===================== */
let ambCtx = null, ambGain = null, ambSrc = null;

function stopAmbience(){
  if(ambSrc){ try{ ambSrc.stop(); ambSrc.disconnect(); }catch{} ambSrc = null; }
  if(ambCtx && ambCtx.state === "running") ambCtx.suspend().catch(() => {});
}

function startAmbience(type){
  stopAmbience();
  if(type === "off") return toast("Ambiyans kapatıldı");
  try{
    const AC = window.AudioContext || window.webkitAudioContext;
    if(!ambCtx) ambCtx = new AC();
    if(ambCtx.state === "suspended") ambCtx.resume();

    const sr = ambCtx.sampleRate, len = sr * 4;
    const buf = ambCtx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for(let i = 0; i < len; i++){
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      let s = type === "rain" ? (b0 + b1 + b2 + w * 0.12) * 0.35 : (type === "fire" ? (b0 * 1.4 + (Math.random() > 0.9985 ? w * 0.9 : 0)) * 0.4 : (b0 + b1) * 0.45);
      // Başlangıç ve bitişte 4000 örneklik yumuşak crossfade (tık sesi sıfır)
      const fade = Math.min(1, i / 4000, (len - i) / 4000);
      data[i] = s * fade;
    }

    const src = ambCtx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const filter = ambCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = type === "rain" ? 1400 : (type === "fire" ? 650 : 420);

    ambGain = ambCtx.createGain();
    ambGain.gain.value = Number($("#ambVolume")?.value || 0.35);
    src.connect(filter); filter.connect(ambGain); ambGain.connect(ambCtx.destination);
    src.start(); ambSrc = src;
    toast(`Ambiyans açık: ${type === "rain" ? "Yağmur" : type === "fire" ? "Şömine" : "Gece Rüzgarı"}`);
  }catch(e){ toast("Ses başlatılamadı: " + e.message); }
}

$("#toolAmbienceBtn")?.addEventListener("click", () => openModal("ambienceModal"));
$$("[data-amb]").forEach(b => b.addEventListener("click", () => startAmbience(b.dataset.amb)));
$("#ambVolume")?.addEventListener("input", e => { if(ambGain) ambGain.gain.value = Number(e.target.value); });

/* ===================== 10. KELİME KARTLARI (FLASHCARDS) ===================== */
let fcIdx = 0, fcFlipped = false;

function renderFlashcards(){
  const S = getS(), body = $("#fcBody"); if(!body) return;
  const cards = S.flashcards || [];
  if(!cards.length){
    body.innerHTML = `<div class="meta" style="margin-bottom:10px">Henüz kelime kartın yok.</div>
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
        <button id="fcAddOne" class="btn primary small grow">＋ Ekle</button>
        <button id="fcDelOne" class="btn danger small">🗑️</button>
        <button id="fcNext" class="btn small">▶</button>
      </div>`;
    $("#fcCardBox").onclick = () => { fcFlipped = !fcFlipped; renderFlashcards(); };
    $("#fcPrev").onclick = () => { fcIdx--; fcFlipped = false; renderFlashcards(); };
    $("#fcNext").onclick = () => { fcIdx++; fcFlipped = false; renderFlashcards(); };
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

// Uygulama açıldıktan 6 saniye sonra sessizce yeni bölüm kontrolü yap
setTimeout(() => { if((getS().watchlist || []).length) runWatchlistCheck(true); }, 6000);

})();
