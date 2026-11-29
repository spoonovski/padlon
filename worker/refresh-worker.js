// Cloudflare Worker: spouští kontrolu kurtů na GitHubu.
//  - POST z webu (tlačítko "Zkontrolovat teď"): jen pro přihlášené hráče z Firebase
//  - Cron Trigger každých 10 min: spolehlivější než plánovač GitHubu
//
// Nastavení (Settings → Variables and Secrets):
//   GH_TOKEN          (Secret)  fine-grained GitHub token, repo padlon, Actions: Read and write
//   FIREBASE_API_KEY  (Text)    apiKey z docs/firebase-config.js
//   REPO              (Text)    spoonovski/padlon
//   ALLOWED_ORIGIN    (Text)    https://spoonovski.github.io
//   FIREBASE_SA       (Secret)  celý JSON servisního účtu z Firebase (Project settings → Service accounts
//                               → Generate new private key). Potřeba jen pro obnovu hesla záchranným kódem.
//
//   ADMIN_NAMES       (Text)    jméno správce v appce (víc jmen oddělit čárkou) – smí resetovat heslo hráči
//
// POST /whoami (Bearer ID token): {admin: true/false}
// POST /admin-reset (Bearer ID token správce) {name, password}: nastaví hráči dočasné heslo.
// POST /reset {name, code, password}: obnova zapomenutého hesla záchranným kódem.
//   Kód se v databázi drží jen jako hash (recovery/{uid}), po úspěchu se smaže.
//   Po 5 špatných pokusech se účet na 15 minut zamkne.

const WORKFLOW = "check.yml";

function gh(env, path, init = {}) {
  return fetch(`https://api.github.com/repos/${env.REPO}/actions/workflows/${WORKFLOW}${path}`, {
    ...init,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${env.GH_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "padlon-refresh",
      ...(init.body ? {"Content-Type": "application/json"} : {}),
    },
  });
}

// Spustí kontrolu, pokud zrovna neběží a poslední nezačala před méně než 2 minutami.
async function dispatch(env) {
  const runs = await gh(env, "/runs?per_page=1");
  if (runs.ok) {
    const last = (await runs.json()).workflow_runs?.[0];
    if (last && (last.status !== "completed" || Date.now() - Date.parse(last.created_at) < 120_000)) {
      return {ok: true, already: true, started: last.created_at};
    }
  }
  const r = await gh(env, "/dispatches", {method: "POST", body: JSON.stringify({ref: "main"})});
  if (!r.ok) return {ok: false, status: r.status, detail: (await r.text()).slice(0, 200)};
  return {ok: true, started: new Date().toISOString()};
}

// Ověří přihlášení hráče: Firebase vrátí účet jen pro platný ID token.
async function isPlayer(env, idToken) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${env.FIREBASE_API_KEY}`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({idToken}),
  });
  if (!r.ok) return false;
  const u = (await r.json()).users?.[0];
  return !!(u && u.email);
}

// ---------------------------------------------------------------- obnova hesla
const slug = s => String(s).trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "hrac";
const normCode = c => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
async function sha256hex(text){
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlStr = s => b64url(new TextEncoder().encode(s));

// OAuth token servisního účtu (JWT podepsaný jeho klíčem), drží se v paměti do vypršení
let _tok = null;
async function googleToken(env){
  if (_tok && _tok.exp > Date.now() + 60_000) return _tok;
  const sa = JSON.parse(env.FIREBASE_SA);
  const now = Math.floor(Date.now() / 1000);
  const head = b64urlStr(JSON.stringify({alg: "RS256", typ: "JWT"}));
  const claim = b64urlStr(JSON.stringify({iss: sa.client_email, scope: "https://www.googleapis.com/auth/cloud-platform",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600}));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    {name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"}, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch("https://oauth2.googleapis.com/token", {method: "POST",
    headers: {"Content-Type": "application/x-www-form-urlencoded"},
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${head}.${claim}.${b64url(sig)}`});
  if (!r.ok) throw new Error("token " + r.status);
  const j = await r.json();
  _tok = {token: j.access_token, project: sa.project_id, exp: Date.now() + j.expires_in * 1000};
  return _tok;
}
async function gapi(env, url, init = {}){
  const t = await googleToken(env);
  return fetch(url.replace("{p}", t.project), {...init, headers: {"Authorization": `Bearer ${t.token}`, "Content-Type": "application/json", ...(init.headers || {})}});
}
const FS = "https://firestore.googleapis.com/v1/projects/{p}/databases/(default)/documents";
const IT = "https://identitytoolkit.googleapis.com/v1/projects/{p}";

async function resetPassword(env, body){
  const name = String(body.name || "").trim(), code = normCode(body.code), password = String(body.password || "");
  if (!name || code.length < 8) return [400, {ok: false, error: "Zadej jméno a záchranný kód."}];
  if (password.length < 6) return [400, {ok: false, error: "Nové heslo musí mít aspoň 6 znaků."}];
  if (!env.FIREBASE_SA) return [503, {ok: false, error: "Obnova hesla ještě není nastavená (chybí FIREBASE_SA)."}];
  const bad = [403, {ok: false, error: "Špatné jméno nebo záchranný kód."}];

  const email = `${slug(name)}@${env.AUTH_DOMAIN || "padlon.firebaseapp.com"}`;
  const lu = await gapi(env, `${IT}/accounts:lookup`, {method: "POST", body: JSON.stringify({email: [email]})});
  const uid = lu.ok ? (await lu.json()).users?.[0]?.localId : null;
  if (!uid) return bad;

  const doc = await gapi(env, `${FS}/recovery/${uid}`);
  if (!doc.ok) return bad;                                       // hráč si kód nenastavil
  const f = (await doc.json()).fields || {};
  const fails = +(f.fails?.integerValue || 0), lockUntil = +(f.lockUntil?.integerValue || 0);
  if (lockUntil > Date.now()) return [429, {ok: false, error: "Moc špatných pokusů. Zkus to za 15 minut."}];

  if (await sha256hex(`${uid}:${code}`) !== f.hash?.stringValue){
    const n = fails + 1, lock = n >= 5 ? Date.now() + 15 * 60_000 : 0;
    await gapi(env, `${FS}/recovery/${uid}?updateMask.fieldPaths=fails&updateMask.fieldPaths=lockUntil`, {method: "PATCH",
      body: JSON.stringify({fields: {fails: {integerValue: String(lock ? 0 : n)}, lockUntil: {integerValue: String(lock)}}})});
    return lock ? [429, {ok: false, error: "Moc špatných pokusů. Zkus to za 15 minut."}] : bad;
  }

  const up = await gapi(env, `${IT}/accounts:update`, {method: "POST", body: JSON.stringify({localId: uid, password})});
  if (!up.ok) return [502, {ok: false, error: "Heslo se nepodařilo změnit, zkus to znovu."}];
  await gapi(env, `${FS}/recovery/${uid}`, {method: "DELETE"});  // kód je jednorázový
  return [200, {ok: true}];
}

// Správce = přihlášený hráč, jehož jméno je v ADMIN_NAMES (porovnává se jako slug, tj. bez diakritiky a velikosti).
async function isAdmin(env, idToken){
  if (!idToken || !env.ADMIN_NAMES) return false;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${env.FIREBASE_API_KEY}`,
    {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({idToken})});
  if (!r.ok) return false;
  const mail = (await r.json()).users?.[0]?.email || "";
  const admins = env.ADMIN_NAMES.split(",").map(slug);
  return admins.includes(mail.split("@")[0]);
}
async function adminReset(env, body){
  const name = String(body.name || "").trim(), password = String(body.password || "");
  if (!name) return [400, {ok: false, error: "Zadej jméno hráče."}];
  if (password.length < 6) return [400, {ok: false, error: "Heslo musí mít aspoň 6 znaků."}];
  if (!env.FIREBASE_SA) return [503, {ok: false, error: "Chybí FIREBASE_SA."}];
  const email = `${slug(name)}@${env.AUTH_DOMAIN || "padlon.firebaseapp.com"}`;
  const lu = await gapi(env, `${IT}/accounts:lookup`, {method: "POST", body: JSON.stringify({email: [email]})});
  const uid = lu.ok ? (await lu.json()).users?.[0]?.localId : null;
  if (!uid) return [404, {ok: false, error: "Hráč s tímhle jménem neexistuje."}];
  const up = await gapi(env, `${IT}/accounts:update`, {method: "POST", body: JSON.stringify({localId: uid, password})});
  if (!up.ok) return [502, {ok: false, error: "Heslo se nepodařilo nastavit."}];
  return [200, {ok: true}];
}

export default {
  async fetch(req, env) {
    const cors = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Content-Type": "application/json",
    };
    const reply = (data, status = 200) => new Response(JSON.stringify(data), {status, headers: cors});
    if (req.method === "OPTIONS") return new Response(null, {headers: cors});
    if (req.method !== "POST") return reply({ok: true, info: "padlon refresh worker"});

    const path = new URL(req.url).pathname.replace(/\/+$/, "");
    const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (path === "/whoami") return reply({ok: true, admin: await isAdmin(env, bearer).catch(() => false)});
    if (path === "/admin-reset"){
      if (!(await isAdmin(env, bearer).catch(() => false))) return reply({ok: false, error: "Tohle smí jen správce."}, 403);
      let body = {}; try { body = await req.json(); } catch(e){}
      try { const [st, data] = await adminReset(env, body); return reply(data, st); }
      catch(e){ return reply({ok: false, error: "Nepovedlo se, zkus to později."}, 500); }
    }
    if (path === "/reset"){
      let body = {}; try { body = await req.json(); } catch(e){}
      try { const [st, data] = await resetPassword(env, body); return reply(data, st); }
      catch(e){ return reply({ok: false, error: "Obnova hesla teď nefunguje, zkus to později."}, 500); }
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token || !(await isPlayer(env, token))) return reply({ok: false, error: "login"}, 401);

    const res = await dispatch(env);
    return reply(res, res.ok ? 200 : 502);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(dispatch(env));
  },
};
