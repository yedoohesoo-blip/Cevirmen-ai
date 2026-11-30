(() => {
"use strict";
const C = window.CAI;
if(!C) return;

const {
  $, $$, esc, uid, todayKey, toast, haptic, copyText, openModal, closeModal,
  showInfoSheet, showPromptSheet, debugLog, getS, setS, saveState,
  dbAll, dbGet, dbPut, openRealBrowser, renderLibrary, openBookReader,
  renderSettingsUI, switchView, importBookFile, applyThemeAndAnim
} = C;

const isNative = () => !!(window.AndroidBridge && window.AndroidBridge.isNative && window.AndroidBridge.isNative());
const b64Dec = b64 => {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};

/* ===================== 1. NATIVE FETCH KÖPRÜSÜ ===================== */
const fetchInfoCbs = new Map(), fetchTextCbs = new Map();

window.__onNativeFetchInfoDone = (reqId, b64) => {
  const cb = fetchInfoCbs.get(reqId);
  if(cb){
    fetchInfoCbs.delete(reqId);
    try{ cb(JSON.parse(b64Dec(b64))); }
    catch{ cb({status:0, html:"", protected:false}); }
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
        if(fetchInfoCbs.has(id)){ fetchInfoCbs.delete(id); resolve({status:0, html:"", protected:false, error:"Zaman aşımı"}); }
      }, 20000);
      fetchInfoCbs.set(id, info => { clearTimeout(t); resolve(info || {status:0, html:""}); });
      window.AndroidBridge.fetchUrlInfo(id, url);
      return;
    }
    try{
      const r = await fetch("https://api.allorigins.win/raw?url=" + encodeURIComponent(url));
      const html = r.ok ? await r.text() : "";
      resolve({status:r.status, finalUrl:url, html, protected: r.status===403 || r.status===503 || /Just a moment|cf-browser/i.test(html)});
    }catch(e){ resolve({status:0, html:"", protected:false, error:e.message}); }
  });
}

/* ===================== 2. ADGUARD VPN & UYGULAMA KISAYOLLARI ===================== */
function updateVpnBtn(forcedState=null){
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
  else if(sc === "chat"){ switchView("chat"); }
  else if(sc === "browser"){ switchView("browser"); }
  else if(sc === "notifs"){ openNotifModal(); }
  else if(sc === "resume_book"){
    const books = (await dbAll()).filter(b => !b.deletedAt).sort((a,b) => (b.lastRead||0) - (a.lastRead||0));
    if(books.length){ switchView("library"); openBookReader(books[0].id); }
    else { switchView("library"); toast("Henüz okunmuş kitap yok"); }
  }
};

/* ===================== 3. BIONIC UYUMLU DİYALOG RENKLENDİRME (BUG #9 FİX) ===================== */
function colorizeDialoguesInBody(){
  const S = getS(), body = $("#rBody"); if(!body) return;
  if(!S.reader.dlgColor){
    body.querySelectorAll(".dlg-span").forEach(sp => {
      while(sp.firstChild) sp.parentNode.insertBefore(sp.firstChild, sp);
      sp.remove();
    });
    return;
  }
  const paras = body.querySelectorAll("p");
  paras.forEach(p => {
    if(p.dataset.dlgDone === "1") return;
    const raw = p.innerHTML;
    if(!/[“"«]/.test(raw)) return;
    // Bionic <b> etiketlerini koruyarak tırnak içi metni sarar
    const next = raw.replace(/([“"«])((?:(?!\1|”|»|<\/p>).){2,})([”"»])/g, '<span class="dlg-span">$1$2$3</span>');
    if(next !== raw){ p.innerHTML = next; p.dataset.dlgDone = "1"; }
  });
}

const rBodyEl = $("#rBody");
if(rBodyEl){
  let dlgLock = false;
  new MutationObserver(() => {
    if(dlgLock || !getS().reader.dlgColor) return;
    dlgLock = true;
    try{ colorizeDialoguesInBody(); }
    finally{ setTimeout(() => { dlgLock = false; }, 30); }
  }).observe(rBodyEl, {childList:true});
}
$("#rDlgColorToggle")?.addEventListener("change", e => {
  const S = getS(); S.reader.dlgColor = e.target.checked; saveState();
  if(!e.target.checked){ $("#rBody")?.querySelectorAll("p").forEach(p => delete p.dataset.dlgDone); }
  colorizeDialoguesInBody();
});

/* ===================== 4. LITEROUTER CANLI MALİYET TARAYICISI (BUG #7 FİX) ===================== */
function parseSafeNumCost(val){
  if(val === 0 || val === "0" || /^0(\.0+)?x?$/i.test(String(val||"").trim())) return 0;
  const m = String(val ?? "").match(/(\d+(?:\.\d+)?)/);
  if(!m) return 999;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : 999;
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
    const lbl = match.numCost === 0 ? "Ücretsiz" : (match.mult || match.price || "?");
    badge.textContent = `💰 ${lbl}`;
    badge.title = `${match.id}: ${match.mult||""} ${match.price||""}`;
  } else {
    badge.textContent = S.lrCosts?.length ? `💰 ${S.lrCosts.length} model` : "💰 Tara";
  }
}
window.CAI_updateLrBadge = updateLrBadge;
$("#lrCostBadge")?.addEventListener("click", () => { haptic("light"); switchView("costs"); renderLrCosts(); });

function renderLrCosts(){
  const S = getS(), listEl = $("#lrCostList"), st = $("#lrStatus"); if(!listEl) return;
  const q = ($("#lrSearch")?.value || "").toLowerCase().trim(), sort = $("#lrSort")?.value || "cheap";
  let arr = [...(S.lrCosts || [])];
  if(q) arr = arr.filter(x => (x.id + " " + (x.mult||"") + " " + (x.price||"")).toLowerCase().includes(q));
  if(sort === "cheap") arr.sort((a,b) => (a.numCost ?? 999) - (b.numCost ?? 999));
  else if(sort === "exp") arr.sort((a,b) => (b.numCost ?? -1) - (a.numCost ?? -1));
  else arr.sort((a,b) => a.id.localeCompare(b.id));

  if(S.lrLastScan && st && !st.textContent.includes("Taranıyor")){
    st.textContent = `Son tarama: ${new Date(S.lrLastScan).toLocaleTimeString("tr")} (${S.lrCosts.length} model)`;
  }
  if(!arr.length){
    listEl.innerHTML = `<div class="meta">Henüz LiteRouter maliyet verisi yok. Yukarıdaki <b>🔄 Canlı Tara</b> butonuna bas!</div>`;
    return;
  }
  listEl.innerHTML = arr.map(m => {
    const isAct = (S.model || "").toLowerCase() === m.id.toLowerCase();
    const costTag = m.numCost === 0 ? `<span class="pill-tag ok">Ücretsiz (0x)</span>` : `<span class="pill-tag warn">${esc(m.mult || m.price || "?")}</span>`;
    return `<div class="item" style="${isAct?"border-color:var(--primary)":""}">
      <div class="item-body" data-lrsel="${esc(m.id)}" style="cursor:pointer">
        <div class="item-title">${esc(m.id)}</div>
        <div class="item-sub">${esc(m.price || "")}</div>
      </div>
      ${costTag}
    </div>`;
  }).join("");

  $$("[data-lrsel]").forEach(el => el.onclick = () => {
    const S = getS();
    S.model = el.dataset.lrsel;
    const hit = (S.lrCosts || []).find(x => x.id === S.model);
    if(hit && Number.isFinite(hit.inPrice)) S.priceIn = hit.inPrice;
    if(hit && Number.isFinite(hit.outPrice)) S.priceOut = hit.outPrice;
    saveState(true); applyThemeAndAnim(); renderLrCosts();
    haptic("light"); toast("Model seçildi: " + S.model);
  });
}

async function scanLiteRouterCosts(){
  const S = getS(), st = $("#lrStatus");
  if(st){ st.textContent = "🔄 Modeller ve maliyetler taranıyor..."; st.className = "status"; }
  try{
    const base = (S.baseUrl || "https://api.literouter.com/v1").replace(/\/+$/, "");
    const firstKey = (S.apiKey || "").split(/\r?\n/).map(x=>x.trim()).filter(Boolean)[0] || "";
    const headers = firstKey ? {"Authorization": "Bearer " + firstKey} : {};
    const r = await fetch(base + "/models", {headers});
    if(!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    const list = (j.data || []).map(m => {
      const p = m.pricing || {};
      const inP = p.prompt !== undefined ? Number(p.prompt) * 1e6 : (p.input !== undefined ? Number(p.input) : null);
      const outP = p.completion !== undefined ? Number(p.completion) * 1e6 : (p.output !== undefined ? Number(p.output) : null);
      const multRaw = m.multiplier ?? m.cost_multiplier ?? (inP === 0 && outP === 0 ? "0x" : null);
      const numCost = multRaw !== null ? parseSafeNumCost(multRaw) : (inP !== null ? parseSafeNumCost(inP) : 999);
      const priceStr = (inP !== null && outP !== null) ? `$${inP.toFixed(3)} / $${outP.toFixed(3)} (1M)` : (multRaw !== null ? String(multRaw) : "");
      return { id: m.id, mult: multRaw !== null ? String(multRaw) : "", price: priceStr, numCost, inPrice: inP, outPrice: outP };
    });
    S.lrCosts = list;
    S.lrLastScan = Date.now();
    saveState(); updateLrBadge(); renderLrCosts();
    if(st){ st.textContent = `✅ ${list.length} model tarandı!`; st.className = "status ok"; }
  }catch(e){
    if(st){ st.textContent = "Tarama hatası: " + e.message; st.className = "status error"; }
  }
}
$("#scanLrBtn")?.addEventListener("click", scanLiteRouterCosts);
$("#lrSearch")?.addEventListener("input", renderLrCosts);
$("#lrSort")?.addEventListener("change", renderLrCosts);

/* ===================== 5. SITE KURALLARI (D1 & D3) VE SONRA OKU (D2) ===================== */
function getHost(url){ try{ return new URL(url).hostname.replace(/^www\./, ""); }catch{ return ""; } }

function syncSiteRulesToNative(){
  const S = getS();
  if(isNative() && window.AndroidBridge.syncSiteRules){
    try{ window.AndroidBridge.syncSiteRules(JSON.stringify({rules: S.siteRules || {}, selectors: S.siteSelectors || {}})); }catch{}
  }
}
window.__onCustomSelectorPicked = (host, selector) => {
  if(!host || !selector) return;
  const S = getS(); S.siteSelectors = S.siteSelectors || {};
  S.siteSelectors[host.replace(/^www\./, "")] = selector;
  saveState(); syncSiteRulesToNative();
  toast(`🎯 ${host} için metin alanı kaydedildi!`);
};
window.__onSiteRuleChanged = (host, ruleJson) => {
  if(!host) return;
  const S = getS(); S.siteRules = S.siteRules || {};
  try{ S.siteRules[host.replace(/^www\./, "")] = JSON.parse(ruleJson); saveState(); }catch{}
};

$("#manageSelectorsBtn")?.addEventListener("click", () => {
  const S = getS();
  const sels = S.siteSelectors || {}, rules = S.siteRules || {};
  const hosts = [...new Set([...Object.keys(sels), ...Object.keys(rules)])];
  const html = hosts.length ? hosts.map(h => {
    const r = rules[h] || {};
    const flags = [r.dark?"🌙Karanlık":"", r.desktop?"🖥️Masaüstü":"", r.adblock===false?"🚫Reklam Açık":""].filter(Boolean).join(" ");
    return `<div class="item">
      <div class="item-body">
        <div class="item-title">${esc(h)}</div>
        <div class="item-sub">${sels[h] ? "🎯 " + esc(sels[h]) : ""} ${flags}</div>
      </div>
      <button class="btn small danger" data-delsite="${esc(h)}">Sil</button>
    </div>`;
  }).join("") : `<div class="meta">Henüz site bazlı özel kural veya metin seçici yok.</div>`;

  showInfoSheet("🎯 Site Kuralları & Alan Seçiciler", html, null, true, {
    label: "➕ Manuel Kural Ekle",
    onClick: async () => {
      closeModal("infoSheetModal");
      const h = await showPromptSheet("🎯 Site Adı", "Ör: novelbin.com"); if(!h) return;
      const sel = await showPromptSheet("🎯 CSS Metin Seçici", "Ör: #chr-content veya .chapter-body"); if(!sel) return;
      S.siteSelectors[h.trim().replace(/^www\./,"")] = sel.trim();
      saveState(); syncSiteRulesToNative(); toast("✅ Site kuralı kaydedildi");
    }
  });
  setTimeout(() => {
    $$("[data-delsite]").forEach(b => b.onclick = () => {
      const h = b.dataset.delsite;
      delete S.siteSelectors[h]; delete S.siteRules[h];
      saveState(); syncSiteRulesToNative(); closeModal("infoSheetModal"); toast("Kural silindi");
    });
  }, 40);
});

// Temiz HTML Metin Çıkarıcı (Read Later & Seri İndirici ortak)
function extractCleanArticle(html, url){
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,noscript,iframe,nav,footer,header,aside,.ads,.ad,.advertisement,.comments,#comments").forEach(n => n.remove());
  const S = getS(), host = getHost(url);
  const customSel = S.siteSelectors?.[host];
  const candidates = [customSel, "article", "#chr-content", "#chapter-content", ".chapter-content", ".reading-content", ".entry-content", ".post-content", "main"].filter(Boolean);
  let root = null;
  for(const sel of candidates){
    const el = doc.querySelector(sel);
    if(el && (el.textContent || "").trim().length > 180){ root = el; break; }
  }
  root = root || doc.body;
  const title = doc.querySelector("h1, h2, title")?.textContent?.trim() || host || "Web Sayfası";
  const paras = [...root.querySelectorAll("p, h2, h3, li")].map(p => p.textContent.trim()).filter(t => t.length > 15);
  const text = paras.length >= 3 ? paras.join("\n\n") : (root.textContent || "").replace(/\s{3,}/g, "\n\n").trim();

  // Sonraki bölüm linkini bul
  let nextUrl = "";
  const nextEl = doc.querySelector('a[rel="next"], a.next_page, a.btn-next, a[id*="next"], a[class*="next"]') ||
    [...doc.querySelectorAll("a")].find(a => /^(next|sonraki|next chapter|sonraki bölüm|›|»)/i.test(a.textContent.trim()));
  if(nextEl && nextEl.getAttribute("href")){
    try{ nextUrl = new URL(nextEl.getAttribute("href"), url).href; }catch{}
  }
  return {title, text, nextUrl};
}

// D2: Çevrimdışı "Sonra Oku" (Read Later)
async function saveUrlToReadLater(url, htmlOverride=null, titleOverride=null){
  toast("🔖 Makale temizlenip kaydediliyor...");
  let html = htmlOverride;
  if(!html){
    const info = await fetchUrlInfo(url);
    if(!info.html) return toast("Sayfa çekilemedi: " + (info.error || info.status));
    html = info.html;
  }
  const art = extractCleanArticle(html, url);
  if(art.text.length < 40) return toast("Sayfada okunabilir metin bulunamadı");
  await dbPut({
    id: uid(), title: titleOverride || art.title, type: "novel",
    isReadLater: true, sourceUrl: url,
    chapters: [{id: uid(), title: art.title, text: art.text, translated: ""}],
    curCh: 0, lastRead: Date.now()
  });
  renderLibrary(); toast("✅ 'Sonra Oku' listesine eklendi!");
}
$("#readLaterUrlBtn")?.addEventListener("click", async () => {
  let u = ($("#browserUrlInput")?.value || "").trim();
  if(!u) u = await showPromptSheet("🔖 Sonra Oku", "Kaydedilecek makale/sayfa URL'si:");
  if(!u) return;
  if(!/^https?:\/\//i.test(u)) u = "https://" + u;
  await saveUrlToReadLater(u);
});
window.__saveReadLaterFromBrowser = (url, title, b64Html) => {
  try{ saveUrlToReadLater(url, b64Dec(b64Html), title); }
  catch(e){ toast("Kaydetme hatası: " + e.message); }
};

/* ===================== 6. WEB SERİ İNDİRİCİ (SCRAPER) ===================== */
$("#startScrapeBtn")?.addEventListener("click", async () => {
  const startUrl = ($("#scraperUrlInput")?.value || "").trim();
  const count = Math.max(1, Math.min(100, Number($("#scraperCountInput")?.value) || 5));
  if(!startUrl) return toast("Başlangıç URL'si girin");
  const btn = $("#startScrapeBtn"), st = $("#scraperStatus");
  btn.classList.add("busy"); btn.disabled = true;
  const chapters = [];
  let curUrl = startUrl, bookTitle = "";
  try{
    for(let i = 0; i < count && curUrl; i++){
      st.textContent = `📥 Bölüm ${i+1}/${count} çekiliyor...`; st.className = "status";
      const info = await fetchUrlInfo(curUrl);
      if(info.protected){
        st.textContent = "⚠️ Site Cloudflare korumalı! Pro Tarayıcı'da açıp 'Sonra Oku' ile kaydedebilirsin.";
        st.className = "status warn"; break;
      }
      if(!info.html) break;
      const art = extractCleanArticle(info.html, info.finalUrl || curUrl);
      if(!bookTitle) bookTitle = art.title;
      chapters.push({id: uid(), title: art.title || `Bölüm ${i+1}`, text: art.text, translated: "", url: curUrl});
      curUrl = (art.nextUrl && art.nextUrl !== curUrl) ? art.nextUrl : "";
    }
    if(chapters.length){
      await dbPut({id: uid(), title: bookTitle || "Web Serisi", type: "novel", chapters, curCh: 0, sourceUrl: startUrl});
      renderLibrary();
      st.textContent = `✅ ${chapters.length} bölüm kütüphaneye kaydedildi!`; st.className = "status ok";
      pushNotif("Seri İndirildi", `${bookTitle} (${chapters.length} bölüm)`);
    } else if(!st.classList.contains("warn")){
      st.textContent = "Bölüm içeriği çekilemedi. Site Kuralları'ndan özel seçici tanımlayabilirsin.";
      st.className = "status error";
    }
  }catch(e){ st.textContent = "Hata: " + e.message; st.className = "status error"; }
  finally{ btn.classList.remove("busy"); btn.disabled = false; }
});

/* ===================== 7. BİLDİRİM MERKEZİ ===================== */
function updateNotifBadge(){
  const S = getS(), badge = $("#notifBadge"); if(!badge) return;
  const unread = (S.notifs || []).filter(n => !n.read).length;
  badge.textContent = unread > 9 ? "9+" : String(unread);
  badge.classList.toggle("show", unread > 0);
}
function pushNotif(title, msg){
  const S = getS(); S.notifs = S.notifs || [];
  S.notifs.unshift({id:uid(), title, msg, ts:Date.now(), read:false});
  if(S.notifs.length > 40) S.notifs.length = 40;
  saveState(); updateNotifBadge();
}
function openNotifModal(){
  const S = getS(), list = S.notifs || [];
  list.forEach(n => n.read = true);
  saveState(); updateNotifBadge();
  const body = list.length ? list.map(n => `• ${n.title}\n  ${n.msg} (${new Date(n.ts).toLocaleTimeString("tr")})`).join("\n\n") : "Henüz bildirim yok.";
  showInfoSheet("🔔 Bildirimler", body, null, false, list.length ? {
    label: "🗑️ Temizle",
    onClick: () => { S.notifs = []; saveState(); updateNotifBadge(); closeModal("infoSheetModal"); }
  } : null);
}
$("#hdrNotifBtn")?.addEventListener("click", openNotifModal);

/* ===================== 8. GITHUB GIST BULUT & SESSİZ OTOMATİK YEDEK (F2) ===================== */
async function gistPush(silent=false){
  const S = getS();
  if(!S.gist?.token) return silent ? null : toast("Önce GitHub Token girin");
  if(!silent) toast("☁️ Gist'e yedekleniyor...");
  const payload = {
    description: "Çevirmen AI v10 Yedek",
    public: false,
    files: { "cevirmen_ai_backup.json": { content: JSON.stringify({ts:Date.now(), state:S}) } }
  };
  try{
    const url = S.gist.id ? `https://api.github.com/gists/${S.gist.id}` : "https://api.github.com/gists";
    const method = S.gist.id ? "PATCH" : "POST";
    const r = await fetch(url, {
      method,
      headers: {"Authorization": "token " + S.gist.token, "Content-Type": "application/json"},
      body: JSON.stringify(payload)
    });
    if(!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    S.gist.id = j.id; S.gist.lastAutoSync = Date.now(); S.lastBackup = Date.now();
    saveState(); renderSettingsUI();
    if(!silent) toast("✅ Bulut yedeği tamamlandı!");
  }catch(e){
    debugLog("ERR", "Gist push: " + e.message);
    if(!silent) toast("Gist hatası: " + e.message);
  }
}

async function gistPull(){
  const S = getS();
  if(!S.gist?.token || !S.gist?.id) return toast("Token ve Gist ID gerekli");
  toast("⬇️ Gist'ten çekiliyor...");
  try{
    const r = await fetch(`https://api.github.com/gists/${S.gist.id}`, {
      headers: {"Authorization": "token " + S.gist.token}
    });
    if(!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    const raw = j.files?.["cevirmen_ai_backup.json"]?.content;
    if(!raw) throw new Error("Yedek dosyası bulunamadı");
    const parsed = JSON.parse(raw);
    if(parsed.state){ setS(parsed.state); saveState(true); applyThemeAndAnim(); renderSettingsUI(); }
    toast("✅ Gist yedeği geri yüklendi!");
  }catch(e){ toast("Gist çekme hatası: " + e.message); }
}
$("#gistPushBtn")?.addEventListener("click", () => gistPush(false));
$("#gistPullBtn")?.addEventListener("click", gistPull);

/* ===================== 9. PARÇALI (CHUNKED) NATIVE DOSYA & PAYLAŞIM ALICISI (BUG #3 FİX) ===================== */
const incomingChunks = new Map();

window.__onNativeFileChunk = async (transferId, idx, total, b64Part, filename, mime) => {
  try{
    if(!incomingChunks.has(transferId)) incomingChunks.set(transferId, new Array(total));
    const arr = incomingChunks.get(transferId);
    arr[idx] = b64Part;
    if(arr.filter(Boolean).length === total){
      incomingChunks.delete(transferId);
      const binParts = arr.map(p => {
        const bin = atob(p), u8 = new Uint8Array(bin.length);
        for(let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return u8;
      });
      const blob = new Blob(binParts, {type: mime || "application/octet-stream"});
      const file = new File([blob], filename || "kitap.epub", {type: blob.type});
      switchView("library");
      await importBookFile(file);
    }
  }catch(e){ debugLog("ERR", "Chunk import: " + e.message); toast("Dosya alma hatası"); }
};

window.__onNativeSharedFile = async (filename, mime, b64) => {
  await window.__onNativeFileChunk("single_" + uid(), 0, 1, b64, filename, mime);
};

window.__onNativeIncomingText = b64 => {
  try{
    const txt = b64Dec(b64);
    switchView("text");
    const el = $("#srcText");
    if(el){ el.value = txt; el.dispatchEvent(new Event("input")); }
    $("#translateBtn")?.click();
  }catch(e){ debugLog("ERR", "Incoming text: " + e.message); }
};

/* ===================== BAŞLATMA ===================== */
updateLrBadge();
updateVpnBtn(null);
updateNotifBadge();
syncSiteRulesToNative();

// F2: Günlük sessiz otomatik Gist yedeği
setTimeout(() => {
  const S = getS();
  if(S.gist?.autoGist && S.gist?.token && (Date.now() - (S.gist.lastAutoSync || 0) > 86400000)){
    gistPush(true);
  }
}, 8000);
})();
