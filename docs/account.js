// Tlačítko účtu vpravo nahoře, stejné na všech stránkách.
// Nepřihlášený: "Přihlásit" → okno s přihlášením / registrací.
// Přihlášený: jméno → nabídka Odhlásit / Smazat účet.

const AUTH_ERR = {
  "auth/email-already-in-use": "Tohle jméno už někdo má. Zvol jiné, nebo se přihlas.",
  "auth/weak-password": "Heslo musí mít aspoň 6 znaků.",
  "auth/invalid-credential": "Špatné jméno nebo heslo.",
  "auth/invalid-login-credentials": "Špatné jméno nebo heslo.",
  "auth/wrong-password": "Špatné heslo.",
  "auth/user-not-found": "Hráč s tímhle jménem neexistuje.",
  "auth/too-many-requests": "Moc pokusů. Zkus to za pár minut.",
  "auth/operation-not-allowed": "Přihlašování heslem není ve Firebase zapnuté.",
  "auth/network-request-failed": "Chybí připojení k internetu.",
};
export const authErr = e => AUTH_ERR[e.code] || `Nepovedlo se (${e.code || e.message}).`;

// Záchranný kód: 12 znaků bez zaměnitelných (0/O, 1/I/L), v databázi jen SHA-256 hash s uid.
const CODE_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const normCode = c => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
function genCode(){
  const r = crypto.getRandomValues(new Uint32Array(12));
  const c = [...r].map(x => CODE_ABC[x % CODE_ABC.length]).join("");
  return `${c.slice(0,4)}-${c.slice(4,8)}-${c.slice(8)}`;
}
async function hashCode(uid, code){
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${uid}:${normCode(code)}`));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
let RESET_URL = null, WORKER = null;
const cfgReady = import("./app-config.js?v=" + (window.__padelV || Date.now())).then(m => {
  if (m.REFRESH_URL){ WORKER = m.REFRESH_URL.replace(/\/?$/, "/"); RESET_URL = WORKER + "reset"; } }).catch(() => {});

const CSS = `
.acct{position:relative;flex:none}
.acct-btn{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);
  border-radius:999px;padding:5px 12px 5px 5px;font:inherit;font-size:15px;font-weight:650;cursor:pointer;max-width:150px}
.acct-btn.out{padding:8px 14px;background:var(--ink);color:var(--glass);border-color:var(--ink)}
.acct-av{width:28px;height:28px;border-radius:50%;background:var(--ball-3);color:var(--ball-ink);display:grid;place-items:center;font-weight:800;font-size:14px;flex:none}
.acct-nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.acct-menu{position:absolute;right:0;top:calc(100% + 6px);background:var(--paper);border:1px solid var(--line);border-radius:12px;
  box-shadow:0 8px 24px rgba(20,34,53,.14);padding:6px;min-width:180px;z-index:20;display:grid}
.acct-menu button{border:0;background:none;text-align:left;padding:10px 12px;border-radius:8px;font:inherit;font-size:15px;color:var(--ink);cursor:pointer}
.acct-menu button:hover,.acct-menu button:focus-visible{background:var(--glass)}
.acct-menu .danger{color:var(--warn)}
.acct-menu .who{padding:8px 12px 6px;font-size:13px;color:var(--muted)}
dialog.acct-dlg{border:1px solid var(--line);border-radius:16px;padding:0;width:min(400px,calc(100vw - 32px));background:var(--paper);color:var(--ink)}
dialog.acct-dlg::backdrop{background:rgba(15,28,46,.45)}
.acct-dlg form{padding:20px;display:grid;gap:12px}
.acct-dlg h2{margin:0;font-size:21px;font-weight:750}
.acct-dlg p{margin:0;font-size:14px;color:var(--muted)}
.acct-dlg label{display:grid;gap:4px;font-size:13px;color:var(--muted)}
.acct-dlg input{font:inherit;font-size:16px;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--glass);color:var(--ink)}
.acct-dlg .msg{color:var(--warn);font-size:14px;min-height:0}
.acct-dlg .msg:empty{display:none}
.acct-dlg .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.acct-dlg .b{border:0;border-radius:10px;padding:10px 16px;font:inherit;font-weight:650;cursor:pointer;background:var(--ink);color:var(--glass)}
.acct-dlg .b.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
.acct-dlg .b.danger{background:var(--warn);color:#fff}
.acct-dlg .lnk{border:0;background:none;padding:0;color:var(--turf-3);font:inherit;font-size:14px;font-weight:600;cursor:pointer;justify-self:start}
.acct-dlg .ok{color:var(--ball-3, #d4ff3a);font-size:14px}
.acct-dlg .ok:empty{display:none}
.acct-code{font-size:28px;font-weight:900;letter-spacing:.08em;text-align:center;padding:14px 10px;background:var(--glass);border-radius:10px;
  font-variant-numeric:tabular-nums;user-select:all;-webkit-user-select:all;word-break:break-all}
.acct-btn .acct-dot{width:9px;height:9px;border-radius:50%;background:#ff9a1f;flex:none}
.acct-menu .need{color:#ff9a1f;font-weight:700}
.tabs a{position:relative}
.tab-badge{position:absolute;top:2px;left:calc(50% + 6px);min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#ff3b30;color:#fff;
  font-size:11px;font-weight:700;line-height:18px;text-align:center;box-shadow:0 0 0 2px #1c1c1e;font-variant-numeric:tabular-nums;pointer-events:none}
.unpaid-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.unpaid-pill{background:#ff3b30;color:#fff;font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px}
`;

export function mountAccount(api, el){
  if (!el || !api) return;
  if (!document.getElementById("acct-css")){
    const st = document.createElement("style"); st.id = "acct-css"; st.textContent = CSS; document.head.appendChild(st);
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  let user = null, name = "", photo = null, signup = false, noCode = false, admin = false;

  // --- okno přihlášení / registrace
  const dlg = document.createElement("dialog");
  dlg.className = "acct-dlg";
  dlg.innerHTML = `<form method="dialog" novalidate>
    <h2 data-t></h2><p data-s></p>
    <label>Jméno<input name="n" maxlength="24" autocomplete="username" autocapitalize="words"></label>
    <label>Heslo<input name="p" type="password" autocomplete="current-password"></label>
    <p class="msg" role="alert"></p>
    <div class="row"><button class="b" data-go type="submit"></button><button class="b ghost" data-x type="button">Zavřít</button></div>
    <button class="lnk" data-sw type="button"></button>
    <button class="lnk" data-forgot type="button">Zapomněl jsem heslo</button>
  </form>`;
  document.body.appendChild(dlg);
  const f = dlg.querySelector("form"), msg = dlg.querySelector(".msg");
  const setMode = s => {
    signup = s;
    dlg.querySelector("[data-t]").textContent = s ? "Nový hráč" : "Přihlášení";
    dlg.querySelector("[data-s]").textContent = s
      ? "Zvol si jméno, pod kterým tě uvidí ostatní, a heslo (aspoň 6 znaků). Stejným jménem a heslem se přihlásíš i na mobilu."
      : "Jménem a heslem, které sis zvolil při registraci.";
    dlg.querySelector("[data-go]").textContent = s ? "Zaregistrovat" : "Přihlásit";
    dlg.querySelector("[data-sw]").textContent = s ? "Už máš účet? Přihlas se" : "Nový hráč? Zaregistruj se";
    f.p.autocomplete = s ? "new-password" : "current-password";
    dlg.querySelector("[data-forgot]").hidden = s;
    msg.textContent = "";
  };
  dlg.querySelector("[data-sw]").onclick = () => setMode(!signup);
  dlg.querySelector("[data-x]").onclick = () => dlg.close();
  f.onsubmit = async e => {
    e.preventDefault();
    const n = f.n.value.trim().replace(/\s+/g, " "), p = f.p.value;
    if (!n) return msg.textContent = "Zadej jméno.";
    if (signup && p.length < 6) return msg.textContent = "Heslo musí mít aspoň 6 znaků.";
    if (!p) return msg.textContent = "Zadej heslo.";
    const go = dlg.querySelector("[data-go]"); go.disabled = true; msg.textContent = "";
    try {
      if (signup){ await api.signUp(n, p); f.p.value = ""; dlg.close(); await issueCode("signup"); }
      else { await api.signIn(n, p); f.p.value = ""; dlg.close(); }
    } catch(err){ msg.textContent = authErr(err); }
    go.disabled = false;
  };
  const openLogin = (s = false) => { setMode(s); msg.textContent = ""; dlg.showModal(); f.n.focus(); };

  // --- záchranný kód: zobrazení nového kódu
  const cd = document.createElement("dialog");
  cd.className = "acct-dlg";
  cd.innerHTML = `<form method="dialog" novalidate>
    <h2>Tvůj záchranný kód</h2>
    <p data-intro></p>
    <div class="acct-code" data-code aria-live="polite"></div>
    <p>Ulož si ho do poznámek nebo hesel. Když zapomeneš heslo, s tímhle kódem si nastavíš nové. Kód se dá použít jednou, pak dostaneš nový. Ukážeme ti ho jen teď.</p>
    <p class="ok" data-ok></p><p class="msg" role="alert"></p>
    <div class="row"><button class="b" data-copy type="button">Zkopírovat</button><button class="b ghost" data-share type="button" hidden>Sdílet / uložit</button></div>
    <div class="row"><button class="b ghost" data-x type="submit">Mám ho uložený</button></div>
  </form>`;
  document.body.appendChild(cd);
  let curCode = "";
  cd.querySelector("[data-copy]").onclick = async () => {
    try { await navigator.clipboard.writeText(curCode); cd.querySelector("[data-ok]").textContent = "Zkopírováno."; }
    catch(e){ cd.querySelector("[data-ok]").textContent = "Kód podrž a zkopíruj ručně."; }
  };
  const sh = cd.querySelector("[data-share]");
  if (navigator.share) sh.hidden = false;
  sh.onclick = () => navigator.share({title: "Padlon – záchranný kód", text: `Padlon (${name}) – záchranný kód: ${curCode}`}).catch(() => {});
  // vytvoří nový kód, uloží jeho hash a ukáže ho; starý tím přestane platit
  let issuing = false;
  async function issueCode(why){
    const uid = api.currentUid && api.currentUid(); if (!uid || issuing) return;
    issuing = true;
    try { localStorage.setItem("padel-rc-asked-" + uid, "1"); } catch(e){}
    const code = genCode();
    cd.querySelector("[data-intro]").textContent =
      why === "signup" ? "Účet je hotový. Ještě jedna věc: tohle je tvůj kód pro případ, že zapomeneš heslo."
      : why === "reset" ? "Heslo je změněné a starý kód se tím spotřeboval. Tady je nový."
      : why === "missing" ? "Zatím nemáš kód pro obnovu hesla. Tady je – bez něj by se zapomenuté heslo nedalo obnovit."
      : "Nový kód. Ten předchozí už neplatí.";
    cd.querySelector("[data-ok]").textContent = ""; cd.querySelector(".msg").textContent = "";
    // registrace zapisuje profil, tak to případně chvíli zkoušíme
    let err = null;
    for (let i = 0; i < 4; i++){
      try { await api.setRecovery(await hashCode(uid, code)); err = null; break; }
      catch(e){ err = e; await new Promise(r => setTimeout(r, 700)); }
    }
    if (err){ cd.querySelector("[data-code]").textContent = "—"; cd.querySelector(".msg").textContent = "Kód se nepodařilo uložit (" + (err.code || err.message) + "). Zkus to později v menu účtu."; }
    else { curCode = code; cd.querySelector("[data-code]").textContent = code; noCode = false; render(); }
    issuing = false;
    if (!cd.open) cd.showModal();
  }

  // --- zapomenuté heslo: jméno + záchranný kód → nové heslo (ověří a nastaví Cloudflare Worker)
  const rd = document.createElement("dialog");
  rd.className = "acct-dlg";
  rd.innerHTML = `<form method="dialog" novalidate>
    <h2>Zapomenuté heslo</h2>
    <p>Zadej svoje jméno, záchranný kód, který ti appka ukázala při registraci, a nové heslo.</p>
    <label>Jméno<input name="n" maxlength="24" autocomplete="username" autocapitalize="words"></label>
    <label>Záchranný kód<input name="c" maxlength="20" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX"></label>
    <label>Nové heslo<input name="p" type="password" autocomplete="new-password"></label>
    <p class="msg" role="alert"></p>
    <div class="row"><button class="b" data-go type="submit">Nastavit heslo</button><button class="b ghost" data-x type="button">Zpět</button></div>
    <p>Nemáš kód? Bez něj heslo obnovit nejde, napiš správci appky.</p>
  </form>`;
  document.body.appendChild(rd);
  const rf = rd.querySelector("form"), rmsg = rd.querySelector(".msg");
  rd.querySelector("[data-x]").onclick = () => { rd.close(); openLogin(false); };
  dlg.querySelector("[data-forgot]").onclick = () => {
    rf.n.value = f.n.value; rf.c.value = ""; rf.p.value = ""; rmsg.textContent = "";
    dlg.close(); rd.showModal(); (rf.n.value ? rf.c : rf.n).focus();
  };
  rf.onsubmit = async e => {
    e.preventDefault();
    const n = rf.n.value.trim().replace(/\s+/g, " "), c = rf.c.value, p = rf.p.value;
    if (!n) return rmsg.textContent = "Zadej jméno.";
    if (normCode(c).length < 8) return rmsg.textContent = "Zadej záchranný kód.";
    if (p.length < 6) return rmsg.textContent = "Nové heslo musí mít aspoň 6 znaků.";
    if (!RESET_URL) return rmsg.textContent = "Obnova hesla teď není dostupná.";
    const go = rd.querySelector("[data-go]"); go.disabled = true; rmsg.textContent = "Ověřuju…";
    try {
      const r = await fetch(RESET_URL, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({name: n, code: c, password: p})});
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok){ rmsg.textContent = j.error || "Nepovedlo se, zkus to znovu."; go.disabled = false; return; }
      await api.signIn(n, p);
      rf.p.value = ""; rf.c.value = ""; rd.close();
      await issueCode("reset");
    } catch(err){ rmsg.textContent = err.code ? authErr(err) : "Nepovedlo se spojit, zkus to znovu."; }
    go.disabled = false;
  };

  // --- změna hesla (přihlášený)
  const pw = document.createElement("dialog");
  pw.className = "acct-dlg";
  pw.innerHTML = `<form method="dialog" novalidate>
    <h2>Změnit heslo</h2>
    <label>Současné heslo<input name="o" type="password" autocomplete="current-password"></label>
    <label>Nové heslo<input name="p" type="password" autocomplete="new-password"></label>
    <p class="msg" role="alert"></p><p class="ok" data-ok></p>
    <div class="row"><button class="b" data-go type="submit">Změnit</button><button class="b ghost" data-x type="button">Zavřít</button></div>
  </form>`;
  document.body.appendChild(pw);
  const pf = pw.querySelector("form"), pmsg = pw.querySelector(".msg");
  pw.querySelector("[data-x]").onclick = () => pw.close();
  pf.onsubmit = async e => {
    e.preventDefault();
    if (!pf.o.value) return pmsg.textContent = "Zadej současné heslo.";
    if (pf.p.value.length < 6) return pmsg.textContent = "Nové heslo musí mít aspoň 6 znaků.";
    const go = pw.querySelector("[data-go]"); go.disabled = true; pmsg.textContent = "";
    try { await api.changePassword(name, pf.o.value, pf.p.value); pf.o.value = pf.p.value = ""; pw.querySelector("[data-ok]").textContent = "Heslo je změněné."; }
    catch(err){ pmsg.textContent = ["auth/invalid-credential","auth/wrong-password","auth/invalid-login-credentials"].includes(err.code) ? "Současné heslo nesedí." : authErr(err); }
    go.disabled = false;
  };

  // --- správce: dočasné heslo pro hráče, který se nemůže přihlásit
  const ad = document.createElement("dialog");
  ad.className = "acct-dlg";
  ad.innerHTML = `<form method="dialog" novalidate>
    <h2>Reset hesla hráče</h2>
    <p>Nastav hráči dočasné heslo a pošli mu ho. Po přihlášení dostane záchranný kód a heslo si může změnit v menu účtu.</p>
    <label>Jméno hráče<input name="n" maxlength="24" autocomplete="off" autocapitalize="words"></label>
    <label>Dočasné heslo<input name="p" autocomplete="off" spellcheck="false"></label>
    <p class="msg" role="alert"></p><p class="ok" data-ok></p>
    <div class="row"><button class="b" data-go type="submit">Nastavit heslo</button><button class="b ghost" data-x type="button">Zavřít</button></div>
  </form>`;
  document.body.appendChild(ad);
  const af = ad.querySelector("form"), amsg = ad.querySelector(".msg");
  ad.querySelector("[data-x]").onclick = () => ad.close();
  const tempPw = () => { const a = "abcdefghjkmnpqrstuvwxyz23456789"; return [...crypto.getRandomValues(new Uint32Array(8))].map(x => a[x % a.length]).join(""); };
  af.onsubmit = async e => {
    e.preventDefault();
    const n = af.n.value.trim(), p = af.p.value.trim();
    if (!n) return amsg.textContent = "Zadej jméno hráče.";
    if (p.length < 6) return amsg.textContent = "Heslo musí mít aspoň 6 znaků.";
    const go = ad.querySelector("[data-go]"); go.disabled = true; amsg.textContent = ""; ad.querySelector("[data-ok]").textContent = "";
    try {
      const r = await fetch(WORKER + "admin-reset", {method: "POST", headers: {"Content-Type": "application/json", "Authorization": "Bearer " + await api.getIdToken()}, body: JSON.stringify({name: n, password: p})});
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) ad.querySelector("[data-ok]").textContent = `Hotovo. ${n} se teď přihlásí heslem ${p}`;
      else amsg.textContent = j.error || "Nepovedlo se.";
    } catch(err){ amsg.textContent = "Nepovedlo se spojit, zkus to znovu."; }
    go.disabled = false;
  };

  // --- okno smazání účtu
  const del = document.createElement("dialog");
  del.className = "acct-dlg";
  del.innerHTML = `<form method="dialog" novalidate>
    <h2>Smazat účet</h2>
    <p>Smaže se tvoje volno a odhlásíš se ze všech budoucích zápasů. Odehrané zápasy zůstanou ostatním, ty zmizíš ze žebříčku. Nejde to vrátit.</p>
    <label>Pro potvrzení zadej heslo<input name="p" type="password" autocomplete="current-password"></label>
    <p class="msg" role="alert"></p>
    <div class="row"><button class="b danger" data-go type="submit">Smazat natrvalo</button><button class="b ghost" data-x type="button">Zrušit</button></div>
  </form>`;
  document.body.appendChild(del);
  const df = del.querySelector("form"), dmsg = del.querySelector(".msg");
  del.querySelector("[data-x]").onclick = () => del.close();
  const upcoming = uid => new Promise(res => {
    const d = new Date(), ymd = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    const now = d.getHours()*60 + d.getMinutes();
    let un = null, done = false;
    un = api.watchMatches(ymd, rows => {
      if (done) return; done = true;
      res(rows.filter(m => (m.players || []).includes(uid) && !m.winners && (m.date > ymd || m.start >= now)));
      setTimeout(() => typeof un === "function" && un(), 0);
    });
  });
  df.onsubmit = async e => {
    e.preventDefault();
    const p = df.p.value;
    if (!p) return dmsg.textContent = "Zadej heslo.";
    const go = del.querySelector("[data-go]"); go.disabled = true; dmsg.textContent = "Mažu…";
    try { await api.deleteAccount(name, p, await upcoming(user.uid)); df.p.value = ""; del.close(); }
    catch(err){ dmsg.textContent = ["auth/invalid-credential","auth/wrong-password","auth/invalid-login-credentials"].includes(err.code) ? "Špatné heslo." : authErr(err); }
    go.disabled = false;
  };

  // --- tlačítko a nabídka
  const close = () => { const m = el.querySelector(".acct-menu"); if (m){ m.remove(); el.querySelector(".acct-btn").setAttribute("aria-expanded", "false"); } };
  document.addEventListener("click", e => { if (!el.contains(e.target)) close(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  function render(){
    el.className = "acct";
    if (!user){
      el.innerHTML = `<button class="acct-btn out" type="button">Přihlásit</button>`;
      el.querySelector("button").onclick = () => openLogin(false);
      return;
    }
    const av = photo && photo.startsWith("data:image/")
      ? `<img class="acct-av" src="${esc(photo)}" alt="" style="object-fit:cover">`
      : `<span class="acct-av" aria-hidden="true">${esc((name || "?").charAt(0).toUpperCase())}</span>`;
    el.innerHTML = `<button class="acct-btn" type="button" aria-haspopup="menu" aria-expanded="false">${av}<span class="acct-nm">${esc(name || "Účet")}</span>${noCode ? '<span class="acct-dot" title="Nastav si záchranný kód"></span>' : ""}</button>`;
    const b = el.querySelector("button");
    b.onclick = e => {
      e.stopPropagation();
      if (el.querySelector(".acct-menu")) return close();
      const m = document.createElement("div");
      m.className = "acct-menu"; m.setAttribute("role", "menu");
      m.innerHTML = `<div class="who">Přihlášen jako ${esc(name)}</div>
        <button role="menuitem" data-prof type="button">Můj profil</button>
        <button role="menuitem" data-code type="button" class="${noCode ? "need" : ""}">${noCode ? "Nastavit záchranný kód" : "Nový záchranný kód"}</button>
        <button role="menuitem" data-pw type="button">Změnit heslo</button>
        ${admin ? `<button role="menuitem" data-admin type="button">Reset hesla hráče</button>` : ""}
        <button role="menuitem" data-out type="button">Odhlásit</button>
        <button role="menuitem" class="danger" data-del type="button">Smazat účet</button>`;
      m.querySelector("[data-prof]").onclick = () => { location.href = "profile.html"; };
      m.querySelector("[data-out]").onclick = () => { close(); api.signOut(); };
      m.querySelector("[data-code]").onclick = () => { close(); issueCode(noCode ? "missing" : "new"); };
      const adm = m.querySelector("[data-admin]");
      if (adm) adm.onclick = () => { close(); af.n.value = ""; af.p.value = tempPw(); amsg.textContent = ""; ad.querySelector("[data-ok]").textContent = ""; ad.showModal(); af.n.focus(); };
      m.querySelector("[data-pw]").onclick = () => { close(); pmsg.textContent = ""; pw.querySelector("[data-ok]").textContent = ""; pw.showModal(); pf.o.focus(); };
      m.querySelector("[data-del]").onclick = () => { close(); dmsg.textContent = ""; df.p.value = ""; del.showModal(); df.p.focus(); };
      el.appendChild(m); b.setAttribute("aria-expanded", "true");
      m.querySelector("button").focus();
    };
  }
  // fotka a jméno se po změně na profilu promítnou hned
  let unsub = null;
  api.onAuth(async u => {
    if (typeof unsub === "function") unsub(); unsub = null;
    user = u; name = ""; photo = null;
    render();
    // po registraci se profil zapíše o chvilku později, tak to chvíli zkoušíme
    for (let i = 0; u && user === u && i < 4; i++){
      const p = await api.getPlayer(u.uid).catch(() => null);
      if (p && p.name){ name = p.name; photo = p.photo || null; render(); break; }
      await new Promise(r => setTimeout(r, 800));
    }
    admin = false;
    if (u && user === u) cfgReady.then(async () => {
      if (!WORKER || user !== u) return;
      try { const r = await fetch(WORKER + "whoami", {method: "POST", headers: {"Authorization": "Bearer " + await api.getIdToken()}}); admin = !!(await r.json()).admin; } catch(e){}
      if (user === u) render();
    });
    if (u && user === u && api.hasRecovery){
      noCode = !(await api.hasRecovery().catch(() => true)); render();
      const k = "padel-rc-asked-" + u.uid;
      let asked = false; try { asked = !!localStorage.getItem(k); } catch(e){}
      if (noCode && !asked && !cd.open && !issuing){ try { localStorage.setItem(k, "1"); } catch(e){} issueCode("missing"); }
    }
    if (u && user === u) unsub = api.watchPlayers(rows => {
      const me = rows.find(r => r.id === u.uid);
      if (me && (me.name !== name || (me.photo || null) !== photo)){ name = me.name; photo = me.photo || null; render(); }
    });
  });
  // --- červený odznak u Zápasů: kurty, kde jsem hrál a ještě jsem neoznačil „Zaplatil jsem“
  let unWatch = null;
  const setBadge = n => {
    const a = document.querySelector('.tabs a[href="match.html"]'); if (!a) return;
    let b = a.querySelector(".tab-badge");
    if (!n){ if (b) b.remove(); }
    else { if (!b){ b = document.createElement("span"); b.className = "tab-badge"; a.appendChild(b); } b.textContent = n > 9 ? "9+" : n; }
    a.setAttribute("aria-label", n ? `Zápasy, ${n} nezaplacen${n === 1 ? "ý kurt" : n < 5 ? "é kurty" : "ých kurtů"}` : "Zápasy");
    try { if (navigator.setAppBadge) n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } catch(e){}
  };
  api.onAuth(u => {
    if (typeof unWatch === "function") unWatch(); unWatch = null; setBadge(0);
    if (!u || !api.watchMatches) return;
    const d = new Date(); d.setDate(d.getDate() - 60);
    const from = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    unWatch = api.watchMatches(from, rows => setBadge(rows.filter(m =>
      (m.players || []).includes(u.uid) && m.booked && m.booked !== u.uid && (m.price || m.qr) && !(m.paid || []).includes(u.uid)).length));
  });

  // stránky můžou okno otevřít i odjinud (např. výzva "Přihlas se")
  window.padelOpenLogin = openLogin;
}
