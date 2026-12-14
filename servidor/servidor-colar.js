var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// worker/firebase-rest.js
async function tokenAcesso() {
  if (cacheToken && cacheToken.exp > Date.now() + 6e4) return cacheToken.t;
  const sa = conta(), agora = Math.floor(Date.now() / 1e3);
  const cab = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const corpo = b64url(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/cloud-platform", aud: "https://oauth2.googleapis.com/token", iat: agora, exp: agora + 3600 }));
  const chave = await crypto.subtle.importKey("pkcs8", pemParaDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const ass = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chave, new TextEncoder().encode(cab + "." + corpo));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + cab + "." + corpo + "." + b64url(ass)
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("Login da conta de servi\xE7o falhou: " + JSON.stringify(j));
  cacheToken = { t: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1e3 };
  return cacheToken.t;
}
function paraFs(v) {
  if (v === null || v === void 0) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) && Math.abs(v) < 2 ** 53 ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.filter((x) => x !== void 0).map(paraFs) } };
  if (typeof v === "object") return { mapValue: { fields: campos(v) } };
  return { stringValue: String(v) };
}
function deFs(v) {
  if (!v) return null;
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(deFs);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, deFs(x)]));
  if ("referenceValue" in v) return v.referenceValue;
  if ("geoPointValue" in v) return v.geoPointValue;
  return null;
}
async function rest(caminho, opts = {}) {
  const r = await fetch(base() + caminho, { ...opts, headers: { Authorization: "Bearer " + await tokenAcesso(), "Content-Type": "application/json", ...opts.headers || {} } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error("Firestore " + r.status + ": " + (j.error?.message || JSON.stringify(j)));
    e.code = r.status;
    throw e;
  }
  return j;
}
function escrita(nome, dados, modo) {
  const w = { update: { name: nome, fields: campos(dados) } };
  if (modo === "merge" || modo === "update") w.updateMask = { fieldPaths: Object.keys(dados).filter((k) => dados[k] !== void 0).map(caminhoCampo) };
  if (modo === "update") w.currentDocument = { exists: true };
  return w;
}
async function commit(writes, transaction) {
  return rest(`projects/${projeto()}/databases/(default)/documents:commit`, { method: "POST", body: JSON.stringify({ writes, ...transaction ? { transaction } : {} }) });
}
async function chavePublica(kid) {
  if (!chavesGoogle || chavesGoogle.exp < Date.now() || !chavesGoogle.k[kid]) {
    const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    const j = await r.json(), m = /max-age=(\d+)/.exec(r.headers.get("cache-control") || "");
    chavesGoogle = { exp: Date.now() + (m ? +m[1] : 3600) * 1e3, k: Object.fromEntries((j.keys || []).map((k) => [k.kid, k])) };
  }
  const jwk = chavesGoogle.k[kid];
  if (!jwk) throw new Error("chave do token desconhecida");
  return crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
}
// login de outro projeto Firebase (ex.: DATACON): mesma chave pública do Google, outro "aud"
async function verifyIdTokenDe(token, pid) {
  const [h, p, s] = String(token || "").split(".");
  if (!s || !pid) throw Object.assign(new Error("login ausente"), { status: 401 });
  const cab = JSON.parse(new TextDecoder().decode(deB64url(h))), c = JSON.parse(new TextDecoder().decode(deB64url(p)));
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", await chavePublica(cab.kid), deB64url(s), new TextEncoder().encode(h + "." + p));
  const agora = Date.now() / 1e3;
  if (!ok || cab.alg !== "RS256" || c.aud !== pid || c.iss !== "https://securetoken.google.com/" + pid || c.exp < agora || c.iat > agora + 300 || !c.sub)
    throw Object.assign(new Error("login inv\xE1lido ou vencido"), { status: 401 });
  return { ...c, uid: c.sub };
}
// token de entrada (custom token) assinado com a conta de serviço: o app entra com signInWithCustomToken
async function createCustomToken(uid, claims) {
  const sa = conta(), agora = Math.floor(Date.now() / 1e3);
  const cab = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const corpo = b64url(JSON.stringify({ iss: sa.client_email, sub: sa.client_email, aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit", iat: agora, exp: agora + 3600, uid: String(uid).slice(0, 128), ...claims ? { claims } : {} }));
  const chave = await crypto.subtle.importKey("pkcs8", pemParaDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const ass = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chave, new TextEncoder().encode(cab + "." + corpo));
  return cab + "." + corpo + "." + b64url(ass);
}
async function verifyIdToken(token) {
  const [h, p, s] = String(token || "").split(".");
  if (!s) throw Object.assign(new Error("login ausente"), { status: 401 });
  const cab = JSON.parse(new TextDecoder().decode(deB64url(h))), c = JSON.parse(new TextDecoder().decode(deB64url(p)));
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", await chavePublica(cab.kid), deB64url(s), new TextEncoder().encode(h + "." + p));
  const agora = Date.now() / 1e3, pid = projeto();
  if (!ok || cab.alg !== "RS256" || c.aud !== pid || c.iss !== "https://securetoken.google.com/" + pid || c.exp < agora || c.iat > agora + 300 || !c.sub)
    throw Object.assign(new Error("login inv\xE1lido ou vencido"), { status: 401 });
  return { ...c, uid: c.sub };
}
async function updateUser(uid, dados) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projeto()}/accounts:update`, {
    method: "POST",
    headers: { Authorization: "Bearer " + await tokenAcesso(), "Content-Type": "application/json" },
    body: JSON.stringify({ localId: uid, ...dados.password ? { password: dados.password } : {} })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("N\xE3o foi poss\xEDvel trocar a senha: " + (j.error?.message || r.status));
  return { uid };
}
async function createUser(dados) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projeto()}/accounts`, {
    method: "POST",
    headers: { Authorization: "Bearer " + await tokenAcesso(), "Content-Type": "application/json" },
    body: JSON.stringify({ email: dados.email, password: dados.password, displayName: dados.displayName || void 0 })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error("N\xE3o foi poss\xEDvel criar o login: " + (j.error?.message || r.status)), { code: /EMAIL_EXISTS/.test(j.error?.message || "") ? "auth/email-already-exists" : "" });
  return { uid: j.localId };
}
async function enviarFcm(msg) {
  const m = { ...msg };
  if (m.android && typeof m.android.ttl === "number") m.android = { ...m.android, ttl: Math.round(m.android.ttl / 1e3) + "s" };
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${projeto()}/messages:send`, {
    method: "POST",
    headers: { Authorization: "Bearer " + await tokenAcesso(), "Content-Type": "application/json" },
    body: JSON.stringify({ message: m })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error("FCM " + r.status + ": " + (j.error?.message || "")), { codigo: j.error?.details?.[0]?.errorCode || j.error?.status });
  return j.name;
}
var conta, b64url, deB64url, pemParaDer, cacheToken, campos, caminhoCampo, caminhoConsulta, autoId, projeto, raiz, base, snap, DocRef, Consulta, firestore, chavesGoogle, admin, firebase_rest_default;
var init_firebase_rest = __esm({
  "worker/firebase-rest.js"() {
    conta = () => {
      const raw = globalThis.process?.env?.FIREBASE_SERVICE_ACCOUNT;
      if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT n\xE3o configurado");
      return typeof raw === "string" ? JSON.parse(raw) : raw;
    };
    b64url = (buf) => {
      const s = typeof buf === "string" ? btoa(unescape(encodeURIComponent(buf))) : btoa(String.fromCharCode(...new Uint8Array(buf)));
      return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    };
    deB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
    pemParaDer = (pem) => Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
    cacheToken = null;
    campos = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== void 0).map(([k, x]) => [k, paraFs(x)]));
    caminhoCampo = (k) => /^[A-Za-z_][A-Za-z_0-9]*$/.test(k) ? k : "`" + k.replace(/[`\\]/g, (c) => "\\" + c) + "`";
    caminhoConsulta = (k) => String(k).split(".").map(caminhoCampo).join(".");
    autoId = () => {
      const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", b = crypto.getRandomValues(new Uint8Array(20));
      return [...b].map((x) => a[x % 62]).join("");
    };
    projeto = () => conta().project_id;
    raiz = () => `projects/${projeto()}/databases/(default)/documents`;
    base = () => "https://firestore.googleapis.com/v1/";
    snap = (id, doc) => ({ id, exists: !!doc, ref: null, data: () => doc ? deFs({ mapValue: { fields: doc.fields || {} } }) : void 0, get: (c) => doc ? (deFs({ mapValue: { fields: doc.fields || {} } }) || {})[c] : void 0 });
    DocRef = class {
      constructor(col, id) {
        this.col = col;
        this.id = id;
        this.path = `${col}/${id}`;
      }
      get nome() {
        return `${raiz()}/${this.path}`;
      }
      async get() {
        // 12/12: a leitura de um documento traz a referência (.ref), igual ao Firebase; antes vinha null
        let s;
        try {
          s = snap(this.id, await rest(this.nome));
        } catch (e) {
          if (e.code !== 404) throw e;
          s = snap(this.id, null);
        }
        s.ref = this;
        return s;
      }
      async set(dados, opt = {}) {
        await commit([escrita(this.nome, dados, opt.merge ? "merge" : "set")]);
      }
      async update(dados) {
        await commit([escrita(this.nome, dados, "update")]);
      }
      async delete() {
        await commit([{ delete: this.nome }]);
      }
      collection(sub) {
        return new Consulta(`${this.path}/${sub}`);
      }
    };
    Consulta = class _Consulta {
      constructor(col, filtros = [], lim = 0, ordem = null) {
        this.col = col;
        this.filtros = filtros;
        this.lim = lim;
        this.ordem = ordem;
      }
      doc(id) {
        return new DocRef(this.col, id || autoId());
      }
      async add(dados) {
        const d = this.doc();
        await d.set(dados);
        return d;
      }
      where(campo, op, valor) {
        return new _Consulta(this.col, [...this.filtros, [campo, op, valor]], this.lim, this.ordem);
      }
      limit(n) {
        return new _Consulta(this.col, this.filtros, n, this.ordem);
      }
      orderBy(campo, dir = "asc") {
        return new _Consulta(this.col, this.filtros, this.lim, [campo, dir]);
      }
      async get() {
        const partes = this.col.split("/"), colId = partes.pop(), pai = partes.length ? `${raiz()}/${partes.join("/")}` : raiz();
        const OPS = { "==": "EQUAL", "!=": "NOT_EQUAL", "<": "LESS_THAN", "<=": "LESS_THAN_OR_EQUAL", ">": "GREATER_THAN", ">=": "GREATER_THAN_OR_EQUAL", "array-contains": "ARRAY_CONTAINS", in: "IN" };
        const f = this.filtros.map(([c, op, v]) => ({ fieldFilter: { field: { fieldPath: caminhoConsulta(c) }, op: OPS[op], value: paraFs(v) } }));
        const q = { from: [{ collectionId: colId }] };
        if (f.length === 1) q.where = f[0];
        else if (f.length > 1) q.where = { compositeFilter: { op: "AND", filters: f } };
        if (this.ordem) q.orderBy = [{ field: { fieldPath: caminhoConsulta(this.ordem[0]) }, direction: this.ordem[1] === "desc" ? "DESCENDING" : "ASCENDING" }];
        if (this.lim) q.limit = this.lim;
        const r = await rest(pai.replace(base(), "") + ":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: q }) });
        const docs = (Array.isArray(r) ? r : []).filter((x) => x.document).map((x) => {
          const id = x.document.name.split("/").pop();
          const s = snap(id, x.document);
          s.ref = new DocRef(this.col, id);
          return s;
        });
        return { empty: !docs.length, size: docs.length, docs, forEach: (fn) => docs.forEach(fn) };
      }
    };
    firestore = {
      collection: (c) => new Consulta(c),
      doc: (p) => {
        const i = p.lastIndexOf("/");
        return new DocRef(p.slice(0, i), p.slice(i + 1));
      },
      // 12/12: vários documentos numa chamada só (batchGet), para não passar do limite do plano grátis
      async getAll(...refs) {
        if (!refs.length) return [];
        const r = await rest(`projects/${projeto()}/databases/(default)/documents:batchGet`, { method: "POST", body: JSON.stringify({ documents: refs.map((x) => x.nome) }) });
        const achados = new Map();
        for (const x of Array.isArray(r) ? r : []) if (x.found) achados.set(x.found.name, x.found);
        return refs.map((ref) => {
          const s = snap(ref.id, achados.get(ref.nome) || null);
          s.ref = ref;
          return s;
        });
      },
      batch() {
        const ws = [];
        return { set: (ref, d, o = {}) => ws.push(escrita(ref.nome, d, o.merge ? "merge" : "set")), update: (ref, d) => ws.push(escrita(ref.nome, d, "update")), delete: (ref) => ws.push({ delete: ref.nome }), commit: () => commit(ws) };
      },
      // transação de verdade: leituras com o id da transação, escritas no commit (o Firestore recusa se alguém mudou no meio)
      async runTransaction(fn) {
        for (let tentativa = 0; tentativa < 5; tentativa++) {
          const { transaction } = await rest(`projects/${projeto()}/databases/(default)/documents:beginTransaction`, { method: "POST", body: "{}" });
          const ws = [];
          const t = {
            get: async (ref) => {
              let s;
              try {
                s = snap(ref.id, await rest(ref.nome + "?transaction=" + encodeURIComponent(transaction)));
              } catch (e) {
                if (e.code !== 404) throw e;
                s = snap(ref.id, null);
              }
              s.ref = ref;
              return s;
            },
            set: (ref, d, o = {}) => {
              ws.push(escrita(ref.nome, d, o.merge ? "merge" : "set"));
              return t;
            },
            update: (ref, d) => {
              ws.push(escrita(ref.nome, d, "update"));
              return t;
            },
            delete: (ref) => {
              ws.push({ delete: ref.nome });
              return t;
            }
          };
          const res = await fn(t);
          try {
            await commit(ws, transaction);
            return res;
          } catch (e) {
            if (e.code !== 409 && e.code !== 400 && e.code !== 412) throw e;
          }
        }
        throw new Error("transa\xE7\xE3o n\xE3o conclu\xEDda depois de 5 tentativas");
      }
    };
    chavesGoogle = null;
    admin = {
      apps: [],
      initializeApp() {
        admin.apps.push({});
        return {};
      },
      credential: { cert: (x) => x },
      firestore: () => firestore,
      auth: () => ({ verifyIdToken, verifyIdTokenDe, createCustomToken, updateUser, createUser }),
      messaging: () => ({ send: enviarFcm })
    };
    firebase_rest_default = admin;
  }
});

// api/_ios.js
async function mdm(path, { method = "GET", form } = {}) {
  const k = process.env.SIMPLEMDM_API_KEY;
  if (!k) throw Object.assign(new Error("Trava do iPhone n\xE3o configurada: falta a chave do MDM (SIMPLEMDM_API_KEY) no servidor."), { status: 400 });
  const r = await fetch(BASE + path, {
    method,
    headers: { Authorization: "Basic " + btoa(k + ":"), ...form ? { "content-type": "application/x-www-form-urlencoded" } : {} },
    ...form ? { body: new URLSearchParams(form).toString() } : {}
  });
  const t = await r.text();
  let j = {};
  try {
    j = t ? JSON.parse(t) : {};
  } catch (e) {
    j = { texto: t };
  }
  if (!r.ok) throw Object.assign(new Error("MDM: " + (j.errors?.[0]?.title || j.error || "erro " + r.status)), { status: r.status === 404 ? 404 : 502 });
  return j;
}
async function acharPorSerie(serial) {
  const s = String(serial || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length < 8) throw Object.assign(new Error("N\xFAmero de s\xE9rie inv\xE1lido."), { status: 400 });
  const j = await mdm("/devices?limit=20&include_awaiting_enrollment=true&search=" + encodeURIComponent(s));
  const lista4 = (j.data || []).map((d) => ({ id: d.id, ...d.attributes }));
  return lista4.find((d) => String(d.serial_number || "").toUpperCase() === s) || null;
}
function etapaTotal(d) {
  if (d.etapaTotalDias != null) return Math.max(1, +d.etapaTotalDias || 7);
  return (+d.toleranciaDias || 0) + 1;
}
function avaliarIos(d, agora = Date.now()) {
  if (d.quitado || d.status === "QUITADO") return { travar: false, final: true, motivo: "Contrato quitado" };
  if (d.status === "CANCELADO") return { travar: false, final: true, motivo: "Contrato cancelado" };
  if (d.removerRemoto) return { travar: false, final: true, motivo: "Remo\xE7\xE3o autorizada pela loja" };
  if (d.roubo && !d.roubo.liberadoEm) return { travar: true, motivo: `Aparelho com comunica\xE7\xE3o de ${String(d.roubo.tipo || "roubo").toLowerCase()}` };
  if (d.modo === "TRAVAR") return { travar: true, motivo: "Bloqueio solicitado pela loja" };
  if (d.modo === "LIBERAR") return { travar: false, motivo: "Liberado pela loja" };
  if ((+d.liberadoAte || 0) > agora) return { travar: false, motivo: "Libera\xE7\xE3o tempor\xE1ria" };
  if ((+d.confianca?.ate || 0) > agora) return { travar: false, motivo: "Libera\xE7\xE3o de confian\xE7a (24 h)" };
  const hoje3 = Date.parse(hojeBR());
  let maior = 0, atrasadas = 0;
  for (const p of d.parcelas || []) {
    if (p.pago || !p.venc) continue;
    const dias6 = Math.floor((hoje3 - Date.parse(p.venc)) / DIA);
    if (dias6 > 0) {
      atrasadas++;
      maior = Math.max(maior, dias6);
    }
  }
  if (maior >= etapaTotal(d)) return { travar: true, motivo: atrasadas === 1 ? "1 parcela em atraso" : `${atrasadas} parcelas em atraso` };
  return { travar: false, motivo: maior ? `Parcela em atraso h\xE1 ${maior} dia(s)` : "Em dia" };
}
async function sincronizarIos(db2, token, dados) {
  const ref = db2.collection("aparelhos").doc(String(token));
  const d = dados || (await ref.get()).data();
  if (!d?.ios) return false;
  if (!d.mdmId) return { ok: false, motivo: "iPhone ainda n\xE3o vinculado ao MDM" };
  const r = avaliarIos(d), ant = d.mdm || {};
  const novo = { ...ant, verificadoEm: Date.now(), motivo: r.motivo, erro: "" };
  try {
    if (r.travar && !ant.perdido) {
      const fone = String(d.lojaTelefone || d.telefoneSuporte || "").replace(/\D/g, "");
      await mdm(`/devices/${d.mdmId}/lost_mode`, { method: "POST", form: {
        message: `${d.lojaNome || d.recebedor || "NexumCell"}: ${r.motivo}. Regularize o pagamento para liberar o iPhone${d.portal ? " pelo portal " + d.portal : ""}.`.slice(0, 380),
        ...fone ? { phone_number: fone } : {},
        footnote: `Contrato n\xBA ${d.vendaNumero || ""} \xB7 ${d.clienteNome || ""}`.slice(0, 120)
      } });
      Object.assign(novo, { perdido: true, travadoEm: Date.now() });
    } else if (!r.travar && ant.perdido) {
      await mdm(`/devices/${d.mdmId}/lost_mode`, { method: "DELETE" });
      Object.assign(novo, { perdido: false, liberadoEm: Date.now() });
    }
    if (r.final && !ant.final) Object.assign(novo, { final: true, finalEm: Date.now(), aviso: "Contrato encerrado: libere o iPhone tamb\xE9m no Apple Business Manager (Liberar dispositivo) para o cliente ficar livre do gerenciamento." });
  } catch (e) {
    novo.erro = String(e.message || e).slice(0, 200);
  }
  await ref.set({ mdm: novo, travado: !!novo.perdido }, { merge: true });
  return { ok: !novo.erro, ...novo };
}
async function iosRotina(db2) {
  if (!mdmLigado()) return { ios: "MDM n\xE3o configurado" };
  const aps = (await db2.collection("aparelhos").where("ios", "==", true).get()).docs;
  let travados = 0, liberados = 0, erros = 0;
  for (const a of aps) {
    const d = a.data();
    if (!d.mdmId || d.mdm?.final) continue;
    const r = await sincronizarIos(db2, a.id, d);
    if (r?.erro) erros++;
    else if (r?.perdido && !d.mdm?.perdido) travados++;
    else if (r && !r.perdido && d.mdm?.perdido) liberados++;
  }
  return { iosTotal: aps.length, iosTravados: travados, iosLiberados: liberados, iosErros: erros };
}
var BASE, DIA, mdmLigado, hojeBR;
var init_ios = __esm({
  "api/_ios.js"() {
    BASE = "https://a.simplemdm.com/api/v1";
    DIA = 864e5;
    mdmLigado = () => !!process.env.SIMPLEMDM_API_KEY;
    hojeBR = () => new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
  }
});

// api/_base.js
async function asaasConf() {
  if (!_cofre || _cofre.em < Date.now() - 6e4) {
    let d2 = {};
    try {
      d2 = (await db.collection("segredos").doc("asaas").get()).data() || {};
    } catch (e) {
      d2 = {};
    }
    _cofre = { em: Date.now(), d: d2 };
  }
  const d = _cofre.d, chave = String(d.chave || "").trim();
  if (chave) return { chave, url: d.ambiente === "producao" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3", webhookToken: d.webhookToken || process.env.ASAAS_WEBHOOK_TOKEN || "", origem: "painel", ambiente: d.ambiente === "producao" ? "producao" : "sandbox" };
  return { chave: process.env.ASAAS_API_KEY || "", url: ASAAS(), webhookToken: process.env.ASAAS_WEBHOOK_TOKEN || "", origem: "servidor", ambiente: ASAAS().includes("sandbox") ? "sandbox" : "producao" };
}
async function config() {
  if (_cfg && _cfg.em > Date.now() - 3e5) return _cfg.d;
  const d = (await db.collection("config").doc("sistema").get()).data() || {};
  _cfg = { em: Date.now(), d };
  return d;
}
async function asaas(path, opts = {}) {
  const ac = await asaasConf();
  if (!ac.chave) throw new Error("Asaas n\xE3o configurado: cole a chave em Configura\xE7\xF5es \u2192 Asaas");
  const r = await fetch(ac.url + path, {
    ...opts,
    headers: { "Content-Type": "application/json", access_token: ac.chave, "User-Agent": "nexumcell", ...opts.headers || {} }
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Asaas " + r.status + ": " + JSON.stringify(j.errors || j));
  return j;
}
function cors(req, res) {
  res.setHeader("Access-Control-Allow-Origin", process.env.PORTAL_ORIGEM || "https://nexumrh.github.io");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return true;
  }
  return false;
}
function encargos(p, ap, data = hoje()) {
  const dias6 = Math.round((new Date(data) - new Date(p.venc)) / 864e5);
  if (dias6 < 0) return r2(p.valor * (1 - (ap.descontoPct || 0) / 100));
  if (dias6 === 0) return p.valor;
  return r2(p.valor * (1 + (ap.multaPct || 0) / 100 + (ap.moraDiaPct || 0) / 100 * dias6));
}
async function baixarParcela(vendaId, n, valorPago, forma, obs, por = "Asaas (autom\xE1tico)") {
  const ref = db.collection("vendas").doc(vendaId);
  let acabouDeQuitar = false, pagouAgora = false;
  await db.runTransaction(async (t) => {
    const s = await t.get(ref);
    if (!s.exists) throw new Error("venda n\xE3o encontrada");
    const v2 = s.data();
    pagouAgora = (v2.parcelas || []).some((p) => p.n === n && !p.pago);
    const parcelas = (v2.parcelas || []).map(
      (p) => p.n === n && !p.pago ? { ...p, pago: true, pagoEm: hoje(), valorPago: r2(valorPago), forma, obs, por, baixadoEm: Date.now() } : p
    );
    const quitado = parcelas.every((p) => p.pago);
    acabouDeQuitar = quitado && !v2.quitadoEm;
    t.update(ref, { parcelas, status: quitado ? "QUITADA" : v2.status, ...quitado ? { quitadoEm: Date.now() } : {} });
    if (v2.aparelhoToken) {
      t.update(db.collection("aparelhos").doc(v2.aparelhoToken), {
        parcelas: parcelas.map(paraAparelho),
        quitado,
        status: quitado ? "QUITADO" : "ATIVO"
      });
    }
    t.set(db.collection("logs").doc(), { em: Date.now(), acao: por.startsWith("Asaas") ? "Pagamento autom\xE1tico (Asaas)" : "Baixa de parcela", alvo: vendaId, det: `parcela ${n} \xB7 R$ ${valorPago} \xB7 ${forma}`, por });
  });
  const v = (await ref.get()).data();
  if (v?.aparelhoToken) await pushAparelho(v.aparelhoToken);
  if (pagouAgora && v?.aparelhoToken) await avisoPagamentoApp(vendaId, v, n, valorPago, acabouDeQuitar).catch(() => {
  });
  if (acabouDeQuitar && v) {
    v.id = vendaId;
    await preAprovarAoQuitar(v);
  } else if (v && (v.parcelas || []).length >= 2 && (v.parcelas || []).filter((p) => !p.pago).length === 1) {
    const emDia = (v.parcelas || []).filter((p) => p.pago).every((p) => !p.pagoEm || (new Date(String(p.pagoEm).slice(0, 10)) - new Date(p.venc)) / 864e5 <= 3);
    if (emDia && !(v.acordos || []).length) {
      v.id = vendaId;
      await preAprovarAoQuitar(v, "falta s\xF3 a \xFAltima parcela, tudo pago em dia");
    }
  }
}
async function preAprovarAoQuitar(v, motivo = "quitou um contrato") {
  try {
    const cpf = v.clienteCpf;
    const renda = Number(v.cliente?.renda) || 0;
    if (!cpf || !(renda > 0)) return;
    const h = hoje();
    const hist = (await db.collection("vendas").where("clienteCpf", "==", cpf).get()).docs.map((d) => d.data());
    if (hist.some((x) => ["ATIVA", "INSTALANDO"].includes(x.status) && (x.parcelas || []).some((p) => !p.pago && p.venc < h))) return;
    const cfg = (await db.collection("config").doc("sistema").get()).data() || {};
    const mult = Number(cfg.preAprovadoMult) || 2.5;
    const valor = Math.round(Math.min(renda * mult, Number(cfg.preAprovadoMax) || 6e3) / 50) * 50;
    if (!(valor > 0)) return;
    const ate = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
    const atual = (await db.collection("clientes").doc(cpf).get()).data()?.preAprovado;
    if (atual && atual.ate >= h && Number(atual.valor) >= valor) return;
    const cond = { entradaPct: Math.max(0, Math.min(90, Number(cfg.recompraEntradaPct ?? 20))), descontoPct: Math.max(0, Math.min(50, Number(cfg.recompraDescontoPct ?? 5))) };
    const pre = { valor, ate, em: Date.now(), vendaId: v.id, loja: v.lojaNome || "", motivo, ...cond };
    await db.collection("clientes").doc(cpf).set({ preAprovado: pre }, { merge: true });
    if (v.aparelhoToken) await db.collection("aparelhos").doc(v.aparelhoToken).set({ preAprovado: { valor, ate, em: pre.em, loja: pre.loja, ...cond } }, { merge: true });
    await db.collection("logs").add({ em: Date.now(), acao: "Pr\xE9-aprova\xE7\xE3o do Bom Pagador (" + motivo + ")", alvo: cpf, det: `R$ ${valor} at\xE9 ${ate}`, por: "Sistema" });
  } catch (e) {
    console.warn("preAprovarAoQuitar", e.message);
  }
}
async function pushNotificacao(token, titulo, texto) {
  try {
    if (!token) return false;
    const a = (await db.collection("aparelhos").doc(String(token)).get()).data();
    const t = a?.checkin?.push;
    if (!t) return false;
    await firebase_rest_default.messaging().send({ token: t, notification: { title: titulo, body: String(texto).slice(0, 230) }, data: { acao: "sync", em: String(Date.now()) }, android: { priority: "high", ttl: 86400 * 1e3 } });
    return true;
  } catch (e) {
    console.warn("push", token, e.message);
    return false;
  }
}
// ---------- novidade 21: avisos por notificação no app do cliente (12/12) ----------
// Usa a mesma notificação do app que já existe (pushNotificacao). Cada tipo pode ser desligado em config.avisosApp: { pagamento: false, liberacao: false, quitacao: false }.
async function avisoApp(token, tipo, titulo, texto, chave = "") {
  try {
    if (!token) return false;
    const cfg = await config();
    if (cfg.avisosApp && cfg.avisosApp[tipo] === false) return false;
    let marca = null;
    if (chave) {
      marca = db.collection("avisosAppEnviados").doc(`${token}_${chave}`.replace(/[\/.#$\[\]]/g, "-").slice(0, 300));
      if ((await marca.get()).exists) return false;
    }
    const ok = await pushNotificacao(token, titulo, texto);
    if (marca) await marca.set({ token: String(token), tipo, em: Date.now(), entregue: !!ok });
    return ok;
  } catch (e) {
    console.warn("avisoApp", e.message);
    return false;
  }
}
async function avisoPagamentoApp(vendaId, v, n, valorPago, quitou) {
  const tk = String(v.aparelhoToken || "");
  if (!tk) return false;
  if (quitou) return avisoApp(tk, "quitacao", "Contrato quitado", `Parab\xE9ns! Voc\xEA pagou todas as parcelas${v.aparelho?.modelo ? " do " + v.aparelho.modelo : ""}. Obrigado pela confian\xE7a.`, `quit_${vendaId}`);
  const ap = (await db.collection("aparelhos").doc(tk).get()).data() || {};
  const depois = avaliarIos(ap), antes = avaliarIos({ ...ap, quitado: false, status: "ATIVO", parcelas: (ap.parcelas || []).map((p) => p.n === n ? { ...p, pago: false } : p) });
  const liberou = antes.travar && !depois.travar, h = hojeBR(), restam = (ap.parcelas || []).filter((p) => !p.pago && p.venc && p.venc < h).length;
  let texto = `Recebemos o pagamento da parcela ${n} (${brl(valorPago)}). Obrigado!`;
  if (liberou) texto += " Seu aparelho foi liberado e volta ao normal em instantes.";
  else if (restam) texto += restam === 1 ? " Ainda h\xE1 1 parcela em atraso." : ` Ainda h\xE1 ${restam} parcelas em atraso.`;
  return avisoApp(tk, liberou ? "liberacao" : "pagamento", liberou ? "Pagamento recebido: aparelho liberado" : "Pagamento recebido", texto, `pag_${vendaId}_${n}`);
}
// ---------- novidade 22: relatório do mês por e-mail para o dono, a partir do dia 1 (12/12) ----------
var MESES_PT = ["janeiro", "fevereiro", "mar\xE7o", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
function mesAntes(mes) {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}
function limitesMes(mes) {
  const [a, m] = mes.split("-").map(Number), prox = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
  return { ini: Date.parse(mes + "-01T00:00:00-03:00"), fim: Date.parse(prox + "-01T00:00:00-03:00"), iniIso: mes + "-01", fimIso: prox + "-01" };
}
function calcularMes(mes, l, hojeIso) {
  const L = limitesMes(mes), noMes = (ms) => +ms >= L.ini && +ms < L.fim, isoNoMes = (s) => !!s && String(s).slice(0, 10) >= L.iniIso && String(s).slice(0, 10) < L.fimIso;
  const efetivas = l.vendas.filter((v) => ["ATIVA", "QUITADA"].includes(v.status)), novas = efetivas.filter((v) => noMes(v.criadoEm));
  const porLoja = {};
  novas.forEach((v) => porLoja[v.lojaNome || v.lojaId || "—"] = (porLoja[v.lojaNome || v.lojaId || "—"] || 0) + 1);
  const r = {
    mes,
    vendas: novas.length,
    financiado: r2(novas.reduce((s, v) => s + (+v.financiado || 0), 0)),
    lojas: Object.entries(porLoja).sort((a, b) => b[1] - a[1]).slice(0, 5),
    canceladas: l.vendas.filter((v) => v.status === "CANCELADA" && noMes(v.canceladoEm || v.atualizadoEm || v.criadoEm)).length,
    aprovadas: l.vendas.filter((v) => noMes(v.aprovadoEm)).length,
    reprovadas: l.vendas.filter((v) => noMes(v.reprovadoEm)).length,
    pre: l.pre.filter((p) => noMes(p.criadoEm)).length,
    preAprov: l.pre.filter((p) => noMes(p.criadoEm) && p.status === "PRE_APROVADO").length,
    preRecus: l.pre.filter((p) => noMes(p.criadoEm) && p.status === "RECUSADA").length,
    recebido: 0, parcelasPagas: 0, recuperado: 0,
    quitados: efetivas.filter((v) => noMes(v.quitadoEm)).length,
    venceram: 0, valorVenceu: 0, emDia: 0, comAtraso: 0, abertas: 0,
    atrasoHoje: 0, contratosAtraso: 0
  };
  for (const v of efetivas) {
    let atrasado = false;
    for (const p of v.parcelas || []) {
      const valor = +(p.valorPago ?? p.valor) || 0;
      if (p.pago && isoNoMes(p.pagoEm)) {
        r.recebido += valor;
        r.parcelasPagas++;
        if (String(p.pagoEm).slice(0, 10) > p.venc) r.recuperado += valor;
      }
      if (isoNoMes(p.venc)) {
        r.venceram++;
        r.valorVenceu += +p.valor || 0;
        if (!p.pago) r.abertas++;
        else if (p.pagoEm && String(p.pagoEm).slice(0, 10) <= p.venc) r.emDia++;
        else r.comAtraso++;
      }
      if (!p.pago && p.venc && p.venc < hojeIso && v.status === "ATIVA") {
        r.atrasoHoje += +p.valor || 0;
        atrasado = true;
      }
    }
    if (atrasado) r.contratosAtraso++;
  }
  for (const k of ["recebido", "recuperado", "valorVenceu", "atrasoHoje"]) r[k] = r2(r[k]);
  r.inadPct = r.venceram ? Math.round(r.abertas / r.venceram * 1e3) / 10 : 0;
  const ouv = l.ouv.filter((o) => noMes(o.em)), tipos = {};
  ouv.forEach((o) => tipos[o.tipo || "OUTRO"] = (tipos[o.tipo || "OUTRO"] || 0) + 1);
  const notas = l.aval.filter((a) => noMes(a.em) && +a.nota > 0);
  Object.assign(r, { ouvidoria: ouv.length, ouvTipos: tipos, notas: notas.length, notasBaixas: notas.filter((a) => +a.nota <= 2).length, notaMedia: notas.length ? Math.round(notas.reduce((s, a) => s + +a.nota, 0) / notas.length * 10) / 10 : null, chamados: l.chamados.filter((c) => noMes(c.criadoEm)).length });
  return r;
}
function textoRelatorioMes(r, ant, empresa) {
  const [a, m] = r.mes.split("-").map(Number), nomeMes = `${MESES_PT[m - 1]} de ${a}`, pl = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const comp = (x, y, f = String) => ant ? ` No m\xEAs anterior: ${f(y)}.` : "";
  const tipos = Object.entries(r.ouvTipos).map(([k, n]) => `${n} ${k.toLowerCase().replace(/_/g, " ")}`).join(", ");
  return [
    `Resumo de ${nomeMes}.`,
    "",
    "VENDAS",
    `• ${pl(r.vendas, "venda efetivada", "vendas efetivadas")} (${brl(r.financiado)} financiados).${comp(r.vendas, ant?.vendas)}`,
    r.lojas.length ? `• Lojas com mais vendas: ${r.lojas.map(([k, n]) => `${k} (${n})`).join(", ")}.` : "• Nenhuma loja vendeu no m\xEAs.",
    `• ${pl(r.canceladas, "venda cancelada", "vendas canceladas")}.`,
    "",
    "AN\xC1LISE DE CR\xC9DITO",
    `• Pr\xE9-an\xE1lises: ${r.pre} (${r.preAprov} pr\xE9-aprovadas e ${r.preRecus} recusadas).`,
    `• Vendas aprovadas: ${r.aprovadas}. Reprovadas: ${r.reprovadas}.`,
    "",
    "RECEBIMENTOS",
    `• ${brl(r.recebido)} recebidos em ${pl(r.parcelasPagas, "parcela", "parcelas")}.${comp(r.recebido, ant?.recebido, brl)}`,
    `• Desse total, ${brl(r.recuperado)} vieram de parcelas pagas depois do vencimento.`,
    `• ${pl(r.quitados, "contrato quitado", "contratos quitados")}.`,
    "",
    "INADIMPL\xCANCIA",
    `• ${pl(r.venceram, "parcela venceu", "parcelas venceram")} no m\xEAs (${brl(r.valorVenceu)}): ${r.emDia} pagas em dia, ${r.comAtraso} pagas com atraso e ${r.abertas} ainda em aberto (${String(r.inadPct).replace(".", ",")}%).`,
    `• Hoje h\xE1 ${brl(r.atrasoHoje)} em atraso, em ${pl(r.contratosAtraso, "contrato", "contratos")}.`,
    "",
    "RECLAMA\xC7\xD5ES E ATENDIMENTO",
    `• Ouvidoria: ${pl(r.ouvidoria, "protocolo", "protocolos")}${tipos ? ` (${tipos})` : ""}.`,
    `• Notas da pesquisa de atendimento: ${r.notas}${r.notas ? `, m\xE9dia ${String(r.notaMedia).replace(".", ",")} de 5, ${pl(r.notasBaixas, "nota 1 ou 2", "notas 1 ou 2")}` : ""}.`,
    `• Chamados abertos pelas lojas: ${r.chamados}.`,
    "",
    `Os n\xFAmeros v\xEAm direto do sistema no dia em que este e-mail foi gerado. Detalhes por contrato ficam no Portal do Dono.`,
    "",
    empresa || "NexumCell"
  ].join("\n");
}
async function relatorioMensal(cfg, forcar = false) {
  if (cfg.relMensal === "nao") return { relatorioMensal: "desligado" };
  const h = hoje();
  if (!forcar && Number(h.slice(8, 10)) > 3) return { relatorioMensal: "s\xF3 nos dias 1 a 3" };
  if (!brevoLigado()) return { relatorioMensal: "sem e-mail configurado" };
  const para = process.env.DONO_EMAIL;
  if (!para) return { relatorioMensal: "sem DONO_EMAIL" };
  const mes = mesAntes(h.slice(0, 7)), marca = db.collection("notificacoes").doc("relmes-" + mes);
  if (!forcar && (await marca.get()).exists) return { relatorioMensal: "j\xE1 enviado" };
  const desde = limitesMes(mesAntes(mes)).ini, lista3 = async (c, campo) => (await db.collection(c).where(campo, ">=", desde).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const [vendas, pre, ouv, aval, chamados] = await Promise.all([
    db.collection("vendas").get().then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() }))),
    lista3("preanalises", "criadoEm"), lista3("ouvidoria", "em"), lista3("crmAvaliacoes", "em"), lista3("chamados", "criadoEm")
  ]);
  const l = { vendas, pre, ouv, aval, chamados }, r = calcularMes(mes, l, h), ant = calcularMes(mesAntes(mes), l, h);
  const [a, m] = mes.split("-").map(Number), titulo = `Resumo de ${MESES_PT[m - 1]} de ${a}`;
  await enviarEmail({ para, assunto: `${cfg.empresa || "NexumCell"} \xB7 ${titulo}: ${r.vendas} vendas, ${brl(r.recebido)} recebidos, inadimpl\xEAncia ${String(r.inadPct).replace(".", ",")}%`, titulo, texto: textoRelatorioMes(r, ant, cfg.empresa) });
  await marca.set({ tipo: "REL_MENSAL", para: "DONO", em: Date.now(), lida: true, titulo, resumo: r });
  return { relatorioMensal: "enviado", mes };
}
async function pushAparelho(token) {
  try {
    if (!token) return false;
    const a = (await db.collection("aparelhos").doc(String(token)).get()).data();
    if (a?.ios) return !!await sincronizarIos(db, token, a);
    const t = a?.checkin?.push;
    if (!t) return false;
    await firebase_rest_default.messaging().send({ token: t, data: { acao: "sync", em: String(Date.now()) }, android: { priority: "high", ttl: 3600 * 1e3 } });
    return true;
  } catch (e) {
    console.warn("push", token, e.message);
    return false;
  }
}
async function exigirEquipe(req, perfis = ["DONO", "FINANCEIRO", "GERENTE", "SUPORTE", "VENDEDOR"]) {
  const idt = String(req.headers.authorization || "").replace("Bearer ", "");
  const u = await auth.verifyIdToken(idt);
  const me = await db.collection("users").doc(u.uid).get();
  const dono = (u.email || "").toLowerCase() === String(process.env.DONO_EMAIL || "").toLowerCase();
  const role = dono ? "DONO" : me.exists ? me.data().role : "";
  if (!perfis.includes(role)) {
    const e = new Error("sem permiss\xE3o");
    e.status = 403;
    throw e;
  }
  if (["DONO", "FINANCEIRO", "SUPORTE", "COMERCIAL"].includes(role) && process.env.MFA_DESLIGADO !== "1") {
    const m = (await db.collection("mfa").doc(u.uid).get()).data() || {};
    if (!(m.sessoes || []).includes(Number(u.auth_time))) {
      const e = new Error("Confirme o c\xF3digo de acesso enviado ao seu e-mail (verifica\xE7\xE3o em duas etapas). Recarregue a p\xE1gina.");
      e.status = 401;
      e.mfa = true;
      throw e;
    }
  }
  return { uid: u.uid, role, nome: dono ? "Dono" : me.data()?.nome || "", lojaId: me.data()?.lojaId || "" };
}
async function clienteAsaas(v) {
  if (v.asaas?.customer) return { id: v.asaas.customer };
  const cpf = String(v.clienteCpf || "").replace(/\D/g, "");
  if (cpf.length !== 11) throw new Error(`venda n\xBA ${v.numero}: CPF do cliente ausente ou inv\xE1lido para emitir o boleto`);
  const achado = (await asaas("/customers?cpfCnpj=" + cpf)).data?.[0];
  if (achado) {
    if (String(achado.cpfCnpj || "").replace(/\D/g, "") !== cpf) await asaas("/customers/" + achado.id, { method: "POST", body: JSON.stringify({ cpfCnpj: cpf }) }).catch(() => {
    });
    return achado;
  }
  const c = v.cliente || {};
  return asaas("/customers", { method: "POST", body: JSON.stringify({
    name: v.clienteNome,
    cpfCnpj: cpf,
    email: c.email || void 0,
    mobilePhone: String((c.telefones || [])[0] || "").replace(/\D/g, "") || void 0,
    phone: String((c.telefones || [])[1] || "").replace(/\D/g, "") || void 0,
    postalCode: String(c.cep || "").replace(/\D/g, "") || void 0,
    address: c.endereco || void 0,
    province: c.bairro || void 0,
    externalReference: "cpf:" + cpf,
    notificationDisabled: false
  }) });
}
async function gerarCobrancas(vendaId) {
  const ref = db.collection("vendas").doc(vendaId), s = await ref.get();
  if (!s.exists) throw new Error("venda n\xE3o encontrada");
  const v = s.data(), ap = v.aparelhoToken ? (await db.collection("aparelhos").doc(v.aparelhoToken).get()).data() || {} : {};
  if (["CANCELADA", "RETOMADA", "REPROVADA"].includes(v.status)) return { criadas: 0, ignorado: v.status };
  if (v.pixAutomatico?.status === "ATIVO") return { criadas: 0, pixAutomatico: true };
  let split = await splitDoVendedor(v);
  const cli = await clienteAsaas(v), parcelas = [...v.parcelas || []], vivos = new Set(parcelas.map((p) => p.asaasId).filter(Boolean));
  let criadas = 0, atualizadas = 0, apagadas = 0, emDinheiro = 0;
  for (const id of v.asaas?.ids || []) if (!vivos.has(id)) {
    try {
      await asaas("/payments/" + id, { method: "DELETE" });
      apagadas++;
    } catch (e) {
    }
  }
  for (const p of parcelas) {
    if (p.pago) {
      if (p.asaasId && !p.asaasPago && !String(p.forma || "").includes("Asaas")) {
        try {
          await asaas(`/payments/${p.asaasId}/receiveInCash`, { method: "POST", body: JSON.stringify({ paymentDate: p.pagoEm || hoje(), value: +(p.valorPago ?? p.valor), notifyCustomer: false }) });
          emDinheiro++;
        } catch (e) {
        }
        p.asaasPago = true;
      }
      continue;
    }
    const venc = p.venc < hoje() ? hoje() : p.venc;
    if (p.asaasId) {
      if (p.asaasValor !== p.valor || p.asaasVenc !== p.venc) {
        try {
          await asaas("/payments/" + p.asaasId, { method: "POST", body: JSON.stringify({ value: p.valor, dueDate: venc }) });
          p.asaasValor = p.valor;
          p.asaasVenc = p.venc;
          atualizadas++;
          await dadosBoleto(p);
        } catch (e) {
        }
      } else if (!p.boletoEm) await dadosBoleto(p);
      continue;
    }
    if (p.semCobranca) continue;
    const corpo = {
      customer: cli.id,
      billingType: "UNDEFINED",
      value: p.valor,
      dueDate: venc,
      description: `${ap.recebedor || "NexumCell"} \xB7 contrato ${v.numero} \xB7 parcela ${p.n}/${parcelas.length} \xB7 pagador ${v.clienteNome || ""} \xB7 CPF ${String(v.clienteCpf || "").replace(/\D/g, "").replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")}`.slice(0, 500),
      externalReference: `${vendaId}:${p.n}`,
      discount: { value: Number(ap.descontoPct) || 0, dueDateLimitDays: 0, type: "PERCENTAGE" },
      fine: { value: Number(ap.multaPct) || 0, type: "PERCENTAGE" },
      interest: { value: r2((Number(ap.moraDiaPct) || 0) * 30) }
      // Asaas: juros ao mês
    };
    if (split) corpo.splits = [split];
    let cob;
    try {
      cob = await asaas("/payments", { method: "POST", body: JSON.stringify(corpo) });
    } catch (e) {
      if (!split) throw e;
      delete corpo.splits;
      split = null;
      cob = await asaas("/payments", { method: "POST", body: JSON.stringify(corpo) });
      await db.collection("logs").add({ em: Date.now(), acao: "Split da comiss\xE3o recusado pelo Asaas", alvo: vendaId, det: String(e.message).slice(0, 300), por: "Servidor" });
    }
    if (corpo.splits) p.split = { walletId: split.walletId, pct: split.percentualValue };
    Object.assign(p, { asaasId: cob.id, asaasLink: cob.invoiceUrl, asaasValor: p.valor, asaasVenc: p.venc });
    await dadosBoleto(p);
    criadas++;
  }
  const ids = [...new Set(parcelas.map((p) => p.asaasId).filter(Boolean))];
  await ref.update({ parcelas, asaas: { customer: cli.id, ids, sincronizadoEm: Date.now() } });
  if (v.aparelhoToken) await db.collection("aparelhos").doc(v.aparelhoToken).set({ parcelas: parcelas.map(paraAparelho) }, { merge: true });
  return { criadas, atualizadas, apagadas, emDinheiro, customer: cli.id };
}
// carnê: linha digitável e código de barras do boleto e o PIX copia e cola da própria cobrança (baixa sozinha quando pagam)
async function dadosBoleto(p) {
  try {
    const r = await asaas(`/payments/${p.asaasId}/identificationField`);
    if (r?.identificationField) Object.assign(p, { boletoLinha: String(r.identificationField), boletoBarras: String(r.barCode || ""), boletoNosso: String(r.nossoNumero || "") });
  } catch (e) {
  }
  try {
    const q = await asaas(`/payments/${p.asaasId}/pixQrCode`);
    if (q?.payload) p.pixCopia = String(q.payload);
  } catch (e) {
  }
  if (p.boletoLinha || p.pixCopia) p.boletoEm = Date.now();
}
async function splitDoVendedor(v) {
  const cfg = await config();
  if (cfg.splitComissao !== "sim" || !v.vendedorUid) return null;
  const u = (await db.collection("users").doc(v.vendedorUid).get()).data() || {};
  const pct2 = Number(u.comissaoPct ?? cfg.comissaoPct) || 0;
  if (!u.asaasWalletId || !(pct2 > 0)) return null;
  return { walletId: u.asaasWalletId, percentualValue: Math.min(50, pct2) };
}
async function parcelaDaCobranca(payment) {
  const [vendaId, n] = String(payment.externalReference || "").split(":");
  if (vendaId && n) return { vendaId, n: +n };
  let vid = vendaId && vendaId.startsWith("v") ? vendaId : null;
  if (!vid && payment.pixAutomaticAuthorizationId) {
    const q = await db.collection("vendas").where("pixAutomatico.id", "==", payment.pixAutomaticAuthorizationId).limit(1).get();
    if (!q.empty) vid = q.docs[0].id;
  }
  if (vid) {
    const vendaId2 = vid;
    const v = (await db.collection("vendas").doc(vendaId2).get()).data();
    const p = (v?.parcelas || []).filter((x) => !x.pago).sort((a, b) => Math.abs(new Date(a.venc) - new Date(payment.dueDate)) - Math.abs(new Date(b.venc) - new Date(payment.dueDate)))[0];
    if (p) return { vendaId: vendaId2, n: p.n };
  }
  return null;
}
function paraAparelho(p) {
  const o = { n: p.n, venc: p.venc, valor: p.valor, pago: !!p.pago };
  if (p.pago) Object.assign(o, { pagoEm: p.pagoEm || "", valorPago: +(p.valorPago ?? p.valor), emDia: !!p.pagoEm && p.pagoEm <= p.venc && !p.acordo });
  if (p.pagoParcial) o.pagoParcial = p.pagoParcial;
  if (!p.pago && p.asaasLink) o.asaasLink = p.asaasLink;
  if (!p.pago && p.boletoLinha) Object.assign(o, { boletoLinha: p.boletoLinha, boletoBarras: p.boletoBarras || "", boletoNosso: p.boletoNosso || "" });
  if (!p.pago && p.pixCopia) o.pixCopia = p.pixCopia;
  return o;
}
var db, auth, ASAAS, _cofre, asaasLigadoSrv, _cfg, r2, hoje;
var init_base = __esm({
  "api/_base.js"() {
    init_firebase_rest();
    init_ios();
    if (!firebase_rest_default.apps.length && process.env.FIREBASE_SERVICE_ACCOUNT) {
      firebase_rest_default.initializeApp({ credential: firebase_rest_default.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
    }
    db = firebase_rest_default.firestore();
    auth = firebase_rest_default.auth();
    ASAAS = () => {
      const k = String(process.env.ASAAS_API_KEY || "");
      return k ? /_hmlg_/.test(k) ? "https://api-sandbox.asaas.com/v3" : "https://api.asaas.com/v3" : process.env.ASAAS_URL || "https://api.asaas.com/v3";
    };
    _cofre = null;
    asaasLigadoSrv = async () => !!(await asaasConf()).chave;
    _cfg = null;
    r2 = (n) => Math.round(n * 100) / 100;
    hoje = () => new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
  }
});

// api/_brevo.js
async function brevo(caminho, corpo) {
  if (!brevoLigado()) throw new Error("Brevo n\xE3o configurado (falta BREVO_API_KEY)");
  const r = await fetch("https://api.brevo.com/v3" + caminho, {
    method: "POST",
    headers: { "api-key": env().BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify(corpo)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Brevo " + r.status + ": " + (j.message || j.code || JSON.stringify(j)));
  return j;
}
function moldura(titulo, corpoTexto, rodape = "") {
  const corpo = String(corpoTexto).split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${escHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<!doctype html><html><body style="margin:0;background:#F2F4F8;font-family:Arial,Helvetica,sans-serif;color:#1B2540">
  <div style="max-width:560px;margin:0 auto;padding:24px 14px"><div style="background:#0E1A3A;color:#F3D98B;border-radius:14px 14px 0 0;padding:18px 22px;font-size:19px;font-weight:bold">${escHtml(titulo)}</div>
  <div style="background:#fff;border-radius:0 0 14px 14px;padding:22px;font-size:15px;line-height:1.5">${corpo}</div>
  <p style="font-size:12px;color:#7A86A3;text-align:center;margin-top:14px">${escHtml(rodape || "Mensagem autom\xE1tica do sistema NexumCell.")}</p></div></body></html>`;
}
async function enviarEmail({ para, assunto, html, texto, titulo, anexos, responderPara }) {
  const to = (Array.isArray(para) ? para : [para]).filter(Boolean).map((x) => typeof x === "string" ? { email: x } : x);
  if (!to.length) throw new Error("sem destinat\xE1rio");
  return brevo("/smtp/email", {
    sender: { email: env().BREVO_REMETENTE, name: env().BREVO_REMETENTE_NOME || "NexumCell" },
    to,
    subject: String(assunto).slice(0, 200),
    htmlContent: html || moldura(titulo || assunto, texto || ""),
    ...texto ? { textContent: texto } : {},
    ...anexos?.length ? { attachment: anexos } : {},
    // [{name:'relatorio.csv', content:'<base64>'}]
    ...responderPara ? { replyTo: { email: responderPara } } : {}
    // resposta do cliente volta para a caixa ligada ao CRM
  });
}
async function enviarSms(tel, texto) {
  const n = telInter(tel);
  if (!n) throw new Error("sem telefone");
  return brevo("/transactionalSMS/send", { sender: (env().BREVO_SMS_REMETENTE || "NexumCell").replace(/\s/g, "").slice(0, 11), recipient: n, content: String(texto).slice(0, 640), type: "transactional", unicodeEnabled: false });
}
async function enviarWhatsapp(tel, { templateId, params, texto }) {
  const n = telInter(tel);
  if (!n) throw new Error("sem telefone");
  if (!env().BREVO_WHATSAPP_NUMERO) throw new Error("falta BREVO_WHATSAPP_NUMERO");
  const corpo = { senderNumber: telInter(env().BREVO_WHATSAPP_NUMERO), contactNumbers: [n] };
  if (templateId) Object.assign(corpo, { templateId: +templateId, params: params || {} });
  else corpo.text = String(texto || "");
  return brevo("/whatsapp/sendMessage", corpo);
}
async function avisarCliente(tel, canal, { modelo, params, texto }) {
  const r = { whatsapp: null, sms: null };
  if (["whatsapp", "ambos", "whatsapp_ou_sms"].includes(canal)) {
    try {
      const id = MODELOS[modelo]?.();
      if (!id) throw new Error('modelo de WhatsApp "' + modelo + '" n\xE3o configurado');
      await enviarWhatsapp(tel, { templateId: id, params });
      r.whatsapp = "ok";
    } catch (e) {
      r.whatsapp = e.message;
    }
  }
  if (["sms", "ambos"].includes(canal) || canal === "whatsapp_ou_sms" && r.whatsapp !== "ok") {
    try {
      await enviarSms(tel, texto);
      r.sms = "ok";
    } catch (e) {
      r.sms = e.message;
    }
  }
  return r;
}
var env, brevoLigado, escHtml, telInter, MODELOS;
var init_brevo = __esm({
  "api/_brevo.js"() {
    env = () => globalThis.process?.env || {};
    brevoLigado = () => !!env().BREVO_API_KEY;
    escHtml = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    telInter = (t) => {
      const d = String(t || "").replace(/\D/g, "");
      if (!d) return "";
      return d.startsWith("55") && d.length >= 12 ? d : "55" + d;
    };
    MODELOS = {
      lembrete: () => env().BREVO_WA_TEMPLATE_LEMBRETE,
      // parcela vencendo: NOME, VALOR, VENCIMENTO, LINK
      atraso: () => env().BREVO_WA_TEMPLATE_ATRASO,
      // parcela atrasada: NOME, VALOR, DIAS, LINK
      recibo: () => env().BREVO_WA_TEMPLATE_RECIBO,
      // pagamento recebido: NOME, VALOR, PARCELA
      resumo: () => env().BREVO_WA_TEMPLATE_RESUMO
      // resumo do dono: TEXTO
    };
  }
});

// api/nexum-pay.js
var nexum_pay_exports = {};
__export(nexum_pay_exports, {
  chamarPay: () => chamarPay,
  default: () => handler11
});
async function hmacHex(segredo, texto) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function conferir(req) {
  const segredo = process.env.NEXUM_PAY_SEGREDO || "";
  if (segredo.length < 32) throw erro6("Integra\xE7\xE3o com o Nexum Pay n\xE3o configurada neste servidor (segredo NEXUM_PAY_SEGREDO).", 503);
  const ts = String(req.headers["x-nexumpay-ts"] || ""), ass = String(req.headers["x-nexumpay-assinatura"] || "");
  if (!/^\d{13}$/.test(ts) || Math.abs(Date.now() - Number(ts)) > 5 * 6e4) throw erro6("Assinatura vencida.", 401);
  const esperado = await hmacHex(segredo, `${ts}.${req.rawBody ?? JSON.stringify(req.body || {})}`);
  let dif = ass.length ^ esperado.length;
  for (let i = 0; i < esperado.length; i++) dif |= esperado.charCodeAt(i) ^ ass.charCodeAt(i % (ass.length || 1));
  if (dif) throw erro6("Assinatura inv\xE1lida.", 401);
}
async function handler11(req, res) {
  res.setHeader("access-control-allow-origin", "*");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    if (req.method !== "POST") throw erro6("Use POST.", 405);
    await conferir(req);
    const b = req.body || {}, cfg = await config();
    if (b.acao === "teste") return res.status(200).json({ ok: true, sistema: "NexumCell", mensagem: "Servidor da NexumCell conectado.", cobrancaPeloNexumPay: !!cfg.saasViaNexumPay });
    if (b.acao === "clientes") {
      const emps = (await db.collection("empresas").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      const itens = [];
      for (const e2 of emps) {
        if (e2.encerrada || e2.excluida) continue;
        let valor = 0;
        try {
          valor = (await valorEmpresa(e2.id)).valor;
        } catch (er) {
          valor = Number(e2.porLoja) || 0;
        }
        itens.push({
          id: e2.id,
          nome: e2.fantasia || e2.razao || e2.id,
          razao: e2.razao || e2.fantasia || "",
          doc: String(e2.cnpj || "").replace(/\D/g, ""),
          email: e2.respEmail || e2.emailCorp || "",
          telefone: e2.respTelefone || e2.telefone || "",
          responsavel: e2.respNome || "",
          plano: e2.planoNome || e2.plano || "",
          valor: e2.cortesia ? 0 : valor,
          diaVencimento: Number(e2.diaVencimento) || Number(String(e2.ultimoPagamento?.vencimento || "").slice(8, 10)) || 10,
          situacao: e2.situacao || "",
          ativo: !e2.cortesia && e2.situacao !== "CORTESIA",
          matricula: e2.nexumPayMatricula || ""
        });
      }
      return res.status(200).json({ itens });
    }
    if (b.acao === "vincular") {
      for (const it of (Array.isArray(b.itens) ? b.itens : []).slice(0, 500)) if (/^e_\d{14}$/.test(String(it.id)) && /^M\d{7}$/.test(String(it.matricula))) await db.collection("empresas").doc(it.id).set({ nexumPayMatricula: it.matricula }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "modo") {
      await db.collection("config").doc("sistema").set({ saasViaNexumPay: !!b.ligado, saasViaNexumPayEm: Date.now() }, { merge: true });
      let canceladas = 0;
      if (b.ligado && await asaasLigadoSrv()) {
        for (const d of (await db.collection("empresas").get()).docs) {
          const sub = d.data().asaasAssinatura;
          if (!sub) continue;
          try {
            await asaas("/subscriptions/" + sub, { method: "DELETE" });
          } catch (er) {
            if (!/404|not.?found/i.test(er.message)) continue;
          }
          await d.ref.set({ asaasAssinatura: "", asaasAssinaturaAntiga: sub, assinaturaCanceladaEm: Date.now() }, { merge: true });
          canceladas++;
        }
      }
      await log2(b.ligado ? "Mensalidades passaram para o Nexum Pay" : "Mensalidades voltaram para a cobran\xE7a da NexumCell", "config", "");
      return res.status(200).json({ ok: true, assinaturasCanceladas: canceladas });
    }
    const id = String(b.id || "");
    if (!/^e_\d{14}$/.test(id)) throw erro6("empresa inv\xE1lida");
    const ref = db.collection("empresas").doc(id), e = (await ref.get()).data();
    if (!e) throw erro6("Empresa n\xE3o encontrada", 404);
    if (b.acao === "pagamento") {
      if (String(b.ref || "").startsWith("lic:")) {
        await licPagamento("PAYMENT_RECEIVED", { externalReference: b.ref, value: b.valor });
        return res.status(200).json({ ok: true, licencas: true });
      }
      if (b.emDia !== false) {
        await ref.set({ situacao: "EM_DIA", atrasadaDesde: null, bloqueadaPorAtraso: false, ultimoPagamento: { valor: Number(b.valor) || 0, em: Date.now(), vencimento: b.vencimento || "", via: "Nexum Pay" } }, { merge: true });
        await mudarBloqueio(id, false);
      } else await ref.set({ ultimoPagamento: { valor: Number(b.valor) || 0, em: Date.now(), vencimento: b.vencimento || "", via: "Nexum Pay" } }, { merge: true });
      await log2("Mensalidade paga (Nexum Pay)", id, `R$ ${b.valor} \xB7 ${b.competencia || ""}`);
      return res.status(200).json({ ok: true, liberou: b.emDia !== false });
    }
    if (b.acao === "atraso") {
      const dias6 = Math.max(0, Number(b.dias) || 0), limite2 = Number(cfg.saasDiasBloqueio ?? 5);
      const desde = new Date(Date.parse(hoje2() + "T12:00:00Z") - dias6 * 864e5).toISOString().slice(0, 10);
      await ref.set({ situacao: "ATRASADA", atrasadaDesde: e.atrasadaDesde || desde }, { merge: true });
      let bloqueou = false;
      if (limite2 > 0 && dias6 >= limite2 && !e.bloqueadaPorAtraso) {
        await mudarBloqueio(id, true, `Mensalidade do sistema em atraso desde ${desde.split("-").reverse().join("/")}. Pague pelo app Nexum Pay para liberar na hora.`);
        await ref.set({ bloqueadaPorAtraso: true, bloqueadaEm: Date.now() }, { merge: true });
        bloqueou = true;
        await log2("Lojas bloqueadas por atraso (Nexum Pay)", id, `${dias6} dia(s)`);
      }
      return res.status(200).json({ ok: true, passo: bloqueou ? "BLOQUEAR" : "AVISAR" });
    }
    throw erro6("A\xE7\xE3o inv\xE1lida.");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
async function chamarPay(corpo) {
  const seg = process.env.NEXUM_PAY_SEGREDO || "";
  if (seg.length < 32) throw erro6("Integra\xE7\xE3o com o Nexum Pay n\xE3o configurada (NEXUM_PAY_SEGREDO).", 503);
  const lig = globalThis.__ligacoes?.NEXUMPAY, base2 = String(process.env.NEXUM_PAY_URL || "https://nexumpay.invalid").replace(/\/+$/, "");
  if (!lig && !process.env.NEXUM_PAY_URL) throw erro6('Ligue o Nexum Pay a este servidor: Service Binding "NEXUMPAY" ou vari\xE1vel NEXUM_PAY_URL.', 503);
  const ts = String(Date.now()), txt8 = JSON.stringify({ origem: "NEXUMCELL", ...corpo });
  const opts = { method: "POST", headers: { "content-type": "application/json", "X-NexumPay-Ts": ts, "X-NexumPay-Assinatura": await hmacHex(seg, `${ts}.${txt8}`) }, body: txt8 };
  const r = lig && typeof lig.fetch === "function" ? await lig.fetch(base2 + "/integracao", opts) : await fetch(base2 + "/integracao", opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erro6("Nexum Pay: " + (j.erro || "HTTP " + r.status), r.status);
  return j;
}
var erro6, hoje2, log2;
var init_nexum_pay = __esm({
  "api/nexum-pay.js"() {
    init_base();
    init_saas();
    erro6 = (m, s = 400) => Object.assign(new Error(m), { status: s });
    hoje2 = () => new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
    log2 = (acao, alvo, det) => db.collection("logs").add({ em: Date.now(), acao, alvo, det, por: "Nexum Pay" }).catch(() => null);
  }
});

// api/saas.js
async function valorEmpresa(empresaId) {
  const e = (await db.collection("empresas").doc(empresaId).get()).data();
  if (!e) throw Object.assign(new Error("Empresa n\xE3o encontrada"), { status: 404 });
  const lojas = (await db.collection("lojas").where("empresaId", "==", empresaId).get()).docs.map((d) => d.data()).filter((l) => !l.encerrada);
  const valor = Math.round((Number(e.porLoja) || 0) * Math.max(1, lojas.length) * 100) / 100;
  return { e, lojas: lojas.length, valor };
}
async function handler12(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b0 = req.body || {};
    if (b0.acao === "licSaldo" || b0.acao === "licComprar") {
      const eu = await exigirEquipe(req, b0.acao === "licSaldo" ? void 0 : ["DONO", "GERENTE", "FINANCEIRO"]);
      const lojaId = ["DONO", "FINANCEIRO", "SUPORTE"].includes(eu.role) ? String(b0.lojaId || "") : eu.lojaId;
      if (!lojaId) throw Object.assign(new Error("loja n\xE3o informada"), { status: 400 });
      if (b0.acao === "licSaldo") return res.status(200).json({ ok: true, ...await saldoLicencas(lojaId) });
      return res.status(200).json(await comprarLicencas(lojaId, b0.q, eu));
    }
    if (b0.acao === "senhaPadrao") {
      const eu = await exigirEquipe(req, ["DONO", "GERENTE"]), uid = String(b0.uid || "");
      const ur = db.collection("users").doc(uid), u = (await ur.get()).data();
      if (!u || !["GERENTE", "VENDEDOR"].includes(u.role)) throw Object.assign(new Error("Usu\xE1rio n\xE3o encontrado"), { status: 404 });
      if (eu.role === "GERENTE" && (u.role !== "VENDEDOR" || u.lojaId !== eu.lojaId)) throw Object.assign(new Error("sem permiss\xE3o"), { status: 403 });
      const senhaNova = senhaProvisoriaSrv();
      await auth.updateUser(uid, { password: senhaNova });
      await ur.set({ senhaTemporaria: true, senhaResetEm: Date.now(), senhaResetPor: eu.nome }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: "Senha provis\xF3ria nova gerada", alvo: uid, det: u.nome || "", por: eu.nome });
      return res.status(200).json({ ok: true, senha: senhaNova });
    }
    await exigirEquipe(req, ["DONO"]);
    if (!await asaasLigadoSrv()) throw Object.assign(new Error("Asaas n\xE3o configurado: cole a chave em Configura\xE7\xF5es \u2192 Asaas."), { status: 400 });
    const b = req.body || {}, id = String(b.empresaId || "");
    if (!/^e_\d{14}$/.test(id)) throw Object.assign(new Error("empresa inv\xE1lida"), { status: 400 });
    const ref = db.collection("empresas").doc(id);
    const { e, lojas, valor } = await valorEmpresa(id);
    if (b.acao === "assinar") {
      if ((await config()).saasViaNexumPay) throw Object.assign(new Error("A mensalidade das lojas agora \xE9 cobrada pelo Nexum Pay (pay.nexumdp.com.br). Gerencie no Portal do Dono do Nexum Pay."), { status: 400 });
      if (e.asaasAssinatura) return res.status(200).json({ ok: true, ja: true, assinatura: e.asaasAssinatura, valor });
      const cfg = await config();
      let cliente = e.asaasCliente;
      if (!cliente) {
        const c = await asaas("/customers", { method: "POST", body: JSON.stringify({ name: e.razao || e.fantasia, cpfCnpj: e.cnpj, email: e.respEmail, mobilePhone: e.respTelefone, externalReference: "saas:" + id, notificationDisabled: false }) });
        cliente = c.id;
      }
      const venc = addDias(hoje(), Math.max(1, Number(cfg.saasDiasTeste ?? 7) || 1));
      const s = await asaas("/subscriptions", { method: "POST", body: JSON.stringify({
        customer: cliente,
        billingType: "UNDEFINED",
        value: valor,
        nextDueDate: venc,
        cycle: "MONTHLY",
        description: `${cfg.empresa || "NexumCell"} \u2014 plano ${e.planoNome || e.plano} (${lojas} loja(s))`,
        externalReference: "saas:" + id
      }) });
      if (Number(cfg.saasAdesao) > 0 && !e.adesaoCobrada) {
        await asaas("/payments", { method: "POST", body: JSON.stringify({ customer: cliente, billingType: "UNDEFINED", value: Number(cfg.saasAdesao), dueDate: addDias(hoje(), 3), description: "Taxa de ades\xE3o", externalReference: "saas:" + id }) });
      }
      await ref.set({ asaasCliente: cliente, asaasAssinatura: s.id, mensalidade: valor, lojasCobradas: lojas, situacao: "TESTE", primeiroVencimento: venc, assinadaEm: Date.now(), ...Number(cfg.saasAdesao) > 0 ? { adesaoCobrada: true } : {} }, { merge: true });
      return res.status(200).json({ ok: true, assinatura: s.id, valor, vencimento: venc });
    }
    if (b.acao === "atualizar") {
      if (!e.asaasAssinatura) return res.status(200).json({ ok: true, semAssinatura: true, valor });
      await asaas("/subscriptions/" + e.asaasAssinatura, { method: "POST", body: JSON.stringify({ value: valor, updatePendingPayments: true }) });
      await ref.set({ mensalidade: valor, lojasCobradas: lojas, atualizadaEm: Date.now() }, { merge: true });
      return res.status(200).json({ ok: true, valor });
    }
    if (b.acao === "cancelar") {
      if (e.asaasAssinatura) await asaas("/subscriptions/" + e.asaasAssinatura, { method: "DELETE" });
      await ref.set({ asaasAssinatura: "", situacao: "CANCELADA", canceladaEm: Date.now() }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ erro: "a\xE7\xE3o desconhecida" });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
async function saldoLicencas(lojaId) {
  const lr = await db.collection("lojas").doc(lojaId).get();
  if (!lr.exists) throw Object.assign(new Error("Loja n\xE3o encontrada"), { status: 404 });
  const l = lr.data(), cfg = await config();
  const vs = (await db.collection("vendas").where("lojaId", "==", lojaId).get()).docs.map((d) => d.data()).filter((v) => USA_LICENCA.includes(v.status));
  const usadas = vs.reduce((s, v) => s + (Number(v.licencas) || Math.max(1, Math.ceil((Number(v.nParcelas) || 0) / 12))), 0);
  const compradas = Number(l.licencasCompradas) || 0;
  let cortesia = false;
  if (l.empresaId) {
    const e = (await db.collection("empresas").doc(l.empresaId).get()).data();
    cortesia = !!e?.cortesia;
  }
  if (l.central) cortesia = true;
  return { compradas, usadas, saldo: compradas - usadas, valor: Number(cfg.saasLicencaValor) || 54.99, obrigatoria: !cortesia, cortesia };
}
async function comprarLicencas(lojaId, q, eu) {
  q = Math.floor(Number(q) || 0);
  if (q < 1 || q > 500) throw Object.assign(new Error("Quantidade de licen\xE7as inv\xE1lida (1 a 500)."), { status: 400 });
  if (!(await config()).saasViaNexumPay && !await asaasLigadoSrv()) throw Object.assign(new Error("Cobran\xE7a indispon\xEDvel: o Asaas n\xE3o est\xE1 configurado. Fale com a NexumCell."), { status: 400 });
  const l = (await db.collection("lojas").doc(lojaId).get()).data();
  if (!l) throw Object.assign(new Error("Loja n\xE3o encontrada"), { status: 404 });
  if (!l.empresaId) throw Object.assign(new Error("Esta loja n\xE3o tem empresa cadastrada. Fale com a NexumCell."), { status: 400 });
  const eref = db.collection("empresas").doc(l.empresaId), e = (await eref.get()).data();
  if (!e) throw Object.assign(new Error("Empresa n\xE3o encontrada"), { status: 404 });
  const cfg = await config(), unit = Number(cfg.saasLicencaValor) || 54.99, valor = Math.round(unit * q * 100) / 100;
  if (cfg.saasViaNexumPay) {
    const { chamarPay: chamarPay2 } = await Promise.resolve().then(() => (init_nexum_pay(), nexum_pay_exports));
    const ped2 = db.collection("licencasPedidos").doc(), venc2 = addDias(hoje(), 3);
    const r = await chamarPay2({ acao: "fatura", origemId: l.empresaId, valor, vencimento: venc2, descricao: `${q} licen\xE7a(s) de venda \xB7 ${l.nome || ""}`, ref: "lic:" + ped2.id });
    await ped2.set({ lojaId, lojaNome: l.nome || "", empresaId: l.empresaId, q, unit, valor, status: "PENDENTE", via: "NEXUM_PAY", faturaPay: r.faturaId || "", link: r.link || "", vencimento: r.vencimento || venc2, criadoEm: Date.now(), por: eu.nome, porUid: eu.uid });
    await db.collection("logs").add({ em: Date.now(), acao: "Pedido de licen\xE7as (Nexum Pay)", alvo: lojaId, det: `${q} licen\xE7a(s) \xB7 R$ ${valor}`, por: eu.nome });
    return { ok: true, pedido: ped2.id, valor, link: r.link || "", vencimento: r.vencimento || venc2, nexumPay: true };
  }
  let cliente = e.asaasCliente;
  if (!cliente) {
    const c = await asaas("/customers", { method: "POST", body: JSON.stringify({ name: e.razao || e.fantasia, cpfCnpj: e.cnpj, email: e.respEmail, mobilePhone: e.respTelefone, externalReference: "saas:" + l.empresaId }) });
    cliente = c.id;
    await eref.set({ asaasCliente: cliente }, { merge: true });
  }
  const ped = db.collection("licencasPedidos").doc(), venc = addDias(hoje(), 3);
  const p = await asaas("/payments", { method: "POST", body: JSON.stringify({ customer: cliente, billingType: "UNDEFINED", value: valor, dueDate: venc, description: `${cfg.empresa || "NexumCell"} \u2014 ${q} licen\xE7a(s) de venda \xB7 ${l.nome || ""}`, externalReference: "lic:" + ped.id }) });
  await ped.set({ lojaId, lojaNome: l.nome || "", empresaId: l.empresaId, q, unit, valor, status: "PENDENTE", pagamento: p.id, link: p.invoiceUrl || "", vencimento: venc, criadoEm: Date.now(), por: eu.nome, porUid: eu.uid });
  await db.collection("logs").add({ em: Date.now(), acao: "Pedido de licen\xE7as", alvo: lojaId, det: `${q} licen\xE7a(s) \xB7 R$ ${valor}`, por: eu.nome });
  return { ok: true, pedido: ped.id, valor, link: p.invoiceUrl || "", vencimento: venc };
}
async function licPagamento(event, payment) {
  if (!["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event)) return;
  const ref = db.collection("licencasPedidos").doc(String(payment.externalReference || "").slice(4)), ped = (await ref.get()).data();
  if (!ped || ped.status === "PAGO") return;
  await ref.set({ status: "PAGO", pagoEm: Date.now() }, { merge: true });
  const lref = db.collection("lojas").doc(ped.lojaId), l = (await lref.get()).data() || {};
  await lref.set({ licencasCompradas: (Number(l.licencasCompradas) || 0) + ped.q, licencasHist: [...l.licencasHist || [], { q: ped.q, valor: ped.valor, em: Date.now(), por: "Asaas (pago)" }] }, { merge: true });
  await db.collection("logs").add({ em: Date.now(), acao: "Licen\xE7as pagas (Asaas)", alvo: ped.lojaId, det: `${ped.q} licen\xE7a(s) \xB7 R$ ${ped.valor}`, por: "Asaas" });
}
async function mudarBloqueio(empresaId, bloquear, motivo) {
  const lojas = (await db.collection("lojas").where("empresaId", "==", empresaId).get()).docs;
  for (const l of lojas) {
    const d = l.data();
    if (bloquear && d.bloqueada) continue;
    if (!bloquear && !d.bloqueioAuto) continue;
    await db.collection("lojas").doc(l.id).set(bloquear ? { bloqueada: true, bloqueioAuto: true, motivoBloqueio: motivo, bloqueadaEm: Date.now(), bloqueadaPor: "Sistema (mensalidade)" } : { bloqueada: false, bloqueioAuto: false, motivoBloqueio: "", desbloqueadaEm: Date.now(), desbloqueadaPor: "Sistema (pagamento)" }, { merge: true });
    const us = (await db.collection("users").where("lojaId", "==", l.id).get()).docs;
    for (const u of us) await db.collection("users").doc(u.id).set(bloquear ? { lojaBloqueada: true, motivoBloqueio: motivo, lojaNome: d.nome || "" } : { lojaBloqueada: false, ...u.data().bloqueadoPeloDono ? {} : { motivoBloqueio: "" } }, { merge: true });
  }
}
async function saasPagamento(event, payment) {
  const empresaId = String(payment.externalReference || "").slice(5), ref = db.collection("empresas").doc(empresaId);
  if (!(await ref.get()).exists) return;
  if (["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event)) {
    await ref.set({ situacao: "EM_DIA", atrasadaDesde: null, ultimoPagamento: { valor: payment.value, em: Date.now(), vencimento: payment.dueDate || "" } }, { merge: true });
    await mudarBloqueio(empresaId, false);
    await db.collection("logs").add({ em: Date.now(), acao: "Mensalidade paga (Asaas)", alvo: empresaId, det: `R$ ${payment.value}`, por: "Asaas" });
  } else if (event === "PAYMENT_OVERDUE") {
    const e = (await ref.get()).data();
    await ref.set({ situacao: "ATRASADA", atrasadaDesde: e.atrasadaDesde || payment.dueDate || hoje(), linkPagamento: payment.invoiceUrl || "" }, { merge: true });
  }
}
async function saasRotina() {
  const cfg = await config(), dias6 = Number(cfg.saasDiasBloqueio ?? 5);
  if (cfg.saasViaNexumPay) return { bloqueadas: 0, nexumPay: true };
  if (!(dias6 > 0)) return { bloqueadas: 0 };
  const limite2 = addDias(hoje(), -dias6);
  const atras = (await db.collection("empresas").where("situacao", "==", "ATRASADA").get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((e) => e.atrasadaDesde && e.atrasadaDesde <= limite2 && !e.bloqueadaPorAtraso);
  for (const e of atras) {
    await mudarBloqueio(e.id, true, `Mensalidade do sistema em atraso desde ${e.atrasadaDesde.split("-").reverse().join("/")}. Pague pelo link enviado por e-mail para liberar na hora.`);
    await db.collection("empresas").doc(e.id).set({ bloqueadaPorAtraso: true, bloqueadaEm: Date.now() }, { merge: true });
  }
  const pagas = (await db.collection("empresas").where("situacao", "==", "EM_DIA").get()).docs.filter((d) => d.data().bloqueadaPorAtraso);
  for (const d of pagas) await db.collection("empresas").doc(d.id).set({ bloqueadaPorAtraso: false }, { merge: true });
  return { bloqueadas: atras.length };
}
var addDias, USA_LICENCA;
var init_saas = __esm({
  "api/saas.js"() {
    init_base();
    addDias = (iso, n) => {
      const d = /* @__PURE__ */ new Date(iso + "T12:00:00Z");
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    };
    USA_LICENCA = ["ATIVA", "QUITADA", "INSTALANDO", "RETOMADA", "CANCELADA"];
  }
});

// api/erros.js
function codigosNoTexto(t) {
  const s = String(t || ""), achados = /* @__PURE__ */ new Set();
  const so3 = s.trim().match(/^#?(\d{3,4})$/);
  if (so3 && ERROS[so3[1]]) achados.add(so3[1]);
  const rx = /(?:erro|c[oó]d(?:igo)?\.?|cod\.?|apareceu|aparece|mensagem|tela|deu)\D{0,25}?(\d{3,4})\b/gi;
  let m;
  while (m = rx.exec(s)) if (ERROS[m[1]]) achados.add(m[1]);
  return [...achados];
}
function resolucaoTexto(c) {
  const e = ERROS[c];
  if (!e) return "";
  return `C\xF3digo ${c} \u2014 ${e.t}
O que \xE9: ${e.x}

O que fazer:
${e.v.map((p, k) => `${k + 1}. ${p}`).join("\n")}`;
}
function errosTexto() {
  return Object.entries(ERROS).map(([c, e]) => `- ${c} ${e.t}: ${e.x} O vendedor/gerente faz: ${e.v.join(" ")} Suporte: ${e.chat}${e.cliente ? ' Mensagem para o cliente: "' + e.cliente + '"' : ""}`).join("\n");
}
var ERROS, AJUDA_URL;
var init_erros = __esm({
  "api/erros.js"() {
    ERROS = { "314": { "t": "Vendedor ou gerente suspenso", "g": "acesso", "x": "O acesso foi desativado pela loja ou pela NexumCell.", "v": ["Vendedor: fale com o gerente da sua loja para reativar o seu acesso.", "Gerente: use o chat da tela de acesso restrito para falar com a NexumCell."], "chat": "Confirme quem desativou. Se foi a NexumCell, oriente o gerente a falar pelo chat da tela de bloqueio; se foi a loja, com o gerente dela." }, "315": { "t": "Treinamento obrigat\xF3rio pendente", "g": "acesso", "x": "A pessoa ainda n\xE3o concluiu os m\xF3dulos obrigat\xF3rios do Treinamento.", "v": ["Abra Treinamento no menu.", "Conclua os m\xF3dulos marcados como obrigat\xF3rios, com o teste no final.", "As vendas s\xE3o liberadas assim que voc\xEA terminar."], "chat": "Oriente a concluir o Treinamento (aba Treinamento). As vendas liberam ao terminar." }, "316": { "t": "Sess\xE3o encerrada", "g": "acesso", "x": "A sess\xE3o expirou ou foi aberta em outro aparelho.", "v": ["Entre de novo com o seu ID e a sua senha.", "Use o sistema em um aparelho por vez.", "Se cair de novo, confira a internet e recarregue a p\xE1gina (Ctrl + Shift + R)."], "chat": "Pe\xE7a para entrar de novo. Se persistir, confira a internet." }, "403": { "t": "Venda fora da loja", "g": "venda", "x": "A localiza\xE7\xE3o do notebook n\xE3o bate com a da loja cadastrada.", "v": ["Fa\xE7a a venda dentro da loja, no notebook autorizado.", "Ligue a localiza\xE7\xE3o do navegador: cadeado ao lado do endere\xE7o \u2192 Localiza\xE7\xE3o \u2192 Permitir.", "Recarregue a p\xE1gina e tente de novo."], "chat": "Oriente a fazer a venda dentro da loja, com a localiza\xE7\xE3o do navegador permitida." }, "409": { "t": "Um aparelho por CPF", "g": "venda", "x": "O CPF j\xE1 tem um aparelho financiado em aberto.", "v": ["Explique ao cliente que \xE9 um aparelho por vez, at\xE9 quitar o atual.", "Mostre quanto falta para quitar (Atendimento \u2192 Valor para quitar).", "Caso de bom pagador: s\xF3 o dono pode liberar um segundo aparelho."], "chat": "Explique a regra. S\xF3 com o anterior quitado, ou libera\xE7\xE3o do dono para bom pagador.", "cliente": "Ol\xE1! No momento n\xE3o \xE9 poss\xEDvel um novo financiamento porque j\xE1 existe um aparelho em aberto neste CPF. Assim que ele for quitado, voc\xEA pode financiar outro. Qualquer d\xFAvida, estamos \xE0 disposi\xE7\xE3o." }, "410": { "t": "Cliente na lista negra", "g": "venda", "x": "O CPF ou o telefone do cliente est\xE1 na lista negra.", "v": ["N\xE3o continue a venda.", "Diga ao cliente apenas que a an\xE1lise n\xE3o aprovou neste momento.", "Se o cliente contestar, abra um atendimento aqui."], "chat": "N\xE3o prometa venda. Encaminhe ao dono ou ao financeiro se o cliente contestar." }, "411": { "t": "Cliente menor de 18 anos", "g": "venda", "x": "N\xE3o \xE9 poss\xEDvel contratar cr\xE9dito para menor de idade.", "v": ["Explique com educa\xE7\xE3o que o cr\xE9dito exige 18 anos ou mais.", "A compra pode ser feita no nome de um respons\xE1vel maior de idade, com os documentos dele."], "chat": "Explique com educa\xE7\xE3o que o cr\xE9dito exige maioridade.", "cliente": "Ol\xE1! Para o financiamento \xE9 necess\xE1rio ter 18 anos ou mais. Assim que poss\xEDvel, teremos prazer em atender voc\xEA." }, "412": { "t": "Proposta j\xE1 em andamento", "g": "venda", "x": "J\xE1 existe uma proposta em an\xE1lise ou aprovada para este CPF.", "v": ["N\xE3o crie outra proposta.", "Em Vendas, procure pelo CPF do cliente e abra a proposta com o n\xFAmero informado.", "Continue de onde ela parou."], "chat": "Oriente a continuar a proposta que j\xE1 existe, pelo n\xFAmero informado." }, "413": { "t": "Telefone da equipe no cadastro", "g": "venda", "x": "O telefone informado \xE9 de algu\xE9m da equipe.", "v": ["Troque pelos dois telefones do pr\xF3prio cliente, diferentes entre si.", "Nunca use o seu telefone ou de algu\xE9m da loja: isso \xE9 tratado como fraude."], "chat": "Pe\xE7a dois telefones do pr\xF3prio cliente. Isso \xE9 tratado como fraude." }, "420": { "t": "Aparelho fora do estoque", "g": "venda", "x": "O IMEI informado n\xE3o est\xE1 no estoque da loja.", "v": ["Confira se o IMEI foi digitado certo (na caixa ou discando *#06#).", "Gerente: cadastre o aparelho em Estoque.", "Volte na venda e informe o IMEI de novo."], "chat": "Oriente o gerente a cadastrar o aparelho no estoque antes de vender." }, "421": { "t": "Cidade fora da \xE1rea atendida", "g": "venda", "x": "A cidade do cliente est\xE1 fora da \xE1rea configurada.", "v": ["N\xE3o precisa refazer a proposta.", "Ela segue para an\xE1lise manual da NexumCell: acompanhe o resultado na tela da venda."], "chat": "A proposta vai para an\xE1lise manual da NexumCell; aguarde o parecer." }, "515": { "t": "Parcela em atraso: aparelho bloqueado", "g": "pagamento", "x": "H\xE1 parcela vencida al\xE9m da toler\xE2ncia e o aparelho travou.", "v": ["O cliente paga pelo Pix no app NexumCell (aba Parcelas).", "Pagando, o aparelho libera sozinho em poucos minutos.", 'Se ele j\xE1 pagou: pe\xE7a para ligar a internet e tocar em "J\xE1 paguei \u2014 verificar agora".', "Se ainda assim n\xE3o liberar, chame o atendente aqui com o n\xFAmero do contrato."], "chat": 'Confirme a parcela em atraso. Oriente a pagar pelo Pix no app; ao registrar, o aparelho libera sozinho. Se j\xE1 pagou, pe\xE7a para abrir o app com internet e tocar em "J\xE1 paguei".', "cliente": "Ol\xE1! Seu aparelho foi bloqueado porque h\xE1 uma parcela em atraso. Assim que o pagamento for feito pelo Pix no app NexumCell (aba Parcelas), ele \xE9 liberado em poucos minutos." }, "516": { "t": "Aparelho sem internet h\xE1 muitos dias", "g": "pagamento", "x": "O aparelho ficou muitos dias sem conex\xE3o e travou por seguran\xE7a.", "v": ["Pe\xE7a ao cliente para ligar o Wi-Fi ou os dados m\xF3veis.", "Abrir o app NexumCell uma vez: ele libera sozinho.", "Se o cliente estiver sem internet nenhuma, chame o atendente aqui para receber um c\xF3digo de libera\xE7\xE3o."], "chat": "Pe\xE7a para ligar o Wi-Fi ou os dados e abrir o app uma vez. Se n\xE3o liberar, gere um c\xF3digo de libera\xE7\xE3o tempor\xE1ria.", "cliente": "Ol\xE1! Seu aparelho ficou muitos dias sem conex\xE3o e foi bloqueado por seguran\xE7a. \xC9 s\xF3 ligar o Wi-Fi ou os dados m\xF3veis e abrir o app NexumCell que ele libera sozinho." }, "517": { "t": "Promessa de pagamento quebrada", "g": "pagamento", "x": "A data prometida passou sem pagamento e o aparelho travou de novo.", "v": ["O cliente precisa pagar a parcela pelo Pix no app para liberar.", "Uma nova promessa s\xF3 com autoriza\xE7\xE3o do financeiro: chame o atendente aqui."], "chat": "Oriente a pagar. N\xE3o h\xE1 segunda promessa no mesmo contrato sem autoriza\xE7\xE3o.", "cliente": "Ol\xE1! A data de pagamento que combinamos passou e o aparelho foi bloqueado novamente. Assim que a parcela for paga, ele \xE9 liberado na hora." }, "600": { "t": "Cr\xE9dito reprovado", "g": "credito", "x": "A an\xE1lise de cr\xE9dito reprovou pelas regras.", "v": ["Explique com educa\xE7\xE3o que o cr\xE9dito n\xE3o foi aprovado desta vez.", "O cliente pode tentar de novo depois de 30 dias.", "N\xE3o prometa aprova\xE7\xE3o."], "chat": "Explique com educa\xE7\xE3o que pode tentar de novo depois de 30 dias.", "cliente": "Ol\xE1! Infelizmente n\xE3o foi poss\xEDvel aprovar o financiamento desta vez. Voc\xEA pode tentar novamente ap\xF3s 30 dias. Agradecemos o interesse!" }, "601": { "t": "Renda insuficiente para a parcela", "g": "credito", "x": "A parcela passa do limite de comprometimento da renda.", "v": ["Ofere\xE7a uma entrada maior, mais parcelas ou um aparelho mais barato.", "Simule de novo: o Assistente da venda mostra quando a parcela cabe."], "chat": "Sugira aumentar a entrada, mais parcelas ou um aparelho mais barato." }, "602": { "t": "Documento irregular", "g": "credito", "x": "O documento est\xE1 ileg\xEDvel, editado ou vencido.", "v": ["Tire novas fotos do documento original, frente e verso.", "Sem reflexo, sem cortar as bordas e com a c\xE2mera parada.", "A proposta vai para an\xE1lise manual."], "chat": "Pe\xE7a novas fotos do documento original; a proposta vai para an\xE1lise manual." }, "900": { "t": "Acesso bloqueado pela NexumCell", "g": "acesso", "x": "O dono bloqueou este acesso.", "v": ["Fale com a NexumCell pelo chat da tela de bloqueio."], "chat": "Oriente a falar com a NexumCell pelo chat da tela de bloqueio." }, "1001": { "t": "Loja bloqueada", "g": "loja", "x": "A NexumCell bloqueou a loja.", "v": ["O gerente fala com a NexumCell pelo chat da tela de bloqueio.", "Os contratos dos clientes continuam funcionando normalmente."], "chat": "O gerente fala com a NexumCell pelo chat da tela de bloqueio. Os contratos dos clientes continuam normalmente." }, "1002": { "t": "Loja bloqueada por mensalidade", "g": "loja", "x": "A mensalidade da loja est\xE1 atrasada.", "v": ["O gerente paga a mensalidade em Licen\xE7as.", "A loja desbloqueia assim que o pagamento cair."], "chat": "Oriente o pagamento da mensalidade; a loja desbloqueia na hora." }, "1003": { "t": "Loja acima do limite de carteira", "g": "loja", "x": "A loja passou do teto de carteira em aberto.", "v": ["Continue vendendo normalmente.", "As novas vendas v\xE3o para an\xE1lise manual at\xE9 a carteira baixar, ent\xE3o a aprova\xE7\xE3o pode demorar um pouco mais."], "chat": "Novas vendas v\xE3o para an\xE1lise manual at\xE9 reduzir a carteira." }, "1004": { "t": "Loja acima da inadimpl\xEAncia", "g": "loja", "x": "A inadimpl\xEAncia da loja passou do limite.", "v": ["As novas vendas v\xE3o para an\xE1lise manual.", "Ajude a cobrar os clientes em atraso pela Fila de cobran\xE7a."], "chat": "Novas vendas v\xE3o para an\xE1lise manual; oriente a loja a cobrar os atrasos." }, "1005": { "t": "Loja sem licen\xE7as", "g": "loja", "x": "A loja n\xE3o tem saldo de licen\xE7as para a venda (1 licen\xE7a a cada 12 parcelas).", "v": ["A proposta fica salva: n\xE3o precisa refazer.", "O gerente compra mais licen\xE7as no menu Licen\xE7as.", "Assim que o pagamento cair, a venda \xE9 liberada."], "chat": "Oriente o gerente a comprar licen\xE7as no menu Licen\xE7as; a venda libera assim que o pagamento cai." }, "1010": { "t": "A trava n\xE3o subiu", "g": "trava", "x": "A instala\xE7\xE3o da trava n\xE3o concluiu.", "v": ["Confira se o celular foi restaurado de f\xE1brica, sem conta Google.", "Conecte no Wi-Fi da loja.", "Na tela de boas-vindas, toque 6 vezes e leia o QR da venda de novo.", 'Se aparecer "app bloqueado para proteger o dispositivo", instale pelo computador (USB).', "Nunca entregue o aparelho sem a trava confirmada (tela verde)."], "chat": "Oriente a refazer pelo QR ou instalar pelo computador (USB). Nunca entregar o aparelho sem a trava." }, "1011": { "t": "IMEI irregular", "g": "trava", "x": "O IMEI lido no aparelho n\xE3o \xE9 o do contrato.", "v": ["Confira se pegou o aparelho certo no estoque (IMEI na caixa e discando *#06#).", "N\xE3o entregue o aparelho.", "Chame o atendente aqui para corrigir o contrato."], "chat": "O aparelho foi bloqueado. Oriente a conferir se pegou o aparelho certo do estoque." }, "1012": { "t": "A trava n\xE3o confirmou", "g": "trava", "x": "O aparelho n\xE3o confirmou a trava a tempo.", "v": ["Deixe o celular no Wi-Fi e abra o app NexumCell uma vez.", "Espere 1 ou 2 minutos: a tela da venda fica verde quando confirmar.", "Se n\xE3o confirmar em 10 minutos, chame o atendente aqui."], "chat": "Pe\xE7a para conferir o Wi-Fi e abrir o app uma vez; a tela da venda fica verde ao confirmar." }, "1013": { "t": "Sem resposta do servidor", "g": "trava", "x": "O servidor n\xE3o respondeu durante a opera\xE7\xE3o.", "v": ["Espere 2 minutos e tente de novo.", "Veja em Ajuda e status se o servidor est\xE1 verde.", "Se continuar, mande aqui o c\xF3digo e um print da tela."], "chat": "Pe\xE7a para tentar de novo em alguns minutos; confira o Status do sistema na Ajuda." }, "414": { "t": "Dados do cliente incompletos", "g": "venda", "x": "Faltou telefone, endere\xE7o, renda ou refer\xEAncia no cadastro.", "v": ["Confira os campos marcados em vermelho no cadastro.", "Preencha telefone, endere\xE7o, renda e as 2 refer\xEAncias.", "Envie de novo."], "chat": "Pe\xE7a para conferir os campos em vermelho do cadastro e enviar de novo." }, "415": { "t": "Telefone j\xE1 usado por outro cliente", "g": "venda", "x": "O WhatsApp informado j\xE1 est\xE1 em outro cadastro.", "v": ["Pe\xE7a um telefone que seja do pr\xF3prio cliente.", "N\xE3o use o n\xFAmero da loja nem de parentes."], "chat": "Pe\xE7a um telefone do pr\xF3prio cliente. N\xFAmero repetido entre clientes \xE9 sinal de fraude." }, "430": { "t": "Notebook n\xE3o autorizado", "g": "venda", "x": "O notebook usado para vender n\xE3o est\xE1 cadastrado ou ainda n\xE3o foi aprovado.", "v": ["Cadastre o notebook em Meu notebook, dentro da loja.", "Espere o suporte aprovar e tente de novo."], "chat": "Pe\xE7a para cadastrar o notebook em Meu notebook, dentro da loja. O suporte confere a localiza\xE7\xE3o e aprova." }, "999": { "t": "Erro inesperado (sem c\xF3digo espec\xEDfico)", "g": "acesso", "x": "O sistema mostrou uma mensagem de erro que n\xE3o tem um c\xF3digo pr\xF3prio. O 999 n\xE3o diz o problema: o que importa \xE9 a mensagem original, que o portal anexa no chat como [Detalhe do sistema].", "v": ["Tente de novo a mesma a\xE7\xE3o.", "Se repetir, mande aqui um print da tela e diga o que estava fazendo (venda, pagamento, trava, cadastro).", "Saia e entre de novo no portal (ou aperte Ctrl+F5) antes de tentar outra vez."], "chat": "Leia o [Detalhe do sistema] anexado na mensagem do vendedor: ele traz a mensagem original do erro e a tela. Resolva pela mensagem original. Se n\xE3o houver detalhe, pe\xE7a print e o que a pessoa estava fazendo; se repetir, abra chamado t\xE9cnico para o dono." } };
    AJUDA_URL = "https://nexumrh.github.io/gerente/ajuda.html";
  }
});

// api/crm-rotinas.js
var crm_rotinas_exports = {};
__export(crm_rotinas_exports, {
  autoEncerrar: () => autoEncerrar,
  avisoPrioridade: () => avisoPrioridade,
  exemplosBons: () => exemplosBons,
  lembretePesquisa: () => lembretePesquisa,
  relatorioDiarioCrm: () => relatorioDiarioCrm
});
async function relatorioDiarioCrm(cfg = {}, forcar = false) {
  if (cfg.relCrmDiario === "nao") return { relDiario: "desligado" };
  const h = hoje(), ref = db.collection("relatoriosCrm").doc(h);
  if (!forcar && (await ref.get()).exists) return { relDiario: "j\xE1 feito hoje" };
  const ini = (/* @__PURE__ */ new Date(h + "T00:00:00-03:00")).getTime();
  const [at, ch, atr, av, wa, app, mk] = await Promise.all([lista3("atendimentos", "atualizadoEm", ini), lista3("chamados", "criadoEm", ini), lista3("crmAtrib", "em", ini - 7 * 864e5), lista3("crmAvaliacoes", "em", ini), lista3("waConversas", "atualizadoEm", ini), lista3("suporteApp", "atualizadoEm", ini), lista3("crmMarcas", "atualizadoEm", ini)]);
  const humanos = at.filter((a) => a.status !== "BOT" && (a.encaminhadoEm || 0) >= ini);
  const tempos = humanos.map((a) => {
    const r = (a.msgs || []).find((m) => m.de === "atendente" && !m.auto && (+m.em || 0) >= (+a.encaminhadoEm || 0));
    return r ? (r.em - a.encaminhadoEm) / 6e4 : null;
  }).filter((x) => x != null && x >= 0);
  const tmr = tempos.length ? tempos.reduce((s, x) => s + x, 0) / tempos.length : null;
  const resolvidosBot = at.filter((a) => (a.criadoEm || 0) >= ini && a.status === "CONCLUIDO" && !a.encaminhadoEm).length;
  const fin = atr.filter((a) => (a.finalizadoEm || 0) >= ini), porAt = {};
  fin.forEach((a) => {
    const k = a.finalizadoPor || a.nome || "\u2014";
    (porAt[k] ||= { fin: 0, notas: [] }).fin++;
  });
  av.forEach((a) => {
    const k = a.nome || "\u2014";
    (porAt[k] ||= { fin: 0, notas: [] }).notas.push(+a.nota || 0);
  });
  const media = av.length ? av.reduce((s, a) => s + (+a.nota || 0), 0) / av.length : null;
  const erros = {};
  at.forEach((a) => (a.codigos || []).forEach((c) => {
    erros[c] = (erros[c] || 0) + 1;
  }));
  const errosLoja = {};
  at.forEach((a) => (a.codigos || []).forEach((c) => {
    const k = `${a.lojaNome || "Sem loja"} \xB7 ${c}`;
    errosLoja[k] = (errosLoja[k] || 0) + 1;
  }));
  const prioridade = mk.filter((a) => a.prioridade && (a.prioridadeEm || 0) >= ini).length;
  const dados = {
    data: h,
    em: Date.now(),
    chatsPortais: at.filter((a) => (a.criadoEm || 0) >= ini).length,
    comEquipe: humanos.length,
    resolvidosAssistente: resolvidosBot,
    chamados: ch.length,
    whatsapp: wa.length,
    app: app.length,
    finalizados: fin.length,
    tmrMin: tmr == null ? null : Math.round(tmr * 10) / 10,
    notaMedia: media == null ? null : Math.round(media * 10) / 10,
    avaliacoes: av.length,
    prioridade,
    porAtendente: Object.entries(porAt).map(([nome, v]) => ({ nome, finalizados: v.fin, avaliacoes: v.notas.length, media: v.notas.length ? Math.round(v.notas.reduce((s, x) => s + x, 0) / v.notas.length * 10) / 10 : null })).sort((a, b) => b.finalizados - a.finalizados),
    erros: Object.entries(erros).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => ({ c, n, t: ERROS[c]?.t || "" })),
    errosLoja: Object.entries(errosLoja).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => ({ k, n }))
  };
  await ref.set(dados);
  if (brevoLigado() && process.env.DONO_EMAIL) {
    const tr = (a, b) => `<tr><td style="padding:5px 10px 5px 0;color:#5B6478">${a}</td><td style="padding:5px 0;text-align:right"><b>${b}</b></td></tr>`;
    const html = `<div style="font-family:Arial,sans-serif;color:#0A1733;max-width:640px"><h2 style="margin:0 0 4px">Atendimento de hoje \xB7 ${h.split("-").reverse().join("/")}</h2><p style="color:#5B6478;margin:0 0 14px">Resumo autom\xE1tico do CRM da NexumCell.</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:14px">${tr("Chats dos portais abertos", dados.chatsPortais)}${tr("Resolvidos s\xF3 pela assistente", dados.resolvidosAssistente)}${tr("Passaram para a equipe", dados.comEquipe)}${tr("Tempo m\xE9dio at\xE9 a 1\xAA resposta", minFmt(dados.tmrMin))}${tr("Chamados", dados.chamados)}${tr("Conversas no WhatsApp", dados.whatsapp)}${tr("Finalizados", dados.finalizados)}${tr("Nota m\xE9dia", dados.notaMedia == null ? "\u2014" : dados.notaMedia + " de 5 (" + dados.avaliacoes + ")")}${tr("Marcados como prioridade", dados.prioridade)}</table>
      <h3 style="margin:0 0 6px;font-size:15px">Quem atendeu</h3><table style="width:100%;margin-bottom:14px">${dados.porAtendente.map((p) => tr(p.nome, `${p.finalizados} finalizado(s) \xB7 nota ${p.media ?? "\u2014"}`)).join("") || tr("Ningu\xE9m finalizou atendimentos hoje", "")}</table>
      <h3 style="margin:0 0 6px;font-size:15px">Erros mais comuns</h3><table style="width:100%;margin-bottom:14px">${dados.erros.map((e) => tr(`${e.c} \xB7 ${e.t}`, e.n)).join("") || tr("Nenhum c\xF3digo de erro hoje", "")}</table>
      ${dados.errosLoja.length ? `<h3 style="margin:0 0 6px;font-size:15px">Erros repetidos na mesma loja</h3><table style="width:100%">${dados.errosLoja.map((e) => tr(e.k, e.n + "x")).join("")}</table>` : ""}</div>`;
    try {
      await enviarEmail({ para: process.env.DONO_EMAIL, assunto: `Atendimento de hoje: ${dados.chatsPortais + dados.chamados + dados.whatsapp} contatos, nota ${dados.notaMedia ?? "\u2014"}, 1\xAA resposta em ${minFmt(dados.tmrMin)}`, html });
    } catch (e) {
      console.error("reldiario email", e.message);
    }
  }
  return { relDiario: "feito" };
}
async function lembretePesquisa() {
  const agora = Date.now();
  let n = 0;
  const l = await lista3("atendimentos", "concluidoEm", agora - 48 * 36e5);
  for (const a of l) {
    if (a.status !== "CONCLUIDO" || a.pesquisa || a.lembretePesquisaEm || (a.concluidoEm || 0) > agora - 24 * 36e5) continue;
    if (!(a.msgs || []).some((m) => m.de === "atendente" && !m.auto)) continue;
    await db.collection("atendimentos").doc(a.id).set({ lembretePesquisaEm: agora, naoLidoUser: true, msgs: [...a.msgs || [], { de: "bot", t: "Voc\xEA ainda n\xE3o avaliou este atendimento. Leva 5 segundos: escolha as estrelas logo abaixo. Sua nota ajuda a melhorar o suporte.", em: agora }] }, { merge: true });
    n++;
  }
  return { lembretesPesquisa: n };
}
async function avisoPrioridade() {
  if (!brevoLigado() || !process.env.DONO_EMAIL) return { prioridade: "sem e-mail" };
  const l = (await lista3("crmMarcas", "atualizadoEm", Date.now() - 6 * 36e5)).filter((a) => a.prioridade && (a.prioridadeEm || 0) > Date.now() - 6 * 36e5 && !a.prioridadeAvisadoEm);
  if (!l.length) return { prioridade: 0 };
  const linhas = l.slice(0, 10).map((a) => `<li><b>${a.prioridadeNome || a.key}</b> \xB7 ${a.prioridadeMotivo || "prioridade alta"}</li>`).join("");
  await enviarEmail({ para: process.env.DONO_EMAIL, assunto: `${l.length} atendimento(s) com prioridade alta no CRM`, html: `<div style="font-family:Arial,sans-serif;color:#0A1733"><h2 style="margin:0 0 8px">Atendimentos que pedem aten\xE7\xE3o</h2><p style="color:#5B6478">Pessoa irritada ou urg\xEAncia alta. Eles j\xE1 est\xE3o no topo da fila do CRM.</p><ul>${linhas}</ul></div>` });
  for (const a of l) await db.collection("crmMarcas").doc(a.id).set({ prioridadeAvisadoEm: Date.now() }, { merge: true });
  return { prioridade: l.length };
}
async function exemplosBons() {
  if (_ex && _ex.em > Date.now() - 15 * 6e4) return _ex.t;
  let t = "";
  try {
    const av = (await db.collection("crmAvaliacoes").where("nota", "==", 5).limit(40).get()).docs.map((d) => d.data()).filter((a) => a.canal === "portal" && a.key).sort((a, b) => b.em - a.em).slice(0, 8);
    const ex = [];
    for (const a of av) {
      const s = await db.collection("atendimentos").doc(String(a.key).replace(/^portal:/, "")).get();
      if (!s.exists) continue;
      const ms = s.data().msgs || [];
      const perg = ms.filter((m) => m.de === "user").slice(-1)[0]?.t, resp = ms.filter((m) => m.de === "atendente" && !m.auto).slice(-2).map((m) => m.t).join(" ");
      if (perg && resp) ex.push(`Pergunta: ${String(perg).slice(0, 200)}
Resposta que recebeu nota 5: ${String(resp).slice(0, 400)}`);
      if (ex.length >= 5) break;
    }
    t = ex.length ? "Exemplos de respostas da equipe que receberam nota 5 (siga o mesmo tom e o mesmo n\xEDvel de detalhe):\n" + ex.join("\n---\n") : "";
  } catch (e) {
    t = "";
  }
  _ex = { em: Date.now(), t };
  return t;
}
async function autoEncerrar() {
  const agora = Date.now();
  let n = 0;
  for (const d of (await db.collection("atendimentos").where("status", "==", "HUMANO").get()).docs) {
    const a = d.data(), ms = (a.msgs || []).filter((m) => !m.auto && m.de !== "bot"), u = ms[ms.length - 1];
    if (!u || u.de !== "atendente" || (+u.em || 0) > agora - 24 * 36e5) continue;
    await d.ref.set({
      status: "CONCLUIDO",
      concluidoEm: agora,
      concluidoPor: "Encerramento autom\xE1tico",
      naoLidoUser: true,
      atualizadoEm: agora,
      msgs: [...a.msgs || [], { de: "bot", t: "Como n\xE3o tivemos resposta nas \xFAltimas 24 horas, encerramos este atendimento. Se ainda precisar de ajuda, \xE9 s\xF3 abrir um novo chat. Antes, avalie como foi o atendimento logo abaixo.", em: agora, auto: true }]
    }, { merge: true });
    n++;
  }
  return { autoEncerrados: n };
}
var lista3, minFmt, _ex;
var init_crm_rotinas = __esm({
  "api/crm-rotinas.js"() {
    init_base();
    init_brevo();
    init_erros();
    lista3 = async (c, campo, desde) => (await db.collection(c).where(campo, ">=", desde).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
    minFmt = (m) => m == null ? "\u2014" : m < 60 ? Math.round(m) + " min" : Math.floor(m / 60) + " h " + String(Math.round(m % 60)).padStart(2, "0");
    _ex = null;
  }
});

// api/pix.js
init_base();
async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const { token, vendaId: vid, n } = req.body || {};
    let vendaId = vid;
    if (token) {
      const ap = await db.collection("aparelhos").doc(String(token)).get();
      if (!ap.exists) return res.status(404).json({ erro: "aparelho n\xE3o encontrado" });
      vendaId = ap.data().vendaId;
    } else {
      const idt = String(req.headers.authorization || "").replace("Bearer ", "");
      const u = await auth.verifyIdToken(idt);
      const me = await db.collection("users").doc(u.uid).get();
      if (!me.exists || !["DONO", "FINANCEIRO", "GERENTE"].includes(me.data().role)) return res.status(403).json({ erro: "sem permiss\xE3o" });
    }
    const vs = await db.collection("vendas").doc(String(vendaId)).get();
    if (!vs.exists) return res.status(404).json({ erro: "venda n\xE3o encontrada" });
    const v = vs.data();
    const p = (v.parcelas || []).find((x) => x.n === +n);
    if (!p || p.pago) return res.status(400).json({ erro: "parcela inexistente ou j\xE1 paga" });
    const apDoc = v.aparelhoToken ? (await db.collection("aparelhos").doc(v.aparelhoToken).get()).data() : {};
    const valor = encargos(p, apDoc || {});
    if (p.asaasId) {
      const qr2 = await asaas(`/payments/${p.asaasId}/pixQrCode`);
      return res.status(200).json({ valor, copiaECola: qr2.payload, qrBase64: qr2.encodedImage, expira: qr2.expirationDate, cobranca: p.asaasId });
    }
    const cpf = String(v.clienteCpf || "").replace(/\D/g, "");
    if (cpf.length !== 11) return res.status(400).json({ erro: "CPF do cliente ausente: n\xE3o \xE9 poss\xEDvel gerar o PIX" });
    let cli = (await asaas("/customers?cpfCnpj=" + cpf)).data?.[0];
    if (!cli) cli = await asaas("/customers", { method: "POST", body: JSON.stringify({ name: v.clienteNome, cpfCnpj: cpf, mobilePhone: String(v.clienteTel1 || "").replace(/\D/g, "") }) });
    const ref = `${vs.id}:${p.n}`;
    let cob = (await asaas("/payments?externalReference=" + encodeURIComponent(ref) + "&status=PENDING")).data?.find((c) => c.value === valor);
    if (!cob) {
      cob = await asaas("/payments", {
        method: "POST",
        body: JSON.stringify({ customer: cli.id, billingType: "PIX", value: valor, dueDate: hoje(), externalReference: ref, description: `NexumCell contrato ${v.numero} parcela ${p.n} \xB7 CPF ${String(v.clienteCpf || "").replace(/\D/g, "").replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")}` })
      });
    }
    const qr = await asaas(`/payments/${cob.id}/pixQrCode`);
    return res.status(200).json({ valor, copiaECola: qr.payload, qrBase64: qr.encodedImage, expira: qr.expirationDate, cobranca: cob.id });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ erro: e.message });
  }
}

// api/contato-codigo.js
init_base();
init_brevo();
var so = (x) => String(x || "").replace(/\D/g, "");
var erro = (m, s = 400) => Object.assign(new Error(m), { status: s });
var sha = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
var chaveContato = async (canal, destino) => (await sha(canal + ":" + (canal === "email" ? String(destino).trim().toLowerCase() : so(destino)))).slice(0, 40);
async function contatoConfirmado(canal, destino) {
  if (!destino) return false;
  const d = (await db.collection("codigosContato").doc(await chaveContato(canal, destino)).get()).data();
  return !!(d?.verificadoEm && Date.now() - d.verificadoEm < 24 * 36e5);
}
async function handler2(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const q = await exigirEquipe(req, ["DONO", "GERENTE", "VENDEDOR", "SUPORTE", "COMERCIAL"]), b = req.body || {}, agora = Date.now();
    if (b.acao === "status") return res.status(200).json({ ok: true, email: brevoLigado(), sms: brevoLigado() });
    const canal = b.canal === "email" ? "email" : "whats";
    const destino = canal === "email" ? String(b.destino || "").trim().toLowerCase() : so(b.destino);
    if (canal === "email" && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(destino)) throw erro("E-mail inv\xE1lido.");
    if (canal === "whats" && !/^\d{10,11}$/.test(destino)) throw erro("Telefone inv\xE1lido (com DDD).");
    const ref = db.collection("codigosContato").doc(await chaveContato(canal, destino)), d = (await ref.get()).data() || {};
    if (b.acao === "enviar") {
      const env2 = (d.envios || []).filter((t) => agora - t < 36e5);
      if (env2.length && agora - env2[env2.length - 1] < 6e4) throw erro("Espere 1 minuto para mandar outro c\xF3digo.", 429);
      if (env2.length >= 5) throw erro("Muitos c\xF3digos para este contato. Tente daqui a 1 hora.", 429);
      const n = new Uint32Array(1);
      crypto.getRandomValues(n);
      const cod = String(n[0] % 1e6).padStart(6, "0");
      const nome = String(b.nome || "").split(" ")[0];
      if (canal === "email") {
        if (!brevoLigado()) throw erro("O envio de e-mail (Brevo) n\xE3o est\xE1 configurado no servidor.");
        await enviarEmail({ para: destino, assunto: `NexumCell: seu c\xF3digo de confirma\xE7\xE3o \xE9 ${cod}`, html: moldura(
          "Confirme o seu e-mail",
          `Ol\xE1${nome ? ", " + nome : ""}!

Seu c\xF3digo de confirma\xE7\xE3o NexumCell \xE9:

${cod}

Informe este c\xF3digo ao vendedor da loja. Ele vale por 10 minutos.
Se voc\xEA n\xE3o est\xE1 comprando na NexumCell agora, ignore este e-mail.`
        ) });
      } else {
        const texto = `NexumCell: seu c\xF3digo de confirma\xE7\xE3o \xE9 ${cod}. Informe ao vendedor da loja. Vale 10 min. N\xE3o compartilhe com mais ningu\xE9m.`;
        await db.collection("waSaida").add({ numero: "55" + destino, texto, status: "PENDENTE", em: agora, por: "Confirma\xE7\xE3o de telefone" });
        if (brevoLigado() && b.sms !== false) {
          try {
            await enviarSms(destino, texto);
          } catch (e) {
          }
        }
      }
      await ref.set({ canal, hash: await sha(destino + ":" + cod), ate: agora + 10 * 6e4, tentativas: 0, envios: [...env2, agora], verificadoEm: null, porUid: q.uid, lojaId: q.lojaId || "" }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "conferir") {
      if (d.verificadoEm && agora - d.verificadoEm < 24 * 36e5) return res.status(200).json({ ok: true, ja: true });
      if (!d.hash || agora > d.ate) throw erro("C\xF3digo vencido. Mande outro.", 410);
      if (d.tentativas >= 5) throw erro("Muitas tentativas. Mande outro c\xF3digo.", 429);
      if (await sha(destino + ":" + so(b.codigo)) !== d.hash) {
        await ref.set({ tentativas: d.tentativas + 1 }, { merge: true });
        throw erro(`C\xF3digo errado. Restam ${4 - d.tentativas} tentativa(s).`, 401);
      }
      await ref.set({ verificadoEm: agora, hash: null, verificadoPor: q.nome || "" }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    throw erro("a\xE7\xE3o desconhecida");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/mfa.js
init_base();
init_brevo();
var PERFIS_MFA = ["DONO", "FINANCEIRO", "SUPORTE", "COMERCIAL", "TECNICO"];
var DIAS = 30;
var EMISSOR = "NexumCell";
var erro2 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var sha2 = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
var mascara = (e) => String(e || "").replace(/^(.{2})[^@]*(@.*)$/, "$1***$2");
var B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
var b32enc = (bytes) => {
  let bits = "", out = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
};
var b32dec = (s) => {
  let bits = "";
  for (const c of String(s).replace(/=+$/, "").toUpperCase()) {
    const v = B32.indexOf(c);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, "0");
  }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return new Uint8Array(out);
};
async function totpCodigo(segredo, passo) {
  const key = await crypto.subtle.importKey("raw", b32dec(segredo), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const msg = new ArrayBuffer(8), dv = new DataView(msg);
  dv.setUint32(0, Math.floor(passo / 2 ** 32));
  dv.setUint32(4, passo >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg)), o = h[h.length - 1] & 15;
  return String(((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1e6).padStart(6, "0");
}
async function totpConfere(segredo, codigo2, ultimoPasso = 0) {
  const c = String(codigo2 || "").replace(/\D/g, "");
  if (c.length !== 6) return 0;
  const agora = Math.floor(Date.now() / 3e4);
  for (const p of [agora, agora - 1, agora + 1]) if (p > ultimoPasso && await totpCodigo(segredo, p) === c) return p;
  return 0;
}
async function perfilDe(u) {
  const dono = !!u.email && String(u.email).toLowerCase() === String(process.env.DONO_EMAIL || "").toLowerCase();
  const me = (await db.collection("users").doc(u.uid).get()).data() || {};
  return { role: dono ? "DONO" : me.role || "", me };
}
async function handler3(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const idt = String(req.headers.authorization || "").replace("Bearer ", "");
    let u;
    try {
      u = await auth.verifyIdToken(idt);
    } catch (e) {
      throw erro2("Entre de novo.", 401);
    }
    const { role, me } = await perfilDe(u), b = req.body || {}, ref = db.collection("mfa").doc(u.uid), agora = Date.now(), at = Number(u.auth_time);
    if (!PERFIS_MFA.includes(role)) return res.status(200).json({ ok: true, precisa: false });
    const d = (await ref.get()).data() || {}, nome = me.nome || u.email || "";
    const em = Object.fromEntries(Object.entries(d.em || {}).filter(([, t]) => agora - t < DIAS * 864e5));
    const sessoes = (d.sessoes || []).filter((s) => em[s]), aprovada = sessoes.includes(at);
    const log4 = (acao, detalhe) => db.collection("logs").add({ em: agora, uid: u.uid, nome, role, acao, alvo: u.uid, detalhe }).catch(() => {
    });
    const aprovar = async (por, extra = {}) => {
      em[at] = agora;
      const ss = [.../* @__PURE__ */ new Set([...sessoes, at])].sort((x, y) => em[y] - em[x]).slice(0, 8);
      for (const k of Object.keys(em)) if (!ss.includes(Number(k))) delete em[k];
      await ref.set({ sessoes: ss, em, codigo: null, ultimoOk: agora, ultimoPor: por, ...extra }, { merge: true });
      await log4("Entrou com verifica\xE7\xE3o em duas etapas", por);
    };
    const email = me.email || u.email || "", temTotp = !!d.totp?.ativo;
    const emailOk2 = d.emailOk && d.emailOk.authTime === at && agora - d.emailOk.em < 15 * 6e4;
    if (b.acao === "status") {
      if (process.env.MFA_DESLIGADO === "1" && !aprovada) await aprovar("emerg\xEAncia (MFA_DESLIGADO)");
      return res.status(200).json({ ok: process.env.MFA_DESLIGADO === "1" || aprovada, precisa: true, totp: temTotp, emailOk: !!emailOk2, email: mascara(email) });
    }
    if (b.acao === "enviar") {
      if (temTotp) throw erro2("Use o c\xF3digo do Google Authenticator. Se perdeu o celular, pe\xE7a ao Dono para redefinir.", 409);
      const env2 = (d.envios || []).filter((t) => agora - t < 36e5);
      if (env2.length && agora - env2[env2.length - 1] < 6e4) throw erro2("Espere 1 minuto para pedir outro c\xF3digo.", 429);
      if (env2.length >= 6) throw erro2("Muitos c\xF3digos pedidos. Tente de novo daqui a 1 hora.", 429);
      if (!email) throw erro2("Seu cadastro est\xE1 sem e-mail. Pe\xE7a ao Dono para colocar.");
      const n = new Uint32Array(1);
      crypto.getRandomValues(n);
      const cod = String(n[0] % 1e6).padStart(6, "0");
      await ref.set({ codigo: { hash: await sha2(u.uid + ":" + cod), ate: agora + 10 * 6e4, tentativas: 0, authTime: at }, envios: [...env2, agora] }, { merge: true });
      await enviarEmail({ para: email, assunto: `Seu c\xF3digo de acesso NexumCell: ${cod}`, html: moldura(
        "C\xF3digo de acesso",
        `Seu c\xF3digo para ativar a verifica\xE7\xE3o em duas etapas no sistema NexumCell \xE9:

${cod}

Ele vale por 10 minutos. Se n\xE3o foi voc\xEA, troque a sua senha agora e avise o Dono.`
      ) });
      return res.status(200).json({ ok: true, email: mascara(email) });
    }
    if (b.acao === "verificar") {
      if (temTotp) throw erro2("Use o c\xF3digo do Google Authenticator.", 409);
      const c = d.codigo;
      if (!c || agora > c.ate) throw erro2("C\xF3digo vencido. Pe\xE7a outro.", 410);
      if (c.authTime !== at) throw erro2("Pe\xE7a um c\xF3digo novo neste aparelho.", 409);
      if (c.tentativas >= 5) throw erro2("Muitas tentativas. Pe\xE7a outro c\xF3digo.", 429);
      if (await sha2(u.uid + ":" + String(b.codigo || "").replace(/\D/g, "")) !== c.hash) {
        await ref.set({ codigo: { ...c, tentativas: c.tentativas + 1 } }, { merge: true });
        if (c.tentativas + 1 >= 3) await log4("C\xF3digo de acesso errado v\xE1rias vezes", `${c.tentativas + 1} tentativas (e-mail)`);
        throw erro2(`C\xF3digo errado. Restam ${4 - c.tentativas} tentativa(s).`, 401);
      }
      await ref.set({ codigo: null, emailOk: { authTime: at, em: agora } }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "totpNovo") {
      if (temTotp) throw erro2("O Google Authenticator j\xE1 est\xE1 ativo nesta conta.", 409);
      if (!emailOk2) throw erro2("Confirme primeiro o c\xF3digo enviado ao seu e-mail.", 403);
      const seg = d.totpPendente?.authTime === at && d.totpPendente.segredo ? d.totpPendente.segredo : b32enc(crypto.getRandomValues(new Uint8Array(20)));
      await ref.set({ totpPendente: { segredo: seg, authTime: at, em: agora } }, { merge: true });
      const conta2 = encodeURIComponent(`${EMISSOR}:${email || nome}`);
      return res.status(200).json({ ok: true, segredo: seg.replace(/(.{4})/g, "$1 ").trim(), uri: `otpauth://totp/${conta2}?secret=${seg}&issuer=${EMISSOR}&algorithm=SHA1&digits=6&period=30` });
    }
    if (b.acao === "totpAtivar") {
      const pend = d.totpPendente;
      if (!emailOk2 || !pend || pend.authTime !== at) throw erro2("Comece de novo o cadastro do Google Authenticator.", 409);
      const passo = await totpConfere(pend.segredo, b.codigo);
      if (!passo) throw erro2("C\xF3digo n\xE3o confere. Veja se o rel\xF3gio do celular est\xE1 na hora certa e digite o c\xF3digo atual do app.", 401);
      await aprovar("Google Authenticator (cadastro)", { totp: { ativo: true, segredo: pend.segredo, ativadoEm: agora, ultimoPasso: passo, erros: 0 }, totpPendente: null, emailOk: null });
      await log4("Ativou o Google Authenticator", "");
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "totp") {
      if (!temTotp) throw erro2("O Google Authenticator ainda n\xE3o foi cadastrado.", 409);
      const tt = d.totp;
      if (tt.bloqueadoAte && agora < tt.bloqueadoAte) throw erro2(`Muitos c\xF3digos errados. Tente de novo em ${Math.ceil((tt.bloqueadoAte - agora) / 6e4)} min.`, 429);
      const passo = await totpConfere(tt.segredo, b.codigo, tt.ultimoPasso || 0);
      if (!passo) {
        const e2 = (tt.erros || 0) + 1, bloq = e2 >= 5 ? agora + 15 * 6e4 : null;
        await ref.set({ totp: { ...tt, erros: bloq ? 0 : e2, bloqueadoAte: bloq } }, { merge: true });
        if (e2 >= 3) await log4("C\xF3digo do Google Authenticator errado v\xE1rias vezes", `${e2} erros${bloq ? " \xB7 bloqueado 15 min" : ""}`);
        throw erro2(bloq ? "Muitos c\xF3digos errados. Aguarde 15 minutos." : "C\xF3digo incorreto ou j\xE1 usado. Digite o c\xF3digo que aparece agora no app.", 401);
      }
      await aprovar("Google Authenticator", { totp: { ...tt, ultimoPasso: passo, erros: 0, bloqueadoAte: null } });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "resetar") {
      if (role !== "DONO" || !aprovada) throw erro2("S\xF3 o Dono, j\xE1 verificado, redefine o autenticador.", 403);
      const alvo = String(b.uid || "");
      if (!alvo) throw erro2("Escolha a pessoa.");
      await db.collection("mfa").doc(alvo).set({ totp: null, totpPendente: null, sessoes: [], em: {}, resetadoEm: agora, resetadoPor: nome }, { merge: true });
      await db.collection("logs").add({ em: agora, uid: u.uid, nome, role, acao: "Redefiniu o Google Authenticator", alvo, detalhe: String(b.nome || "") }).catch(() => {
      });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "sairTodos") {
      await ref.set({ sessoes: [], em: {} }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    throw erro2("a\xE7\xE3o desconhecida");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/comercial.js
init_base();
var erro3 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var so2 = (x) => String(x || "").replace(/\D/g, "");
var r22 = (x) => Math.round((Number(x) || 0) * 100) / 100;
var brl = (n) => "R$ " + (Number(n) || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
var fmtD = (d) => String(d || "").slice(0, 10).split("-").reverse().join("/");
var tok = (n = 24) => {
  const a = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  for (const x of b) s += a[x % a.length];
  return s;
};
var URL_CLIENTE = (process.env.CLIENTE_URL || "https://nexumrh.github.io/cliente/").replace(/\/?$/, "/");
var n55 = (t) => {
  const d = so2(t);
  return d.startsWith("55") && d.length >= 12 ? d : "55" + d;
};
function addMeses(iso, k, freq) {
  const d = /* @__PURE__ */ new Date(iso + "T12:00:00Z");
  if (freq === "QUINZENAL") d.setUTCDate(d.getUTCDate() + 15 * k);
  else d.setUTCMonth(d.getUTCMonth() + k);
  return d.toISOString().slice(0, 10);
}
function taxaPeriodo(fin, parc, n) {
  if (fin <= 0 || parc <= 0 || n <= 0) return 0;
  const f = (i) => {
    let v = 0;
    for (let k = 1; k <= n; k++) v += parc / Math.pow(1 + i, k);
    return v - fin;
  };
  if (f(0) <= 0) return 0;
  let lo = 0, hi = 2;
  for (let x = 0; x < 80; x++) {
    const m = (lo + hi) / 2;
    if (f(m) > 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
function finInfo(fin, parc, n) {
  const i = taxaPeriodo(fin, parc, n), iaa = Math.pow(1 + i, 12) - 1, iof = r22(Math.max(0, fin) * (82e-6 * Math.min(365, 30 * n) + 38e-4));
  const ic = taxaPeriodo(Math.max(1, fin - iof), parc, n), cetA = Math.pow(1 + ic, 12) - 1;
  const p2 = (x) => Math.round(x * 1e4) / 100;
  return { financiado: r22(fin), iam: p2(i), iaa: p2(iaa), iof, cetM: p2(ic), cetA: p2(cetA) };
}
var pct = (x) => (Number(x) || 0).toFixed(2).replace(".", ",") + "%";
async function whats(tel, texto, por) {
  if (!so2(tel)) return false;
  await db.collection("waSaida").add({ numero: n55(tel), texto, status: "PENDENTE", em: Date.now(), por: por || "Comercial NexumCell" });
  return true;
}
async function log(acao, alvo, detalhe, q) {
  await db.collection("logs").add({ em: Date.now(), uid: q.uid, nome: q.nome, role: q.role, acao, alvo, detalhe }).catch(() => {
  });
}
async function criar(b, q) {
  const tel = so2(b.tel), nome = String(b.nome || "").trim().slice(0, 120);
  if (tel.length < 10) throw erro3("Informe o WhatsApp do cliente com DDD.");
  let direta = b.lojaId === "DIRETA" || b.direta === true;
  const ljc = direta ? await lojaCentral(true) : null, lojaId = direta ? ljc.id : String(b.lojaId || "");
  const lj = direta ? ljc : (await db.collection("lojas").doc(lojaId).get()).data();
  if (!lj) throw erro3("Escolha a loja que vai fazer a entrega e a instala\xE7\xE3o da trava, ou a venda direta da NexumCell.");
  if (lj.bloqueada) throw erro3("Esta loja est\xE1 desativada.");
  if (lj.central) direta = true;
  let inst = null;
  if (b.instaladorUid) {
    const u = (await db.collection("users").doc(String(b.instaladorUid)).get()).data();
    if (u && u.lojaId === lojaId && u.ativo !== false) inst = { uid: b.instaladorUid, nome: u.nome || "" };
  }
  const ref = db.collection("config").doc("contador");
  let numero = 0;
  await db.runTransaction(async (t) => {
    const s = await t.get(ref);
    numero = ((s.exists ? s.data().venda : 0) || 0) + 1;
    t.set(ref, { venda: numero }, { merge: true });
  });
  const id = "v" + numero + "_" + tok(5), agora = Date.now(), token = tok(24);
  const v = {
    numero,
    status: "REMOTA",
    criadoEm: agora,
    lojaId,
    lojaNome: lj.nome || "",
    vendedorUid: inst?.uid || "",
    vendedorNome: inst?.nome || "Comercial NexumCell",
    canal: "COMERCIAL",
    comercial: { uid: q.uid, nome: q.nome, origem: b.origem === "SITE" ? "SITE" : "WHATSAPP", etapa: "LINK", criadoEm: agora, instaladorUid: inst?.uid || "", instaladorNome: inst?.nome || "", direta },
    cliente: { telefones: [tel] },
    clienteCpf: so2(b.cpf).length === 11 ? so2(b.cpf) : "",
    clienteNome: nome || "Cliente a dist\xE2ncia",
    aparelho: null,
    valor: 0,
    entrada: 0,
    remota: { token, criadoEm: agora, tel, modalidade: direta ? "ENVIO" : "ENTREGA", enviadoEm: agora, envios: 1 }
  };
  await db.collection("vendas").doc(id).set(v);
  // venda iniciada a partir de uma pré-análise que pediu "comprar sem ir à loja": liga a pré-análise à venda
  if (/^[A-Za-z0-9_-]{6,40}$/.test(String(b.preId || ""))) {
    const pref = db.collection("preanalises").doc(String(b.preId)), pr = (await pref.get()).data();
    if (pr && pr.compraOnline && !pr.compraOnline.vendaId) await pref.set({ compraOnline: { ...pr.compraOnline, vendaId: id, vendaNumero: numero, iniciadaPor: q.nome, iniciadaEm: agora } }, { merge: true });
  }
  const link = URL_CLIENTE + "?remoto=" + encodeURIComponent(token);
  await whats(tel, `*NexumCell \xB7 Proposta de cr\xE9dito*

Ol\xE1${nome ? ", " + nome.split(" ")[0] : ""}. Aqui \xE9 ${q.nome.split(" ")[0] || "o Comercial"}, da NexumCell.

Para fazer a sua an\xE1lise de cr\xE9dito sem sair de casa, abra o link abaixo pelo celular. Voc\xEA vai informar os seus dados, enviar a foto do documento e fazer a biometria facial (leva cerca de 3 minutos):

${link}

O link \xE9 pessoal e vale por 7 dias. Assim que a an\xE1lise sair, n\xF3s avisamos por aqui.`, q.nome);
  await log("Venda do comercial: link enviado ao cliente", id, `n\xBA ${numero} \xB7 ${nome || tel} \xB7 ${v.comercial.origem === "SITE" ? "site de vendas" : "WhatsApp"} \xB7 ${direta ? "venda direta: a NexumCell instala a trava e envia pelo Melhor Envio" : "entrega pela " + lj.nome}`, q);
  return { ok: true, id, numero, link };
}
async function oferta(b, q) {
  const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== "COMERCIAL") throw erro3("Venda do comercial n\xE3o encontrada", 404);
  if (v.status !== "APROVADA") throw erro3("A proposta precisa estar aprovada para montar a oferta.");
  const x = (await db.collection("catalogo").doc(String(b.catalogoId)).get()).data();
  if (!x || x.ativo === false || !(x.preco > 0)) throw erro3("Aparelho indispon\xEDvel no cat\xE1logo.");
  const cfg = await config(), crmCfg = (await db.collection("config").doc("crm").get()).data() || {}, maxDesc = Math.min(50, Math.max(0, Number(cfg.descontoComercialMax ?? crmCfg.descontoComercialMax ?? 10)));
  const desc = Math.max(0, Math.min(maxDesc, Number(b.desconto) || 0));
  const preco = r22(x.preco * (1 - desc / 100)), juros = x.juros != null && x.juros !== "" ? Number(x.juros) : Number(cfg.jurosFinanciamentoPct) || 0;
  const contra = v.analise?.contraproposta || {}, entPct = Math.max(Number(cfg.entradaPct) || 30, Number(contra.entradaPct) || 0), limite2 = Number(contra.limite || v.analise?.limite) || 0;
  const entrada = r22(b.entrada), n = Math.floor(Number(b.n) || 0), opc = String(cfg.parcelasOpcoes || "6,10,12").split(",").map((s) => +s.trim()).filter(Boolean);
  if (entrada < r22(preco * entPct / 100)) throw erro3(`A entrada m\xEDnima \xE9 ${entPct}% (${brl(preco * entPct / 100)}).`);
  if (entrada >= preco) throw erro3("A entrada precisa ser menor que o valor do aparelho.");
  if (limite2 && preco - entrada > limite2) throw erro3(`O valor financiado (${brl(preco - entrada)}) passa do aprovado (${brl(limite2)}). Aumente a entrada para ${brl(preco - limite2)} ou escolha outro aparelho.`);
  if (!opc.includes(n)) throw erro3(`Escolha o n\xFAmero de parcelas entre: ${opc.join(", ")}.`);
  const venc = /^\d{4}-\d{2}-\d{2}$/.test(b.venc || "") && b.venc > hoje() ? b.venc : addMeses(hoje(), 1);
  const parcela = r22((preco * (1 + juros / 100) - entrada) / n);
  const of = { catalogoId: b.catalogoId, marca: x.marca, modelo: x.modelo, capacidade: x.capacidade || "", precoTabela: x.preco, desconto: desc, preco, juros, entrada, n, parcela, total: r22(entrada + parcela * n), venc, em: Date.now(), por: q.nome };
  await ref.set({ comercial: { ...v.comercial, oferta: of, etapa: "OFERTA" } }, { merge: true });
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell \xB7 Proposta aprovada*

Ol\xE1, ${String(v.clienteNome || "").split(" ")[0]}. A sua an\xE1lise foi aprovada. Esta \xE9 a proposta:

*Aparelho:* ${x.marca} ${x.modelo} ${x.capacidade || ""}
*Valor:* ${desc ? `~${brl(x.preco)}~ ` : ""}${brl(preco)}${desc ? ` (${desc}% de desconto)` : ""}
*Entrada:* ${brl(entrada)}
*Parcelas:* ${n}x de ${brl(parcela)}
*1\xBA vencimento:* ${fmtD(venc)}

${v.comercial?.direta ? "O aparelho \xE9 enviado para o seu endere\xE7o pela transportadora com o aplicativo de gest\xE3o j\xE1 instalado, e o contrato \xE9 assinado por um link que mandamos por aqui." : "O aparelho \xE9 entregue no seu endere\xE7o com o aplicativo de gest\xE3o instalado, e o contrato \xE9 assinado no ato da entrega."}

Para confirmar, responda *ACEITO*.`, q.nome);
  await log("Venda do comercial: oferta enviada", b.vendaId, `${x.marca} ${x.modelo} \xB7 ${brl(preco)}${desc ? ` (\u2212${desc}%)` : ""} \xB7 entrada ${brl(entrada)} \xB7 ${n}x ${brl(parcela)}`, q);
  return { ok: true, oferta: of };
}
async function transferir(b, q) {
  const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== "COMERCIAL") throw erro3("Venda do comercial n\xE3o encontrada", 404);
  if (!v.comercial?.oferta) throw erro3("Monte e envie a oferta antes de transferir para a instala\xE7\xE3o.");
  if (v.comercial?.direta) return transferirDireto(b, q, ref, v);
  if ((b.modalidade || v.comercial?.proposta?.modalidade) === "ENVIO" && precisaEntrada(v) && (await asaasLigadoSrv() || v.comercial?.entradaCobranca)) throw erro3(`Envio bloqueado: a entrada de ${brl(v.comercial.proposta.entrada)} ainda n\xE3o foi paga. Ela cai sozinha pelo PIX; se o cliente pagou de outro jeito, o Dono ou o Financeiro registra a entrada recebida.`);
  const e = b.entrega || {};
  if (!String(e.endereco || "").trim() || !String(e.bairro || "").trim()) throw erro3("Informe o endere\xE7o e o bairro da entrega.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.data || "") || e.data < hoje()) throw erro3("Informe a data da entrega.");
  const inst = v.comercial.instaladorUid ? { uid: v.comercial.instaladorUid, nome: v.comercial.instaladorNome } : null, agora = Date.now(), c = v.cliente || {};
  await db.collection("entregas").doc(String(b.vendaId)).set({
    vendaId: b.vendaId,
    lojaId: v.lojaId,
    numero: v.numero,
    clienteNome: v.clienteNome,
    tel: (c.telefones || [])[0] || "",
    endereco: String(e.endereco).trim(),
    bairro: String(e.bairro).trim(),
    cidade: String(e.cidade || c.cidade || "").trim(),
    referencia: String(e.referencia || "").trim(),
    data: e.data,
    periodo: e.periodo || "Tarde (13h\u201318h)",
    entregadorUid: inst?.uid || "",
    entregadorNome: inst?.nome || "A definir pela loja",
    taxa: 0,
    formaEntrada: e.formaEntrada || "PIX antes de sair",
    obs: `Venda do comercial ${q.nome}. Condi\xE7\xF5es combinadas: ${v.comercial.oferta.marca} ${v.comercial.oferta.modelo} por ${brl(v.comercial.oferta.preco)}, entrada ${brl(v.comercial.oferta.entrada)}, ${v.comercial.oferta.n}x ${brl(v.comercial.oferta.parcela)}.`,
    status: "AGENDADA",
    historico: [{ em: agora, por: q.nome, acao: "Agendada pelo comercial", det: `${fmtD(e.data)} ${e.periodo || ""}` }],
    criadoEm: agora,
    criadoPor: q.nome,
    atualizadoEm: agora
  }, { merge: true });
  const envio = (b.modalidade || v.comercial?.proposta?.modalidade) === "ENVIO";
  if (envio) await db.collection("entregas").doc(String(b.vendaId)).set({ tipo: "ENVIO", obs: `ENVIO COM A TRAVA (venda do comercial ${q.nome}): 1) instalar a trava na loja pelo QR com o IMEI do aparelho; 2) mandar o contrato para o cliente assinar pelo link; 3) receber a entrada por PIX; 4) embalar com ${(v.comercial?.proposta?.acessorios || []).map((a) => a.nome).join(", ") || "os itens da proposta"} e enviar; 5) informar o c\xF3digo de rastreio ao comercial.` }, { merge: true });
  await ref.set({ comercial: { ...v.comercial, etapa: "INSTALACAO", modalidade: envio ? "ENVIO" : "ENTREGA", transferidoEm: agora, transferidoPor: q.nome, entrega: { ...e } } }, { merge: true });
  await whats((c.telefones || [])[0], `*NexumCell \xB7 Pedido confirmado*

Ol\xE1, ${String(v.clienteNome || "").split(" ")[0]}. O seu pedido foi confirmado.

*Entrega:* ${fmtD(e.data)}, ${e.periodo || "per\xEDodo da tarde"}
*Endere\xE7o:* ${e.endereco}, ${e.bairro}${e.cidade ? ", " + e.cidade : ""}

Na entrega, ${inst ? inst.nome.split(" ")[0] : "o nosso t\xE9cnico"} vai conferir o seu documento, colher a assinatura do contrato, receber a entrada e instalar o aplicativo de gest\xE3o no aparelho. Tenha o documento original em m\xE3os.

Protocolo da venda: n\xBA ${v.numero}.`, q.nome);
  await db.collection("notificacoes").add({ em: agora, para: inst?.uid || "", lojaId: v.lojaId, tipo: "ENTREGA_COMERCIAL", titulo: "Nova entrega do comercial", texto: `Venda n\xBA ${v.numero} \xB7 ${v.clienteNome} \xB7 ${fmtD(e.data)} \xB7 ${e.bairro}` }).catch(() => {
  });
  await log("Venda do comercial: transferida para instala\xE7\xE3o", b.vendaId, `entrega ${fmtD(e.data)} ${e.periodo || ""} \xB7 ${e.bairro} \xB7 ${inst?.nome || "instalador a definir"}`, q);
  return { ok: true };
}
var lista = (txt8, padrao) => String(txt8 || padrao).split(/[\n;,]/).map((x) => x.trim()).filter(Boolean).map((x) => {
  const [n, v] = x.split("=");
  return { nome: String(n || "").trim().slice(0, 60), preco: r22(String(v || "0").replace(",", ".")) };
}).filter((x) => x.nome && x.preco >= 0);
var acessoriosCfg = (cfg) => lista(cfg.acessoriosComercial, "Capinha=39.90;Pel\xEDcula de vidro=29.90;Carregador turbo=59.90;Fone de ouvido=39.90");
var seguroCfg = (cfg) => lista(cfg.seguroComercial, "Seguro roubo e quebra (12 meses)=149.90")[0] || null;
async function viaCep(c) {
  try {
    const r = await fetch("https://viacep.com.br/ws/" + c + "/json/");
    const j = await r.json();
    return j && !j.erro ? j : {};
  } catch (e) {
    return {};
  }
}
async function calcularFrete(cep, valorDeclarado = 0) {
  const c = so2(cep);
  if (c.length !== 8) throw erro3("CEP inv\xE1lido.");
  const cfg = await config(), via = await viaCep(c), opcoes = [];
  const origem = so2(cfg.freteRemetente?.cep || cfg.freteCepOrigem);
  if (process.env.MELHOR_ENVIO_TOKEN && origem.length === 8) {
    try {
      const r = await fetch(meBase() + "/api/v2/me/shipment/calculate", {
        method: "POST",
        headers: { Authorization: "Bearer " + process.env.MELHOR_ENVIO_TOKEN, "Content-Type": "application/json", Accept: "application/json", "User-Agent": meAgente() },
        body: JSON.stringify({ from: { postal_code: origem }, to: { postal_code: c }, package: pacoteCfg(cfg), options: { insurance_value: r22(valorDeclarado), receipt: false, own_hand: false } })
      });
      const j = await r.json().catch(() => []);
      (Array.isArray(j) ? j : []).filter((x) => !x.error && (x.custom_price || x.price)).forEach((x) => opcoes.push({ servico: x.id, nome: `${x.company?.name || ""} ${x.name || ""}`.trim(), valor: r22(+x.custom_price || +x.price), prazo: +x.custom_delivery_time || +x.delivery_time || null }));
    } catch (e) {
      console.warn("melhorenvio", e.message);
    }
  }
  if (!opcoes.length) {
    const tab = String(cfg.freteTabela || "PR=25:3;*=45:7").split(/[\n;,]/).map((x) => x.trim()).filter(Boolean).map((x) => {
      const [k, v] = x.split("="), [val, pz] = String(v || "").split(":");
      return { k: String(k || "").trim().toLowerCase(), valor: r22(String(val || "0").replace(",", ".")), prazo: +pz || null };
    });
    const t = tab.find((x) => x.k === String(via.localidade || "").toLowerCase()) || tab.find((x) => x.k === String(via.uf || "").toLowerCase()) || tab.find((x) => x.k === "*");
    if (t) opcoes.push({ nome: t.valor ? "Envio NexumCell" : "Entrega gr\xE1tis", valor: t.valor, prazo: t.prazo });
  }
  return { cep: c, cidade: via.localidade || "", uf: via.uf || "", endereco: via.logradouro ? `${via.logradouro}, ${via.bairro || ""}` : "", opcoes: opcoes.sort((a, b) => a.valor - b.valor) };
}
async function notaNaConversa(v, texto) {
  const tel = so2(v.remota?.tel || v.cliente?.telefones?.[0]);
  if (!tel) return;
  const num = n55(tel), ref = db.collection("waConversas").doc(num), agora = Date.now();
  await ref.collection("msgs").add({ de: "sistema", t: texto, em: agora, auto: true }).catch(() => {
  });
  await ref.set({ numero: num, nome: v.clienteNome || "", ultimaMsg: texto.slice(0, 120), ultimaDe: "cliente", atualizadoEm: agora, naoLido: true, fila: "comercial", fim: false }, { merge: true }).catch(() => {
  });
}
async function linkEscolha(b, q) {
  const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== "COMERCIAL") throw erro3("Venda do comercial n\xE3o encontrada", 404);
  if (v.status !== "APROVADA") throw erro3("O link de escolha do aparelho s\xF3 vai depois que o cr\xE9dito for aprovado.");
  const t = v.comercial?.escolhaToken || tok(24);
  await ref.set({ comercial: { ...v.comercial, escolhaToken: t, escolhaEnviadaEm: Date.now(), etapa: "ESCOLHA" } }, { merge: true });
  const link = URL_CLIENTE + "escolher.html?t=" + encodeURIComponent(t);
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell \xB7 Cr\xE9dito aprovado*

Ol\xE1, ${String(v.clienteNome || "").split(" ")[0]}! Agora escolha o seu celular e os acess\xF3rios pelo link:
${link}

Depois o nosso Comercial manda a proposta completa para voc\xEA conferir.`, q.nome);
  await log("Venda do comercial: link de escolha do aparelho enviado", b.vendaId, `n\xBA ${v.numero}`, q);
  return { ok: true, link };
}
async function proposta(b, q) {
  const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== "COMERCIAL") throw erro3("Venda do comercial n\xE3o encontrada", 404);
  if (v.status !== "APROVADA") throw erro3("A proposta precisa estar aprovada para montar a oferta.");
  const x = (await db.collection("catalogo").doc(String(b.catalogoId)).get()).data();
  if (!x || x.ativo === false || !(x.preco > 0)) throw erro3("Aparelho indispon\xEDvel no cat\xE1logo.");
  const cfg = await config(), crmCfg = (await db.collection("config").doc("crm").get()).data() || {}, maxDesc = Math.min(50, Math.max(0, Number(cfg.descontoComercialMax ?? crmCfg.descontoComercialMax ?? 10)));
  const desc = Math.max(0, Math.min(maxDesc, Number(b.desconto) || 0)), preco = r22(x.preco * (1 - desc / 100)), juros = x.juros != null && x.juros !== "" ? Number(x.juros) : Number(cfg.jurosFinanciamentoPct) || 0;
  const permitidos = acessoriosCfg(cfg), acs = (Array.isArray(b.acessorios) ? b.acessorios : []).map((a) => permitidos.find((p) => p.nome === a.nome)).filter(Boolean).slice(0, 10);
  const seg = b.seguro ? seguroCfg(cfg) : null, fr = b.frete && Number(b.frete.valor) >= 0 ? { nome: String(b.frete.nome || "Envio").slice(0, 60), valor: r22(b.frete.valor), prazo: Number(b.frete.prazo) || null, cep: so2(b.frete.cep), servico: Number(b.frete.servico) || null } : null;
  const extras = r22(acs.reduce((s, a) => s + a.preco, 0) + (seg?.preco || 0) + (fr?.valor || 0)), total = r22(preco + extras);
  const contra = v.analise?.contraproposta || {}, entPct = Math.max(Number(cfg.entradaPct) || 30, Number(contra.entradaPct) || 0), limite2 = Number(contra.limite || v.analise?.limite) || 0;
  const entrada = r22(b.entrada), n = Math.floor(Number(b.n) || 0), opc = String(cfg.parcelasOpcoes || "6,10,12").split(",").map((z) => +z.trim()).filter(Boolean);
  if (entrada < r22(total * entPct / 100)) throw erro3(`A entrada m\xEDnima \xE9 ${entPct}% (${brl(total * entPct / 100)}).`);
  if (entrada >= total) throw erro3("A entrada precisa ser menor que o total.");
  if (limite2 && total - entrada > limite2) throw erro3(`O valor financiado (${brl(total - entrada)}) passa do aprovado (${brl(limite2)}). Aumente a entrada para ${brl(total - limite2)} ou tire itens.`);
  if (!opc.includes(n)) throw erro3(`Escolha o n\xFAmero de parcelas entre: ${opc.join(", ")}.`);
  const venc = /^\d{4}-\d{2}-\d{2}$/.test(b.venc || "") && b.venc > hoje() ? b.venc : addMeses(hoje(), 1);
  const parcela = r22((total * (1 + juros / 100) - entrada) / n), token = tok(24), agora = Date.now(), modalidade = !v.comercial?.direta && b.modalidade === "ENTREGA" ? "ENTREGA" : "ENVIO";
  const of = { catalogoId: b.catalogoId, marca: x.marca, modelo: x.modelo, capacidade: x.capacidade || "", precoTabela: x.preco, desconto: desc, preco, juros, entrada, n, parcela, total: r22(entrada + parcela * n), venc, em: agora, por: q.nome };
  const pr = {
    itens: [{ nome: `${x.marca} ${x.modelo} ${x.capacidade || ""}`.trim(), valor: preco, tipo: "APARELHO" }, ...acs.map((a) => ({ nome: a.nome, valor: a.preco, tipo: "ACESSORIO" })), ...seg ? [{ nome: seg.nome, valor: seg.preco, tipo: "SEGURO" }] : [], ...fr ? [{ nome: `Frete \xB7 ${fr.nome}${fr.prazo ? ` (${fr.prazo} dia(s) \xFAteis)` : ""}`, valor: fr.valor, tipo: "FRETE" }] : []],
    acessorios: acs,
    seguro: seg,
    frete: fr,
    total,
    entrada,
    n,
    parcela,
    totalPrazo: r22(entrada + parcela * n),
    juros,
    venc,
    modalidade,
    token,
    enviadaEm: agora,
    por: q.nome,
    validaAte: agora + 3 * 864e5,
    fin: finInfo(total - entrada, parcela, n)
  };
  await ref.set({ comercial: { ...v.comercial, oferta: of, proposta: pr, etapa: "OFERTA", aceiteEm: null } }, { merge: true });
  const link = URL_CLIENTE + "proposta.html?t=" + encodeURIComponent(token);
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell \xB7 Sua proposta est\xE1 pronta*

Ol\xE1, ${String(v.clienteNome || "").split(" ")[0]}! Confira tudo, baixe o PDF e responda *Concordo* ou *N\xE3o concordo* pelo link:
${link}

*${pr.itens[0].nome}*${acs.length ? " + " + acs.map((a) => a.nome).join(", ") : ""}${seg ? " + seguro" : ""}
Entrada ${brl(entrada)} + ${n}x de ${brl(parcela)}
Juros ${pct(pr.fin.iam)} ao m\xEAs \xB7 CET ${pct(pr.fin.cetM)} ao m\xEAs (${pct(pr.fin.cetA)} ao ano)

A proposta vale 3 dias.`, q.nome);
  await log("Venda do comercial: proposta enviada", b.vendaId, `${pr.itens.map((i) => i.nome).join(" + ")} \xB7 total ${brl(total)} \xB7 entrada ${brl(entrada)} \xB7 ${n}x ${brl(parcela)} \xB7 ${modalidade}`, q);
  return { ok: true, proposta: pr, link };
}
async function rastreio(b, q) {
  const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== "COMERCIAL") throw erro3("Venda n\xE3o encontrada", 404);
  const cod = String(b.codigo || "").trim().toUpperCase().slice(0, 40);
  if (cod.length < 6) throw erro3("Informe o c\xF3digo de rastreio.");
  await ref.set({ comercial: { ...v.comercial, rastreio: { codigo: cod, transportadora: String(b.transportadora || "").slice(0, 40), em: Date.now(), por: q.nome } } }, { merge: true });
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell \xB7 Seu celular foi enviado*

C\xF3digo de rastreio: *${cod}*${b.transportadora ? ` (${b.transportadora})` : ""}
Acompanhe em https://rastreamento.correios.com.br/app/index.php ou no site da transportadora.

O aparelho j\xE1 vai com o app NexumCell instalado. Ao receber, ligue no Wi-Fi e abra o app NexumCell.`, q.nome);
  await log("Venda do comercial: c\xF3digo de rastreio", b.vendaId, cod, q);
  return { ok: true };
}
async function datacon(b, q) {
  const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== "COMERCIAL") throw erro3("Venda n\xE3o encontrada", 404);
  const prot = String(b.protocolo || "").trim().toUpperCase().slice(0, 30);
  if (prot.length < 4) throw erro3("Informe o protocolo da venda no DATACON.");
  await ref.set({ comercial: { ...v.comercial, datacon: { protocolo: prot, em: Date.now(), por: q.nome } } }, { merge: true });
  await log("Venda do comercial lan\xE7ada no DATACON", b.vendaId, prot, q);
  return { ok: true };
}
var cpfFmt = (c) => so2(c).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
async function cobrarEntrada(vendaId) {
  const ref = db.collection("vendas").doc(String(vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== "COMERCIAL") throw erro3("Venda do comercial n\xE3o encontrada", 404);
  const pr = v.comercial?.proposta, valor = r22(pr?.entrada);
  if (!pr || !v.comercial?.aceiteEm) throw erro3("O cliente ainda n\xE3o concordou com a proposta.");
  if (v.entradaPaga?.valor) return { ok: true, paga: true };
  if (!(valor > 0)) return { ok: true, semEntrada: true };
  if (!await asaasLigadoSrv()) return { ok: true, semAsaas: true };
  const ext = "entrada:" + vendaId, ant = v.comercial.entradaCobranca;
  if (ant?.id && ant.valor === valor) {
    try {
      const c = await asaas("/payments/" + ant.id);
      if (["PENDING", "OVERDUE"].includes(c.status)) return { ok: true, cobranca: ant };
    } catch (e) {
    }
  }
  const cli = await clienteAsaas(v), venc = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  const cob = await asaas("/payments", { method: "POST", body: JSON.stringify({
    customer: cli.id,
    billingType: "PIX",
    value: valor,
    dueDate: venc,
    externalReference: ext,
    description: `NexumCell \xB7 entrada da venda n\xBA ${v.numero} \xB7 ${pr.itens?.[0]?.nome || "celular"} \xB7 pagador ${v.clienteNome || ""} \xB7 CPF ${cpfFmt(v.clienteCpf)}`.slice(0, 500)
  }) });
  let copia = "";
  try {
    copia = (await asaas(`/payments/${cob.id}/pixQrCode`)).payload || "";
  } catch (e) {
  }
  const ec = { id: cob.id, valor, link: cob.invoiceUrl || "", copiaECola: copia, venc, criadaEm: Date.now() };
  await ref.set({ comercial: { ...v.comercial, entradaCobranca: ec, etapa: "AGUARDANDO_ENTRADA" } }, { merge: true });
  return { ok: true, cobranca: ec };
}
async function entradaPaga(payment, manual) {
  const vendaId = manual ? manual.vendaId : String(payment.externalReference).slice(8);
  const ref = db.collection("vendas").doc(vendaId), v = (await ref.get()).data();
  if (!v) return;
  if (v.entradaPaga?.valor) return;
  const forma = manual ? manual.forma : payment.billingType === "PIX" ? "PIX" : payment.billingType === "CREDIT_CARD" ? "Cart\xE3o" : "Boleto";
  const ep = { valor: r22(manual ? manual.valor : payment.value), forma, em: Date.now(), por: manual ? manual.por : "Asaas (autom\xE1tico)", ...payment ? { asaasId: payment.id } : {} };
  await ref.set({ entradaPaga: ep, comercial: { ...v.comercial, etapa: v.comercial?.transferidoEm ? v.comercial.etapa : "ENTRADA_PAGA" } }, { merge: true });
  await notaNaConversa(v, `Entrada de ${brl(ep.valor)} recebida (${forma}) na venda n\xBA ${v.numero}. ${v.comercial?.transferidoEm ? "A loja j\xE1 pode enviar." : "Transfira para a loja instalar a trava e enviar."}`);
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell \xB7 Entrada recebida*

Recebemos a sua entrada de ${brl(ep.valor)}. Agora a loja instala o app NexumCell no seu celular, manda o contrato para voc\xEA assinar e envia o aparelho.`, "Comercial NexumCell");
  await db.collection("logs").add({ em: Date.now(), acao: "Entrada da venda a dist\xE2ncia recebida", alvo: vendaId, detalhe: `n\xBA ${v.numero} \xB7 ${brl(ep.valor)} \xB7 ${forma}`, nome: ep.por, role: manual ? manual.role : "SISTEMA" }).catch(() => {
  });
}
var precisaEntrada = (v) => r22(v.comercial?.proposta?.entrada) > 0 && !v.entradaPaga?.valor;
async function propostasRotina(max = 12) {
  const agora = Date.now(), r = { lembretes: 0, canceladas: 0, entradas: 0 };
  let usos = 0;
  for (const d of (await db.collection("vendas").where("comercial.etapa", "==", "OFERTA").get()).docs) {
    if (usos >= max) break;
    const v = d.data(), pr = v.comercial?.proposta, tel = v.remota?.tel || v.cliente?.telefones?.[0], nome = String(v.clienteNome || "").split(" ")[0];
    if (!pr?.token || !pr.validaAte || pr.resposta || v.status !== "APROVADA") continue;
    if (agora > pr.validaAte) {
      await d.ref.set({ status: "CANCELADA", canceladoEm: agora, motivoCancelamento: "Proposta vencida sem resposta do cliente", comercial: { ...v.comercial, etapa: "VENCIDA", proposta: { ...pr, resposta: "VENCIDA", respondidaEm: agora } } }, { merge: true });
      await notaNaConversa(v, `A proposta da venda n\xBA ${v.numero} venceu sem resposta e o sistema cancelou a venda. Se o cliente voltar, crie uma venda nova.`);
      await whats(tel, `*NexumCell* \xB7 Ol\xE1, ${nome}. A sua proposta venceu e foi cancelada. Se ainda quiser o celular, \xE9 s\xF3 responder aqui que o Comercial monta uma nova para voc\xEA.`, "Comercial NexumCell");
      await db.collection("logs").add({ em: agora, acao: "Proposta vencida: venda cancelada pelo sistema", alvo: d.id, detalhe: `n\xBA ${v.numero}`, nome: "Servidor", role: "SISTEMA" }).catch(() => {
      });
      r.canceladas++;
      usos++;
      continue;
    }
    if (agora - pr.enviadaEm > 2 * 864e5 - 3 * 36e5 && !pr.lembreteEm) {
      await d.ref.set({ comercial: { ...v.comercial, proposta: { ...pr, lembreteEm: agora } } }, { merge: true });
      await whats(tel, `*NexumCell* \xB7 Oi, ${nome}! A sua proposta vence amanh\xE3. Confira e responda *Concordo* ou *N\xE3o concordo* pelo link:
${URL_CLIENTE}proposta.html?t=${encodeURIComponent(pr.token)}`, "Comercial NexumCell");
      r.lembretes++;
      usos++;
    }
  }
  for (const d of (await db.collection("vendas").where("comercial.etapa", "==", "AGUARDANDO_ENTRADA").get()).docs) {
    if (usos >= max) break;
    const v = d.data(), ec = v.comercial?.entradaCobranca;
    if (!ec || v.entradaPaga?.valor || v.status !== "APROVADA") continue;
    if (agora - ec.criadaEm > 864e5 && !ec.lembreteEm) {
      await d.ref.set({ comercial: { ...v.comercial, entradaCobranca: { ...ec, lembreteEm: agora } } }, { merge: true });
      await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell* \xB7 Oi, ${String(v.clienteNome || "").split(" ")[0]}! Falta s\xF3 a entrada de ${brl(ec.valor)} para enviarmos o seu celular. Pague pelo PIX:
${URL_CLIENTE}proposta.html?t=${encodeURIComponent(v.comercial.proposta.token)}`, "Comercial NexumCell");
      await notaNaConversa(v, `A entrada da venda n\xBA ${v.numero} ainda n\xE3o foi paga (1 dia). O sistema mandou um lembrete ao cliente.`);
      r.entradas++;
      usos++;
    }
  }
  return r;
}
async function comercialCliente(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  try {
    const b = req.body || {}, t = String(b.t || "");
    if (t.length < 20) throw erro3("Link inv\xE1lido.", 404);
    const cfg = await config();
    if (b.acao === "escolha" || b.acao === "escolher") {
      const qs = await db.collection("vendas").where("comercial.escolhaToken", "==", t).limit(1).get();
      if (qs.empty) throw erro3("Link inv\xE1lido ou vencido.", 404);
      const d = qs.docs[0], v = d.data();
      if (v.status !== "APROVADA") throw erro3("Esta proposta n\xE3o est\xE1 mais dispon\xEDvel. Fale com o Comercial NexumCell pelo WhatsApp.", 410);
      const contra = v.analise?.contraproposta || {}, entPct = Math.max(Number(cfg.entradaPct) || 30, Number(contra.entradaPct) || 0), limite2 = Number(contra.limite || v.analise?.limite) || 0;
      const cat = (await db.collection("catalogo").get()).docs.map((x2) => ({ id: x2.id, ...x2.data() })).filter((x2) => x2.ativo !== false && x2.preco > 0 && !x2.semTrava);
      if (b.acao === "escolha") return res.status(200).json({
        ok: true,
        nome: String(v.clienteNome || "").split(" ")[0],
        limite: limite2,
        entradaPct: entPct,
        parcelas: String(cfg.parcelasOpcoes || "6,10,12"),
        jurosPadrao: Number(cfg.jurosFinanciamentoPct) || 0,
        aparelhos: cat.map((x2) => ({ id: x2.id, marca: x2.marca, modelo: x2.modelo, capacidade: x2.capacidade || "", preco: x2.preco, juros: x2.juros ?? null, foto: x2.foto || "", cabe: !limite2 || x2.preco * (1 - entPct / 100) <= limite2 })).sort((a, c) => a.preco - c.preco),
        acessorios: acessoriosCfg(cfg),
        seguro: seguroCfg(cfg),
        escolha: v.comercial?.escolha || null
      });
      const x = cat.find((c) => c.id === String(b.catalogoId));
      if (!x) throw erro3("Escolha um aparelho da lista.");
      const acs = acessoriosCfg(cfg).filter((a) => (b.acessorios || []).includes(a.nome)), seg = b.seguro ? seguroCfg(cfg) : null, cep = so2(b.cep);
      const es = { catalogoId: x.id, aparelho: `${x.marca} ${x.modelo} ${x.capacidade || ""}`.trim(), preco: x.preco, acessorios: acs, seguro: seg, cep: cep.length === 8 ? cep : "", endereco: String(b.endereco || "").slice(0, 160), em: Date.now() };
      await d.ref.set({ comercial: { ...v.comercial, escolha: es, etapa: "ESCOLHEU" } }, { merge: true });
      await notaNaConversa(v, `O cliente escolheu pelo link: ${es.aparelho}${acs.length ? " + " + acs.map((a) => a.nome).join(", ") : ""}${seg ? " + seguro" : ""}${es.cep ? " \xB7 CEP " + es.cep : ""}. Monte a proposta na venda n\xBA ${v.numero}.`);
      await db.collection("logs").add({ em: Date.now(), acao: "Cliente escolheu o aparelho pelo link", alvo: d.id, detalhe: es.aparelho, nome: "Cliente", role: "CLIENTE" }).catch(() => {
      });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "proposta" || b.acao === "responder") {
      const qs = await db.collection("vendas").where("comercial.proposta.token", "==", t).limit(1).get();
      if (qs.empty) throw erro3("Link inv\xE1lido ou vencido.", 404);
      const d = qs.docs[0], v = d.data(), pr = v.comercial.proposta, resp = v.comercial.aceiteEm ? "CONCORDO" : v.status === "CANCELADA" ? "NAO_CONCORDO" : "";
      const dados = { ok: true, numero: v.numero, nome: v.clienteNome || "", cpf: v.clienteCpf ? "***." + v.clienteCpf.slice(3, 6) + ".***-" + v.clienteCpf.slice(9) : "", empresa: cfg.empresa || "NexumCell", ...pr, token: void 0, resposta: resp, vencida: Date.now() > (pr.validaAte || 0) && !resp };
      if (resp === "CONCORDO") {
        const ec = v.comercial.entradaCobranca;
        dados.entradaPaga = !!v.entradaPaga?.valor || !(r22(pr.entrada) > 0);
        dados.pix = !dados.entradaPaga && ec ? { valor: ec.valor, copiaECola: ec.copiaECola, link: ec.link, venc: ec.venc } : null;
        if (dados.pix && b.acao === "proposta" && b.qr) {
          try {
            dados.pix.qr = (await asaas(`/payments/${ec.id}/pixQrCode`)).encodedImage || "";
          } catch (e) {
          }
        }
      }
      if (b.acao === "proposta") return res.status(200).json(dados);
      if (resp) throw erro3("Esta proposta j\xE1 foi respondida.", 409);
      if (dados.vencida) throw erro3("A proposta venceu. Pe\xE7a uma nova ao Comercial NexumCell.", 410);
      if (v.status !== "APROVADA") throw erro3("Esta proposta n\xE3o est\xE1 mais dispon\xEDvel.", 410);
      const agora = Date.now(), tel = v.remota?.tel || v.cliente?.telefones?.[0];
      if (b.concordo) {
        await d.ref.set({ comercial: { ...v.comercial, aceiteEm: agora, etapa: "ACEITA", proposta: { ...pr, resposta: "CONCORDO", respondidaEm: agora } } }, { merge: true });
        await db.collection("logs").add({ em: agora, acao: "Cliente concordou com a proposta", alvo: d.id, detalhe: `n\xBA ${v.numero}`, nome: "Cliente", role: "CLIENTE" }).catch(() => {
        });
        let ce = {};
        try {
          ce = await cobrarEntrada(d.id);
        } catch (e) {
          ce = { erro: e.message };
          await db.collection("logs").add({ em: agora, acao: "Falha ao gerar o PIX da entrada", alvo: d.id, detalhe: String(e.message).slice(0, 300), nome: "Servidor", role: "SISTEMA" }).catch(() => {
          });
        }
        const link = URL_CLIENTE + "proposta.html?t=" + encodeURIComponent(t);
        await notaNaConversa(v, `O cliente CONCORDOU com a proposta da venda n\xBA ${v.numero}. ${ce.cobranca ? `PIX da entrada (${brl(ce.cobranca.valor)}) enviado: o envio libera quando cair.` : ce.semEntrada || ce.paga ? "Transfira para a loja instalar a trava e enviar." : "N\xE3o deu para gerar o PIX da entrada automaticamente: cobre a entrada e registre no CRM antes de enviar."}`);
        await whats(tel, ce.cobranca ? `*NexumCell \xB7 Proposta aceita*

Obrigado! Para enviarmos o seu celular, pague a entrada de *${brl(ce.cobranca.valor)}* pelo PIX (vale at\xE9 ${fmtD(ce.cobranca.venc)}):
${link}

Assim que cair, a loja instala o app NexumCell, manda o contrato para voc\xEA assinar e envia o aparelho.` : `*NexumCell \xB7 Proposta aceita*

Obrigado! Agora a loja prepara o seu celular: instala o app NexumCell, envia o contrato para voc\xEA assinar pelo celular e combina o pagamento da entrada. Em seguida o aparelho \xE9 enviado.`, "Comercial NexumCell");
        return res.status(200).json({ ok: true, pix: ce.cobranca ? { valor: ce.cobranca.valor, copiaECola: ce.cobranca.copiaECola, link: ce.cobranca.link, venc: ce.cobranca.venc } : null });
      } else {
        const motivo = String(b.motivo || "").slice(0, 300);
        await d.ref.set({ status: "CANCELADA", canceladoEm: agora, motivoCancelamento: "Cliente n\xE3o concordou com a proposta" + (motivo ? ": " + motivo : ""), comercial: { ...v.comercial, etapa: "RECUSADA", proposta: { ...pr, resposta: "NAO_CONCORDO", respondidaEm: agora, motivo } } }, { merge: true });
        await notaNaConversa(v, `O cliente N\xC3O concordou com a proposta da venda n\xBA ${v.numero}${motivo ? " (" + motivo + ")" : ""}. A venda foi cancelada pelo sistema.`);
        await whats(tel, `Tudo bem! A proposta foi cancelada. Se quiser outra condi\xE7\xE3o, \xE9 s\xF3 responder por aqui que o nosso Comercial monta uma nova para voc\xEA.`, "Comercial NexumCell");
      }
      await db.collection("logs").add({ em: agora, acao: b.concordo ? "Cliente concordou com a proposta" : "Cliente n\xE3o concordou: venda cancelada", alvo: d.id, detalhe: `n\xBA ${v.numero}`, nome: "Cliente", role: "CLIENTE" }).catch(() => {
      });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "frete") return res.status(200).json(await calcularFrete(b.cep, 0));
    throw erro3("a\xE7\xE3o desconhecida");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
async function handler4(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const q = await exigirEquipe(req, ["DONO", "COMERCIAL", "SUPORTE", "FINANCEIRO"]), b = req.body || {};
    if (q.role === "FINANCEIRO" && b.acao !== "entradaManual") throw erro3("sem permiss\xE3o", 403);
    if (b.acao === "cobrarEntrada") return res.status(200).json(await cobrarEntrada(b.vendaId));
    if (b.acao === "entradaManual") {
      if (!["DONO", "FINANCEIRO"].includes(q.role)) throw erro3("S\xF3 o Dono ou o Financeiro registra entrada recebida por fora.", 403);
      const v = (await db.collection("vendas").doc(String(b.vendaId)).get()).data();
      if (!v || v.canal !== "COMERCIAL") throw erro3("Venda n\xE3o encontrada", 404);
      const valor = r22(b.valor);
      if (!(valor > 0)) throw erro3("Informe o valor recebido.");
      if (v.comercial?.entradaCobranca?.id) {
        try {
          await asaas("/payments/" + v.comercial.entradaCobranca.id, { method: "DELETE" });
        } catch (e) {
        }
      }
      await entradaPaga(null, { vendaId: String(b.vendaId), valor, forma: String(b.forma || "PIX direto").slice(0, 40), por: q.nome, role: q.role });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "criar") return res.status(200).json(await criar(b, q));
    if (b.acao === "oferta") return res.status(200).json(await oferta(b, q));
    if (b.acao === "transferir") return res.status(200).json(await transferir(b, q));
    if (b.acao === "linkEscolha") return res.status(200).json(await linkEscolha(b, q));
    if (b.acao === "proposta") return res.status(200).json(await proposta(b, q));
    if (b.acao === "frete") return res.status(200).json(await calcularFrete(b.cep, b.valor));
    if (b.acao === "rastreio") return res.status(200).json(await rastreio(b, q));
    if (b.acao === "datacon") return res.status(200).json(await datacon(b, q));
    if (b.acao === "reenviar") {
      const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
      if (!v || v.canal !== "COMERCIAL" || v.status !== "REMOTA") throw erro3("S\xF3 d\xE1 para reenviar enquanto o cliente n\xE3o mandou os documentos.");
      await whats(v.remota.tel, `Ol\xE1! Este \xE9 o link da sua an\xE1lise de cr\xE9dito na NexumCell:
${URL_CLIENTE}?remoto=${encodeURIComponent(v.remota.token)}

Leva cerca de 3 minutos. Qualquer d\xFAvida, responda por aqui.`, q.nome);
      await ref.set({ remota: { ...v.remota, envios: (v.remota.envios || 1) + 1, reenviadoEm: Date.now() } }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "parecer") {
      const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
      if (!v || v.canal !== "COMERCIAL") throw erro3("Venda n\xE3o encontrada", 404);
      await ref.set({ comercial: { ...v.comercial, parecer: String(b.texto || "").slice(0, 800), parecerEm: Date.now(), parecerPor: q.nome } }, { merge: true });
      await log("Parecer do comercial", b.vendaId, String(b.texto || "").slice(0, 160), q);
      return res.status(200).json({ ok: true });
    }
    throw erro3("a\xE7\xE3o desconhecida");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel agora: " + (e.message || e) });
  }
}

// ===================== RODADA DEZ/2026 (8): VENDA DIRETA DA NEXUMCELL + MELHOR ENVIO =====================
// O Comercial vende pelo CRM sem loja parceira: a própria NexumCell (loja "central") separa o aparelho, instala a trava
// pelo fluxo normal da venda (QR/USB, a venda só conclui quando a trava confirma no aparelho) e envia pelo Melhor Envio.
// A etiqueta só pode ser comprada com a venda ATIVA (trava confirmada) e a entrada paga. O rastreio vai ao cliente pelo
// WhatsApp do CRM e fica na venda (Dono e Comercial veem no CRM). Variáveis: MELHOR_ENVIO_TOKEN, MELHOR_ENVIO_AMBIENTE
// (sandbox ou producao), MELHOR_ENVIO_CONTATO (e-mail técnico do User-Agent; sem ela usa DONO_EMAIL).
var ENV_ST_ATIVOS = ["GERADA", "POSTADA"];
async function lojaCentral(criarSeFaltar) {
  const cfg = await config();
  let id = String(cfg.lojaCentralId || "").trim();
  if (id) {
    const d = await db.collection("lojas").doc(id).get();
    if (d.exists) return { id, ...d.data() };
  }
  const qs = await db.collection("lojas").where("central", "==", true).limit(1).get();
  if (!qs.empty) return { id: qs.docs[0].id, ...qs.docs[0].data() };
  if (!criarSeFaltar) return null;
  id = "nexumcell-direta";
  const l = { nome: "NexumCell \xB7 Venda direta", central: true, ativa: true, cidade: String(cfg.freteRemetente?.cidade || cfg.cidadePix || "").trim(), uf: String(cfg.freteRemetente?.uf || "").trim(), criadoEm: Date.now(), criadoPor: "Servidor (venda direta do Comercial)" };
  await db.collection("lojas").doc(id).set(l, { merge: true });
  await db.collection("logs").add({ em: Date.now(), acao: "Loja da venda direta criada", alvo: id, detalhe: "Loja central da NexumCell: cadastre nela a equipe que instala a trava e envia", nome: "Servidor", role: "SISTEMA" }).catch(() => {
  });
  return { id, ...l };
}
var meBase = () => (process.env.MELHOR_ENVIO_URL || (/^sand/i.test(String(process.env.MELHOR_ENVIO_AMBIENTE || "")) ? "https://sandbox.melhorenvio.com.br" : "https://melhorenvio.com.br")).replace(/\/$/, "");
var meLigado = () => !!process.env.MELHOR_ENVIO_TOKEN;
var meSandbox = () => /sandbox\./.test(meBase());
var meAgente = () => {
  const c = String(process.env.MELHOR_ENVIO_CONTATO || process.env.DONO_EMAIL || "").trim();
  return c ? `NexumCell (${c})` : "NexumCell";
};
async function meApi(caminho, corpo, metodo) {
  if (!meLigado()) throw erro3("O Melhor Envio n\xE3o est\xE1 configurado no servidor (falta a vari\xE1vel MELHOR_ENVIO_TOKEN).");
  const r = await fetch(meBase() + "/api/v2/me" + caminho, {
    method: metodo || (corpo ? "POST" : "GET"),
    headers: { Authorization: "Bearer " + process.env.MELHOR_ENVIO_TOKEN, Accept: "application/json", "Content-Type": "application/json", "User-Agent": meAgente() },
    ...corpo ? { body: JSON.stringify(corpo) } : {}
  });
  const t = await r.text();
  let j = {};
  try {
    j = t ? JSON.parse(t) : {};
  } catch (e) {
    j = { message: t.slice(0, 300) };
  }
  if (!r.ok || j && j.error && !Array.isArray(j)) {
    const lst = j && j.errors ? Object.values(j.errors).flat().map(String) : [];
    const msg = (j && (j.message || j.error)) || lst.join(" ") || "HTTP " + r.status;
    throw erro3("Melhor Envio: " + String(msg).slice(0, 300) + (lst.length && j.message ? " (" + lst.join(" ").slice(0, 200) + ")" : ""), r.status === 401 ? 401 : 400);
  }
  return j;
}
var pacoteCfg = (cfg) => {
  const [c, l, a, p] = String(cfg.fretePacote || "18x12x8x0.6").split(/[x;,\s]+/i).map((n) => Number(String(n).replace(",", ".")) || 0);
  return { length: c || 18, width: l || 12, height: a || 8, weight: p || 0.6 };
};
function remetenteCfg(cfg) {
  const r = cfg.freteRemetente || {}, doc = so2(r.documento || r.cnpj || r.cpf), cep = so2(r.cep || cfg.freteCepOrigem);
  const faltam = [["nome", r.nome], ["CNPJ ou CPF", doc.length === 14 || doc.length === 11 ? doc : ""], ["telefone", so2(r.telefone).length >= 10 ? r.telefone : ""], ["endere\xE7o", r.endereco], ["n\xFAmero", r.numero], ["bairro", r.bairro], ["cidade", r.cidade], ["UF", r.uf], ["CEP", cep.length === 8 ? cep : ""]].filter(([, v]) => !String(v || "").trim()).map(([k]) => k);
  if (faltam.length) throw erro3("Complete o remetente do Melhor Envio no CRM (Ajustes → Envio pelo Melhor Envio): falta " + faltam.join(", ") + ".");
  return {
    name: String(r.nome).trim().slice(0, 60),
    phone: so2(r.telefone),
    email: String(r.email || "").trim(),
    ...doc.length === 14 ? { company_document: doc, state_register: String(r.ie || "").trim() } : { document: doc },
    address: String(r.endereco).trim(),
    complement: String(r.complemento || "").trim(),
    number: String(r.numero).trim(),
    district: String(r.bairro).trim(),
    city: String(r.cidade).trim(),
    state_abbr: String(r.uf).trim().toUpperCase().slice(0, 2),
    country_id: "BR",
    postal_code: cep
  };
}
var linkRastreio = (cod) => "https://www.melhorrastreio.com.br/rastreio/" + encodeURIComponent(cod);
function valoresEnvio(v) {
  const pr = v.comercial?.proposta, itens = (pr?.itens || []).filter((i) => ["APARELHO", "ACESSORIO"].includes(i.tipo));
  const produtos = itens.length ? itens.map((i) => ({ name: String(i.nome).slice(0, 60), quantity: 1, unitary_value: r22(i.valor) })) : [{ name: `${v.aparelho?.marca || ""} ${v.aparelho?.modelo || "Celular"}`.trim(), quantity: 1, unitary_value: r22(v.valor || v.comercial?.oferta?.preco || 0) }];
  return { produtos, total: r22(produtos.reduce((s, p) => s + p.unitary_value * p.quantity, 0)) };
}
async function vendaDireta(vendaId) {
  const ref = db.collection("vendas").doc(String(vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== "COMERCIAL") throw erro3("Venda do comercial n\xE3o encontrada", 404);
  if (!v.comercial?.direta) throw erro3("Esta venda \xE9 de loja parceira: o envio e o rastreio ficam com a loja.");
  return { ref, v };
}
async function cotarEnvio(v) {
  const e = (await db.collection("entregas").doc(String(v._id)).get()).data() || {}, cep = so2(v.comercial?.envio?.cep || e.cep || v.cliente?.cep);
  if (cep.length !== 8) throw erro3("A venda est\xE1 sem o CEP do cliente. Transfira para o envio informando o CEP.");
  const cfg = await config(), orig = so2(cfg.freteRemetente?.cep || cfg.freteCepOrigem), { total } = valoresEnvio(v), pac = pacoteCfg(cfg);
  if (orig.length !== 8) throw erro3("Informe o CEP de origem no remetente do Melhor Envio (CRM → Ajustes).");
  const j = await meApi("/shipment/calculate", { from: { postal_code: orig }, to: { postal_code: cep }, package: pac, options: { insurance_value: total, receipt: false, own_hand: false } });
  return (Array.isArray(j) ? j : []).filter((x) => !x.error && (x.custom_price || x.price)).map((x) => ({ servico: x.id, nome: `${x.company?.name || ""} ${x.name || ""}`.trim(), empresa: x.company?.name || "", valor: r22(+x.custom_price || +x.price), prazo: +x.custom_delivery_time || +x.delivery_time || null })).sort((a, b) => a.valor - b.valor);
}
async function avisarEnvio(v, id, txtCliente, txtEquipe) {
  if (txtCliente) await whats(v.remota?.tel || v.cliente?.telefones?.[0], txtCliente, "Comercial NexumCell").catch(() => {
  });
  if (txtEquipe) {
    await notaNaConversa(v, txtEquipe).catch(() => {
    });
    await db.collection("notificacoes").add({ em: Date.now(), para: "DONO", lida: false, lojaId: v.lojaId || "", tipo: "ENVIO_DIRETO", titulo: `Venda direta n\xBA ${v.numero}`, texto: txtEquipe.slice(0, 300), vendaId: id }).catch(() => {
    });
  }
}
// aplica o rastreio do Melhor Envio na venda e avisa o cliente uma vez por etapa
async function aplicarRastreio(id, v, t) {
  const env = v.comercial?.envio || {}, agora = Date.now(), st = String(t.status || "").toLowerCase(), cod = String(t.tracking || "").trim();
  const novo = st === "delivered" ? "ENTREGUE" : st === "posted" ? "POSTADA" : st === "canceled" ? "CANCELADA" : st === "undelivered" ? "NAO_ENTREGUE" : st === "expired" ? "EXPIRADA" : env.status;
  const n = { ...env, status: novo || env.status, situacaoMe: st || env.situacaoMe || "", atualizadoEm: agora, ...cod ? { codigo: cod } : {}, ...t.melhorenvio_tracking ? { codigoMe: String(t.melhorenvio_tracking) } : {}, ...t.posted_at ? { postadoEm: String(t.posted_at) } : {}, ...t.delivered_at ? { entregueEm: String(t.delivered_at) } : {} };
  const extra = {}, primeiro = String(v.clienteNome || "").split(" ")[0];
  let msgCli = "", msgEq = "";
  if (cod && !env.avisoCodigoEm) {
    n.avisoCodigoEm = agora;
    extra.rastreio = { codigo: cod, transportadora: env.transportadora || env.nome || "Melhor Envio", em: agora, por: "Melhor Envio (autom\xE1tico)", link: linkRastreio(cod) };
    msgCli = `*NexumCell \xB7 Seu celular est\xE1 a caminho*

Ol\xE1, ${primeiro}. O seu pedido n\xBA ${v.numero} foi enviado${env.transportadora ? " por " + env.transportadora : ""}.

C\xF3digo de rastreio: *${cod}*
Acompanhe aqui: ${linkRastreio(cod)}

O aparelho vai com o app NexumCell instalado. Ao receber, ligue no Wi-Fi e abra o app NexumCell.`;
    msgEq = `C\xF3digo de rastreio ${cod} da venda n\xBA ${v.numero} enviado ao cliente pelo WhatsApp.`;
  }
  if (novo === "POSTADA" && !env.avisoPostadoEm) {
    n.avisoPostadoEm = agora;
    if (!msgEq) msgEq = `A venda n\xBA ${v.numero} foi postada${cod ? " (rastreio " + cod + ")" : ""}.`;
  }
  if (novo === "ENTREGUE" && !env.avisoEntregueEm) {
    n.avisoEntregueEm = agora;
    extra.etapa = "ENTREGUE";
    msgCli = `*NexumCell \xB7 Pedido entregue*

Ol\xE1, ${primeiro}. A transportadora informou que o seu celular foi entregue. Ligue no Wi-Fi e abra o app NexumCell: as parcelas e o PIX ficam na aba Parcelas. Qualquer d\xFAvida, responda por aqui.`;
    msgEq = `Venda n\xBA ${v.numero}: a transportadora informou a entrega ao cliente.`;
    await db.collection("entregas").doc(id).set({ status: "ENTREGUE", entregueEm: agora, recebidoPor: "Transportadora (Melhor Envio)", atualizadoEm: agora, historico: [...(await db.collection("entregas").doc(id).get()).data()?.historico || [], { em: agora, por: "Melhor Envio", acao: "Entregue pela transportadora", det: cod }] }, { merge: true }).catch(() => {
    });
  }
  if (["CANCELADA", "NAO_ENTREGUE", "EXPIRADA"].includes(novo) && env.status !== novo) msgEq = `Aten\xE7\xE3o: o envio da venda n\xBA ${v.numero} ficou como "${{ CANCELADA: "cancelado", NAO_ENTREGUE: "n\xE3o entregue", EXPIRADA: "etiqueta vencida" }[novo]}" no Melhor Envio. Confira no painel do Melhor Envio.`;
  await db.collection("vendas").doc(id).set({ comercial: { ...v.comercial, ...extra, envio: n } }, { merge: true });
  if (msgCli || msgEq) await avisarEnvio(v, id, msgCli, msgEq);
  if (novo !== env.status) await db.collection("logs").add({ em: agora, acao: "Envio da venda direta: " + (novo || st), alvo: id, detalhe: cod || "", nome: "Melhor Envio", role: "SISTEMA" }).catch(() => {
  });
  return n;
}
async function rastrearVendas(lista) {
  const ids = lista.map((x) => x.v.comercial?.envio?.orderId).filter(Boolean);
  if (!ids.length) return 0;
  const j = await meApi("/shipment/tracking", { orders: ids });
  let n = 0;
  for (const { id, v } of lista) {
    const oid = v.comercial?.envio?.orderId, t = j && j[oid];
    if (t) {
      await aplicarRastreio(id, v, t);
      n++;
    }
  }
  return n;
}
async function comprarEtiqueta(b, q) {
  const { ref, v } = await vendaDireta(b.vendaId);
  v._id = String(b.vendaId);
  const env0 = v.comercial?.envio || {};
  if (["GERADA", "POSTADA", "ENTREGUE"].includes(env0.status)) throw erro3("A etiqueta desta venda j\xE1 foi gerada. Use Imprimir etiqueta.");
  if (v.status !== "ATIVA") throw erro3("A etiqueta s\xF3 sai depois que a trava confirmar no aparelho (venda conclu\xEDda). Termine a instala\xE7\xE3o em Continuar venda.");
  if (precisaEntrada(v)) throw erro3("A entrada ainda n\xE3o foi paga.");
  if (b.confirmar !== true) throw erro3("Confirme a compra da etiqueta.");
  const cfg = await config(), from = remetenteCfg(cfg), e = (await db.collection("entregas").doc(String(b.vendaId)).get()).data() || {}, c = v.cliente || {};
  const cep = so2(env0.cep || e.cep || c.cep), cpf = so2(v.clienteCpf), tel = so2(e.tel || c.telefones?.[0] || v.remota?.tel);
  if (cep.length !== 8 || !String(e.endereco || "").trim() || !String(e.numeroEndereco || "").trim() || !String(e.bairro || "").trim() || !String(e.cidade || "").trim() || !String(e.uf || "").trim()) throw erro3("O endere\xE7o do envio est\xE1 incompleto (CEP, rua, n\xFAmero, bairro, cidade e UF). Refa\xE7a a transfer\xEAncia para o envio com o endere\xE7o completo.");
  if (cpf.length !== 11) throw erro3("A venda est\xE1 sem o CPF do cliente.");
  const servico = Number(b.servico || env0.servico) || 0;
  if (!servico) throw erro3("Escolha o servi\xE7o de frete.");
  const { produtos, total } = valoresEnvio(v), chave = so2(b.nfe || (v.notaFiscal?.status === "autorizado" ? v.notaFiscal.chave : ""));
  if (chave && chave.length !== 44) throw erro3("A chave da nota fiscal precisa ter 44 n\xFAmeros.");
  const opcoes = await cotarEnvio(v), op = opcoes.find((o) => Number(o.servico) === servico);
  if (!op) throw erro3("Este servi\xE7o de frete n\xE3o est\xE1 dispon\xEDvel para o CEP do cliente agora. Cote de novo.");
  if (b.valorVisto == null || b.valorVisto === "") throw erro3("Cote o frete e confirme o valor antes de comprar a etiqueta.");
  if (Math.abs(Number(b.valorVisto) - op.valor) > 0.009) throw erro3(`O frete mudou de ${brl(b.valorVisto)} para ${brl(op.valor)}. Confira e confirme de novo.`, 409);
  const agora = Date.now();
  let env = { ...env0, servico, nome: op.nome, transportadora: op.empresa, valor: op.valor, prazo: op.prazo, cep, ambiente: meSandbox() ? "SANDBOX" : "PRODUCAO", porUid: q.uid, por: q.nome };
  const salvar = async (o) => {
    env = { ...env, ...o, atualizadoEm: Date.now() };
    await ref.set({ comercial: { ...v.comercial, envio: env } }, { merge: true });
  };
  try {
    if (!env.orderId || env.status === "CANCELADA" || env.servicoCarrinho !== servico) {
      if (env.orderId && env.status === "CARRINHO") await meApi("/cart/" + encodeURIComponent(env.orderId), null, "DELETE").catch(() => {
      });
      const it = await meApi("/cart", {
        service: servico,
        from,
        to: { name: String(v.clienteNome || "").slice(0, 60), phone: tel, email: String(c.email || "").trim(), document: cpf, address: String(e.endereco).trim(), complement: String(e.complemento || "").trim(), number: String(e.numeroEndereco).trim(), district: String(e.bairro).trim(), city: String(e.cidade).trim(), state_abbr: String(e.uf).trim().toUpperCase().slice(0, 2), country_id: "BR", postal_code: cep, note: String(e.referencia || "").slice(0, 100) },
        products: produtos,
        volumes: [pacoteCfg(cfg)],
        options: { insurance_value: total, receipt: false, own_hand: false, reverse: false, non_commercial: !chave, ...chave ? { invoice: { key: chave } } : {}, platform: "NexumCell", tags: [{ tag: `Venda ${v.numero}`, url: null }] }
      });
      if (!it?.id) throw erro3("O Melhor Envio n\xE3o devolveu o pedido do carrinho.");
      await salvar({ status: "CARRINHO", orderId: it.id, protocolo: it.protocol || "", servicoCarrinho: servico, valor: r22(+it.price || op.valor), carrinhoEm: agora, erro: "" });
    }
    if (env.status !== "PAGA") {
      await meApi("/shipment/checkout", { orders: [env.orderId] });
      await salvar({ status: "PAGA", pagoEm: Date.now() });
      await db.collection("logs").add({ em: Date.now(), uid: q.uid, nome: q.nome, role: q.role, acao: "Etiqueta do Melhor Envio comprada", alvo: String(b.vendaId), detalhe: `${op.nome} \xB7 ${brl(env.valor)}${meSandbox() ? " \xB7 SANDBOX (teste)" : ""}` }).catch(() => {
      });
    }
    await meApi("/shipment/generate", { orders: [env.orderId] });
    let url = "";
    try {
      url = (await meApi("/shipment/print", { mode: "public", orders: [env.orderId] }))?.url || "";
    } catch (e2) {
      console.warn("melhorenvio print", e2.message);
    }
    await salvar({ status: "GERADA", geradaEm: Date.now(), etiquetaUrl: url });
  } catch (e) {
    await salvar({ erro: String(e.message).slice(0, 300), erroEm: Date.now() }).catch(() => {
    });
    throw e;
  }
  await db.collection("entregas").doc(String(b.vendaId)).set({ status: "SAIU", atualizadoEm: Date.now(), envio: { orderId: env.orderId, servico: env.nome, valor: env.valor }, historico: [...e.historico || [], { em: Date.now(), por: q.nome, acao: "Etiqueta gerada no Melhor Envio", det: `${env.nome} \xB7 ${brl(env.valor)}` }] }, { merge: true }).catch(() => {
  });
  await avisarEnvio(v, String(b.vendaId), "", `Etiqueta do Melhor Envio gerada para a venda n\xBA ${v.numero} (${env.nome}, ${brl(env.valor)}). Imprima, embale e poste. O rastreio vai ao cliente sozinho.`);
  try {
    await rastrearVendas([{ id: String(b.vendaId), v: { ...v, comercial: { ...v.comercial, envio: env } } }]);
  } catch (e) {
  }
  return { ok: true, envio: env, etiquetaUrl: env.etiquetaUrl, sandbox: meSandbox() };
}
async function envioRotina(max = 40) {
  if (!meLigado()) return { envio: "desligado" };
  const r = { rastreados: 0, travaOk: 0 };
  const ativos = (await db.collection("vendas").where("comercial.envio.status", "in", ENV_ST_ATIVOS).get()).docs.slice(0, max).map((d) => ({ id: d.id, v: d.data() }));
  for (let i = 0; i < ativos.length; i += 20) {
    try {
      r.rastreados += await rastrearVendas(ativos.slice(i, i + 20));
    } catch (e) {
      console.warn("melhorenvio rastreio", e.message);
    }
  }
  // trava confirmada na venda direta: avisa a equipe que a etiqueta já pode ser comprada (uma vez)
  for (const d of (await db.collection("vendas").where("comercial.envio.status", "==", "AGUARDANDO_TRAVA").get()).docs) {
    const v = d.data();
    if (v.status !== "ATIVA") continue;
    await d.ref.set({ comercial: { ...v.comercial, envio: { ...v.comercial.envio, status: "PRONTA_ETIQUETA", travaOkEm: Date.now() } } }, { merge: true });
    await avisarEnvio(v, d.id, "", `Trava confirmada na venda direta n\xBA ${v.numero}. J\xE1 d\xE1 para comprar a etiqueta do Melhor Envio no CRM (Vendas comercial → abrir a venda → Envio).`);
    r.travaOk++;
  }
  return r;
}
async function handlerEnvio(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  try {
    const q = await exigirEquipe(req, ["DONO", "COMERCIAL", "SUPORTE", "GERENTE", "VENDEDOR"]), b = req.body || {};
    if (["GERENTE", "VENDEDOR"].includes(q.role)) {
      const lc = await lojaCentral(false);
      if (!lc || q.lojaId !== lc.id) throw erro3("S\xF3 a equipe da loja da venda direta da NexumCell usa o envio pelo Melhor Envio.", 403);
    }
    if (b.acao === "status") {
      const lc = await lojaCentral(false), cfg = await config();
      let faltaRemetente = "";
      try {
        remetenteCfg(cfg);
      } catch (e) {
        faltaRemetente = e.message;
      }
      return res.status(200).json({ ok: true, ligado: meLigado(), sandbox: meSandbox(), loja: lc ? { id: lc.id, nome: lc.nome } : null, faltaRemetente });
    }
    if (b.acao === "saldo") {
      if (!["DONO", "COMERCIAL"].includes(q.role)) throw erro3("sem permiss\xE3o", 403);
      const j = await meApi("/balance");
      return res.status(200).json({ ok: true, saldo: r22(j.balance), reservado: r22(j.reserved), sandbox: meSandbox() });
    }
    if (b.acao === "cotar") {
      const { v } = await vendaDireta(b.vendaId);
      v._id = String(b.vendaId);
      return res.status(200).json({ ok: true, opcoes: await cotarEnvio(v), sandbox: meSandbox() });
    }
    if (b.acao === "etiqueta") return res.status(200).json(await comprarEtiqueta(b, q));
    if (b.acao === "imprimir") {
      const { ref, v } = await vendaDireta(b.vendaId), env = v.comercial?.envio || {};
      if (!env.orderId || !["GERADA", "POSTADA", "ENTREGUE"].includes(env.status)) throw erro3("A etiqueta ainda n\xE3o foi gerada.");
      const url = (await meApi("/shipment/print", { mode: "public", orders: [env.orderId] }))?.url || "";
      if (url) await ref.set({ comercial: { ...v.comercial, envio: { ...env, etiquetaUrl: url } } }, { merge: true });
      return res.status(200).json({ ok: true, url });
    }
    if (b.acao === "rastrear") {
      const { v } = await vendaDireta(b.vendaId);
      if (!v.comercial?.envio?.orderId) throw erro3("A etiqueta ainda n\xE3o foi comprada.");
      await rastrearVendas([{ id: String(b.vendaId), v }]);
      return res.status(200).json({ ok: true, envio: (await db.collection("vendas").doc(String(b.vendaId)).get()).data()?.comercial?.envio || null });
    }
    if (b.acao === "cancelar") {
      if (q.role !== "DONO") throw erro3("S\xF3 o Dono cancela a etiqueta.", 403);
      const { ref, v } = await vendaDireta(b.vendaId), env = v.comercial?.envio || {};
      if (!env.orderId) throw erro3("N\xE3o h\xE1 etiqueta para cancelar.");
      if (["POSTADA", "ENTREGUE"].includes(env.status)) throw erro3("O pacote j\xE1 foi postado: a etiqueta n\xE3o pode mais ser cancelada.");
      if (env.status !== "CARRINHO") await meApi("/shipment/cancel", { order: { id: env.orderId, reason_id: "2", description: String(b.motivo || "Cancelado pela NexumCell").slice(0, 200) } });
      else await meApi("/cart/" + encodeURIComponent(env.orderId), null, "DELETE").catch(() => {
      });
      await ref.set({ comercial: { ...v.comercial, envio: { ...env, status: "CANCELADA", canceladaEm: Date.now(), canceladaPor: q.nome } } }, { merge: true });
      await log("Etiqueta do Melhor Envio cancelada", b.vendaId, String(b.motivo || ""), q);
      return res.status(200).json({ ok: true });
    }
    throw erro3("a\xE7\xE3o desconhecida");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel agora: " + (e.message || e) });
  }
}
// venda direta: a NexumCell (loja central) separa o aparelho, instala a trava pelo fluxo normal (QR/USB) e envia pelo Melhor Envio
async function transferirDireto(b, q, ref, v) {
  const envAtual = v.comercial?.envio || {};
  if (["CARRINHO", "PAGA", "GERADA", "POSTADA", "ENTREGUE"].includes(envAtual.status)) throw erro3("A etiqueta do Melhor Envio desta venda j\xE1 foi comprada: o endere\xE7o n\xE3o pode mais mudar. Se precisar, o Dono cancela a etiqueta antes.");
  if (precisaEntrada(v) && (await asaasLigadoSrv() || v.comercial?.entradaCobranca)) throw erro3(`Envio bloqueado: a entrada de ${brl(v.comercial.proposta.entrada)} ainda n\xE3o foi paga. Ela cai sozinha pelo PIX; se o cliente pagou de outro jeito, o Dono ou o Financeiro registra a entrada recebida.`);
  const e = b.entrega || {}, c = v.cliente || {}, cep = so2(e.cep), uf = String(e.uf || "").trim().toUpperCase().slice(0, 2);
  if (cep.length !== 8) throw erro3("Informe o CEP do cliente (8 n\xFAmeros).");
  const faltam = [["endere\xE7o", e.endereco], ["n\xFAmero", e.numero], ["bairro", e.bairro], ["cidade", e.cidade]].filter(([, x]) => !String(x || "").trim()).map(([k]) => k);
  if (faltam.length) throw erro3("Informe " + faltam.join(", ") + " do envio.");
  if (!/^[A-Z]{2}$/.test(uf)) throw erro3("Informe a UF do envio (ex.: PR).");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.data || "") || e.data < hoje()) throw erro3("Informe a previs\xE3o de postagem (hoje ou depois).");
  const inst = v.comercial.instaladorUid ? { uid: v.comercial.instaladorUid, nome: v.comercial.instaladorNome } : null, agora = Date.now(), pr = v.comercial.proposta || {}, of = v.comercial.oferta;
  const itens = [`${of.marca} ${of.modelo}`.trim(), ...(pr.acessorios || []).map((a) => a.nome)].join(", ");
  const ent = {
    vendaId: String(b.vendaId),
    lojaId: v.lojaId,
    numero: v.numero,
    clienteNome: v.clienteNome,
    tel: (c.telefones || [])[0] || v.remota?.tel || "",
    tipo: "ENVIO",
    direta: true,
    cep,
    endereco: String(e.endereco).trim(),
    numeroEndereco: String(e.numero).trim().slice(0, 20),
    complemento: String(e.complemento || "").trim().slice(0, 60),
    bairro: String(e.bairro).trim(),
    cidade: String(e.cidade).trim(),
    uf,
    referencia: String(e.referencia || "").trim(),
    data: e.data,
    periodo: "Postagem pelo Melhor Envio",
    entregadorUid: inst?.uid || "",
    entregadorNome: inst?.nome || "Equipe NexumCell (envio)",
    taxa: 0,
    formaEntrada: e.formaEntrada || "PIX antes do envio",
    obs: `VENDA DIRETA DA NEXUMCELL (comercial ${q.nome}): 1) separar ${itens}; 2) instalar a trava pelo QR ou pelo computador (USB) em Continuar venda, com o IMEI do aparelho (a venda s\xF3 conclui com a trava confirmada); 3) mandar o contrato para o cliente assinar pelo link; 4) comprar e imprimir a etiqueta do Melhor Envio no CRM (Vendas comercial, abrir a venda, Envio); 5) embalar e postar. O rastreio vai ao cliente sozinho pelo WhatsApp.`,
    status: "AGENDADA",
    historico: [{ em: agora, por: q.nome, acao: "Venda direta transferida para instala\xE7\xE3o e envio", det: `postagem prevista ${fmtD(e.data)}` }],
    criadoEm: agora,
    criadoPor: q.nome,
    atualizadoEm: agora
  };
  await db.collection("entregas").doc(String(b.vendaId)).set(ent, { merge: true });
  const envio = { ...envAtual, status: v.status === "ATIVA" ? "PRONTA_ETIQUETA" : "AGUARDANDO_TRAVA", cep, servico: Number(pr.frete?.servico) || envAtual.servico || null, nome: pr.frete?.nome || envAtual.nome || "", criadoEm: envAtual.criadoEm || agora, atualizadoEm: agora };
  await ref.set({ comercial: { ...v.comercial, etapa: "INSTALACAO", modalidade: "ENVIO", transferidoEm: agora, transferidoPor: q.nome, entrega: { ...e, cep, uf }, envio } }, { merge: true });
  await whats((c.telefones || [])[0] || v.remota?.tel, `*NexumCell \xB7 Pedido confirmado*

Ol\xE1, ${String(v.clienteNome || "").split(" ")[0]}. O seu pedido foi confirmado.

A nossa equipe vai separar o aparelho, instalar o aplicativo de gest\xE3o e mandar o contrato para voc\xEA assinar por um link aqui no WhatsApp. Depois disso o celular segue pela transportadora para:
${ent.endereco}, ${ent.numeroEndereco}${ent.complemento ? " - " + ent.complemento : ""}, ${ent.bairro}, ${ent.cidade}/${uf}, CEP ${cep.replace(/(\d{5})(\d{3})/, "$1-$2")}

Quando for postado, mandamos o c\xF3digo de rastreio por aqui.

Protocolo da venda: n\xBA ${v.numero}.`, q.nome);
  await db.collection("notificacoes").add({ em: agora, para: inst?.uid || "", lojaId: v.lojaId, tipo: "ENTREGA_COMERCIAL", lida: false, titulo: "Nova venda direta: instalar a trava e enviar", texto: `Venda n\xBA ${v.numero} \xB7 ${v.clienteNome} \xB7 postagem ${fmtD(e.data)} \xB7 ${ent.cidade}/${uf}` }).catch(() => {
  });
  await log("Venda direta: transferida para instala\xE7\xE3o e envio", b.vendaId, `postagem ${fmtD(e.data)} \xB7 ${ent.cidade}/${uf} \xB7 ${inst?.nome || "equipe NexumCell"}`, q);
  return { ok: true, direta: true };
}

// api/loja.js
init_base();
async function pedirNegativacao(v2, p, por) {
  const c = v2.cliente || {}, num = (String(c.endereco || "").match(/,\s*(\d+)/) || [])[1] || "S/N";
  const r = await asaas("/paymentDunnings", { method: "POST", body: JSON.stringify({
    payment: p.asaasId,
    type: "CREDIT_BUREAU",
    description: `Compra a prazo de aparelho celular \u2014 contrato ${v2.numero}`,
    customerName: v2.clienteNome,
    customerCpfCnpj: String(v2.clienteCpf).replace(/\D/g, ""),
    customerPrimaryPhone: String((c.telefones || [])[0] || "").replace(/\D/g, ""),
    customerSecondaryPhone: String((c.telefones || [])[1] || "").replace(/\D/g, ""),
    customerPostalCode: String(c.cep || "").replace(/\D/g, ""),
    customerAddress: c.endereco || "",
    customerAddressNumber: num,
    customerProvince: c.bairro || ""
  }) });
  await db.collection("vendas").doc(v2.id).set({ negativacao: { id: r.id, status: r.status || "PENDING", parcela: p.n, em: Date.now(), por } }, { merge: true });
  return r;
}
async function handler5(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {};
    if (b.acao === "cobrancas") {
      await exigirEquipe(req);
      return res.status(200).json(await gerarCobrancas(String(b.vendaId)));
    }
    if (b.acao === "serasa") {
      const quemS = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const r = await asaas("/creditBureauReport", { method: "POST", body: JSON.stringify({ cpfCnpj: String(b.cpf || "").replace(/\D/g, ""), state: b.uf || "PR" }) });
      await registrarConsulta({ cpf: b.cpf, vendaId: String(b.vendaId || ""), tipo: "serasa-asaas", fonte: "Serasa (pelo Asaas)", resultado: "relat\xF3rio gerado", por: quemS.uid, porNome: quemS.nome, papel: quemS.role });
      return res.status(200).json({ id: r.id, link: r.downloadUrl || r.reportFile || null, criadoEm: r.dateCreated || null, bruto: r });
    }
    if (b.acao === "negativar") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const v = (await db.collection("vendas").doc(String(b.vendaId)).get()).data();
      if (!v) throw new Error("venda n\xE3o encontrada");
      if ((v.parcelas || []).every((p2) => !p2.asaasId)) await gerarCobrancas(String(b.vendaId));
      const v2 = { id: String(b.vendaId), ...(await db.collection("vendas").doc(String(b.vendaId)).get()).data() };
      const p = (v2.parcelas || []).find((x) => x.n === +b.n) || (v2.parcelas || []).find((x) => !x.pago && x.venc < hoje());
      if (!p?.asaasId) throw new Error("parcela sem cobran\xE7a no Asaas");
      const r = await pedirNegativacao(v2, p, quem.nome);
      return res.status(200).json({ id: r.id, status: r.status });
    }
    if (b.acao === "cartao") {
      const quem = await exigirEquipe(req);
      const cli = await clienteAsaas({ clienteCpf: b.cpf, clienteNome: b.nome, cliente: { telefones: [b.telefone] } });
      const ref = db.collection("linksCartao").doc();
      const n = Math.max(1, Math.min(21, +b.parcelas || 1)), valor = r2(+b.valor);
      const cob = await asaas("/payments", { method: "POST", body: JSON.stringify({
        customer: cli.id,
        billingType: "CREDIT_CARD",
        dueDate: hoje(),
        externalReference: "cartao:" + ref.id,
        description: String(b.descricao || "Compra NexumCell").slice(0, 500),
        ...n > 1 ? { installmentCount: n, totalValue: valor } : { value: valor }
      }) });
      await ref.set({ status: "AGUARDANDO", valor, parcelas: n, descricao: b.descricao || "", cliente: b.nome, cpf: String(b.cpf || "").replace(/\D/g, ""), link: cob.invoiceUrl, asaasId: cob.id, lojaId: b.lojaId || "", por: quem.nome, criadoEm: Date.now() });
      return res.status(200).json({ id: ref.id, link: cob.invoiceUrl });
    }
    if (b.acao === "antecipar") {
      await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      let bruto = 0, liquido = 0, qtd = 0, erros = 0;
      for (const id of (b.vendaIds || []).slice(0, 30)) {
        const v = (await db.collection("vendas").doc(String(id)).get()).data();
        for (const p of (v?.parcelas || []).filter((x) => !x.pago && x.asaasId && x.venc > hoje()).slice(0, 3)) {
          try {
            const s = await asaas("/anticipations/simulate", { method: "POST", body: JSON.stringify({ payment: p.asaasId }) });
            bruto += +s.value || p.valor;
            liquido += +s.netValue || 0;
            qtd++;
          } catch (e) {
            erros++;
          }
        }
      }
      return res.status(200).json({ qtd, bruto: r2(bruto), liquido: r2(liquido), custo: r2(bruto - liquido), erros });
    }
    if (b.acao === "cancelarBoleto" || b.acao === "reativarBoleto") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
      if (!v) throw new Error("venda n\xE3o encontrada");
      const parcelas = (v.parcelas || []).map((p2) => ({ ...p2 })), p = parcelas.find((x) => x.n === +b.n);
      if (!p) throw new Error("parcela n\xE3o encontrada");
      if (p.pago) throw new Error("parcela j\xE1 paga: use Estornar");
      if (b.acao === "cancelarBoleto") {
        const id = p.asaasId;
        if (id) {
          try {
            await asaas("/payments/" + id, { method: "DELETE" });
          } catch (e) {
            if (!/404|not.?found|removed|deleted/i.test(e.message)) throw e;
          }
        }
        delete p.asaasId;
        delete p.asaasLink;
        delete p.boletoLinha; delete p.boletoBarras; delete p.boletoNosso; delete p.pixCopia; delete p.boletoEm;
        delete p.asaasValor;
        delete p.asaasVenc;
        p.semCobranca = true;
        p.boletoCancelado = { em: Date.now(), por: quem.nome, motivo: String(b.motivo || "").slice(0, 200), asaasId: id || "" };
        await ref.update({ parcelas, asaas: { ...v.asaas || {}, ids: (v.asaas?.ids || []).filter((x) => x !== id) } });
        if (v.aparelhoToken) await db.collection("aparelhos").doc(v.aparelhoToken).set({ parcelas: parcelas.map(paraAparelho) }, { merge: true });
        await db.collection("logs").add({ em: Date.now(), acao: "Boleto cancelado no Asaas", alvo: b.vendaId, det: `parcela ${p.n} \xB7 ${b.motivo || ""}`.slice(0, 200), por: quem.nome });
        return res.status(200).json({ ok: true, cancelado: id || null });
      }
      delete p.semCobranca;
      delete p.boletoCancelado;
      await ref.update({ parcelas });
      const r = await gerarCobrancas(String(b.vendaId));
      await db.collection("logs").add({ em: Date.now(), acao: "Boleto gerado de novo no Asaas", alvo: b.vendaId, det: `parcela ${p.n}`, por: quem.nome });
      return res.status(200).json(r);
    }
    if (b.acao === "cancelarCobrancas") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
      if (!v) throw new Error("venda n\xE3o encontrada");
      if (!["CANCELADA", "RETOMADA"].includes(v.status)) throw new Error("s\xF3 para venda cancelada ou retomada");
      let apagadas = 0;
      const parcelas = (v.parcelas || []).map((p) => ({ ...p }));
      for (const p of parcelas) if (!p.pago && p.asaasId) {
        try {
          await asaas("/payments/" + p.asaasId, { method: "DELETE" });
          apagadas++;
        } catch (e) {
        }
        delete p.asaasId;
        delete p.asaasLink;
        delete p.boletoLinha; delete p.boletoBarras; delete p.boletoNosso; delete p.pixCopia; delete p.boletoEm;
      }
      await ref.update({ parcelas, asaas: { ...v.asaas || {}, ids: [], canceladoEm: Date.now() } });
      await db.collection("logs").add({ em: Date.now(), acao: "Cobran\xE7as apagadas no Asaas", alvo: b.vendaId, det: `${apagadas} cobran\xE7a(s)`, por: quem.nome });
      return res.status(200).json({ apagadas });
    }
    return res.status(400).json({ erro: "a\xE7\xE3o desconhecida" });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/pix-automatico.js
init_base();
async function handler6(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const { token } = req.body || {};
    const as = await db.collection("aparelhos").doc(String(token)).get();
    if (!as.exists) return res.status(404).json({ erro: "contrato n\xE3o encontrado" });
    const ap = as.data(), vref = db.collection("vendas").doc(ap.vendaId), v = (await vref.get()).data();
    if (v.pixAutomatico?.status === "ATIVO") return res.status(200).json({ jaAtivo: true });
    const abertas = (v.parcelas || []).filter((p) => !p.pago);
    if (abertas.length < 2) return res.status(400).json({ erro: "poucas parcelas em aberto" });
    const [prox, ...resto] = abertas, cli = await clienteAsaas(v);
    const valorAgora = encargos(prox, ap), valorMensal = r2(resto[0].valor);
    const aut = await asaas("/pix/automatic/authorizations", { method: "POST", body: JSON.stringify({
      customerId: cli.id,
      frequency: "MONTHLY",
      contractId: ap.vendaId.slice(0, 35),
      description: `Contrato ${v.numero}`.slice(0, 35),
      startDate: resto[0].venc,
      finishDate: resto[resto.length - 1].venc,
      value: valorMensal,
      paymentCreationMode: "SUBSCRIPTION",
      retryPolicy: "ALLOW_THREE_IN_SEVEN_DAYS",
      immediateQrCode: { originalValue: valorAgora, expirationSeconds: 86400, description: `Parcela ${prox.n} \u2014 contrato ${v.numero}`.slice(0, 35) }
    }) });
    await vref.set({ pixAutomatico: { id: aut.id, status: "AGUARDANDO", parcelaInicial: prox.n, valorMensal, em: Date.now() } }, { merge: true });
    const qr = aut.immediateQrCode || aut.qrCode || {};
    return res.status(200).json({ valor: valorAgora, valorMensal, copiaECola: qr.payload || qr.copyPaste || "", qrBase64: qr.encodedImage || "", autorizacao: aut.id });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ erro: e.message });
  }
}

// api/emprestimo.js
init_base();

// api/ia-autonoma.js
init_base();

// api/preanalise.js
init_base();
var dig = (s) => String(s || "").replace(/\D/g, "");
function cpfOk(c) {
  c = dig(c);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i);
    if (s * 10 % 11 % 10 !== +c[t]) return false;
  }
  return true;
}
var txt = (s, n) => String(s ?? "").replace(/[<>]/g, "").trim().slice(0, n);
var brl2 = (n) => "R$ " + Number(n || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
var diasAtraso = (venc) => Math.floor((new Date(hoje()) - new Date(venc)) / 864e5);
async function decidir(p, vit, cfg) {
  const pct2 = Number(cfg.preRendaPct) || 30, minLim = Number(cfg.preLimiteMin) || 300, maxLim = Number(cfg.preLimiteMax) || 0;
  const entPct = Number(vit.entradaPct ?? cfg.entradaPct) || 30;
  const n = Math.max(...String(vit.parcelasOpcoes || cfg.parcelasOpcoes || "12").split(",").map(Number).filter((x) => x > 0), 1);
  const ln = await Promise.all([db.collection("listanegra").doc("cpf_" + p.cpf).get(), db.collection("listanegra").doc("tel_" + p.telefone).get()]);
  if (ln.some((d) => d.exists && d.data()?.ativo !== false)) return { status: "CONTATADO", resposta: "Recebemos seus dados. A loja vai analisar e falar com voc\xEA pelo WhatsApp.", auto: { motivo: "lista negra" } };
  const hist = (await db.collection("vendas").where("clienteCpf", "==", p.cpf).get()).docs.map((d) => d.data());
  const atrasoAberto = Math.max(0, ...hist.filter((v) => v.status === "ATIVA").flatMap((v) => (v.parcelas || []).filter((x) => !x.pago).map((x) => diasAtraso(x.venc))));
  if (hist.some((v) => v.status === "RETOMADA") || atrasoAberto > 30) return { status: "RECUSADA", resposta: "No momento n\xE3o conseguimos aprovar uma nova compra. Regularize o contrato em aberto e tente de novo.", auto: { motivo: "hist\xF3rico" } };
  if (hist.some((v) => v.status === "ATIVA")) return { status: "CONTATADO", resposta: "Voc\xEA j\xE1 tem um contrato com a gente. A loja vai falar com voc\xEA pelo WhatsApp sobre a nova compra.", auto: { motivo: "contrato ativo" } };
  if (!(p.renda > 0)) return { status: "CONTATADO", resposta: "Recebemos seus dados. A loja vai falar com voc\xEA pelo WhatsApp.", auto: { motivo: "sem renda" } };
  const parcelaMax = r2(p.renda * pct2 / 100);
  const ap = (vit.aparelhos || []).find((a) => `${a.marca} ${a.modelo} ${a.capacidade}` === p.aparelho);
  const juros = Number(ap?.juros ?? vit.jurosPadrao ?? cfg.jurosFinanciamentoPct ?? 25);
  let limite2 = r2(parcelaMax * n / (1 + juros / 100 - entPct / 100));
  if (maxLim > 0) limite2 = Math.min(limite2, maxLim);
  const quitou = hist.some((v) => v.status === "QUITADA");
  if (ap) {
    const entMin = r2(ap.preco * entPct / 100), ent = Math.max(p.entrada || 0, entMin);
    const parcela = r2((ap.preco * (1 + juros / 100) - ent) / n);
    if (parcela <= parcelaMax && (!maxLim || ap.preco <= maxLim))
      return { status: "PRE_APROVADO", resposta: `Pr\xE9-aprovado! ${p.aparelho}: entrada de ${brl2(ent)} + ${n}x de ${brl2(parcela)}.${(p.entrada || 0) < entMin ? ` (A entrada m\xEDnima \xE9 ${brl2(entMin)}.)` : ""}${quitou ? " Obrigado por voltar!" : ""} Escolha abaixo: retirar na loja (traga RG ou CNH) ou comprar sem ir \xE0 loja.`, auto: { parcela, entrada: ent, n, limite: limite2, parcelaMax } };
  }
  const maisBarato = Math.min(...(vit.aparelhos || []).map((a) => +a.preco).filter((x) => x > 0), Infinity);
  if (limite2 >= minLim && limite2 >= (isFinite(maisBarato) ? maisBarato : 0)) limite2 = Math.round(Math.min(Number(cfg.limiteAprovMax) || 4e3, Math.max(Number(cfg.limiteAprovMin) || 1700, limite2)) / 50) * 50;
  if (limite2 >= minLim && limite2 >= (isFinite(maisBarato) ? maisBarato : 0)) return { status: "PRE_APROVADO", resposta: `Pr\xE9-aprovado para celulares de at\xE9 ${brl2(limite2)}${ap ? ` (o ${p.aparelho} passou do seu limite)` : ""}, com entrada a partir de ${entPct}% e parcelas de at\xE9 ${brl2(parcelaMax)}. Escolha abaixo: retirar na loja e escolher o aparelho l\xE1, ou comprar sem ir \xE0 loja.`, auto: { limite: limite2, parcelaMax, n } };
  return { status: "RECUSADA", resposta: "Com a renda informada n\xE3o conseguimos aprovar online agora. Se tiver uma entrada maior, passe na loja para conversar.", auto: { limite: limite2, parcelaMax } };
}
var erro4 = (msg, status = 400) => Object.assign(new Error(msg), { status });
var DIAS_NOVA = 30;
var dataBR = (ms) => new Date(ms - 3 * 36e5).toISOString().slice(0, 10).split("-").reverse().join("/");
var resultadoDe = (st) => st === "PRE_APROVADO" ? "APROVADO" : st === "RECUSADA" ? "RECUSADO" : "EM_ANALISE";
function avisoRecusa(criadoEm) {
  const em = (criadoEm || Date.now()) + DIAS_NOVA * 864e5;
  return { novaTentativaEm: em, texto: ` Voc\xEA pode tentar novamente em at\xE9 ${DIAS_NOVA} dias, a partir de ${dataBR(em)}.` };
}
var saida = (x) => ({ resultado: resultadoDe(x.status), titulo: x.status === "PRE_APROVADO" ? "Aprovado para compra" : x.status === "RECUSADA" ? "Recusado para compra" : "Em an\xE1lise", ...x.status === "RECUSADA" ? { novaTentativaEm: x.novaTentativaEm || avisoRecusa(x.criadoEm).novaTentativaEm, diasNovaTentativa: DIAS_NOVA } : {} });
async function handler7(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {};
    if (b.acao === "enviar") {
      const cpf = dig(b.cpf), tel = dig(b.telefone), nasc = String(b.nasc || "");
      if (!cpfOk(cpf)) throw erro4("CPF inv\xE1lido.");
      if (tel.length < 10 || tel.length > 13) throw erro4("WhatsApp com DDD.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nasc)) throw erro4("Data de nascimento inv\xE1lida.");
      const idade = Math.floor((Date.now() - new Date(nasc)) / 315576e5);
      if (idade < 18 || idade > 110) throw erro4("\xC9 preciso ter 18 anos ou mais.");
      if (b.aceiteLgpd !== true) throw erro4("Marque a autoriza\xE7\xE3o para continuar.");
      const nome = txt(b.nome, 120);
      if (nome.length < 3) throw erro4("Nome completo.");
      const ini = (/* @__PURE__ */ new Date(hoje() + "T00:00:00-03:00")).getTime();
      const doDia = (await db.collection("preanalises").where("cpf", "==", cpf).get()).docs.filter((d) => (d.data().criadoEm || 0) >= ini).length;
      if (doDia >= 3) throw erro4("Voc\xEA j\xE1 enviou pr\xE9-an\xE1lises hoje. Aguarde o contato da loja.", 429);
      const recusa = (await db.collection("preanalises").where("cpf", "==", cpf).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.status === "RECUSADA" && (x.criadoEm || 0) > Date.now() - DIAS_NOVA * 864e5).sort((a, b2) => b2.criadoEm - a.criadoEm)[0];
      if (recusa) {
        const av = avisoRecusa(recusa.criadoEm);
        return res.status(200).json({ id: recusa.id, status: "RECUSADA", ...saida(recusa), resposta: `Recusado para compra. Sua an\xE1lise de ${dataBR(recusa.criadoEm)} n\xE3o foi aprovada.${av.texto}`, lojaNome: recusa.lojaNome || "", lojaTelefone: "" });
      }
      const vit = (await db.collection("publico").doc("vitrine").get()).data() || {};
      const loja = (vit.lojas || []).find((l) => l.id === b.lojaId) || {};
      const dados = {
        nome,
        cpf,
        nasc,
        telefone: tel,
        cidade: txt(b.cidade, 60),
        renda: Math.max(0, Number(b.renda) || 0),
        profissao: txt(b.profissao, 60),
        aparelho: txt(b.aparelho, 120),
        entrada: Math.max(0, Number(b.entrada) || 0),
        lojaId: loja.id || "",
        lojaNome: loja.nome || "",
        aceiteLgpd: true,
        status: "NOVA",
        criadoEm: Date.now(),
        via: b.vendedorUid ? "link do vendedor" : "servidor",
        ...b.vendedorUid ? { vendedorUid: txt(b.vendedorUid, 64), vendedorNome: txt(b.vendedorNome, 80) } : {},
        .../^N[A-Z]{7}$/.test(String(b.indicadoPor || "")) ? { indicadoPor: b.indicadoPor } : {},
        // venda pelo comercial (link do comercial) ou tráfego pago (UTM): vai para a fila do Comercial no CRM
        ...b.comercialUid ? { comercialUid: txt(b.comercialUid, 64), canal: "COMERCIAL" } : {},
        ...b.utm && (b.utm.source || b.utm.campaign) ? { utm: { source: txt(b.utm.source, 60), medium: txt(b.utm.medium, 60), campaign: txt(b.utm.campaign, 80), pagina: txt(b.utm.pagina, 120) }, origemVenda: /cpc|paid|ads|pago/i.test(String(b.utm.medium || "")) || /google|facebook|instagram|meta/i.test(String(b.utm.source || "")) ? "TRAFEGO_PAGO" : "SITE" } : {}
      };
      const cfg = await config();
      if (cfg.preAutomatica !== "nao") {
        try {
          const d = await decidir(dados, vit, cfg);
          let resposta = d.resposta;
          if (d.status === "RECUSADA") {
            const av = avisoRecusa(dados.criadoEm);
            resposta = "Recusado para compra. " + resposta + av.texto;
            dados.novaTentativaEm = av.novaTentativaEm;
          }
          if (d.status === "PRE_APROVADO") resposta = "Aprovado para compra. " + resposta;
          Object.assign(dados, { status: d.status, resposta, respondidoEm: Date.now(), respondidoPor: "An\xE1lise autom\xE1tica", auto: d.auto, limite: d.status === "PRE_APROVADO" ? d.auto?.limite || 0 : 0 });
        } catch (e) {
          console.error("decidir", e);
        }
      }
      const ref = await db.collection("preanalises").add(dados);
      return res.status(200).json({ id: ref.id, status: dados.status, ...saida(dados), resposta: dados.resposta || "", lojaNome: loja.nome || "", lojaTelefone: loja.telefone || "" });
    }
    if (b.acao === "ver" || b.acao === "agendar" || b.acao === "comprarOnline") {
      const id = String(b.id || "");
      if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) throw erro4("Pr\xE9-an\xE1lise n\xE3o encontrada.", 404);
      const ref = db.collection("preanalises").doc(id), s = await ref.get();
      if (!s.exists) throw erro4("Pr\xE9-an\xE1lise n\xE3o encontrada.", 404);
      const x = s.data();
      if (b.acao === "agendar") {
        if (x.status !== "PRE_APROVADO") throw erro4("S\xF3 d\xE1 para agendar depois da pr\xE9-aprova\xE7\xE3o.");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.data)) || b.data < hoje() || !/^\d{2}:\d{2}$/.test(String(b.hora))) throw erro4("Escolha o dia e o hor\xE1rio.");
        x.agendamento = { data: b.data, hora: b.hora, em: Date.now() };
        await ref.set({ agendamento: x.agendamento }, { merge: true });
      }
      // compra sem ir à loja: o pedido vai para a fila do Comercial no CRM, que inicia a venda direta (link de documento e biometria)
      if (b.acao === "comprarOnline") {
        if (x.status !== "PRE_APROVADO") throw erro4("S\xF3 d\xE1 para comprar sem ir \xE0 loja depois da pr\xE9-aprova\xE7\xE3o.");
        const cep = dig(b.cep);
        if (cep.length !== 8) throw erro4("Informe o CEP com 8 n\xFAmeros.");
        const novo = !x.compraOnline;
        if (novo || (!x.compraOnline.vendaId && x.compraOnline.cep !== cep)) {
          x.compraOnline = { ...x.compraOnline || {}, em: x.compraOnline?.em || Date.now(), cep };
          await ref.set({ compraOnline: x.compraOnline, canal: x.canal || "COMERCIAL" }, { merge: true });
        }
        if (novo) {
          await whats(x.telefone, `*NexumCell \xB7 Compra sem ir \xE0 loja*

Ol\xE1, ${String(x.nome || "").split(" ")[0] || "cliente"}. Recebemos o seu pedido para comprar ${x.aparelho ? "o " + x.aparelho : "o seu celular"} sem ir \xE0 loja.

O Comercial da NexumCell vai falar com voc\xEA por aqui para confirmar o aparelho e a entrada. Depois voc\xEA envia o documento e faz a biometria pelo celular, assina o contrato pelo link e recebe o aparelho no seu endere\xE7o com a prote\xE7\xE3o j\xE1 instalada.`, "Comercial NexumCell").catch(() => false);
          await db.collection("logs").add({ em: Date.now(), acao: "Pr\xE9-an\xE1lise: cliente pediu para comprar sem ir \xE0 loja", alvo: id, detalhe: `CEP ${cep}`, nome: "Cliente", role: "CLIENTE" }).catch(() => {
          });
        }
      }
      return res.status(200).json({ id, nome: String(x.nome || "").split(" ")[0], aparelho: x.aparelho || "", lojaNome: x.lojaNome || "", status: x.status, ...saida(x), resposta: x.resposta || "", criadoEm: x.criadoEm, agendamento: x.agendamento || null, compraOnline: x.compraOnline ? { em: x.compraOnline.em || 0, cep: x.compraOnline.cep || "", vendaNumero: x.compraOnline.vendaNumero || null } : null });
    }
    return res.status(400).json({ erro: "a\xE7\xE3o desconhecida" });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel enviar agora. Tente de novo." });
  }
}

// api/groq-modelos.js
var TEXTO = ["openai/gpt-oss-120b", "qwen/qwen3.6-27b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"];
var VISAO = ["qwen/qwen3.8-27b", "qwen/qwen3.6-27b", "meta-models/muse-spark-open"];
var RX_VISAO = /qwen3\.?[6-9]|muse|vision|-vl|gemma-?[34]|kimi|scout|maverick/i;
var RX_FORA = /guard|whisper|tts|orpheus|compound|safeguard|playai|distil/i;
var cache = null;
async function modelosAtivos(chave, forcar = false) {
  if (!forcar && cache && cache.em > Date.now() - 36e5) return cache.ids;
  try {
    const r = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: "Bearer " + chave } });
    const j = await r.json().catch(() => ({}));
    const ids = (j.data || []).filter((m) => m.active !== false).map((m) => m.id);
    if (ids.length) {
      cache = { em: Date.now(), ids };
      return ids;
    }
  } catch (e) {
  }
  return null;
}
async function escolherModelo(chave, tipo = "texto", preferido = "", evitar = []) {
  const pref = tipo === "visao" ? VISAO : TEXTO, lista4 = [preferido, ...pref].filter((m) => m && !evitar.includes(m));
  const ids = await modelosAtivos(chave, evitar.length > 0);
  if (!ids) return lista4[0] || pref[0];
  return lista4.find((m) => ids.includes(m)) || ids.find((m) => !evitar.includes(m) && !RX_FORA.test(m) && (tipo === "visao" ? RX_VISAO.test(m) : /gpt-oss|qwen|llama|kimi|gemma|mistral/i.test(m))) || lista4[0] || pref[0];
}
var extrasModelo = (m) => /gpt-oss/i.test(m) ? { reasoning_effort: "low" } : /qwen3\.?8/i.test(m) ? { reasoning_effort: "none" } : {};
var iaFolgaTokens = 800;
var tokensModelo = (m, max, folga = iaFolgaTokens) => /gpt-oss|qwen3/i.test(m) ? max + folga : max;
var sumiu = (msg) => /does not exist|decommission|deprecat|not found|no access|not supported|model_not_found/i.test(msg || "");
var limpar = (t) => String(t || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
// 12/12: a IA responde em texto simples (sem ====, asteriscos e cerquilhas); JSON passa sem mexer
function textoLimpoIA(t) {
  const s = String(t || "");
  if (/^\s*(\{|\[|```)/.test(s)) return s;
  return s.replace(/\r/g, "").split("\n").filter((l) => !/^\s*(?:[=\-_*#~]\s*){3,}$/.test(l))
    .map((l) => l.replace(/^\s{0,3}#{1,6}\s+/, "").replace(/^(\s*)[*+]\s+/, "$1- ").replace(/^\s*>\s?/, "")).join("\n")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/__([^_\n]+)__/g, "$1")
    .replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=$|[\s).,;:!?])/gm, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1").replace(/\*\*|={3,}|`{3}/g, "")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
var iaDormir = (ms) => new Promise((r) => setTimeout(r, ms));
var iaLimite = (status, msg) => status === 429 || /rate.?limit|tokens per minute|requests per minute|too many requests/i.test(msg || "");
var iaGrande = (status, msg) => status === 413 || /request too large|reduce your message size|context.?length|too many tokens/i.test(msg || "");
function iaEspera(msg, h) {
  const m = String(msg || "").match(/try again in\s+(?:(\d+)m)?\s*(?:([\d.]+)s)?\s*(?:([\d.]+)ms)?/i);
  if (m && (m[1] || m[2] || m[3])) return (+(m[1] || 0)) * 6e4 + (+(m[2] || 0)) * 1e3 + (+(m[3] || 0));
  const ra = +(h && h.get && h.get("retry-after") || 0);
  return ra > 0 ? ra * 1e3 : 0;
}
var iaLimparDetalhe = (t) => String(t || "").replace(/https?:\/\/\S+/g, "").replace(/org_[A-Za-z0-9]+/g, "org_…").replace(/\s+/g, " ").trim().slice(0, 240);
async function groqChat(chave, mensagens, { temperatura = 0.3, max = 400, json = false, tipo = "texto", preferido = "", folga } = {}) {
  const evitar = [], t0 = Date.now(), MENOR = "openai/gpt-oss-20b";
  let modelo = await escolherModelo(chave, tipo, preferido, evitar), ultimo = "", ultStatus = 0, espera = 0, repetiu = false, trocas = 0;
  for (let t = 0; t < 6; t++) {
    let r, j = {};
    try {
      r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + chave, "Content-Type": "application/json" },
        body: JSON.stringify({ model: modelo, temperature: temperatura, max_tokens: tokensModelo(modelo, max, folga), ...extrasModelo(modelo), ...json ? { response_format: { type: "json_object" } } : {}, messages: mensagens })
      });
      j = await r.json().catch(() => ({}));
    } catch (e) {
      ultimo = e.message || "sem conex\xE3o com a IA";
      ultStatus = 0;
      if (t === 0) { await iaDormir(800); continue; }
      break;
    }
    if (r.ok) return { texto: json ? limpar(j.choices?.[0]?.message?.content) : textoLimpoIA(limpar(j.choices?.[0]?.message?.content)), modelo };
    ultimo = j.error?.message || String(r.status);
    ultStatus = r.status;
    if (sumiu(ultimo)) { evitar.push(modelo); modelo = await escolherModelo(chave, tipo, "", evitar); continue; }
    const limite = iaLimite(r.status, ultimo), grande = iaGrande(r.status, ultimo);
    if (!limite && !grande && r.status < 500) break;
    espera = iaEspera(ultimo, r.headers);
    const diario = /per day|\(TPD\)|\(RPD\)/i.test(ultimo);
    console.log("groqChat", modelo, r.status, ultimo.slice(0, 300));
    // limite por minuto: espera o tempo que a Groq informa (at\xE9 12 s) e tenta o mesmo modelo uma vez
    if (limite && !grande && !diario && !repetiu && espera > 0 && espera <= 12e3 && Date.now() - t0 + espera < 25e3) {
      repetiu = true;
      await iaDormir(espera + 300);
      continue;
    }
    // ainda no limite, pedido grande demais ou erro da Groq: troca para outro modelo (o menor primeiro)
    if (trocas < 2) {
      trocas++;
      evitar.push(modelo);
      const prox = await escolherModelo(chave, tipo, evitar.includes(MENOR) ? "" : MENOR, evitar);
      if (prox && !evitar.includes(prox)) { modelo = prox; continue; }
    }
    break;
  }
  console.log("groqChat falhou", ultStatus, ultimo.slice(0, 300));
  if (iaLimite(ultStatus, ultimo)) throw Object.assign(new Error("A IA est\xE1 com muitos pedidos agora. Espere alguns segundos e tente de novo."), { status: 429, espera: Math.min(60, Math.ceil((espera || 8e3) / 1e3)), detalhe: iaLimparDetalhe(ultimo) });
  throw Object.assign(new Error("A IA n\xE3o respondeu agora. Tente de novo em instantes."), { status: 502, detalhe: iaLimparDetalhe(ultimo) });
}

// api/ia-autonoma.js
init_base();
var MODELO = process.env.GROQ_MODELO_AUTONOMA || "";
var dias = (a, b) => Math.round((/* @__PURE__ */ new Date(String(b).slice(0, 10) + "T12:00:00") - /* @__PURE__ */ new Date(String(a).slice(0, 10) + "T12:00:00")) / 864e5);
var POR = "IA NexumCell";
var _chave = null;
async function chaveIA() {
  if (_chave && _chave.em > Date.now() - 3e5) return _chave.v;
  let v = process.env.GROQ_API_KEY_2 || "";
  if (!v) {
    try {
      v = (await db.collection("segredos").doc("ia").get()).data()?.chave || "";
    } catch (e) {
      v = "";
    }
  }
  if (!v) v = process.env.GROQ_API_KEY || (await config()).iaChave || "";
  _chave = { em: Date.now(), v };
  return v;
}
async function parecerIA(tarefa, dados) {
  const chave = await chaveIA();
  if (!chave) return null;
  try {
    const r = await groqChat(chave, [
      { role: "system", content: 'Voc\xEA \xE9 o analista de risco da NexumCell, financeira de celulares com trava para clientes negativados. Responda SOMENTE em JSON {"parecer":"at\xE9 2 frases em portugu\xEAs do Brasil, objetivas","risco":"baixo|medio|alto"}. Use s\xF3 os dados recebidos; n\xE3o invente.' },
      { role: "user", content: tarefa + "\nDADOS: " + JSON.stringify(dados).slice(0, 6e3) }
    ], { temperatura: 0.1, max: 300, json: true, preferido: MODELO });
    return JSON.parse(r.texto || "{}");
  } catch (e) {
    return null;
  }
}
function historico(v) {
  const ps = v.parcelas || [], pagas = ps.filter((p) => p.pago), h = hoje();
  const emDia = pagas.filter((p) => !p.pagoEm || dias(p.venc, p.pagoEm) <= 3).length;
  const atr = ps.filter((p) => !p.pago && p.venc < h), diasAtr = atr.length ? dias(atr.sort((a, b) => a.venc.localeCompare(b.venc))[0].venc, h) : 0;
  return { total: ps.length, pagas: pagas.length, emDiaPct: pagas.length ? Math.round(emDia / pagas.length * 100) : 0, diasAtraso: diasAtr, parcelasAtraso: atr.length, acordos: (v.acordos || []).length };
}
async function regraAprovacao(x) {
  const d = x.dados || {};
  if (x.tipo === "LIB24H") {
    const ap = (await db.collection("aparelhos").doc(String(x.alvo)).get()).data();
    if (!ap) return ["DUVIDA", "aparelho n\xE3o encontrado"];
    const v = ap.vendaId ? (await db.collection("vendas").doc(ap.vendaId).get()).data() : null;
    if (!v) return ["DUVIDA", "contrato n\xE3o encontrado"];
    const h = historico(v), ult = Number(ap.ultimaLib24h) || 0;
    if (ap.roubo && !ap.roubo.liberadoEm) return ["RECUSADA", "aparelho com roubo/perda comunicado"];
    if (Date.now() - ult < 30 * 864e5) return ["RECUSADA", "j\xE1 teve uma libera\xE7\xE3o de 24 h nos \xFAltimos 30 dias"];
    if (h.diasAtraso > 20) return ["RECUSADA", `atraso de ${h.diasAtraso} dias: acima do limite para liberar`];
    if (h.pagas >= 1 && h.emDiaPct >= 60 && h.diasAtraso <= 10) return ["APROVADA", `bom pagador (${h.emDiaPct}% em dia), atraso de ${h.diasAtraso} dia(s)`, { v, h }];
    return ["DUVIDA", `hist\xF3rico curto ou irregular (${h.pagas} paga(s), ${h.emDiaPct}% em dia)`, { v, h }];
  }
  if (x.tipo === "LIBERAR_APARELHO") {
    const ap = (await db.collection("aparelhos").doc(String(x.alvo)).get()).data();
    if (!ap) return ["DUVIDA", "aparelho n\xE3o encontrado"];
    const v = ap.vendaId ? (await db.collection("vendas").doc(ap.vendaId).get()).data() : null;
    if (v && ["QUITADA", "CANCELADA"].includes(v.status)) return ["APROVADA", `contrato ${v.status === "QUITADA" ? "quitado" : "cancelado"}: pode liberar`];
    if (v && (v.parcelas || []).every((p) => p.pago)) return ["APROVADA", "todas as parcelas pagas"];
    return ["DUVIDA", "libera\xE7\xE3o definitiva com parcelas em aberto: decis\xE3o do dono", { v: v ? { numero: v.numero, status: v.status } : null }];
  }
  if (x.tipo === "DESCONTO_BAIXA") {
    const v = (await db.collection("vendas").doc(String(x.alvo)).get()).data();
    if (!v) return ["DUVIDA", "contrato n\xE3o encontrado"];
    const p = (v.parcelas || [])[Number(d.i)];
    if (!p) return ["DUVIDA", "parcela n\xE3o encontrada"];
    if (p.pago) return ["RECUSADA", "a parcela j\xE1 est\xE1 paga"];
    const desc = p.valor > 0 ? Math.round((1 - Number(d.valor || 0) / p.valor) * 100) : 100, h = historico(v);
    if (desc <= 10 && h.diasAtraso <= 30) return ["APROVADA", `desconto de ${desc}% dentro do limite de 10%`, { desc, h }];
    if (desc > 25) return ["RECUSADA", `desconto de ${desc}% acima do m\xE1ximo de 25%`, { desc, h }];
    return ["DUVIDA", `desconto de ${desc}%: entre 10% e 25%, decis\xE3o do dono`, { desc, h }];
  }
  return ["DUVIDA", "tipo de pedido sem regra autom\xE1tica"];
}
async function executarAprovacao(x) {
  const d = x.dados || {}, quem = `${x.solicitanteNome || ""} (aprovado pela ${POR})`;
  if (x.tipo === "LIBERAR_APARELHO") {
    await db.collection("aparelhos").doc(String(x.alvo)).set({ modo: "LIBERAR", modoPor: quem, modoEm: Date.now(), modoMotivo: d.motivo || "" }, { merge: true });
    await pushAparelho(String(x.alvo)).catch(() => {
    });
    await avisoApp(String(x.alvo), "liberacao", "Aparelho liberado", "A loja liberou o seu aparelho. Ele volta ao normal em instantes.").catch(() => {
    });
  }
  if (x.tipo === "LIB24H") {
    await db.collection("aparelhos").doc(String(x.alvo)).set({ modo: "AUTO", liberadoAte: Date.now() + 864e5, ultimaLib24h: Date.now(), modoPor: quem, modoMotivo: d.motivo || "" }, { merge: true });
    await pushAparelho(String(x.alvo)).catch(() => {
    });
    await avisoApp(String(x.alvo), "liberacao", "Aparelho liberado por 24 horas", "A loja liberou o seu aparelho por 24 horas. Para ele n\xE3o voltar a ser limitado, regularize o pagamento pelo app.").catch(() => {
    });
  }
  if (x.tipo === "DESCONTO_BAIXA") {
    const v = (await db.collection("vendas").doc(String(x.alvo)).get()).data() || {}, p = (v.parcelas || [])[Number(d.i)] || {};
    await baixarParcela(String(x.alvo), p.n ?? Number(d.i) + 1, Number(d.valor), d.forma || "Desconto aprovado", `${d.obs ? d.obs + " \xB7 " : ""}desconto aprovado pela ${POR}`, x.solicitanteNome || POR);
  }
}
async function aprovacoesIA(max = 15) {
  const cfg = await config();
  if (cfg.iaAutonoma === "nao") return { aprovacoes: 0 };
  const pend = (await db.collection("aprovacoes").where("status", "==", "PENDENTE").get()).docs.filter((s) => !s.data().iaAnalisadaEm).slice(0, max);
  let n = 0;
  for (const s of pend) {
    const x = { id: s.id, ...s.data() };
    try {
      const [dec, motivo, extra] = await regraAprovacao(x);
      const ia2 = await parecerIA(`Pedido "${x.tipo}" feito por ${x.solicitanteNome}: ${x.resumo}. Regra aplicada: ${dec} \u2014 ${motivo}. Explique a decis\xE3o e o risco.`, { pedido: x.dados, extra });
      const base2 = { iaAnalisadaEm: Date.now(), iaDecisao: dec, iaMotivo: motivo, iaParecer: ia2?.parecer || motivo, iaRisco: ia2?.risco || "" };
      if (dec === "DUVIDA") {
        await s.ref.set({ ...base2, aguardandoDono: true }, { merge: true });
        continue;
      }
      if (dec === "APROVADA") await executarAprovacao(x);
      await s.ref.set({ ...base2, status: dec, decididoPor: POR, decididoEm: Date.now() }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: dec === "APROVADA" ? "Aprova\xE7\xE3o concedida pela IA" : "Aprova\xE7\xE3o recusada pela IA", alvo: x.alvo || "", detalhe: `${x.resumo} \xB7 ${motivo}`, nome: POR });
      n++;
    } catch (e) {
      await s.ref.set({ iaAnalisadaEm: Date.now(), iaDecisao: "DUVIDA", iaMotivo: "erro: " + e.message, aguardandoDono: true }, { merge: true });
    }
  }
  return { aprovacoes: n };
}
async function preanalisesIA(max = 20) {
  const cfg = await config();
  if (cfg.iaAutonoma === "nao") return { preanalises: 0 };
  const vit = (await db.collection("publico").doc("vitrine").get()).data() || {};
  const l = (await db.collection("preanalises").where("status", "in", ["NOVA", "CONTATADO"]).get()).docs.filter((s) => {
    const p = s.data();
    return !p.iaAnalisadaEm && !p.respondidoPorHumano && (p.status === "NOVA" || p.respondidoPor === "An\xE1lise autom\xE1tica");
  }).slice(0, max);
  let n = 0;
  for (const s of l) {
    const p = s.data();
    try {
      const d = await decidir(p, vit, cfg);
      const ia2 = await parecerIA(`Pr\xE9-an\xE1lise online de ${p.nome} (${p.cidade || ""}), renda ${p.renda}, profiss\xE3o ${p.profissao || "\u2014"}, quer ${p.aparelho || "\u2014"} com entrada ${p.entrada || 0}. Resultado das regras: ${d.status}. D\xEA o parecer.`, { regras: d.auto, status: d.status });
      if (d.status === "CONTATADO") {
        await s.ref.set({ status: "CONTATADO", resposta: d.resposta, respondidoEm: Date.now(), respondidoPor: POR, auto: d.auto || null, iaAnalisadaEm: Date.now(), aguardandoDono: true, iaParecer: ia2?.parecer || `Ficou para o dono: ${d.auto?.motivo || "caso fora das regras"}.`, iaRisco: ia2?.risco || "" }, { merge: true });
      } else {
        await s.ref.set({ status: d.status, resposta: d.resposta, respondidoEm: Date.now(), respondidoPor: POR, auto: d.auto || null, iaAnalisadaEm: Date.now(), aguardandoDono: false, iaParecer: ia2?.parecer || "", iaRisco: ia2?.risco || "" }, { merge: true });
        n++;
      }
    } catch (e) {
      console.warn("preanalise IA", s.id, e.message);
    }
  }
  return { preanalises: n };
}
async function incluirLN(v, motivo, tipoOrigem) {
  const cpf = String(v.clienteCpf || "").replace(/\D/g, "");
  if (!cpf) return false;
  const ref = db.collection("listanegra").doc("cpf_" + cpf);
  if ((await ref.get()).exists) return false;
  const base2 = { nome: v.clienteNome || "", cpf, motivo, vendaId: v.id, vendaNumero: v.numero || 0, em: Date.now(), por: POR, ativo: true, origem: "IA", regra: tipoOrigem };
  await ref.set({ ...base2, tipo: "CPF", valor: cpf });
  for (const t of (v.cliente?.telefones || []).filter(Boolean)) await db.collection("listanegra").doc("tel_" + String(t).replace(/\D/g, "")).set({ ...base2, tipo: "TELEFONE", valor: String(t).replace(/\D/g, "") }, { merge: true });
  await db.collection("logs").add({ em: Date.now(), acao: "Lista negra: inclu\xEDdo pela IA", alvo: v.id, detalhe: `${v.clienteNome} \xB7 ${motivo}`, nome: POR });
  return true;
}
async function listaNegraIA() {
  const cfg = await config();
  if (cfg.iaAutonoma === "nao" || cfg.listaNegraAuto === "nao") return { listaNegra: 0 };
  const vs = (await db.collection("vendas").where("status", "in", ["ATIVA", "RETOMADA"]).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  let n = 0;
  const h = hoje();
  for (const v of vs) {
    const hi = historico(v);
    if (v.status === "RETOMADA" && (v.parcelas || []).some((p) => !p.pago)) {
      if (await incluirLN(v, "Aparelho retomado com parcelas em aberto", "retomada")) n++;
      continue;
    }
    if (v.status === "ATIVA" && hi.diasAtraso >= 90 && v.aparelhoToken) {
      const ap = (await db.collection("aparelhos").doc(v.aparelhoToken).get()).data() || {};
      const sinal2 = Number(ap.checkin?.em) || 0;
      if (!sinal2 || Date.now() - sinal2 > 30 * 864e5) {
        if (await incluirLN(v, `${hi.diasAtraso} dias de atraso e o aparelho sem sinal h\xE1 mais de 30 dias`, "sumiu")) n++;
        continue;
      }
    }
    if (v.status === "ATIVA" && hi.pagas === 0 && hi.diasAtraso >= 60) {
      if (await incluirLN(v, "N\xE3o pagou nenhuma parcela (60+ dias de atraso)", "nunca pagou")) n++;
      continue;
    }
    if ((v.alertasFraude || []).some((a) => /outro CPF/.test(a.motivo || "")) && hi.diasAtraso >= 15) {
      if (await incluirLN(v, "Telefone usado por outro CPF e parcela em atraso", "fraude")) n++;
    }
  }
  return { listaNegra: n, h };
}
var MSG_ACK = (nome, prot) => `Ol\xE1${nome ? ", " + String(nome).split(" ")[0] : ""}! Recebemos o seu atendimento${prot ? " (protocolo " + prot + ")" : ""}. Um especialista da NexumCell j\xE1 foi avisado e responde por aqui em instantes. Enquanto isso, se puder, descreva com detalhes o que aconteceu.`;
async function atendimentoIA() {
  let n = 0;
  const ats = (await db.collection("atendimentos").where("status", "==", "HUMANO").get()).docs.filter((s) => !s.data().autoAckEm);
  for (const s of ats) {
    const a = s.data(), msgs = [...a.msgs || []];
    if (msgs.some((m) => m.de === "atendente")) {
      await s.ref.set({ autoAckEm: Date.now() }, { merge: true });
      continue;
    }
    msgs.push({ de: "atendente", t: MSG_ACK(a.nome || a.abertoPorNome, a.protocolo), em: Date.now(), por: "Suporte NexumCell", auto: true });
    await s.ref.set({ msgs, autoAckEm: Date.now(), naoLidoUser: true, atualizadoEm: Date.now() }, { merge: true });
    n++;
  }
  const sa = (await db.collection("suporteApp").where("naoLidoSuporte", "==", true).get()).docs.filter((s) => !s.data().autoAckEm);
  for (const s of sa) {
    const c = s.data();
    await s.ref.collection("msgs").add({ de: "suporte", texto: MSG_ACK(c.clienteNome, ""), em: Date.now(), porNome: "Suporte", auto: true });
    await s.ref.set({ autoAckEm: Date.now(), naoLidoCliente: true, atualizadoEm: Date.now() }, { merge: true });
    n++;
  }
  return { atendimento: n };
}
async function iaAutonomaRotina() {
  const r = {};
  for (const [k, f] of [["aprovacoes", aprovacoesIA], ["preanalises", preanalisesIA], ["listaNegra", listaNegraIA], ["atendimento", atendimentoIA]]) {
    try {
      Object.assign(r, await f());
    } catch (e) {
      console.error("ia", k, e.message);
      r[k + "Erro"] = e.message;
    }
  }
  return r;
}
async function handler8(req, res) {
  if (cors(req, res)) return;
  try {
    await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE"]);
    res.json({ ok: true, ...await iaAutonomaRotina() });
  } catch (e) {
    res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/score.js
function scoreDe(vendas, h = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)) {
  const vs = (vendas || []).filter((v) => !["REPROVADA", "CANCELADA"].includes(v.status));
  if (!vs.length) return { score: 500, faixa: "Sem hist\xF3rico", pagas: 0, atrasadas: 0 };
  const dias6 = (a, b) => Math.round((/* @__PURE__ */ new Date(b + "T12:00:00Z") - /* @__PURE__ */ new Date(String(a).slice(0, 10) + "T12:00:00Z")) / 864e5);
  let s = 550, pagas = 0, atrasadas = 0;
  for (const v of vs) {
    if (v.status === "QUITADA") s += 60;
    if (v.status === "RETOMADA") s -= 300;
    for (const p of v.parcelas || []) {
      if (p.pago) {
        pagas++;
        const d = p.pagoEm ? dias6(p.venc, String(p.pagoEm).slice(0, 10)) : 0;
        s += d <= 3 ? 12 : d <= 15 ? 4 : d <= 30 ? -10 : -30;
      } else if (p.venc < h) {
        atrasadas++;
        s -= Math.min(250, 40 + dias6(p.venc, h) * 2);
      }
    }
  }
  const score = Math.max(0, Math.min(1e3, Math.round(s)));
  return { score, faixa: score >= 750 ? "Excelente" : score >= 600 ? "Bom" : score >= 450 ? "Regular" : "Risco", pagas, atrasadas };
}

// api/emprestimo.js
init_base();
var PAD = {
  instituicao: { tipo: "NENHUMA" },
  dataprev: { modo: "MANUAL" },
  clt: { ativo: false, taxaMes: 3.4, prazoMax: 48, valorMin: 500, valorMax: 5e4, tempoMin: 6, idadeMax: 70, margemPct: 35 },
  pessoal: { ativo: false, modoTaxa: "TOTAL", taxa: 100, prazoMax: 12, valorMin: 200, valorMax: 5e3, comprometeMax: 30, limiteNovo: 500, limiteBom: 2e3, iof: true },
  cartao: { ativo: true }
};
var NOME = { clt: "Consignado CLT", pessoal: "Empr\xE9stimo pessoal", cartao: "iPhone no cart\xE3o" };
var ST = { APROVADO: "Aprovado", RECUSADO: "Recusado", PENDENTE: "Aguardando decis\xE3o", CONTRATADO: "Contratado", CANCELADO: "Cancelado", EM_ANALISE: "Em an\xE1lise" };
var VISAO2 = process.env.GROQ_MODELO_VISAO || "";
var soD = (s) => String(s || "").replace(/\D/g, "");
var brl3 = (n) => "R$ " + (Number(n) || 0).toFixed(2).replace(".", ",");
var meses = (a, b) => {
  const x = /* @__PURE__ */ new Date(a + "T12:00"), y = /* @__PURE__ */ new Date(b + "T12:00");
  return (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth() - (y.getDate() < x.getDate() ? 1 : 0);
};
var erro5 = (m, s = 400) => Object.assign(new Error(m), { status: s });
async function cfgEmp() {
  const d = (await db.collection("config").doc("emprestimos").get()).data() || {};
  const c = {};
  for (const k of Object.keys(PAD)) c[k] = { ...PAD[k], ...d[k] || {} };
  return c;
}
var autorizada = (c) => (c.instituicao?.tipo || "NENHUMA") !== "NENHUMA";
async function historicoCpf(cpf) {
  const vs = (await db.collection("vendas").where("clienteCpf", "==", cpf).get()).docs.map((d) => d.data()), h = hoje();
  let pagas = 0, emDia = 0, atrasoMax = 0, atrasadas = 0;
  for (const v of vs) for (const p of v.parcelas || []) {
    if (p.pago) {
      pagas++;
      const d = p.pagoEm ? Math.round((new Date(p.pagoEm) - new Date(p.venc)) / 864e5) : 0;
      if (d <= 3) emDia++;
      atrasoMax = Math.max(atrasoMax, d);
    } else if (p.venc < h) {
      atrasadas++;
      atrasoMax = Math.max(atrasoMax, Math.round((new Date(h) - new Date(p.venc)) / 864e5));
    }
  }
  return { contratos: vs.length, pagas, emDia, atrasoMax, atrasadas };
}
async function conferirRosto(b) {
  const chave = await chaveIA();
  if (!chave) return { status: "DUVIDA", observacao: "IA sem chave: a equipe confere as fotos." };
  try {
    let r;
    try {
      r = await groqChat(chave, [{ role: "user", content: [
        { type: "text", text: 'Imagem 1: documento de identidade com foto. Imagem 2: selfie de frente tirada agora. Imagem 3: selfie tirada agora virando o rosto. Responda SOMENTE em JSON: {"documento_legivel":true,"rosto_no_documento":true,"mesma_pessoa":"sim|nao|incerto","confianca":0,"selfies_mesma_pessoa":true,"angulos_diferentes":true,"foto_de_tela_ou_papel":false,"observacao":"1 frase em portugu\xEAs"}. "confianca" de 0 a 100 para a selfie ser a pessoa do documento.' },
        ...[b.documento, b.selfie, b.selfie2].map((u) => ({ type: "image_url", image_url: { url: u } }))
      ] }], { temperatura: 0, max: 350, json: true, tipo: "visao", preferido: VISAO2 });
    } catch (er) {
      return { status: "DUVIDA", observacao: "A IA n\xE3o respondeu: a equipe confere as fotos." };
    }
    const j = JSON.parse(r.texto || "{}"), conf = +j.confianca || 0;
    const reprova = j.foto_de_tela_ou_papel || j.mesma_pessoa === "nao" || j.selfies_mesma_pessoa === false;
    const status = reprova ? "REPROVADA" : j.mesma_pessoa === "sim" && conf >= 70 && j.angulos_diferentes !== false && j.documento_legivel !== false ? "APROVADA" : "DUVIDA";
    return { status, confianca: conf, observacao: j.observacao || "", ia: j };
  } catch (e) {
    return { status: "DUVIDA", observacao: "Falha na IA: a equipe confere as fotos." };
  }
}
async function salvarBiometria(id, p, b, extra) {
  for (const k of ["documento", "selfie", "selfie2"]) if (!/^data:image\/(jpeg|png|webp);base64,/.test(String(b[k] || "")) || b[k].length > 4e5) throw erro5("Foto inv\xE1lida ou grande demais: " + k);
  const bio = await conferirRosto(b);
  const consentimento = b.consentimento === true || b.aceite === true;
  await db.collection("empBiometria").doc(id).set({ documento: b.documento, selfie: b.selfie, selfie2: b.selfie2, em: Date.now(), cpf: p.cpf, lojaId: p.lojaId || "", consentimento, ...extra });
  const biometria2 = { status: bio.status, confianca: bio.confianca ?? null, observacao: bio.observacao, em: Date.now(), modo: extra.modo, consentimento };
  await db.collection("emprestimos").doc(id).set({ biometria: biometria2, atualizadoEm: Date.now() }, { merge: true });
  return biometria2;
}
async function analisar(id) {
  const ref = db.collection("emprestimos").doc(id), p = (await ref.get()).data();
  if (!p) throw erro5("Proposta n\xE3o encontrada", 404);
  if (!["EM_ANALISE"].includes(p.status)) return { status: p.status, motivos: p.analise?.motivos || [] };
  const c = await cfgEmp(), cf = c[p.produto], m = [], ok = (t) => m.push({ t, ok: true }), nao = (t) => m.push({ t }), alerta = (t) => m.push({ t, alerta: true });
  let status = "APROVADO";
  const recusa = (t) => {
    nao(t);
    status = "RECUSADO";
  }, duvida = (t) => {
    alerta(t);
    if (status !== "RECUSADO") status = "PENDENTE";
  };
  if (!cf) recusa("Produto desconhecido");
  else {
    if (!cf.ativo) recusa(NOME[p.produto] + " est\xE1 desligado");
    if (p.produto !== "cartao" && !autorizada(c)) recusa("NexumCell ainda n\xE3o habilitada para este produto (s\xF3 simula\xE7\xE3o)");
    if (p.lojaId) {
      const l = (await db.collection("lojas").doc(p.lojaId).get()).data() || {};
      if (!l.emprestimos?.[p.produto]) recusa("Produto n\xE3o liberado para a loja");
    }
    if (p.valor < cf.valorMin || p.valor > cf.valorMax) recusa(`Valor fora da faixa (${brl3(cf.valorMin)} a ${brl3(cf.valorMax)})`);
    if (p.prazo > cf.prazoMax) recusa(`Prazo acima de ${cf.prazoMax} meses`);
    const nasc = p.cliente?.nascimento, idade = nasc ? Math.floor(meses(nasc, hoje()) / 12) : null;
    if (idade == null) duvida("Sem data de nascimento");
    else if (idade < 18) recusa("Menor de 18 anos");
    else if (idade > (p.produto === "clt" ? cf.idadeMax : 75)) recusa(`Idade ${idade} acima do limite`);
    else ok(`Idade ${idade} anos`);
    if ((await db.collection("listanegra").doc("cpf_" + p.cpf).get()).exists) recusa("CPF na lista negra da NexumCell");
    const b = p.biometria;
    if (!b) duvida("Sem biometria facial");
    else if (b.status === "REPROVADA") recusa("Biometria facial: o rosto n\xE3o confere com o documento" + (b.observacao ? ` (${b.observacao})` : ""));
    else if (b.status === "DUVIDA") duvida("Biometria facial em d\xFAvida: a equipe confere as fotos");
    else ok(`Biometria facial confere (${b.confianca ?? "\u2014"}%)`);
    const h = await historicoCpf(p.cpf), sc = scoreDe((await db.collection("vendas").where("clienteCpf", "==", p.cpf).get()).docs.map((d) => d.data()));
    if (h.contratos) {
      if (sc.score < 300) recusa(`Score NexumCell ${sc.score} (${sc.faixa})`);
      else if (sc.score < 450) duvida(`Score NexumCell ${sc.score} (${sc.faixa})`);
      else ok(`Score NexumCell ${sc.score} (${sc.faixa})`);
    }
    if (h.atrasadas) recusa(`${h.atrasadas} parcela(s) em atraso na NexumCell`);
    else if (h.atrasoMax > 30) recusa(`J\xE1 atrasou ${h.atrasoMax} dias na NexumCell`);
    else if (h.pagas) ok(`${h.pagas} parcela(s) paga(s) na NexumCell, ${h.emDia} em dia`);
    if (p.produto === "clt") {
      const e = p.emprego || {}, mg = +p.margem?.disponivel || 0;
      if (e.admissao) {
        const t = meses(e.admissao, hoje());
        t < cf.tempoMin ? recusa(`${t} m\xEAs(es) de empresa (m\xEDnimo ${cf.tempoMin})`) : ok(`${t} meses de empresa`);
      } else duvida("Sem data de admiss\xE3o");
      if (p.parcela > mg) recusa(`Parcela ${brl3(p.parcela)} passa da margem ${brl3(mg)}`);
      else ok(`Parcela ${brl3(p.parcela)} cabe na margem ${brl3(mg)}`);
      if (p.margem?.fonte !== "DATAPREV") duvida("Margem informada pelo holerite: a equipe confere o documento");
    }
    if (p.produto === "pessoal") {
      const ren = +p.renda?.mensal || 0, mx = ren * cf.comprometeMax / 100;
      if (!ren) recusa("Sem renda informada");
      else if (p.parcela > mx) recusa(`Parcela ${brl3(p.parcela)} passa de ${cf.comprometeMax}% da renda (${brl3(mx)})`);
      else ok(`Parcela at\xE9 ${cf.comprometeMax}% da renda`);
      const lim = (await db.collection("limitesCliente").doc(p.cpf).get()).data();
      if (lim?.bloqueado) recusa("Limite do cliente bloqueado");
      const teto = lim ? Math.max(0, (+lim.limite || 0) - (+lim.usado || 0)) : h.pagas >= 6 && !h.atrasoMax ? cf.limiteBom : cf.limiteNovo;
      if (p.valor > teto) duvida(`Valor acima do limite dispon\xEDvel (${brl3(teto)})`);
      else ok(`Dentro do limite dispon\xEDvel (${brl3(teto)})`);
    }
  }
  const analise = { em: Date.now(), por: "An\xE1lise autom\xE1tica", motivos: m };
  await ref.set({ status, analise, atualizadoEm: Date.now(), historico: [...p.historico || [], { em: Date.now(), por: "An\xE1lise autom\xE1tica", obs: ST[status] }] }, { merge: true });
  return { status, motivos: m };
}
async function decidir2(id, status, obs, quem) {
  if (!["APROVADO", "RECUSADO", "CONTRATADO", "CANCELADO"].includes(status)) throw erro5("Situa\xE7\xE3o inv\xE1lida");
  const ref = db.collection("emprestimos").doc(id), p = (await ref.get()).data();
  if (!p) throw erro5("Proposta n\xE3o encontrada", 404);
  if (status === "CONTRATADO" && p.produto === "pessoal") {
    const lr = db.collection("limitesCliente").doc(p.cpf), l = (await lr.get()).data() || {};
    await lr.set({ nome: p.cliente?.nome || l.nome || "", limite: l.limite ?? p.valor, usado: (+l.usado || 0) + (+p.valor || 0), atualizadoEm: Date.now(), por: quem }, { merge: true });
  }
  let extra = {};
  if (status === "CONTRATADO" && ["pessoal", "clt"].includes(p.produto) && !p.parcelas) {
    const base2 = /* @__PURE__ */ new Date();
    base2.setUTCDate(base2.getUTCDate() + 30);
    extra.parcelas = Array.from({ length: +p.prazo || 1 }, (_, k) => {
      const d = new Date(base2);
      d.setUTCMonth(d.getUTCMonth() + k);
      return { n: k + 1, venc: d.toISOString().slice(0, 10), valor: +p.parcela, pago: false, ...p.produto === "clt" ? { forma: "FOLHA" } : {} };
    });
    extra.contratadoEm = Date.now();
  }
  await ref.set({ ...extra, status, decididoPor: quem, decididoEm: Date.now(), atualizadoEm: Date.now(), historico: [...p.historico || [], { em: Date.now(), por: quem, obs: ST[status] + (obs ? ": " + obs : "") }] }, { merge: true });
  return { status };
}
function textoContrato(p, c) {
  const brlx = brl3, d = (/* @__PURE__ */ new Date()).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }), cl = p.cliente || {};
  return [
    `C\xC9DULA DE CR\xC9DITO \xB7 ${NOME[p.produto].toUpperCase()} \xB7 N\xBA ${p.protocolo || ""}`,
    `CREDOR: ${c.instituicao?.nome || "NexumCell"}${c.instituicao?.cnpj ? ", CNPJ " + c.instituicao.cnpj : ""}${c.instituicao?.tipo === "CORRESPONDENTE" ? " (por meio da NexumCell, correspondente)" : ""}.`,
    `EMITENTE (CLIENTE): ${cl.nome || ""}, CPF ${String(p.cpf).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")}, telefone ${cl.telefone || ""}.`,
    `1. VALOR E PAGAMENTO. O cliente recebe ${brlx(p.valor)} e pagar\xE1 ${p.prazo} parcelas mensais de ${brlx(p.parcela)}, total de ${brlx(p.total)}, com a 1\xAA em 30 dias${p.produto === "clt" ? ", descontadas em folha de pagamento pelo empregador, at\xE9 o limite da margem consign\xE1vel" : ", por Pix ou boleto"}.`,
    `2. CUSTO. Juros de ${p.taxa?.modo === "TOTAL" ? p.taxa.valor + "% sobre o total" : (p.taxa?.valor || 0) + "% ao m\xEAs"}${p.iof ? `, IOF de ${brlx(p.iof)}` : ""}. Custo Efetivo Total (CET): ${p.cetMes ?? "\u2014"}% ao m\xEAs e ${p.cetAno ?? "\u2014"}% ao ano.`,
    `3. ATRASO. Parcela em atraso tem multa de 2% e juros de mora de 1% ao m\xEAs, e o nome pode ser inclu\xEDdo nos \xF3rg\xE3os de prote\xE7\xE3o ao cr\xE9dito ap\xF3s aviso pr\xE9vio.`,
    `4. QUITA\xC7\xC3O ANTECIPADA. O cliente pode antecipar parcelas ou quitar o contrato com redu\xE7\xE3o proporcional dos juros.`,
    `5. ARREPENDIMENTO. O cliente pode desistir em at\xE9 7 dias da assinatura, devolvendo o valor recebido, sem juros.`,
    `6. DADOS (LGPD). Os dados e a biometria facial s\xE3o usados para identificar o cliente, analisar o cr\xE9dito e cobrar, e ficam guardados com seguran\xE7a pelo prazo legal.`,
    `7. ASSINATURA ELETR\xD4NICA. O cliente assina eletronicamente, com confirma\xE7\xE3o do CPF, selfie e registro de data, hora e endere\xE7o IP, que valem como prova de autoria.`,
    `Foz do Igua\xE7u/PR, ${d}.`
  ].join("\n\n");
}
async function porContrato(t) {
  if (!/^[a-f0-9]{24,64}$/.test(String(t || ""))) throw erro5("Link inv\xE1lido", 404);
  const d = (await db.collection("emprestimos").where("contratoToken", "==", t).get()).docs[0];
  if (!d) throw erro5("Link inv\xE1lido", 404);
  return { id: d.id, p: d.data() };
}
async function sha256(t) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function porToken(t) {
  if (!/^[a-f0-9]{24,64}$/.test(String(t || ""))) throw erro5("Link inv\xE1lido", 404);
  const d = (await db.collection("emprestimos").where("linkToken", "==", t).get()).docs[0];
  if (!d) throw erro5("Link inv\xE1lido", 404);
  return { id: d.id, p: d.data() };
}
var resumo = (p) => ({
  nome: String(p.cliente?.nome || "").split(" ")[0],
  produto: NOME[p.produto],
  valor: p.valor,
  prazo: p.prazo,
  parcela: p.parcela,
  total: p.total,
  iof: p.iof || 0,
  cetMes: p.cetMes,
  cetAno: p.cetAno,
  taxa: p.taxa,
  loja: p.lojaNome || "NexumCell",
  status: p.status,
  expirado: (p.linkExpira || 0) < Date.now(),
  protocolo: p.protocolo
});
async function emprestimoRotina() {
  const l = (await db.collection("emprestimos").where("status", "==", "EM_ANALISE").get()).docs;
  let n = 0;
  for (const d of l) if (!d.data().analise && (d.data().atualizadoEm || 0) < Date.now() - 12e4) {
    try {
      await analisar(d.id);
      n++;
    } catch (e) {
      console.error("emprestimo", d.id, e.message);
    }
  }
  return { emprestimos: n };
}
async function handler9(req, res) {
  if (cors(req, res)) return;
  const b = req.body || {};
  try {
    if (b.acao === "cliente") {
      const { p } = await porToken(b.t);
      return res.json(resumo(p));
    }
    if (b.acao === "contrato") {
      const { p } = await porContrato(b.c);
      return res.json({ ...resumo(p), status: p.status, assinado: p.contrato?.status === "ASSINADO", expirado: (p.contratoExpira || 0) < Date.now(), texto: p.contratoTexto || "" });
    }
    if (b.acao === "assinar") {
      const { id, p } = await porContrato(b.c);
      if (p.contrato?.status === "ASSINADO") throw erro5("Este contrato j\xE1 foi assinado.");
      if ((p.contratoExpira || 0) < Date.now()) throw erro5("O link venceu. Pe\xE7a um novo \xE0 loja.");
      if (b.aceite !== true) throw erro5("Marque que leu e aceita o contrato.");
      if (soD(b.cpfFim) !== String(p.cpf).slice(-4)) throw erro5("Os 4 \xFAltimos n\xFAmeros do CPF n\xE3o conferem.");
      for (const k of ["assinatura", "selfie"]) if (!/^data:image\/(png|jpeg|webp);base64,/.test(String(b[k] || "")) || b[k].length > 4e5) throw erro5("Falta a " + (k === "selfie" ? "selfie" : "assinatura") + ".");
      const bio = (await db.collection("empBiometria").doc(id).get()).data(), conf = bio?.documento ? await conferirRosto({ documento: bio.documento, selfie: b.selfie, selfie2: b.selfie }) : { status: "DUVIDA" };
      const ip = req.headers["cf-connecting-ip"] || "", hash = await sha256(p.contratoTexto || "");
      await db.collection("empContratos").doc(id).set({ texto: p.contratoTexto, hash, assinatura: b.assinatura, selfie: b.selfie, ip, aparelho: String(req.headers["user-agent"] || "").slice(0, 160), em: Date.now(), rosto: conf.status, confianca: conf.confianca ?? null });
      await db.collection("emprestimos").doc(id).set({ contrato: { status: "ASSINADO", em: Date.now(), hash, ip, rosto: conf.status }, contratoToken: null, atualizadoEm: Date.now(), historico: [...p.historico || [], { em: Date.now(), por: "Cliente (link)", obs: "Contrato assinado eletronicamente" + (conf.status === "REPROVADA" ? " \xB7 ATEN\xC7\xC3O: rosto n\xE3o confere" : "") }] }, { merge: true });
      return res.json({ ok: true, rosto: conf.status });
    }
    if (b.acao === "clienteEnviar") {
      const { id, p } = await porToken(b.t);
      if (p.status !== "AGUARDANDO_CLIENTE") throw erro5("Esta proposta j\xE1 foi enviada.");
      if ((p.linkExpira || 0) < Date.now()) throw erro5("O link venceu. Pe\xE7a um novo \xE0 loja.");
      if (b.aceite !== true) throw erro5("Confirme que leu e aceita a proposta.");
      if (soD(b.cpfFim) !== String(p.cpf).slice(-4)) throw erro5("Os 4 \xFAltimos n\xFAmeros do CPF n\xE3o conferem.");
      const ip = req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || "";
      await salvarBiometria(id, p, b, { modo: "VIRTUAL", ip, aparelho: String(req.headers["user-agent"] || "").slice(0, 160) });
      await db.collection("emprestimos").doc(id).set({ status: "EM_ANALISE", aceite: { em: Date.now(), ip }, linkToken: null, historico: [...p.historico || [], { em: Date.now(), por: "Cliente (link)", obs: "Biometria facial e aceite pelo celular" }] }, { merge: true });
      const r = await analisar(id);
      return res.json({ status: r.status });
    }
    const eu = await exigirEquipe(req, ["DONO", "FINANCEIRO", "COMERCIAL", "GERENTE", "VENDEDOR", "SUPORTE"]);
    const daLoja = async (id) => {
      const p = (await db.collection("emprestimos").doc(id).get()).data();
      if (!p) throw erro5("Proposta n\xE3o encontrada", 404);
      if (["GERENTE", "VENDEDOR"].includes(eu.role) && p.lojaId !== eu.lojaId) throw erro5("sem permiss\xE3o", 403);
      return p;
    };
    if (b.acao === "dataprev") {
      const cpf = soD(b.cpf);
      if (cpf.length !== 11) throw erro5("CPF inv\xE1lido");
      const s = (await db.collection("segredos").doc("dataprev").get()).data();
      if ((await cfgEmp()).dataprev.modo !== "PARCEIRO" || !s?.url) return res.json({ naoConfigurado: true });
      const r = await fetch(s.url, { method: "POST", headers: { "Content-Type": "application/json", ...s.token ? { Authorization: "Bearer " + s.token } : {} }, body: JSON.stringify({ cpf, consentimento: true }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw erro5("Dataprev/parceiro: " + (j.erro || j.message || r.status), 502);
      await db.collection("logs").add({ em: Date.now(), uid: eu.uid, nome: eu.nome, role: eu.role, acao: "Consulta de margem (Dataprev)", alvo: "cpf ***" + cpf.slice(-3), detalhe: "" });
      return res.json({ margemDisponivel: +(j.margemDisponivel ?? j.margem ?? 0), salarioLiquido: +(j.salarioLiquido ?? j.remuneracaoDisponivel ?? 0) || null, admissao: j.admissao || j.dataAdmissao || "", empregador: j.empregador || (j.cnpjEmpregador ? { cnpj: j.cnpjEmpregador, nome: j.nomeEmpregador || "" } : null) });
    }
    if (b.acao === "biometria") {
      const p = await daLoja(b.id);
      await salvarBiometria(b.id, p, b, { modo: "LOJA", por: eu.nome });
      return res.json(await analisar(b.id));
    }
    if (b.acao === "analisar") {
      await daLoja(b.id);
      return res.json(await analisar(b.id));
    }
    if (b.acao === "gerarContrato") {
      if (!["DONO", "FINANCEIRO"].includes(eu.role)) throw erro5("sem permiss\xE3o", 403);
      const p = await daLoja(b.id);
      if (p.status !== "APROVADO") throw erro5("S\xF3 proposta aprovada gera contrato.");
      const c = await cfgEmp(), tk = [...crypto.getRandomValues(new Uint8Array(18))].map((x) => x.toString(16).padStart(2, "0")).join("");
      await db.collection("emprestimos").doc(b.id).set({ contratoToken: tk, contratoExpira: Date.now() + 72 * 36e5, contratoTexto: textoContrato(p, c), contrato: { status: "ENVIADO", em: Date.now() }, historico: [...p.historico || [], { em: Date.now(), por: eu.nome, obs: "Contrato gerado e enviado para assinatura" }] }, { merge: true });
      return res.json({ token: tk });
    }
    if (b.acao === "pix") {
      const p = await daLoja(b.id), parc = (p.parcelas || []).find((x) => x.n === +b.n);
      if (!parc || parc.pago) throw erro5("Parcela inexistente ou j\xE1 paga.");
      if (parc.forma === "FOLHA") throw erro5("Esta parcela \xE9 descontada em folha.");
      let cli = (await asaas("/customers?cpfCnpj=" + p.cpf)).data?.[0];
      if (!cli) cli = await asaas("/customers", { method: "POST", body: JSON.stringify({ name: p.cliente?.nome, cpfCnpj: p.cpf, mobilePhone: soD(p.cliente?.telefone) }) });
      const ref = `emp:${b.id}:${parc.n}`;
      let cob = (await asaas("/payments?externalReference=" + encodeURIComponent(ref) + "&status=PENDING")).data?.[0];
      if (!cob) cob = await asaas("/payments", { method: "POST", body: JSON.stringify({ customer: cli.id, billingType: "PIX", value: parc.valor, dueDate: hoje(), externalReference: ref, description: `NexumCell ${NOME[p.produto]} ${p.protocolo || ""} parcela ${parc.n}` }) });
      const qr = await asaas(`/payments/${cob.id}/pixQrCode`);
      return res.json({ valor: parc.valor, copiaECola: qr.payload, qrBase64: qr.encodedImage, cobranca: cob.id });
    }
    if (b.acao === "decidir") {
      if (!["DONO", "FINANCEIRO"].includes(eu.role)) throw erro5("sem permiss\xE3o", 403);
      return res.json(await decidir2(b.id, b.status, String(b.obs || "").slice(0, 300), eu.nome));
    }
    throw erro5("a\xE7\xE3o inv\xE1lida");
  } catch (e) {
    res.status(e.status || 500).json({ erro: e.message });
  }
}
async function baixarParcelaEmprestimo(ref, valor, cobrancaId) {
  const [, id, n] = String(ref).split(":");
  const r = db.collection("emprestimos").doc(id), p = (await r.get()).data();
  if (!p) return false;
  const parcelas = (p.parcelas || []).map((x) => x.n === +n && !x.pago ? { ...x, pago: true, pagoEm: (/* @__PURE__ */ new Date()).toISOString(), valorPago: +valor, forma: "PIX (Asaas)", cobranca: cobrancaId } : x);
  const quitado = parcelas.every((x) => x.pago);
  await r.set({ parcelas, ...quitado ? { quitadoEm: Date.now() } : {}, atualizadoEm: Date.now() }, { merge: true });
  if (quitado && p.produto === "pessoal") {
    const lr = db.collection("limitesCliente").doc(p.cpf), l = (await lr.get()).data();
    if (l) await lr.set({ usado: Math.max(0, (+l.usado || 0) - (+p.valor || 0)) }, { merge: true });
  }
  return true;
}

// api/repasse.js
init_base();
var somaDias = (n) => new Date(Date.now() - 3 * 36e5 + n * 864e5).toISOString().slice(0, 10);
var r23 = (x) => Math.round(x * 100) / 100;
var TIPOS = { CPF: "CPF", CNPJ: "CNPJ", EMAIL: "EMAIL", TELEFONE: "PHONE", ALEATORIA: "EVP" };
var valorRepasse = (v) => r23(Math.max(0, (+v.valor || 0) - (+v.entrada || 0)));
async function repassar(vendaId, por) {
  const ref = db.collection("vendas").doc(vendaId), v = (await ref.get()).data();
  if (!v) throw new Error("venda n\xE3o encontrada");
  if (v.repasse?.status === "PAGO" || v.repasse?.status === "PROCESSANDO") return { ja: true };
  if (!["ATIVA", "QUITADA"].includes(v.status)) throw new Error(`venda n\xBA ${v.numero} n\xE3o est\xE1 ativa`);
  const loja = (await db.collection("lojas").doc(v.lojaId).get()).data() || {};
  if (!loja.pixChave) throw new Error(`a loja ${loja.nome || v.lojaNome} n\xE3o tem chave PIX cadastrada`);
  if (loja.bloqueada || loja.encerrada) throw new Error(`a loja ${loja.nome || v.lojaNome} est\xE1 bloqueada ou inativa: repasse suspenso`);
  if (loja.pixTipo !== "CNPJ") throw new Error(`a chave PIX da loja ${loja.nome || ""} n\xE3o \xE9 CNPJ: o repasse s\xF3 vai para a chave PIX do CNPJ da empresa`);
  {
    const dg = (x) => String(x || "").replace(/\D/g, ""), emp = loja.empresaId ? (await db.collection("empresas").doc(loja.empresaId).get()).data() : null;
    const raizes = [loja.cnpj, emp?.cnpj].map(dg).filter((c) => c.length === 14).map((c) => c.slice(0, 8));
    if (raizes.length && !raizes.includes(dg(loja.pixChave).slice(0, 8))) throw new Error(`a chave PIX da loja ${loja.nome || ""} n\xE3o \xE9 do CNPJ da empresa cadastrada`);
    if (loja.pixValidado !== true) throw new Error(`a titularidade da conta da loja ${loja.nome || ""} ainda n\xE3o foi validada pela NexumCell`);
  }
  const valor = valorRepasse(v);
  if (!(valor > 0)) throw new Error("valor do repasse zerado");
  const ests = (await db.collection("vendas").where("lojaId", "==", v.lojaId).where("status", "==", "CANCELADA").get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.repasse?.status === "PAGO" && !x.repasse?.devolvido).sort((a, b) => (a.canceladoEm || 0) - (b.canceladoEm || 0));
  const usar = [];
  let saldo = valor;
  for (const e of ests) {
    const ve = r23(+e.repasse.valor || valorRepasse(e));
    if (ve <= saldo) {
      usar.push({ e, ve });
      saldo = r23(saldo - ve);
    }
  }
  const desconto = r23(valor - saldo), liquido = saldo;
  const baixarEstornos = async (obs) => {
    for (const { e, ve } of usar) await db.collection("vendas").doc(e.id).set({ repasse: { devolvido: { em: Date.now(), por, obs, compensado: true } }, estorno: { status: "COMPENSADO", valor: ve, baixadoEm: Date.now(), vendaRepasse: vendaId } }, { merge: true });
  };
  if (usar.length && !(liquido > 0)) {
    await ref.set({ repasse: { status: "PAGO", valor, pagoEm: hoje(), forma: "Compensado com estorno", obs: `Estornos descontados: ${usar.map((x) => "n\xBA " + x.e.numero).join(", ")}`, descontoEstorno: desconto, transferido: 0, por, em: Date.now(), automatico: true } }, { merge: true });
    await baixarEstornos(`Descontado do repasse da venda n\xBA ${v.numero}`);
    await db.collection("logs").add({ em: Date.now(), acao: "Repasse compensado com estorno", alvo: vendaId, det: `n\xBA ${v.numero} \xB7 R$ ${valor} \u2212 estornos R$ ${desconto}`, por });
    return { ok: true, valor, transferido: 0, descontoEstorno: desconto };
  }
  await ref.set({ repasse: { status: "PROCESSANDO", valor, em: Date.now(), por } }, { merge: true });
  try {
    const t = await asaas("/transfers", { method: "POST", body: JSON.stringify({
      value: liquido,
      operationType: "PIX",
      pixAddressKey: loja.pixChave,
      pixAddressKeyType: TIPOS[loja.pixTipo] || "EVP",
      description: `Repasse venda n\xBA ${v.numero} \u2014 ${v.clienteNome || ""}`.slice(0, 120),
      externalReference: "repasse:" + vendaId
    }) });
    await ref.set({ repasse: { status: "PAGO", valor, pagoEm: hoje(), forma: "PIX autom\xE1tico (Asaas)", obs: (t.id || "") + (desconto ? ` \xB7 estornos descontados R$ ${desconto}` : ""), asaasTransferencia: t.id || "", situacaoAsaas: t.status || "", descontoEstorno: desconto, transferido: liquido, por, em: Date.now(), automatico: true } }, { merge: true });
    if (usar.length) await baixarEstornos(`Descontado do repasse da venda n\xBA ${v.numero}`);
    await db.collection("logs").add({ em: Date.now(), acao: "Repasse autom\xE1tico (Asaas)", alvo: vendaId, det: `n\xBA ${v.numero} \xB7 R$ ${valor}${desconto ? ` \u2212 estornos R$ ${desconto} = R$ ${liquido}` : ""} \u2192 ${loja.nome}`, por });
    return { ok: true, valor, transferido: liquido, descontoEstorno: desconto, transferencia: t.id };
  } catch (e) {
    await ref.set({ repasse: { status: "PENDENTE", erroAuto: e.message.slice(0, 200), tentouEm: Date.now() } }, { merge: true });
    throw e;
  }
}
async function repasseRotina(cfg) {
  if (cfg.repasseAuto !== "sim" || !await asaasLigadoSrv().catch(() => false)) return { repassados: 0 };
  const max = Math.min(5, Number(process.env.ROTINA_MAX) || 5);
  const vs = (await db.collection("vendas").where("status", "==", "ATIVA").get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((v) => !v.repasse || v.repasse.status === "PENDENTE" && !v.repasse.erroAuto).slice(0, max);
  let n = 0;
  for (const v of vs) {
    try {
      await repassar(v.id, "Rotina autom\xE1tica");
      n++;
    } catch (e) {
      console.warn("repasse", v.id, e.message);
    }
  }
  return { repassados: n };
}
async function clienteLoja(loja) {
  const dg = (x) => String(x || "").replace(/\D/g, ""), emp = loja.empresaId ? (await db.collection("empresas").doc(loja.empresaId).get()).data() : null;
  const doc = [loja.cnpj, emp?.cnpj, loja.cpfResponsavel, loja.cpf].map(dg).find((c2) => c2.length === 14 || c2.length === 11);
  if (!doc) throw Object.assign(new Error(`a loja ${loja.nome || ""} n\xE3o tem CNPJ cadastrado para gerar a cobran\xE7a`), { status: 400 });
  const achado = (await asaas("/customers?cpfCnpj=" + doc)).data?.[0];
  if (achado) return achado.id;
  const c = await asaas("/customers", { method: "POST", body: JSON.stringify({
    name: emp?.razaoSocial || loja.razaoSocial || loja.nome,
    cpfCnpj: doc,
    email: loja.email || emp?.email || void 0,
    mobilePhone: dg(loja.whatsapp || loja.telefone) || void 0,
    externalReference: "loja:" + (loja.id || ""),
    notificationDisabled: false
  }) });
  return c.id;
}
async function estornoLink(vendaId, q, marcarSolicitado) {
  const ref = db.collection("vendas").doc(vendaId), v = (await ref.get()).data();
  if (!v) throw Object.assign(new Error("venda n\xE3o encontrada"), { status: 404 });
  if (q.role === "GERENTE" && v.lojaId !== q.lojaId) throw Object.assign(new Error("sem permiss\xE3o"), { status: 403 });
  if (v.status !== "CANCELADA" || v.repasse?.status !== "PAGO" || v.repasse?.devolvido) throw Object.assign(new Error(`a venda n\xBA ${v.numero} n\xE3o tem estorno em aberto`), { status: 400 });
  const valor = r23(+v.repasse.valor || valorRepasse(v)), agora = Date.now();
  let cob = v.estorno?.cobranca;
  if (cob?.id) {
    const p = await asaas("/payments/" + cob.id).catch(() => null);
    if (!p || p.deleted || !["PENDING", "OVERDUE"].includes(p.status) || +p.value !== valor) cob = null;
  }
  if (!cob?.id) {
    const loja = { id: v.lojaId, ...(await db.collection("lojas").doc(v.lojaId).get()).data() || {} };
    const p = await asaas("/payments", { method: "POST", body: JSON.stringify({
      customer: await clienteLoja(loja),
      billingType: "UNDEFINED",
      value: valor,
      dueDate: somaDias(3),
      description: `Devolu\xE7\xE3o do repasse da venda n\xBA ${v.numero} (cancelada) \u2014 ${v.clienteNome || ""}`.slice(0, 200),
      externalReference: "estorno:" + vendaId
    }) });
    cob = { id: p.id, url: p.invoiceUrl, valor, em: agora, por: q.nome || q.role };
  }
  await ref.set({ estorno: { cobranca: cob, ...marcarSolicitado ? { solicitado: { em: agora, por: q.nome || "NexumCell", valor } } : {} } }, { merge: true });
  await db.collection("logs").add({ em: agora, uid: q.uid, nome: q.nome, acao: marcarSolicitado ? "Estorno solicitado \xE0 loja (link Asaas)" : "Link de pagamento do estorno gerado", alvo: vendaId, detalhe: `n\xBA ${v.numero} \xB7 R$ ${valor} \xB7 ${cob.url}` });
  return { ok: true, url: cob.url, valor };
}
async function estornoPago(payment) {
  const vendaId = String(payment.externalReference || "").slice(8), ref = db.collection("vendas").doc(vendaId), v = (await ref.get()).data();
  if (!v) return;
  const agora = Date.now(), obs = `Pago pelo link do Asaas (${payment.billingType || ""}) \xB7 ${payment.id}`;
  await ref.set({ repasse: { devolvido: { em: agora, por: "Asaas", obs } }, estorno: { status: "DEVOLVIDO", baixadoEm: agora, valorPago: +payment.value || null, forma: "Asaas" } }, { merge: true });
  await db.collection("logs").add({ em: agora, acao: "Estorno pago pela loja (Asaas)", alvo: vendaId, detalhe: `n\xBA ${v.numero} \xB7 R$ ${payment.value} \xB7 ${obs}`, nome: "Asaas" });
}
async function handler10(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const acao = String(req.body?.acao || "");
    if (acao === "estornoLink" || acao === "estornoSolicitar") {
      const q2 = await exigirEquipe(req, acao === "estornoSolicitar" ? ["DONO", "FINANCEIRO"] : ["DONO", "FINANCEIRO", "SUPORTE", "GERENTE"]);
      if (!await asaasLigadoSrv()) throw Object.assign(new Error("Asaas n\xE3o configurado"), { status: 400 });
      return res.status(200).json(await estornoLink(String(req.body?.vendaId || ""), q2, acao === "estornoSolicitar"));
    }
    const q = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
    if (!await asaasLigadoSrv()) throw Object.assign(new Error("Asaas n\xE3o configurado"), { status: 400 });
    const ids = [...new Set((req.body?.vendaIds || []).map(String))].slice(0, 10), out = [];
    for (const id of ids) {
      try {
        out.push({ id, ...await repassar(id, q.nome || "Dono") });
      } catch (e) {
        out.push({ id, erro: e.message });
      }
    }
    return res.status(200).json({ resultados: out });
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/asaas-webhook.js
init_base();
init_brevo();
init_saas();

// api/saude.js
init_base();
init_brevo();
var REF = () => db.collection("plataforma").doc("saude");
async function sinal(peca, extra = {}) {
  try {
    await REF().set({ [peca]: { em: Date.now(), ...extra } }, { merge: true });
  } catch (e) {
  }
}
async function avisar(cfg, titulo, texto) {
  await db.collection("notificacoes").add({ para: "DONO", tipo: "SAUDE", em: Date.now(), lida: false, titulo, texto }).catch(() => {
  });
  try {
    const para = [process.env.DONO_EMAIL, ...String(cfg.resumoEmailsExtras || "").split(/[,;\s]+/)].filter((x) => /@/.test(x || ""));
    if (para.length && brevoLigado()) await enviarEmail({ para, assunto: `NexumCell \xB7 ${titulo}`, html: moldura(titulo, texto + "\n\nVeja em Painel do Dono \u2192 Sa\xFAde dos sistemas.") });
  } catch (e) {
    console.error("saude email", e.message);
  }
}
async function saudeRotina(qual) {
  const cfg = await config(), agora = Date.now(), s = (await REF().get()).data() || {}, al = { ...s.alertas || {} }, probs = {};
  await sinal(qual === "manha" ? "cronManha" : "cronHora");
  s[qual === "manha" ? "cronManha" : "cronHora"] = { em: agora };
  const ws = (await db.collection("plataforma").doc("waWebStatus").get()).data() || {}, robo = ws.vivoEm || 0;
  let presas = 0;
  try {
    presas = (await db.collection("waSaida").where("status", "==", "PENDENTE").get()).docs.filter((d) => agora - (d.data().em || 0) > 10 * 6e4).length;
  } catch (e) {
  }
  if (robo && agora - robo > 10 * 6e4) probs.robo = `O rob\xF4 do WhatsApp parou de dar sinal h\xE1 ${Math.round((agora - robo) / 6e4)} min${presas ? ` e h\xE1 ${presas} mensagem(ns) esperando para sair` : ""}. Confira se o computador est\xE1 ligado, com internet, e se o programa do WhatsApp est\xE1 aberto.`;
  else if (robo && ws.status && ws.status !== "conectado" && presas) probs.robo = `O programa do WhatsApp est\xE1 aberto, mas desconectado do WhatsApp (${ws.status}). Abra o CRM e leia o QR Code de novo.`;
  else if (presas >= 3) probs.robo = `H\xE1 ${presas} mensagens do WhatsApp esperando para sair h\xE1 mais de 10 min. O rob\xF4 pode estar desconectado do WhatsApp (QR Code).`;
  if (s.cronManha?.em && agora - s.cronManha.em > 26 * 36e5) probs.cron = `A rotina da manh\xE3 (lembretes de cobran\xE7a e propostas) n\xE3o roda h\xE1 ${Math.round((agora - s.cronManha.em) / 36e5)} h. Confira os Cron Triggers do servidor no Cloudflare.`;
  const checados = ["robo", "cron"];
  if ((/* @__PURE__ */ new Date()).getUTCMinutes() < 15 && await asaasLigadoSrv()) {
    checados.push("webhook", "asaasErro");
    try {
      const ontem = new Date(agora - 864e5).toISOString().slice(0, 10), rec = (await asaas(`/payments?status=RECEIVED&paymentDate%5Bge%5D=${ontem}&limit=1`)).totalCount || 0, wh = s.webhook?.em || 0;
      if (rec > 0 && agora - wh > 24 * 36e5) probs.webhook = `O Asaas recebeu ${rec} pagamento(s) desde ontem, mas o aviso (webhook) n\xE3o chega ao servidor h\xE1 ${wh ? Math.round((agora - wh) / 36e5) + " h" : "muito tempo"}. As baixas autom\xE1ticas podem estar paradas: confira em Asaas \u2192 Integra\xE7\xF5es \u2192 Webhooks (fila pausada ou token errado).`;
    } catch (e) {
      probs.asaasErro = `O servidor n\xE3o conseguiu falar com o Asaas: ${String(e.message).slice(0, 160)}`;
    }
  }
  const NOMES = { robo: ["Rob\xF4 do WhatsApp parado", "Rob\xF4 do WhatsApp voltou"], cron: ["Rotina da manh\xE3 parada", "Rotina da manh\xE3 voltou"], webhook: ["Baixas do Asaas paradas", "Baixas do Asaas voltaram"], asaasErro: ["Asaas fora do ar", "Asaas voltou"] };
  const r = { alertas: 0, normalizados: 0 };
  for (const k of checados) {
    const p = probs[k];
    if (p) {
      if (!al[k] || agora - al[k].avisadoEm > 6 * 36e5) {
        await avisar(cfg, NOMES[k][0], p);
        r.alertas++;
        al[k] = { desde: al[k]?.desde || agora, avisadoEm: agora, texto: p };
      } else al[k] = { ...al[k], texto: p };
    } else if (al[k]) {
      await avisar(cfg, NOMES[k][1], `Normalizou depois de ${Math.max(1, Math.round((agora - al[k].desde) / 6e4))} min.`);
      delete al[k];
      r.normalizados++;
    }
  }
  await REF().update({ alertas: al, conferidoEm: agora, presas });
  return r;
}

// estorno, PIX devolvido e contestação (chargeback) avisados pelo Asaas: volta a parcela para em aberto e registra
var ESTORNO_REABRE = /* @__PURE__ */ new Set(["PAYMENT_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED", "PAYMENT_CHARGEBACK_DISPUTE"]);
var ESTORNO_AVISA = /* @__PURE__ */ new Set(["PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_REFUND_IN_PROGRESS", "PAYMENT_REFUND_DENIED", "PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "PAYMENT_RECEIVED_IN_CASH_UNDONE"]);
var ESTORNO_NOME = {
  PAYMENT_REFUNDED: "Pagamento estornado (dinheiro devolvido ao cliente)",
  PAYMENT_PARTIALLY_REFUNDED: "Estorno parcial",
  PAYMENT_REFUND_IN_PROGRESS: "Estorno em andamento",
  PAYMENT_REFUND_DENIED: "Estorno negado",
  PAYMENT_CHARGEBACK_REQUESTED: "Contesta\xE7\xE3o aberta pelo cliente (chargeback)",
  PAYMENT_CHARGEBACK_DISPUTE: "Contesta\xE7\xE3o em disputa",
  PAYMENT_AWAITING_CHARGEBACK_REVERSAL: "Contesta\xE7\xE3o ganha: aguardando o dinheiro voltar",
  PAYMENT_RECEIVED_IN_CASH_UNDONE: "Recebimento em dinheiro desfeito no Asaas"
};
async function vendaDoEstorno(payment) {
  const [vendaId, n] = String(payment.externalReference || "").split(":");
  if (vendaId && n && /^[A-Za-z0-9_-]+$/.test(vendaId)) return vendaId;
  if (payment.pixAutomaticAuthorizationId) {
    const q = await db.collection("vendas").where("pixAutomatico.id", "==", payment.pixAutomaticAuthorizationId).limit(1).get();
    if (!q.empty) return q.docs[0].id;
  }
  if (vendaId && vendaId.startsWith("v") && /^[A-Za-z0-9_-]+$/.test(vendaId)) return vendaId;
  return null;
}
async function reabrirParcelaEstornada(vendaId, pid, event, valor) {
  const ref = db.collection("vendas").doc(vendaId), agora = Date.now();
  let out = { acao: "nada" };
  await db.runTransaction(async (t) => {
    const s = await t.get(ref);
    if (!s.exists) {
      out = { acao: "venda n\xE3o encontrada" };
      return;
    }
    const v = s.data(), ps = v.parcelas || [];
    const i = ps.findIndex((p) => p.pago && String(p.obs || "").includes(pid));
    out = { acao: "nada", numero: v.numero || "", cliente: v.clienteNome || "", token: v.aparelhoToken || "" };
    if (i < 0) {
      out.acao = "nenhuma parcela foi baixada por esta cobran\xE7a";
      return;
    }
    out.n = ps[i].n;
    if (["CANCELADA", "RETOMADA"].includes(v.status)) {
      out.acao = "venda " + String(v.status).toLowerCase() + ": parcela n\xE3o reaberta";
      return;
    }
    const jaQuitada = v.status === "QUITADA" || !!v.quitadoEm;
    const parcelas = ps.map((p, j) => {
      if (j !== i) return p;
      const q = { ...p }, antes = { pagoEm: q.pagoEm || "", valorPago: q.valorPago ?? null, forma: q.forma || "", obs: q.obs || "", por: q.por || "", baixadoEm: q.baixadoEm || null };
      for (const k of ["pagoEm", "valorPago", "forma", "obs", "por", "baixadoEm"]) delete q[k];
      if (q.asaasId === pid || q.asaasPago) for (const k of ["asaasId", "asaasLink", "asaasValor", "asaasVenc", "asaasPago", "boletoLinha", "boletoBarras", "boletoNosso", "pixCopia", "boletoEm"]) delete q[k];
      q.pago = false;
      q.estornos = [...q.estornos || [], { em: agora, evento: event, cobranca: pid, valor, antes }];
      return q;
    });
    const dados = { parcelas, estornos: [...v.estornos || [], { em: agora, evento: event, cobranca: pid, n: ps[i].n, valor }] };
    if (v.status === "QUITADA") Object.assign(dados, { status: "ATIVA", quitadoEm: null, quitadoAntesEm: v.quitadoEm || agora });
    t.update(ref, dados);
    if (v.aparelhoToken) t.update(db.collection("aparelhos").doc(v.aparelhoToken), { parcelas: parcelas.map(paraAparelho), quitado: false, status: "ATIVO" });
    out.acao = "parcela reaberta";
    out.jaQuitada = jaQuitada;
  });
  return out;
}
async function estornoAsaas(event, payment) {
  const pid = String(payment.id || ""), ref = String(payment.externalReference || ""), agora = Date.now();
  if (!pid) return { ignorado: "sem id da cobran\xE7a" };
  const marca = db.collection("estornosAsaas").doc((pid + "-" + event).replace(/[^A-Za-z0-9_-]/g, "_"));
  if ((await marca.get()).exists) return { repetido: true };
  const nome = ESTORNO_NOME[event] || event, reabre = ESTORNO_REABRE.has(event), valor = Number(payment.value) || 0;
  const valorTxt = "R$ " + valor.toFixed(2).replace(".", ",");
  let acao = "aviso", texto = "", alvo = ref || pid, vendaId = "";
  if (ref.startsWith("cartao:")) {
    const id = ref.slice(7);
    if (reabre && id) {
      await db.collection("linksCartao").doc(id).set({ status: event.includes("CHARGEBACK") ? "CONTESTADO" : "ESTORNADO", estornoEm: agora, estornoEvento: event }, { merge: true });
      acao = "link marcado";
    }
    texto = `Link de pagamento com cart\xE3o (${id}): ${nome.toLowerCase()}, ${valorTxt}.` + (acao === "link marcado" ? " O link ficou marcado como " + (event.includes("CHARGEBACK") ? "contestado." : "estornado.") : "");
  } else if (ref.startsWith("entrada:")) {
    vendaId = ref.slice(8);
    const vref = db.collection("vendas").doc(vendaId), v = (await vref.get()).data();
    if (v && reabre && v.entradaPaga?.asaasId === pid) {
      await vref.set({ entradaPaga: null, entradaEstornada: { ...v.entradaPaga, estornoEm: agora, evento: event } }, { merge: true });
      acao = "entrada reaberta";
    }
    texto = `Entrada da venda n\xBA ${v?.numero || vendaId}: ${nome.toLowerCase()}, ${valorTxt}.` + (acao === "entrada reaberta" ? " A venda voltou para entrada n\xE3o paga. Se o aparelho j\xE1 foi enviado, fale com o cliente." : "");
  } else if (/^(emp|lic|saas|estorno|repasse|loja|cpf|acordo):/.test(ref)) {
    texto = `Cobran\xE7a ${ref}: ${nome.toLowerCase()}, ${valorTxt}. O sistema n\xE3o mudou nada sozinho: confira no Asaas.`;
  } else {
    vendaId = await vendaDoEstorno(payment) || "";
    if (!vendaId) texto = `${nome}, ${valorTxt}, numa cobran\xE7a que n\xE3o \xE9 de nenhum contrato NexumCell (${pid}). Confira no Asaas.`;
    else if (!reabre) {
      const v = (await db.collection("vendas").doc(vendaId).get()).data() || {};
      texto = `Contrato n\xBA ${v.numero || vendaId} de ${v.clienteNome || "cliente"}: ${nome.toLowerCase()}, ${valorTxt} (cobran\xE7a ${pid}). O sistema n\xE3o reabriu a parcela: confira no Asaas.` + (event === "PAYMENT_AWAITING_CHARGEBACK_REVERSAL" ? " Quando o dinheiro voltar, d\xEA baixa na parcela e apague a cobran\xE7a nova que o sistema criou." : "");
    } else {
      const r = await reabrirParcelaEstornada(vendaId, pid, event, valor);
      acao = r.acao;
      const cab = `Contrato n\xBA ${r.numero || vendaId} de ${r.cliente || "cliente"}: ${nome.toLowerCase()}, ${valorTxt}`;
      if (r.acao === "parcela reaberta") {
        if (r.token) await pushAparelho(r.token);
        let nova = false;
        try {
          if (await asaasLigadoSrv()) nova = (await gerarCobrancas(vendaId)).criadas > 0;
        } catch (e) {
          console.error("estorno: cobran\xE7a nova", e.message);
        }
        texto = `${cab}, na parcela ${r.n}. A parcela voltou para em aberto${nova ? " e o sistema gerou uma cobran\xE7a nova" : ""}.` + (r.jaQuitada ? " Aten\xE7\xE3o: o contrato estava quitado e a trava pode j\xE1 ter sa\xEDdo do aparelho. Fale com o cliente." : " Se a parcela j\xE1 venceu, o aparelho volta a ser limitado ou travado pelas regras de atraso.");
      } else texto = `${cab} (cobran\xE7a ${pid}): ${r.acao}. Confira no Asaas.`;
    }
  }
  const titulo = (reabre ? "Estorno no Asaas: " : "Aviso do Asaas: ") + nome;
  await db.collection("logs").add({ em: agora, acao: "Asaas: " + nome, alvo: vendaId || alvo, det: texto.slice(0, 500), por: "Asaas" }).catch(() => {
  });
  await db.collection("notificacoes").add({ para: "DONO", tipo: "ESTORNO", em: agora, lida: false, titulo, texto, ...vendaId ? { vendaId } : {} }).catch(() => {
  });
  if (brevoLigado() && process.env.DONO_EMAIL) {
    try {
      await enviarEmail({ para: process.env.DONO_EMAIL, assunto: titulo, titulo, texto });
    } catch (e) {
      console.error("estorno e-mail", e.message);
    }
  }
  await marca.set({ em: agora, evento: event, cobranca: pid, ref, valor, vendaId, resultado: acao });
  return { evento: event, acao };
}

// api/asaas-webhook.js
async function handler13(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  {
    const tk = (await asaasConf()).webhookToken;
    if (!tk || req.headers["asaas-access-token"] !== tk) return res.status(401).json({ erro: "token inv\xE1lido" });
  }
  sinal("webhook", { ultimoEvento: String((req.body || {}).event || "") });
  const { event, payment } = req.body || {};
  try {
    if (String(event || "").startsWith("PIX_AUTOMATIC")) {
      const a = req.body.pixAutomaticAuthorization || req.body.authorization || req.body.pixAutomaticRecurringAuthorization || {};
      const contrato = String(a.contractId || "");
      if (contrato.startsWith("v")) {
        const st = event.includes("ACTIVATED") ? "ATIVO" : event.includes("CANCEL") || event.includes("REFUSED") && event.includes("AUTHORIZATION") ? "CANCELADO" : null;
        const dados = { pixAutomatico: { id: a.id || "", status: st || "EVENTO", ultimoEvento: event, em: Date.now() } };
        await db.collection("vendas").doc(contrato).set(dados, { merge: true });
        const vt = (await db.collection("vendas").doc(contrato).get()).data()?.aparelhoToken;
        if (vt) await db.collection("aparelhos").doc(vt).set({ pixAutomatico: { status: dados.pixAutomatico.status, em: Date.now() } }, { merge: true });
        if (st === "ATIVO") {
          const v = (await db.collection("vendas").doc(contrato).get()).data() || {}, parcelas = [...v.parcelas || []];
          for (const p of parcelas) if (!p.pago && p.asaasId && p.n !== v.pixAutomatico?.parcelaInicial) {
            try {
              await asaas("/payments/" + p.asaasId, { method: "DELETE" });
            } catch (e) {
            }
            delete p.asaasId;
            delete p.asaasLink;
        delete p.boletoLinha; delete p.boletoBarras; delete p.boletoNosso; delete p.pixCopia; delete p.boletoEm;
          }
          await db.collection("vendas").doc(contrato).update({ parcelas });
        }
        if (event.includes("INSTRUCTION_REFUSED")) await db.collection("logs").add({ em: Date.now(), acao: "PIX Autom\xE1tico: d\xE9bito recusado", alvo: contrato, det: event, por: "Asaas" });
      }
      return res.status(200).json({ ok: true });
    }
    if (ESTORNO_REABRE.has(event) || ESTORNO_AVISA.has(event)) {
      const r = await estornoAsaas(event, payment || {});
      return res.status(200).json({ ok: true, estorno: r });
    }
    if (["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event) && String(payment?.externalReference || "").startsWith("cartao:")) {
      const id = payment.externalReference.slice(7);
      await db.collection("linksCartao").doc(id).set({ status: "PAGO", pagoEm: Date.now(), valorLiquido: payment.netValue || null }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    if (["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event) && String(payment?.externalReference || "").startsWith("emp:")) {
      await baixarParcelaEmprestimo(payment.externalReference, payment.value, payment.id);
      return res.status(200).json({ ok: true });
    }
    if (["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event) && String(payment?.externalReference || "").startsWith("estorno:")) {
      await estornoPago(payment);
      return res.status(200).json({ ok: true });
    }
    if (["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event) && String(payment?.externalReference || "").startsWith("acordo:")) {
      const r = await acordoEntradaPaga(payment);
      return res.status(200).json({ ok: true, acordo: r });
    }
    if (String(payment?.externalReference || "").startsWith("acordo:")) return res.status(200).json({ ok: true, ignorado: event });
    if (["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event) && String(payment?.externalReference || "").startsWith("entrada:")) {
      await entradaPaga(payment);
      return res.status(200).json({ ok: true });
    }
    if (String(payment?.externalReference || "").startsWith("lic:")) {
      await licPagamento(event, payment);
      return res.status(200).json({ ok: true });
    }
    if (String(payment?.externalReference || "").startsWith("saas:")) {
      await saasPagamento(event, payment);
      return res.status(200).json({ ok: true });
    }
    if (!["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event) || !payment) return res.status(200).json({ ok: true, ignorado: event });
    const alvo = await parcelaDaCobranca(payment);
    if (!alvo) return res.status(200).json({ ok: true, ignorado: "sem refer\xEAncia NexumCell" });
    const forma = payment.billingType === "PIX" ? payment.pixAutomaticAuthorizationId ? "PIX Autom\xE1tico (Asaas)" : "PIX (Asaas)" : payment.billingType === "BOLETO" ? "Boleto (Asaas)" : payment.billingType === "CREDIT_CARD" ? "Cart\xE3o (Asaas)" : payment.billingType + " (Asaas)";
    await baixarParcela(alvo.vendaId, alvo.n, payment.value, forma, "Cobran\xE7a " + payment.id);
    try {
      const cfg = await config();
      if (brevoLigado() && cfg.brevoRecibo === "sim" && (cfg.brevoCanal || "nenhum") !== "nenhum") {
        const v = (await db.collection("vendas").doc(alvo.vendaId).get()).data() || {}, tel = (v.cliente?.telefones || [])[0];
        const valor = "R$ " + Number(payment.value).toFixed(2).replace(".", ","), nome = String(v.clienteNome || "").split(" ")[0];
        if (tel) await avisarCliente(tel, cfg.brevoCanal, {
          modelo: "recibo",
          params: { NOME: nome, VALOR: valor, PARCELA: `${alvo.n}/${(v.parcelas || []).length}` },
          texto: `${cfg.empresa || "NexumCell"}: ${nome}, recebemos ${valor} da parcela ${alvo.n}/${(v.parcelas || []).length}. Obrigado!`
        });
      }
    } catch (e) {
      console.error("recibo", e.message);
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ erro: e.message });
  }
}

// api/assistente.js
init_base();
var MODELO2 = process.env.GROQ_MODELO || "";
async function handler14(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const { token, pergunta, origem } = req.body || {};
    if (!token || !pergunta || String(pergunta).length > 500) return res.status(400).json({ erro: "pedido inv\xE1lido" });
    const chave = await chaveIA().catch(() => "") || process.env.GROQ_API_KEY || (await config()).iaChave || "";
    if (!chave) return res.status(200).json({ resposta: null });
    const s = await db.collection("aparelhos").doc(String(token)).get();
    if (!s.exists) return res.status(404).json({ erro: "contrato n\xE3o encontrado" });
    const ap = s.data();
    const parcelas = (ap.parcelas || []).map((p) => ({ n: p.n, vencimento: p.venc, valor: p.valor, pago: !!p.pago, valorHoje: p.pago ? 0 : encargos(p, ap) }));
    const contexto = {
      hoje: hoje(),
      loja: ap.lojaNome,
      telefoneLoja: origem === "app" ? void 0 : ap.lojaTelefone,
      chavePix: ap.chavePix,
      aparelho: `${ap.marca} ${ap.modelo}`,
      contrato: ap.vendaNumero,
      cliente: ap.clienteNome,
      descontoAntecipadoPct: ap.descontoPct,
      multaPct: ap.multaPct,
      jurosDiaPct: ap.moraDiaPct,
      quitado: !!ap.quitado,
      bloqueioTotalComDiasDeAtraso: ap.etapaTotalDias,
      limitacaoComDiasDeAtraso: ap.etapaParcialDias,
      parcelas
    };
    const r = await groqChat(chave, [
      { role: "system", content: origem === "app" ? "Voc\xEA \xE9 a assistente virtual da NexumCell dentro do app do cliente, no celular financiado. Responda em portugu\xEAs do Brasil, em texto simples, sem markdown, sem asteriscos e sem listas com s\xEDmbolos; no m\xE1ximo 4 frases curtas. Use s\xF3 os DADOS DO CONTRATO; nunca invente valores, datas, promo\xE7\xF5es ou regras e n\xE3o prometa descontos nem libera\xE7\xE3o. Valores sempre no formato R$ 0,00 e datas dd/mm/aaaa. Nunca cite telefone, WhatsApp, e-mail ou site. Caminhos que existem no app: aba Parcelas \u2192 Pagar com PIX ou Cart\xE3o ou boleto em cada parcela; aba Parcelas \u2192 Quitar com PIX; aba Parcelas \u2192 Atualizar; aba Contrato \u2192 Baixar contrato assinado e Mudar dia do vencimento; aba Suporte \u2192 Iniciar atendimento. O aparelho libera sozinho alguns minutos depois que o pagamento \xE9 confirmado. Se o caso precisar de uma pessoa (defeito, roubo, contesta\xE7\xE3o, pagamento que n\xE3o caiu depois de 30 minutos), diga para tocar em N\xE3o, logo abaixo da resposta, que a assistente chama a equipe." : "Voc\xEA \xE9 o assistente da loja de celulares parcelados NexumCell no portal do cliente. Responda em portugu\xEAs do Brasil, curto (at\xE9 3 frases), educado e s\xF3 com base nos DADOS DO CONTRATO. Nunca invente valores, datas, promo\xE7\xF5es ou regras. N\xE3o prometa descontos nem libera\xE7\xE3o. Se n\xE3o souber ou for algo que precisa de uma pessoa, oriente a falar com a loja pelo WhatsApp informado em telefoneLoja, exatamente como est\xE1 nos dados. Bot\xF5es que existem no portal: Pagar (gera PIX), Quitar com PIX, Mudar dia do vencimento, Meu aparelho deu defeito, Roubo/furto/perda, Meus dados (LGPD), Recibo." },
      { role: "system", content: "DADOS DO CONTRATO: " + JSON.stringify(contexto) },
      { role: "user", content: String(pergunta) }
    ], { temperatura: 0.2, max: 400, preferido: MODELO2 });
    return res.status(200).json({ resposta: r.texto || null });
  } catch (e) {
    console.error(e);
    return res.status(200).json({ resposta: null });
  }
}

// api/avisos.js
init_base();
init_brevo();

// api/cron.js
init_base();
init_saas();

// api/seguranca.js
init_base();
init_brevo();
var erro7 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var sha3 = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
async function codigo(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method !== "POST") throw erro7("use POST", 405);
    const idt = String(req.headers.authorization || "").replace("Bearer ", "");
    const u = await auth.verifyIdToken(idt).catch(() => null);
    if (!u) throw erro7("entre de novo", 401);
    const email = String(u.email || "").toLowerCase();
    const me = (await db.collection("users").doc(u.uid).get()).data() || {};
    const dono = email && email === String(process.env.DONO_EMAIL || "").toLowerCase();
    if (!dono && !["DONO", "FINANCEIRO"].includes(me.role)) throw erro7("sem permiss\xE3o", 403);
    const ref = db.collection("segredos").doc("codigo_" + u.uid);
    const b = req.body || {};
    if (b.acao === "enviar") {
      if (!brevoLigado()) throw erro7("O envio de e-mail (Brevo) n\xE3o est\xE1 configurado no servidor.", 503);
      const ant = (await ref.get()).data() || {};
      if (ant.enviadoEm && Date.now() - ant.enviadoEm < 45e3) throw erro7("Aguarde 1 minuto para pedir outro c\xF3digo.", 429);
      const c = String(1e5 + crypto.getRandomValues(new Uint32Array(1))[0] % 9e5);
      await ref.set({ hash: await sha3(u.uid + ":" + c), exp: Date.now() + 10 * 6e4, tentativas: 0, enviadoEm: Date.now() });
      await enviarEmail({
        para: email,
        assunto: `Seu c\xF3digo de acesso: ${c}`,
        titulo: "C\xF3digo de acesso",
        html: moldura("C\xF3digo de acesso", `Use este c\xF3digo para entrar no NexumCell:

${c}

Ele vale por 10 minutos.

Se n\xE3o foi voc\xEA, troque a sua senha agora.`).replace(`>${c}</p>`, `><b style="font-size:26px;letter-spacing:4px">${c}</b></p>`),
        texto: `Seu c\xF3digo de acesso NexumCell: ${c} (vale por 10 minutos).`
      });
      return res.json({ ok: true, email: email.replace(/^(.{2}).*(@.*)$/, "$1***$2") });
    }
    if (b.acao === "verificar") {
      const s = (await ref.get()).data();
      if (!s || s.exp < Date.now()) throw erro7("C\xF3digo vencido. Pe\xE7a outro.", 410);
      if ((s.tentativas || 0) >= 5) throw erro7("Muitas tentativas. Pe\xE7a outro c\xF3digo.", 429);
      if (s.hash !== await sha3(u.uid + ":" + String(b.codigo || "").trim())) {
        await ref.set({ tentativas: (s.tentativas || 0) + 1 }, { merge: true });
        throw erro7("C\xF3digo errado.", 403);
      }
      const ate = Date.now() + 12 * 36e5;
      await ref.set({ hash: "", exp: 0, usadoEm: Date.now() }, { merge: true });
      await db.collection("users").doc(u.uid).set({ verificadoAte: ate, verificadoEm: Date.now() }, { merge: true });
      await db.collection("logs").add({ acao: "Entrada confirmada com c\xF3digo por e-mail", alvo: u.uid, detalhe: email, por: me.nome || email, em: Date.now() });
      return res.json({ ok: true, ate });
    }
    throw erro7("a\xE7\xE3o inv\xE1lida");
  } catch (e) {
    res.status(e.status || 500).json({ erro: e.message });
  }
}
async function acordo(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method !== "POST") throw erro7("use POST", 405);
    const b = req.body || {}, tk = String(b.token || "");
    if (!/^[A-Za-z0-9_-]{10,60}$/.test(tk)) throw erro7("contrato inv\xE1lido");
    const cfg = await config();
    if (cfg.acordoCliente === "nao") throw erro7("Acordo pelo portal desligado. Fale com a loja.", 403);
    const ref = db.collection("aparelhos").doc(tk), snap2 = await ref.get();
    if (!snap2.exists) throw erro7("contrato n\xE3o encontrado", 404);
    const ap = snap2.data();
    if (ap.quitado || ["QUITADO", "CANCELADO"].includes(ap.status)) throw erro7("Contrato encerrado.");
    const h = hoje(), atraso = (ap.parcelas || []).filter((p) => !p.pago && p.venc < h);
    if (!atraso.length) throw erro7("N\xE3o h\xE1 parcelas em atraso.");
    if (ap.acordoPedidoEm && Date.now() - ap.acordoPedidoEm < 30 * 864e5) throw erro7("Voc\xEA j\xE1 pediu um acordo este m\xEAs. A loja vai entrar em contato.", 409);
    const max = Math.min(12, Math.max(2, +cfg.acordoMaxParcelas || 4)), n = Math.round(+b.parcelas || 0);
    if (n < 1 || n > max) throw erro7(`Escolha de 1 a ${max} parcelas.`);
    const valor = r2(atraso.reduce((s, p) => s + (+p.valor || 0), 0));
    const horas = Math.min(120, Math.max(0, +cfg.acordoLiberarHoras || 48)), agora = Date.now();
    const libera = cfg.acordoLiberar !== "nao" && horas > 0 && !ap.roubo;
    const pedRef = await db.collection("pedidos").add({
      tipo: "ACORDO",
      token: tk,
      vendaId: ap.vendaId || "",
      vendaNumero: ap.vendaNumero || 0,
      lojaId: ap.lojaId || "",
      lojaNome: ap.lojaNome || "",
      clienteNome: ap.clienteNome || "",
      marca: ap.marca || "",
      modelo: ap.modelo || "",
      imei: ap.imei || "",
      status: "ABERTO",
      criadoEm: agora,
      descricao: `Quer acertar ${atraso.length} parcela(s) em atraso (R$ ${valor.toFixed(2).replace(".", ",")}) em ${n}x.${b.obs ? " Obs.: " + String(b.obs).slice(0, 300) : ""}`,
      acordo: { parcelas: n, valorAtraso: valor, qtdAtraso: atraso.length, liberadoAte: libera ? agora + horas * 36e5 : 0 }
    });
    await ref.set({ acordoPedidoEm: agora, ...libera ? { liberadoAte: agora + horas * 36e5, modoPor: "Pedido de acordo pelo portal", modoMotivo: `Liberado ${horas} h enquanto a loja formaliza o acordo` } : {} }, { merge: true });
    if (libera) await pushAparelho(tk).catch(() => {
    });
    let entrada = null;
    try {
      entrada = await cobrarEntradaAcordo(cfg, ap, tk, pedRef, valor, n);
    } catch (e) {
      console.error("acordo: cobran\xE7a da entrada", e.message);
    }
    res.json({ ok: true, liberadoAte: libera ? agora + horas * 36e5 : 0, horas: libera ? horas : 0, entrada });
  } catch (e) {
    res.status(e.status || 500).json({ erro: e.message });
  }
}
// Entrada do acordo pelo PIX (novidade 15). O cliente paga a entrada no app; quando o Asaas confirma, o aparelho fica
// liberado por alguns dias enquanto a loja formaliza o acordo. As parcelas novas continuam sendo criadas pela loja.
var pctEntradaAcordo = (cfg) => Math.min(80, Math.max(0, Number(cfg.acordoEntradaPct) || 0));
async function cobrarEntradaAcordo(cfg, ap, tk, pedRef, valorAtraso, parcelas) {
  const pct2 = pctEntradaAcordo(cfg), valor = r2(valorAtraso * pct2 / 100);
  if (!pct2 || !(valor >= 5) || ap.roubo || !ap.vendaId || !await asaasLigadoSrv()) return null;
  const v = (await db.collection("vendas").doc(String(ap.vendaId)).get()).data();
  if (!v) return null;
  const cli = await clienteAsaas(v), venc = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  const cob = await asaas("/payments", { method: "POST", body: JSON.stringify({
    customer: cli.id,
    billingType: "PIX",
    value: valor,
    dueDate: venc,
    externalReference: "acordo:" + pedRef.id,
    description: `NexumCell \xB7 entrada do acordo do contrato n\xBA ${v.numero || ""} \xB7 ${parcelas}x do restante \xB7 pagador ${v.clienteNome || ""}`.slice(0, 500)
  }) });
  let copia = "";
  try {
    copia = (await asaas(`/payments/${cob.id}/pixQrCode`)).payload || "";
  } catch (e) {
  }
  const ent = { pedidoId: pedRef.id, asaasId: cob.id, valor, pct: pct2, link: cob.invoiceUrl || "", copiaECola: copia, venc, status: "PENDENTE", criadaEm: Date.now() };
  const atual = (await pedRef.get()).data()?.acordo || { parcelas, valorAtraso };
  await pedRef.set({ acordo: { ...atual, entrada: ent } }, { merge: true });
  await db.collection("aparelhos").doc(tk).set({ acordoEntrada: ent }, { merge: true });
  return ent;
}
async function acordoEntradaPaga(payment) {
  const pedidoId = String(payment.externalReference || "").slice(7), pref = db.collection("pedidos").doc(pedidoId), ped = (await pref.get()).data();
  if (!ped || ped.tipo !== "ACORDO") return { ignorado: "pedido n\xE3o encontrado" };
  const ent = ped.acordo?.entrada || {};
  if (ent.pagaEm) return { repetido: true };
  const cfg = await config(), agora = Date.now(), valor = r2(Number(payment.value) || ent.valor || 0);
  const dias = Math.min(15, Math.max(1, Number(cfg.acordoLiberarPagoDias) || 7));
  const paga = { ...ent, status: "PAGA", pagaEm: agora, valorPago: valor, asaasId: payment.id || ent.asaasId };
  await pref.set({ acordo: { ...ped.acordo, entrada: paga } }, { merge: true });
  const aref = db.collection("aparelhos").doc(String(ped.token)), ap = (await aref.get()).data() || {};
  const encerrado = ap.quitado || ["QUITADO", "CANCELADO"].includes(ap.status);
  const libera = !ap.roubo && !encerrado, ate = Math.max(Number(ap.liberadoAte) || 0, agora + dias * 864e5);
  await aref.set({ acordoEntrada: paga, ...libera ? { liberadoAte: ate, modoPor: "Entrada do acordo paga pelo PIX", modoMotivo: `Liberado por ${dias} dia(s) enquanto a loja formaliza o acordo` } : {} }, { merge: true });
  if (libera) await pushAparelho(ped.token).catch(() => {
  });
  if (libera) await avisoApp(String(ped.token), "liberacao", "Aparelho liberado", `Recebemos a entrada do acordo (${brl(valor)}). Seu aparelho est\xE1 liberado por ${dias} dia(s) enquanto a loja formaliza o acordo.`, "acordo_" + pedidoId).catch(() => {
  });
  let v = null;
  if (ped.vendaId) {
    const vref = db.collection("vendas").doc(String(ped.vendaId));
    v = (await vref.get()).data() || null;
    if (v) await vref.set({ acordoEntradaPix: { pedidoId, valor, pagaEm: agora, data: hoje(), asaasId: paga.asaasId, usada: false } }, { merge: true });
  }
  const valorTxt = "R$ " + valor.toFixed(2).replace(".", ",");
  const texto = `${ped.clienteNome || "Cliente"} pagou ${valorTxt} de entrada do acordo pelo PIX (contrato n\xBA ${ped.vendaNumero || ""}). ${libera ? `O aparelho ficou liberado por ${dias} dia(s).` : "O aparelho n\xE3o foi liberado (roubo ou contrato encerrado)."} Feche o acordo em Renegociar: a entrada j\xE1 vem preenchida.`;
  await db.collection("notificacoes").add({ para: "DONO", tipo: "ACORDO", em: agora, lida: false, titulo: "Entrada do acordo paga", texto, ...ped.vendaId ? { vendaId: ped.vendaId } : {} }).catch(() => {
  });
  await db.collection("logs").add({ em: agora, acao: "Entrada do acordo paga pelo PIX", alvo: ped.vendaId || ped.token, det: texto.slice(0, 500), por: "Asaas" }).catch(() => {
  });
  const tel = v?.cliente?.telefones?.[0];
  if (tel) await whats(tel, `*NexumCell \xB7 Entrada do acordo recebida*

Recebemos ${valorTxt} de entrada do seu acordo. ${libera ? `O seu celular ficou liberado por ${dias} dia(s) enquanto a loja confirma as parcelas com voc\xEA.` : "A loja vai falar com voc\xEA para confirmar as parcelas."}`, "Suporte NexumCell").catch(() => {
  });
  return { ok: true, liberado: libera };
}
var COLECOES = ["config", "users", "lojas", "empresas", "clientes", "vendas", "aparelhos", "catalogo", "estoque", "listanegra", "metas", "cobrancas", "caixas", "pedidos", "seminovos", "chamados", "despesas", "comissoesPagas", "retornos", "atendimentos", "ajuda"];
var semFotos = (o) => JSON.parse(JSON.stringify(o, (k, v) => typeof v === "string" && v.startsWith("data:") && v.length > 2e3 ? "[foto]" : v));
// cópia de segurança no Cloudflare R2 (binding BACKUP), com fotos e cifrada com a senha BACKUP_SENHA (AES-GCM).
// A noite começa a cópia do dia; a rotina de 15 em 15 minutos continua de onde parou, poucas páginas por vez.
var COPIA_SUB = ["msgs", "partes", "interno", "mensagens"];
var copiaEstado = () => db.collection("estadoServidor").doc("copiaNuvem");
var copiaBucket = () => globalThis.__ligacoes?.BACKUP || null;
var copiaDias = () => Math.max(3, Math.min(365, Number(process.env.BACKUP_DIAS) || 30));
async function copiaCifrar(bytes, senha) {
  const sal = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const base2 = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "HKDF", false, ["deriveKey"]);
  const chave = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: sal, info: new TextEncoder().encode("nexumcell-copia-v1") }, base2, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const cif = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, chave, bytes));
  const out = new Uint8Array(4 + 16 + 12 + cif.length);
  out.set(new TextEncoder().encode("NXB1"), 0);
  out.set(sal, 4);
  out.set(iv, 20);
  out.set(cif, 32);
  return out;
}
async function copiaGz(obj) {
  const bruto = new TextEncoder().encode(JSON.stringify(obj));
  return new Uint8Array(await new Response(new Blob([bruto]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
}
async function copiaColecoes() {
  const ids = [];
  let pageToken = "";
  for (let i = 0; i < 20; i++) {
    const j = await rest(raiz() + ":listCollectionIds", { method: "POST", body: JSON.stringify({ pageSize: 300, ...pageToken ? { pageToken } : {} }) });
    ids.push(...j.collectionIds || []);
    pageToken = j.nextPageToken || "";
    if (!pageToken) break;
  }
  return [...new Set(ids)].sort().map((c) => ({ c, grupo: false })).concat(COPIA_SUB.map((c) => ({ c, grupo: true })));
}
async function copiaAvisar(titulo, texto, cfg, email) {
  await db.collection("notificacoes").doc("copia-nuvem").set({ tipo: "COPIA", para: "DONO", em: Date.now(), lida: true, titulo, texto }, { merge: true }).catch(() => {
  });
  await db.collection("logs").add({ em: Date.now(), acao: titulo, alvo: "copia", det: texto.slice(0, 500), por: "Sistema" }).catch(() => {
  });
  if (email && brevoLigado()) {
    const para = [process.env.DONO_EMAIL, ...String(cfg?.backupEmail || "").split(/[,; ]+/)].map((x) => String(x || "").trim()).filter((x) => /@/.test(x));
    if (para.length) await enviarEmail({ para: [...new Set(para)], assunto: titulo, titulo, texto }).catch((e) => console.error("copia e-mail", e.message));
  }
}
// sem o R2 ligado: manda pelo e-mail como antes, mas cifrado com a senha (e sem as fotos, pelo limite do e-mail)
async function copiaPorEmailCifrada(cfg) {
  const senha = process.env.BACKUP_SENHA || "";
  if (!senha || !brevoLigado()) {
    await copiaAvisar("C\xF3pia de seguran\xE7a desligada", "A c\xF3pia de seguran\xE7a de hoje n\xE3o foi feita: falta ligar o Cloudflare R2 (binding BACKUP) e a senha BACKUP_SENHA no servidor. Veja o passo a passo no LEIA-ME.", cfg, false);
    return { backup: "sem R2 e sem senha: n\xE3o feita" };
  }
  const dados = { geradoEm: (/* @__PURE__ */ new Date()).toISOString(), colecoes: {} };
  for (const { c, grupo } of await copiaColecoes()) {
    if (grupo) continue;
    try {
      dados.colecoes[c] = (await db.collection(c).get()).docs.map((d) => semFotos({ id: d.id, ...d.data() }));
    } catch (e) {
      dados.colecoes[c] = { erro: e.message };
    }
  }
  const cif = await copiaCifrar(await copiaGz(dados), senha);
  if (cif.length > 7 * 1024 * 1024) {
    await copiaAvisar("C\xF3pia de seguran\xE7a grande demais para e-mail", "A c\xF3pia passou de 7 MB e n\xE3o cabe no e-mail. Ligue o Cloudflare R2 (binding BACKUP) para guardar a c\xF3pia completa, com as fotos.", cfg, true);
    return { backup: "grande demais para e-mail" };
  }
  let bin = "";
  for (let i = 0; i < cif.length; i += 32768) bin += String.fromCharCode(...cif.subarray(i, i + 32768));
  const para = [process.env.DONO_EMAIL, ...String(cfg.backupEmail || "").split(/[,; ]+/)].map((x) => String(x || "").trim()).filter((x) => /@/.test(x));
  const total = Object.values(dados.colecoes).reduce((s, l) => s + (Array.isArray(l) ? l.length : 0), 0);
  await enviarEmail({
    para: [...new Set(para)],
    assunto: `C\xF3pia de seguran\xE7a NexumCell ${hoje()}`,
    titulo: "C\xF3pia de seguran\xE7a di\xE1ria (com senha)",
    texto: `Segue em anexo a c\xF3pia dos dados do sistema (${total} registros, sem as fotos), protegida com a senha da c\xF3pia.

Para abrir, use a p\xE1gina abrir-copia.html e a senha. Sem a senha ningu\xE9m consegue ler o arquivo.`,
    anexos: [{ name: `nexumcell-copia-${hoje()}.nxb`, content: btoa(bin) }]
  });
  return { backup: total + " registros (e-mail com senha)" };
}
async function copiaIniciar(cfg) {
  if (cfg.backupAuto === "nao") return { backup: "desligado" };
  const bk = copiaBucket();
  if (!bk) return copiaPorEmailCifrada(cfg);
  if (!process.env.BACKUP_SENHA) {
    await copiaAvisar("C\xF3pia de seguran\xE7a parada", "O Cloudflare R2 est\xE1 ligado, mas falta a senha BACKUP_SENHA no servidor. Sem ela a c\xF3pia n\xE3o \xE9 feita.", cfg, true);
    return { backup: "falta BACKUP_SENHA" };
  }
  const ant = (await copiaEstado().get()).data();
  const dia = hoje();
  if (ant?.dia === dia) return { backup: "j\xE1 iniciada hoje" };
  if (ant && !ant.fim) await copiaAvisar("C\xF3pia de seguran\xE7a n\xE3o terminou", `A c\xF3pia de ${ant.dia} n\xE3o terminou a tempo (${ant.docs || 0} registros guardados). Se acontecer de novo, aumente BACKUP_PAGINAS ou passe o Workers para o plano pago.`, cfg, true);
  const fila = await copiaColecoes();
  await copiaEstado().set({ dia, iniciadaEm: Date.now(), fila, i: 0, cursor: "", parte: 0, docs: 0, bytes: 0, arquivos: 0, porColecao: {}, fim: false, erro: "" });
  return { backup: "iniciada", ...await copiaContinuar(cfg) };
}
async function copiaContinuar(cfg) {
  const bk = copiaBucket(), senha = process.env.BACKUP_SENHA || "";
  if (!bk || !senha) return {};
  const est = (await copiaEstado().get()).data();
  if (!est || est.fim) return {};
  const lote = Math.max(20, Math.min(500, Number(process.env.BACKUP_LOTE) || 40)), paginas = Math.max(1, Math.min(200, Number(process.env.BACKUP_PAGINAS) || 6));
  const pre = raiz() + "/";
  let feitas = 0;
  try {
    while (feitas < paginas && est.i < est.fila.length) {
      const { c, grupo } = est.fila[est.i];
      const q = { from: [{ collectionId: c, allDescendants: grupo }], orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }], limit: lote };
      if (est.cursor) q.startAt = { values: [{ referenceValue: est.cursor }], before: false };
      const resp = await rest(raiz() + ":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: q }) });
      const docs = (resp || []).map((x) => x.document).filter(Boolean);
      feitas++;
      const guardar = docs.filter((d) => !grupo || d.name.slice(pre.length).split("/").length > 2).map((d) => ({ p: d.name.slice(pre.length), f: d.fields || {}, u: d.updateTime || "" }));
      if (guardar.length) {
        est.parte++;
        const cif = await copiaCifrar(await copiaGz({ v: 1, colecao: c, grupo, parte: est.parte, docs: guardar }), senha);
        await bk.put(`copias/${est.dia}/${grupo ? "sub-" : ""}${c}/${String(est.parte).padStart(5, "0")}.nxb`, cif);
        est.docs += guardar.length;
        est.bytes += cif.length;
        est.arquivos++;
        est.porColecao[(grupo ? "sub-" : "") + c] = (est.porColecao[(grupo ? "sub-" : "") + c] || 0) + guardar.length;
      }
      if (docs.length < lote) {
        est.i++;
        est.cursor = "";
      } else est.cursor = docs[docs.length - 1].name;
    }
  } catch (e) {
    est.erro = String(e.message).slice(0, 300);
    await copiaEstado().set(est);
    return { copia: "erro: " + est.erro };
  }
  if (est.i >= est.fila.length) {
    est.fim = true;
    est.terminouEm = Date.now();
    est.erro = "";
    await bk.put(`copias/${est.dia}/manifesto.json`, JSON.stringify({ dia: est.dia, iniciadaEm: est.iniciadaEm, terminouEm: est.terminouEm, docs: est.docs, bytes: est.bytes, arquivos: est.arquivos, porColecao: est.porColecao, formato: "NXB1 (AES-GCM 256, chave HKDF-SHA256 da senha) sobre JSON em gzip" }, null, 1), { httpMetadata: { contentType: "application/json" } });
    let apagadas = 0;
    try {
      apagadas = await copiaLimpar(bk);
    } catch (e) {
      console.error("copia limpar", e.message);
    }
    await copiaEstado().set(est);
    const mb = (est.bytes / 1048576).toFixed(1).replace(".", ",");
    await copiaAvisar("C\xF3pia de seguran\xE7a feita", `C\xF3pia de ${est.dia} guardada no Cloudflare R2: ${est.docs} registros, com as fotos, ${mb} MB, protegida com senha. Ficam guardadas as c\xF3pias dos \xFAltimos ${copiaDias()} dias${apagadas ? ` (${apagadas} arquivo(s) antigo(s) apagado(s))` : ""}.`, cfg || await config(), (cfg || await config()).backupAviso !== "nao");
    return { copia: "terminou", docs: est.docs };
  }
  await copiaEstado().set(est);
  return { copia: `parte ${est.parte}, ${est.docs} registros` };
}
async function copiaLimpar(bk) {
  const limite = new Date(Date.now() - copiaDias() * 864e5).toISOString().slice(0, 10);
  const l = await bk.list({ prefix: "copias/", delimiter: "/" });
  let apagadas = 0;
  for (const pre of l.delimitedPrefixes || []) {
    const dia = pre.slice(7, 17);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia >= limite) continue;
    let cursor;
    for (let i = 0; i < 20; i++) {
      const r = await bk.list({ prefix: pre, cursor, limit: 1e3 });
      const chaves = r.objects.map((o) => o.key);
      if (chaves.length) {
        await bk.delete(chaves);
        apagadas += chaves.length;
      }
      if (!r.truncated) break;
      cursor = r.cursor;
    }
  }
  return apagadas;
}
async function backupRotina(cfg) {
  return copiaIniciar(cfg);
}

// api/instalacao.js
init_base();
var erro8 = (m, s = 400) => Object.assign(new Error(m), { status: s });
function travaConfirmada(ck, cfg) {
  if (!ck || !ck.em) return false;
  if (ck.imeiConfere === false) return false;
  if (ck.deviceOwner === true) return true;
  return ck.modo === "link" && ck.adminAtivo === true && cfg.instalacaoLink !== "nao";
}
async function concluirVenda(vendaId, por) {
  const ref = db.collection("vendas").doc(vendaId), snap2 = await ref.get();
  if (!snap2.exists) throw erro8("venda n\xE3o encontrada", 404);
  const v = snap2.data();
  if (v.status === "ATIVA") return { ja: true };
  if (v.status !== "INSTALANDO") throw erro8("a venda n\xE3o est\xE1 aguardando a trava");
  if (!v.aparelhoToken) throw erro8("venda sem trava gerada");
  const ap = (await db.collection("aparelhos").doc(v.aparelhoToken).get()).data() || {};
  const cfg = await config();
  if (!travaConfirmada(ap.checkin, cfg)) throw erro8("o aparelho ainda n\xE3o confirmou a trava", 409);
  const agora = Date.now();
  await ref.set({ status: "ATIVA", instaladoEm: agora, instalacao: { ...v.instalacao || {}, falha: null, concluidaEm: agora, concluidaPor: por } }, { merge: true });
  if (v.aparelho?.estoqueId) await db.collection("estoque").doc(v.aparelho.estoqueId).set({ status: "VENDIDO", vendaId, vendidoEm: agora }, { merge: true }).catch(() => {
  });
  await db.collection("logs").add({ em: agora, acao: "Trava instalada \u2014 venda conclu\xEDda", alvo: vendaId, detalhe: `IMEI ${ap.checkin?.imei || ""} \xB7 ${por}`, nome: por });
  return { ok: true };
}
async function instalacoesRotina() {
  const vs = (await db.collection("vendas").where("status", "==", "INSTALANDO").get()).docs;
  let n = 0;
  for (const d of vs) {
    try {
      const r = await concluirVenda(d.id, "rotina autom\xE1tica");
      if (r.ok) n++;
    } catch (e) {
    }
  }
  return n;
}
async function handler15(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method !== "POST") throw erro8("use POST", 405);
    const eu = await exigirEquipe(req);
    const id = String(req.body?.vendaId || "");
    const v = (await db.collection("vendas").doc(id).get()).data();
    if (!v) throw erro8("venda n\xE3o encontrada", 404);
    if (eu.role === "VENDEDOR" && v.vendedorUid !== eu.uid) throw erro8("sem permiss\xE3o", 403);
    if (eu.role === "GERENTE" && v.lojaId !== eu.lojaId) throw erro8("sem permiss\xE3o", 403);
    res.json(await concluirVenda(id, eu.nome || eu.role));
  } catch (e) {
    res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/negativacao.js
init_base();
var diasEntre = (a, b) => Math.round((/* @__PURE__ */ new Date(b + "T12:00:00Z") - /* @__PURE__ */ new Date(a + "T12:00:00Z")) / 864e5);
var ATIVAS = ["PENDING", "AWAITING_APPROVAL", "AWAITING_CANCELLATION", "PROCESSED", "PAID", "PARTIALLY_PAID"];
async function negativacaoRotina(cfg) {
  if (!await asaasLigadoSrv().catch(() => false)) return { negativacao: "Asaas desligado" };
  const r = { pedidas: 0, canceladas: 0, erros: [] }, h = hoje();
  const negs = (await db.collection("vendas").where("negativacao.status", "in", ["PENDING", "AWAITING_APPROVAL", "PROCESSED", "PAID", "PARTIALLY_PAID"]).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  for (const v of negs) {
    const n = v.negativacao, p = (v.parcelas || []).find((x) => x.n === n.parcela);
    const pagou = v.status === "QUITADA" || p && p.pago || v.status === "CANCELADA";
    if (!pagou) continue;
    try {
      if (p && p.pago && p.forma && !/asaas/i.test(String(p.por || "")) && p.asaasId) {
        try {
          await asaas(`/payments/${p.asaasId}/receiveInCash`, { method: "POST", body: JSON.stringify({ paymentDate: p.pagoEm || h, value: p.valorPago || p.valor, notifyCustomer: false }) });
        } catch (e) {
        }
      }
      try {
        await asaas(`/paymentDunnings/${n.id}/cancel`, { method: "POST" });
      } catch (e) {
        if (!/already|cancel|not.?found|404/i.test(e.message)) throw e;
      }
      await db.collection("vendas").doc(v.id).set({ negativacao: { ...n, status: "CANCELADA", canceladaEm: Date.now(), motivo: "pagamento recebido" } }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: "Negativa\xE7\xE3o retirada (pagou)", alvo: v.id, det: `parcela ${n.parcela}`, por: "Rotina autom\xE1tica" });
      r.canceladas++;
    } catch (e) {
      r.erros.push(`${v.numero}: ${e.message}`);
    }
  }
  if (cfg.negativarAuto !== "sim") return r;
  const dias6 = Math.max(30, Number(cfg.negativarDias) || 60), max = Math.max(1, Number(cfg.negativarMax) || 10);
  const ativas = (await db.collection("vendas").where("status", "==", "ATIVA").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const alvo = ativas.map((v) => ({ v, p: (v.parcelas || []).filter((x) => !x.pago && x.venc < h).sort((a, b) => a.venc < b.venc ? -1 : 1)[0] })).filter(({ v, p }) => p && diasEntre(p.venc, h) >= dias6 && !(v.negativacao && ATIVAS.includes(v.negativacao.status)) && !v.naoNegativar && !(v.acordo && v.acordo.status !== "QUEBRADO") && !(v.liberadoAte && v.liberadoAte > Date.now())).sort((a, b) => a.p.venc < b.p.venc ? -1 : 1).slice(0, max);
  for (const { v, p } of alvo) {
    try {
      let parc = p;
      if (!parc.asaasId) {
        await gerarCobrancas(v.id);
        const v2 = (await db.collection("vendas").doc(v.id).get()).data();
        parc = (v2.parcelas || []).find((x) => x.n === p.n) || p;
      }
      if (!parc.asaasId) throw new Error("parcela sem cobran\xE7a no Asaas");
      await pedirNegativacao(v, parc, "Rotina autom\xE1tica");
      await db.collection("logs").add({ em: Date.now(), acao: "Negativa\xE7\xE3o pedida (autom\xE1tica)", alvo: v.id, det: `parcela ${p.n} \xB7 ${diasEntre(p.venc, h)} dias de atraso`, por: "Rotina autom\xE1tica" });
      r.pedidas++;
    } catch (e) {
      r.erros.push(`${v.numero}: ${e.message}`);
    }
  }
  return r;
}

// api/fidelidade.js
init_base();
var ENCERRADAS = ["CANCELADA", "REPROVADA", "RASCUNHO"];
async function cashbackRotina(cfg) {
  if (cfg.cashbackAtivo !== "sim") return { cashback: "desligado" };
  let desde = cfg.cashbackDesde;
  if (!desde) {
    desde = hoje();
    await db.collection("config").doc("sistema").set({ cashbackDesde: desde }, { merge: true });
  }
  const pct2 = Math.min(10, Math.max(0, Number(cfg.cashbackPct) || 0));
  const vendas = (await db.collection("vendas").where("status", "in", ["ATIVA", "QUITADA", "INSTALANDO", "APROVADA", "AGUARDANDO_ENTRADA", "RETOMADA"]).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const por = {};
  for (const v of vendas) {
    const cpf = String(v.clienteCpf || "").replace(/\D/g, "");
    if (cpf.length !== 11) continue;
    const o = por[cpf] ||= { ganho: 0, usado: 0, tokens: [] };
    if (!ENCERRADAS.includes(v.status)) o.usado += Number(v.cashbackUsado) || 0;
    if (v.status === "RETOMADA") continue;
    for (const p of v.parcelas || []) {
      if (p.pago && p.pagoEm && p.pagoEm <= p.venc && p.pagoEm >= desde && !p.acordo && p.forma !== "Entrada do acordo") o.ganho += Math.min(+(p.valorPago ?? p.valor) || 0, +p.valor || 0) * pct2 / 100;
    }
    if (v.aparelhoToken && ["ATIVA", "QUITADA"].includes(v.status)) o.tokens.push(v.aparelhoToken);
  }
  let n = 0;
  for (const [cpf, o] of Object.entries(por)) {
    if (!o.ganho && !o.usado) continue;
    const c = { saldo: r2(Math.max(0, o.ganho - o.usado)), ganho: r2(o.ganho), usado: r2(o.usado), pct: pct2, em: Date.now() };
    await db.collection("clientes").doc(cpf).set({ cashback: c }, { merge: true });
    for (const tk of o.tokens) await db.collection("aparelhos").doc(tk).set({ cashback: { saldo: c.saldo, pct: pct2 } }, { merge: true }).catch(() => {
    });
    n++;
  }
  return { clientes: n };
}
async function aniversarioRotina(cfg) {
  if (cfg.aniversarioAtivo === "nao") return { aniversario: "desligado" };
  const h = hoje(), ano = +h.slice(0, 4), md = h.slice(5);
  const bissexto = ano % 4 === 0 && ano % 100 !== 0 || ano % 400 === 0;
  const fazHoje = (nasc) => {
    const m = String(nasc || "").slice(5, 10);
    return m === md || !bissexto && m === "02-29" && md === "02-28";
  };
  const desc = Math.max(0, Number(cfg.aniversarioDesconto) || 0);
  const vendas = (await db.collection("vendas").where("status", "==", "ATIVA").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const feitos = /* @__PURE__ */ new Set();
  let n = 0;
  for (const v of vendas) {
    const cpf = String(v.clienteCpf || "");
    if (!fazHoje(v.cliente?.nasc) || v.aniversarioAno === ano || feitos.has(cpf)) continue;
    feitos.add(cpf);
    const nome = String(v.clienteNome || "").split(" ")[0];
    let descontoAplicado = 0;
    try {
      if (desc > 0) {
        const parcelas = [...v.parcelas || []], i = parcelas.findIndex((p) => !p.pago && p.venc >= h);
        if (i >= 0) {
          const p = parcelas[i], novo = r2(Math.max(0, p.valor - desc));
          if (p.asaasId) await asaas("/payments/" + p.asaasId, { method: "PUT", body: JSON.stringify({ value: novo, dueDate: p.venc }) });
          parcelas[i] = { ...p, valor: novo, descontoAniversario: r2(p.valor - novo), ...p.asaasId ? { asaasValor: novo } : {} };
          await db.collection("vendas").doc(v.id).update({ parcelas });
          if (v.aparelhoToken) await db.collection("aparelhos").doc(v.aparelhoToken).set({ parcelas: parcelas.map(paraAparelho) }, { merge: true });
          descontoAplicado = r2(p.valor - novo);
        }
      }
      const msg = `Feliz anivers\xE1rio, ${nome}! A ${cfg.empresa || "NexumCell"} deseja um ano incr\xEDvel para voc\xEA.` + (descontoAplicado ? ` De presente, sua pr\xF3xima parcela ficou R$ ${descontoAplicado.toFixed(2).replace(".", ",")} mais barata.` : "");
      if (v.aparelhoToken) {
        await db.collection("aparelhos").doc(v.aparelhoToken).set({ aniversario: { ano, dia: h, msg, desconto: descontoAplicado } }, { merge: true });
        await pushNotificacao(v.aparelhoToken, `Feliz anivers\xE1rio, ${nome}!`, msg).catch(() => {
        });
      }
      await db.collection("vendas").doc(v.id).set({ aniversarioAno: ano }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: "Anivers\xE1rio do cliente", alvo: v.id, det: descontoAplicado ? `desconto de R$ ${descontoAplicado} na parcela` : "mensagem enviada", por: "Rotina autom\xE1tica" });
      n++;
    } catch (e) {
      console.error("aniversario", v.id, e.message);
    }
  }
  return { aniversarios: n };
}
async function posVendaRotina(cfg) {
  if (cfg.posVenda === "nao") return { posVenda: "desligado" };
  const agora = Date.now(), vendas = (await db.collection("vendas").where("status", "==", "ATIVA").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  let n = 0;
  for (const v of vendas) {
    const ini = v.ativadaEm || v.entradaPaga?.em || v.assinadoEm || 0, d = (agora - ini) / 864e5;
    if (!ini || v.posVendaEm || d < 3 || d > 10 || !v.aparelhoToken) continue;
    try {
      const nome = String(v.clienteNome || "").split(" ")[0], loja = v.lojaNome || cfg.empresa || "NexumCell";
      const msg = `${nome}, tudo certo com o seu aparelho novo? Qualquer d\xFAvida ou defeito, fale com a ${loja} pelo portal. Pagando em dia voc\xEA ganha limite para a pr\xF3xima compra.`;
      await pushNotificacao(v.aparelhoToken, "Como est\xE1 o seu aparelho?", msg).catch(() => {
      });
      await db.collection("vendas").doc(v.id).set({ posVendaEm: agora }, { merge: true });
      n++;
    } catch (e) {
      console.error("posvenda", v.id, e.message);
    }
  }
  return { posVenda: n };
}

// api/relatorio-semanal.js
init_base();
init_brevo();
var diasEntre2 = (a, b) => Math.round((/* @__PURE__ */ new Date(b + "T12:00:00Z") - /* @__PURE__ */ new Date(a + "T12:00:00Z")) / 864e5);
var brl4 = (n) => "R$ " + (Number(n) || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
async function relatorioSemanal(cfg, forcar = false) {
  if (cfg.relSemanal === "nao") return { relatorioSemanal: "desligado" };
  const h = hoje();
  if (!forcar && (/* @__PURE__ */ new Date(h + "T12:00:00Z")).getUTCDay() !== 1) return { relatorioSemanal: "n\xE3o \xE9 segunda" };
  if (!brevoLigado()) return { relatorioSemanal: "sem e-mail configurado" };
  const marca = await db.collection("notificacoes").doc("relsemanal-" + h).get();
  if (marca.exists && !forcar) return { relatorioSemanal: "j\xE1 enviado hoje" };
  const vendas = (await db.collection("vendas").where("status", "==", "ATIVA").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const lojas = {};
  for (const v of vendas) {
    const atr = (v.parcelas || []).filter((p) => !p.pago && p.venc < h);
    if (!atr.length) continue;
    const dias6 = Math.max(...atr.map((p) => diasEntre2(p.venc, h))), devido = r2(atr.reduce((s, p) => s + encargos(p, cfg), 0));
    (lojas[v.lojaId] ||= []).push({ v, dias: dias6, devido, n: atr.length });
  }
  const gerentes = (await db.collection("users").where("role", "==", "GERENTE").get()).docs.map((d) => d.data()).filter((u) => u.ativo !== false && u.email);
  const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  let enviados = 0;
  for (const [lojaId, l] of Object.entries(lojas)) {
    const para = gerentes.filter((u) => u.lojaId === lojaId);
    if (!para.length) continue;
    l.sort((a, b) => b.dias - a.dias);
    const nome = l[0].v.lojaNome || "loja", total = r2(l.reduce((s, x) => s + x.devido, 0));
    const csv = "\uFEFF" + [
      ["Contrato", "Cliente", "Telefone", "Aparelho", "IMEI", "Parcelas em atraso", "Dias de atraso", "Valor devido"].map(q).join(";"),
      ...l.map((x) => [x.v.numero, q(x.v.clienteNome), q((x.v.cliente?.telefones || []).join(" / ")), q(`${x.v.aparelho?.marca || ""} ${x.v.aparelho?.modelo || ""}`), q(x.v.aparelho?.imei || ""), x.n, x.dias, String(x.devido).replace(".", ",")].join(";"))
    ].join("\r\n");
    const texto = `Bom dia! Esta \xE9 a lista da semana dos clientes da ${nome} com parcelas em atraso: ${l.length} contrato(s), ${brl4(total)} no total.

` + l.slice(0, 60).map((x) => `\u2022 N\xBA ${x.v.numero} \xB7 ${x.v.clienteNome} \xB7 ${(x.v.cliente?.telefones || [])[0] || ""} \xB7 ${x.dias} dia(s) \xB7 ${brl4(x.devido)}`).join("\n") + (l.length > 60 ? `
\u2026 e mais ${l.length - 60} na planilha anexada.` : "") + `

Cobre cada cliente e registre o contato na Fila de cobran\xE7a do portal. A planilha completa est\xE1 anexada.

${cfg.empresa || "NexumCell"}`;
    for (const u of para) {
      try {
        await enviarEmail({ para: u.email, assunto: `Clientes para cobrar esta semana \u2014 ${nome}`, titulo: `Clientes para cobrar \u2014 ${nome}`, texto, anexos: [{ name: `cobrar-${h}.csv`, content: Buffer.from(csv, "utf8").toString("base64") }] });
        enviados++;
      } catch (e) {
        console.error("relsemanal", u.email, e.message);
      }
    }
  }
  await db.collection("notificacoes").doc("relsemanal-" + h).set({ tipo: "REL_SEMANAL", para: "DONO", em: Date.now(), enviados, lojas: Object.keys(lojas).length, lida: true });
  return { relatorioSemanal: enviados };
}
async function relatorioTrava(cfg, forcar = false) {
  const h = hoje();
  if (!forcar && (/* @__PURE__ */ new Date(h + "T12:00:00Z")).getUTCDay() !== 1) return { relTrava: "n\xE3o \xE9 segunda" };
  const marca = db.collection("notificacoes").doc("reltrava-" + h);
  if (!forcar && (await marca.get()).exists) return { relTrava: "j\xE1 enviado hoje" };
  const aps = (await db.collection("aparelhos").where("status", "==", "ATIVO").get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((a) => !a.quitado && !a.semTrava);
  const ck = (a) => a.checkin || {}, agora = Date.now(), n = (a) => `n\xBA ${a.vendaNumero || "\u2014"} \xB7 ${a.clienteNome || ""} \xB7 ${a.lojaNome || ""}`;
  const grupos = [
    ["Vulner\xE1veis a reset (FRP desligado)", aps.filter((a) => ck(a).deviceOwner && ck(a).frpOk === false)],
    ["Instalados por link (sem prote\xE7\xE3o contra formata\xE7\xE3o)", aps.filter((a) => ck(a).em && ck(a).deviceOwner === false)],
    ["Poss\xEDvel formata\xE7\xE3o (desligou e n\xE3o voltou)", aps.filter((a) => ck(a).desligadoEm && ck(a).desligadoEm >= (ck(a).em || 0) - 6e4 && agora - ck(a).desligadoEm > 864e5)],
    ["IMEI n\xE3o confere com o contrato", aps.filter((a) => ck(a).imeiConfere === false)],
    ["Sem sinal h\xE1 mais de 5 dias", aps.filter((a) => ck(a).em && agora - ck(a).em > 5 * 864e5)],
    ["Nunca deram sinal", aps.filter((a) => !ck(a).em && (a.criadoEm || 0) < agora - 864e5)]
  ];
  const tot = grupos.reduce((s, [, l]) => s + l.length, 0);
  const texto = `Sa\xFAde da trava em ${aps.length} aparelho(s) ativo(s): ${tot ? tot + " ponto(s) de aten\xE7\xE3o" : "tudo em ordem"}.

` + grupos.map(([t, l]) => `${t}: ${l.length}${l.length ? "\n" + l.slice(0, 15).map((a) => "  \u2022 " + n(a)).join("\n") + (l.length > 15 ? `
  \u2026 e mais ${l.length - 15}` : "") : ""}`).join("\n\n") + `

Veja tudo no Painel do SOLUTION e em Relat\xF3rio de aparelhos.
${cfg.empresa || "NexumCell"}`;
  let email = "sem e-mail";
  if (brevoLigado() && process.env.DONO_EMAIL) {
    try {
      await enviarEmail({ para: process.env.DONO_EMAIL, assunto: `Sa\xFAde da trava: ${tot} ponto(s) de aten\xE7\xE3o`, titulo: "Sa\xFAde da trava da semana", texto });
      email = "ok";
    } catch (e) {
      email = e.message;
    }
  }
  await marca.set({ tipo: "REL_TRAVA", para: "DONO", em: agora, lida: false, titulo: `Sa\xFAde da trava: ${tot} ponto(s) de aten\xE7\xE3o`, texto: texto.slice(0, 3e3), numeros: Object.fromEntries(grupos.map(([t, l]) => [t, l.length])) });
  return { relTrava: tot, email };
}

// api/relatorio-crm.js
init_base();
init_brevo();
var brl5 = (n) => "R$ " + (Number(n) || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
var lista2 = async (c, campo, desde) => (await db.collection(c).where(campo, ">=", desde).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
async function relatorioCrm(cfg, forcar = false) {
  if (cfg.relCrm === "nao") return { relatorioCrm: "desligado" };
  const h = hoje();
  if (!forcar && (/* @__PURE__ */ new Date(h + "T12:00:00Z")).getUTCDay() !== 1) return { relatorioCrm: "n\xE3o \xE9 segunda" };
  if (!brevoLigado()) return { relatorioCrm: "sem e-mail configurado" };
  const para = process.env.DONO_EMAIL;
  if (!para) return { relatorioCrm: "sem DONO_EMAIL" };
  const marca = db.collection("notificacoes").doc("relcrm-" + h);
  if (!forcar && (await marca.get()).exists) return { relatorioCrm: "j\xE1 enviado hoje" };
  const desde = Date.now() - 7 * 864e5, desdeIso = new Date(desde).toISOString().slice(0, 10);
  const [at, app, ch, ped, wa, atr, av, pr, ac] = await Promise.all([
    lista2("atendimentos", "criadoEm", desde),
    lista2("suporteApp", "atualizadoEm", desde),
    lista2("chamados", "criadoEm", desde),
    lista2("pedidos", "criadoEm", desde),
    lista2("waConversas", "atualizadoEm", desde),
    lista2("crmAtrib", "em", desde),
    lista2("crmAvaliacoes", "em", desde),
    lista2("crmPromessas", "em", desde),
    lista2("crmAcordos", "em", desde)
  ]);
  const total = at.length + app.length + ch.length + ped.length + wa.length, fin = atr.filter((a) => (a.finalizadoEm || 0) >= desde);
  const media = av.length ? (av.reduce((s, a) => s + (+a.nota || 0), 0) / av.length).toFixed(1) : "\u2014";
  const porAt = {};
  av.forEach((a) => {
    (porAt[a.nome || "\u2014"] ||= []).push(+a.nota || 0);
  });
  const mot = {};
  fin.filter((a) => a.motivo).forEach((a) => mot[a.motivo] = (mot[a.motivo] || 0) + 1);
  let recuperado = 0, qtdRec = 0;
  for (const d of (await db.collection("vendas").where("status", "in", ["ATIVA", "QUITADA"]).get()).docs) for (const p of d.data().parcelas || [])
    if (p.pago && p.pagoEm && String(p.pagoEm).slice(0, 10) >= desdeIso && String(p.pagoEm).slice(0, 10) > p.venc) {
      recuperado += +p.valorPago || +p.valor || 0;
      qtdRec++;
    }
  const linhas = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `<tr><td style="padding:4px 10px 4px 0">${k}</td><td style="padding:4px 0;text-align:right"><b>${v}</b></td></tr>`).join("");
  const html = `<div style="font-family:Arial,sans-serif;color:#0A1733;max-width:640px"><h2 style="margin:0 0 4px">Atendimento NexumCell \xB7 semana at\xE9 ${h.split("-").reverse().join("/")}</h2><p style="color:#5B6478;margin:0 0 16px">Resumo autom\xE1tico do CRM.</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px">${[["Atendimentos na semana", total], ["Finalizados com motivo", fin.length], ["Nota m\xE9dia da pesquisa", `${media} de 5 (${av.length} nota(s))`], ["Promessas de pagamento", `${pr.length} \xB7 cumpridas ${pr.filter((p) => p.status === "CUMPRIDA").length} \xB7 quebradas ${pr.filter((p) => p.status === "QUEBRADA").length}`], ["Acordos propostos", `${ac.length} \xB7 ${brl5(ac.reduce((s, a) => s + (+a.total || 0), 0))}`], ["Recuperado da cobran\xE7a", `${brl5(recuperado)} (${qtdRec} parcela(s) atrasadas pagas)`]].map(([k, v]) => `<tr><td style="padding:8px 10px 8px 0;border-bottom:1px solid #EEF1F7;color:#5B6478">${k}</td><td style="padding:8px 0;border-bottom:1px solid #EEF1F7;text-align:right"><b>${v}</b></td></tr>`).join("")}</table>
    <h3 style="margin:0 0 6px;font-size:15px">Principais motivos de contato</h3><table style="width:100%;margin-bottom:16px">${linhas(mot) || '<tr><td style="color:#5B6478">Sem motivos registrados.</td></tr>'}</table>
    <h3 style="margin:0 0 6px;font-size:15px">Nota por atendente</h3><table style="width:100%">${Object.entries(porAt).map(([k, l]) => `<tr><td style="padding:4px 10px 4px 0">${k}</td><td style="text-align:right"><b>${(l.reduce((s, x) => s + x, 0) / l.length).toFixed(1)}</b> (${l.length})</td></tr>`).join("") || '<tr><td style="color:#5B6478">Sem notas na semana.</td></tr>'}</table></div>`;
  await enviarEmail({ para, assunto: `Atendimento NexumCell: ${total} atendimentos, nota ${media}, ${brl5(recuperado)} recuperado`, html });
  await marca.set({ em: Date.now(), total });
  return { relatorioCrm: "enviado", total };
}

// api/motor.js
init_base();
init_brevo();
var MOTOR_PADRAO = {
  modo: "sugerir",
  // desligado | sugerir | automatico
  idadeMin: 18,
  idadeMax: 75,
  rendaMin: 1e3,
  fatorRendaNovo: 1,
  // limite do cliente novo = renda × fator
  limiteMaxNovo: 2500,
  // teto do valor financiado para cliente novo
  scoreAprovar: 600,
  // nota interna mínima para aprovar sozinho
  scoreReprovar: 300,
  // nota interna abaixo disso reprova sozinho
  exigirDocOriginal: true,
  exigirRosto: true,
  aceitarEditados: false,
  maxContratosAtivos: 2,
  cidades: "",
  // lista separada por vírgula; vazio = qualquer cidade
  fraudeDias: 7,
  // procura o mesmo CPF/telefone/e-mail em outra loja nesse período
  fraudeReprova: false,
  // true = reprova; false = manda para análise manual
  serasaAuto: false,
  // consulta Serasa (Asaas, paga) para cliente novo antes de aprovar
  comprometimentoMax: 30,
  // a parcela não pode passar deste % da renda do cliente
  comprPrazoRef: 10,
  // prazo de referência (parcelas) para calcular o comprometimento
  entOuroPct: 20,
  entPrataPct: 20,
  entBronzePct: 35,
  entRiscoPct: 50,
  // entrada mínima sugerida por faixa de risco
  limiteAprovMin: 1700,
  limiteAprovMax: 4e3,
  // faixa do limite pré-aprovado quando o sistema aprova
  // ---- padrão de mercado (CrediSmart/PayJoy) ----
  diasNovaAnalise: 30,
  // reprovado só pode pedir de novo depois de N dias (0 = sem espera)
  docMaxAnos: 10,
  // documento com mais de N anos de emissão não é aceito (0 = sem limite)
  rgExigeCpf: true,
  // RG precisa ter o CPF impresso
  exigirTelConfirmado: true,
  // WhatsApp do cliente confirmado por código na venda
  exigirEmailConfirmado: true,
  // e-mail do cliente confirmado por código na venda
  faixasLigado: true,
  // pontuação MA/AL/ME/BA/MB define entrada mínima, limite e parcelas
  faixas: {
    MA: { min: 800, entradaPct: 20, limite: 2500, parcelas: 12 },
    AL: { min: 680, entradaPct: 25, limite: 2e3, parcelas: 12 },
    ME: { min: 560, entradaPct: 30, limite: 1700, parcelas: 10 },
    BA: { min: 440, entradaPct: 35, limite: 1400, parcelas: 8 },
    MB: { min: 0, entradaPct: 40, limite: 1e3, parcelas: 6 }
  }
};
var FAIXAS_NOMES = { MA: "Muito alto", AL: "Alto", ME: "M\xE9dio", BA: "Baixo", MB: "Muito baixo" };
function siglaPontuacao(R, score, atraso) {
  const F = { ...MOTOR_PADRAO.faixas, ...R.faixas || {} };
  if (atraso) return "MB";
  for (const k of ["MA", "AL", "ME", "BA"]) if (score >= (Number(F[k]?.min) || 0)) return k;
  return "MB";
}
function entradaDaFaixa(R, faixa) {
  const m = { Ouro: R.entOuroPct, Prata: R.entPrataPct, Bronze: R.entBronzePct, Risco: R.entRiscoPct };
  return Math.max(0, Math.min(90, Number(m[faixa]) || 0));
}
var r24 = (x) => Math.round(x * 100) / 100;
var brl0 = (x) => "R$ " + Math.round(Number(x) || 0).toLocaleString("pt-BR");
var dias2 = (a, b) => Math.round((/* @__PURE__ */ new Date(b + "T12:00:00") - /* @__PURE__ */ new Date(a + "T12:00:00")) / 864e5);
var sem = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
function nota(hist, renda) {
  let s = 500;
  let atrasoAberto = 0, emDia = 0, atrasadas = 0, quitados = 0;
  const motivos = [];
  const h = hoje();
  for (const v of hist) {
    if (v.status === "QUITADA") {
      s += 80;
      quitados++;
    }
    if (v.status === "RETOMADA") {
      s -= 250;
      motivos.push("aparelho j\xE1 retomado");
    }
    if (v.reprovadoPorImei) {
      s -= 300;
      motivos.push("tentativa com IMEI irregular");
    }
    for (const p of v.parcelas || []) {
      if (p.pago) {
        const d = p.pagoEm ? dias2(p.venc, String(p.pagoEm).slice(0, 10)) : 0;
        if (d <= 0) {
          s += 25;
          emDia++;
        } else {
          s -= Math.min(60, 5 + 2 * d);
          atrasadas++;
        }
      } else if (["ATIVA", "INSTALANDO"].includes(v.status) && p.venc < h) {
        s -= 120;
        atrasoAberto++;
      }
    }
  }
  s = Math.max(0, Math.min(1e3, Math.round(s)));
  if (!hist.length) motivos.push("cliente novo");
  if (emDia) motivos.push(`${emDia} parcela(s) em dia`);
  if (atrasadas) motivos.push(`${atrasadas} paga(s) com atraso`);
  if (quitados) motivos.push(`${quitados} contrato(s) quitado(s)`);
  if (atrasoAberto) motivos.push(`${atrasoAberto} parcela(s) em atraso agora`);
  const faixa = atrasoAberto ? "Risco" : s >= 750 ? "Ouro" : s >= 600 ? "Prata" : s >= 450 ? "Bronze" : "Risco";
  const mult = { Ouro: 2.5, Prata: 1.8, Bronze: 1.2, Risco: 0.5 }[faixa] * (hist.length ? 1 : 0.9);
  return { score: s, faixa, limite: atrasoAberto ? 0 : Math.round((renda || 0) * mult / 50) * 50, motivos, atrasoAberto, quitados };
}
function notaProposta(v, hist) {
  const c = v.cliente || {}, vf = v.verificacao || {}, f = vf.face || {}, cp = vf.comprovantes || {};
  const N = nota(hist, c.renda);
  let s = N.score;
  const motivos = [...N.motivos];
  const add = (p, t) => {
    s += p;
    motivos.push(`${t} (${p > 0 ? "+" : ""}${p})`);
  };
  const idade = c.nasc ? Math.floor((Date.now() - /* @__PURE__ */ new Date(c.nasc + "T12:00:00")) / 315576e5) : null;
  if (idade == null || isNaN(idade)) add(-30, "sem data de nascimento");
  else if (idade < 21) add(-60, `${idade} anos`);
  else if (idade < 26) add(-20, `${idade} anos`);
  else if (idade <= 55) add(20, `${idade} anos`);
  else if (idade > 65) add(-20, `${idade} anos`);
  const renda = Number(c.renda) || 0;
  if (renda < 1200) add(-60, "renda abaixo de R$ 1.200");
  else if (renda < 2e3) add(-20, "renda at\xE9 R$ 2.000");
  else if (renda >= 4e3) add(40, "renda acima de R$ 4.000");
  else if (renda >= 2500) add(20, "renda acima de R$ 2.500");
  if (cp.renda?.ok) add(40, "renda comprovada");
  else if (cp.renda?.alerta) add(-60, "comprovante de renda com alerta");
  else add(-15, "renda sem comprovante");
  if (cp.endereco?.ok) add(30, "endere\xE7o comprovado");
  else if (cp.endereco?.alerta) add(-40, "comprovante de endere\xE7o com alerta");
  if (vf.documentoOriginal === false) add(-150, "documento parece c\xF3pia ou foto de tela");
  else if (vf.documentoOriginal) add(20, "documento original");
  const ed = (vf.editados || []).length;
  if (ed) add(-Math.min(120, 40 * ed), "dados do documento editados \xE0 m\xE3o");
  if (f.mesma_pessoa === "sim") add((Number(f.confianca) || 0) >= 85 ? 50 : 30, "rosto confere com o documento");
  else if (f.mesma_pessoa === "nao") add(-300, "rosto N\xC3O confere com o documento");
  else if (f.mesma_pessoa) add(-60, "rosto com d\xFAvida");
  const tels = (c.telefones || []).filter(Boolean).length;
  if (tels >= 2) add(15, "2 ou mais telefones");
  else add(-20, "s\xF3 1 telefone");
  const refs = [c.ref1Nome, c.ref2Nome].filter((x) => String(x || "").trim().length > 2).length;
  if (refs >= 2) add(25, "2 refer\xEAncias");
  else if (!refs) add(-40, "sem refer\xEAncias");
  if (c.email) add(5, "tem e-mail");
  if ((v.alertasFraude || []).length) add(-200, "mesmo CPF ou telefone em outra loja");
  if (c.docValidade && c.docValidade < hoje()) add(-40, "documento vencido");
  s = Math.max(0, Math.min(1e3, Math.round(s)));
  const faixa = N.atrasoAberto ? "Risco" : s >= 750 ? "Ouro" : s >= 600 ? "Prata" : s >= 450 ? "Bronze" : "Risco";
  const mult = { Ouro: 2.5, Prata: 1.8, Bronze: 1.2, Risco: 0.5 }[faixa] * (hist.length ? 1 : 0.9);
  return { ...N, score: s, faixa, motivos, limite: N.atrasoAberto ? 0 : Math.round(renda * mult / 50) * 50 };
}
async function avaliarVenda(vendaId, { soSegundo = false } = {}) {
  const cfg = (await db.collection("config").doc("sistema").get()).data() || {};
  const R = { ...MOTOR_PADRAO, ...cfg.motor || {} };
  const ref = db.collection("vendas").doc(vendaId);
  const v = (await ref.get()).data();
  if (!v) throw Object.assign(new Error("venda n\xE3o encontrada"), { status: 404 });
  if (v.status !== "ANALISE") return { resultado: "IGNORADO", motivo: "venda n\xE3o est\xE1 em an\xE1lise" };
  const c = v.cliente || {}, vf = v.verificacao || {};
  const reprova = [], manual = [], ok = [], alertas = [];
  const hist = (await db.collection("vendas").where("clienteCpf", "==", v.clienteCpf).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.id !== vendaId);
  const N = notaProposta(v, hist);
  const lnIds = ["cpf_" + v.clienteCpf, ...(c.telefones || []).map((t) => "tel_" + String(t).replace(/\D/g, ""))];
  const ln = (await Promise.all(lnIds.map((i) => db.collection("listanegra").doc(i).get()))).filter((d) => d.exists && d.data().ativo !== false).length;
  if (ln) reprova.push("cliente ou telefone na lista negra");
  const idade = c.nasc ? Math.floor((Date.now() - /* @__PURE__ */ new Date(c.nasc + "T12:00:00")) / 315576e5) : null;
  if (idade == null) manual.push("sem data de nascimento");
  else if (idade < R.idadeMin) reprova.push(`idade ${idade} abaixo de ${R.idadeMin}`);
  else if (idade > R.idadeMax) reprova.push(`idade ${idade} acima de ${R.idadeMax}`);
  if (!(c.renda >= R.rendaMin)) reprova.push(`renda abaixo do m\xEDnimo (R$ ${R.rendaMin})`);
  if (R.cidades) {
    const lista4 = R.cidades.split(",").map(sem).filter(Boolean);
    if (lista4.length && !lista4.includes(sem(c.cidade))) manual.push(`cidade fora da \xE1rea (${c.cidade || "\u2014"})`);
  }
  const espera = Number(R.diasNovaAnalise) || 0;
  let esperaAte = "";
  if (espera > 0) {
    const ult = hist.filter((x) => x.status === "REPROVADA").map((x) => x.analise?.em || x.criadoEm || 0).sort((a, b) => b - a)[0];
    if (ult && Date.now() - ult < espera * 864e5) {
      const ate = new Date(ult + espera * 864e5).toISOString().slice(0, 10);
      esperaAte = ate;
      reprova.push(`reprovado h\xE1 menos de ${espera} dias: nova an\xE1lise s\xF3 a partir de ${ate.split("-").reverse().join("/")}`);
    }
  }
  const maxAnos = Number(R.docMaxAnos) || 0;
  if (maxAnos > 0 && c.docEmissao && !vf.docDigital) {
    const anos = (Date.now() - /* @__PURE__ */ new Date(c.docEmissao + "T12:00:00")) / 315576e5;
    if (anos > maxAnos) manual.push(`documento emitido h\xE1 ${Math.floor(anos)} anos (aceito at\xE9 ${maxAnos})`);
  }
  if (R.rgExigeCpf && c.docTipo === "RG" && vf.rgSemCpf) manual.push("RG sem o CPF impresso");
  const tel1 = (c.telefones || [])[0];
  if (R.exigirTelConfirmado && v.canal !== "COMERCIAL" && !await contatoConfirmado("whats", tel1).catch(() => false)) manual.push("WhatsApp do cliente n\xE3o confirmado por c\xF3digo");
  if (R.exigirEmailConfirmado && brevoLigado() && v.canal !== "COMERCIAL" && !(c.email && await contatoConfirmado("email", c.email).catch(() => false))) manual.push("e-mail do cliente n\xE3o confirmado por c\xF3digo");
  if (R.exigirDocOriginal && vf.documentoOriginal === false) manual.push("documento parece c\xF3pia ou foto de tela");
  if (R.exigirRosto && vf.face?.mesma_pessoa && vf.face.mesma_pessoa !== "sim") manual.push(`rosto x documento: ${vf.face.mesma_pessoa}`);
  if (!R.aceitarEditados && (vf.editados || []).length) manual.push("dados do documento editados \xE0 m\xE3o: " + vf.editados.join(", "));
  if ((c.docDuvidas || []).length) manual.push("campos do documento lidos com d\xFAvida: " + c.docDuvidas.join(", "));
  if (c.docValidade && c.docValidade < hoje()) manual.push("documento vencido");
  if (N.atrasoAberto) reprova.push("tem parcela em atraso em outro contrato");
  const ativos = hist.filter((x) => ["ATIVA", "INSTALANDO", "APROVADA", "AGUARDANDO_ENTRADA"].includes(x.status)).length;
  if (ativos >= R.maxContratosAtivos) manual.push(`j\xE1 tem ${ativos} contrato(s) em andamento`);
  const pre = (await db.collection("clientes").doc(v.clienteCpf).get()).data()?.preAprovado;
  const preOk = pre && pre.ate >= hoje() && pre.valor > 0;
  if (preOk) ok.push(`cliente pr\xE9-aprovado at\xE9 R$ ${pre.valor}`);
  if (preOk && !N.atrasoAberto) {
  } else if (N.score < R.scoreReprovar) reprova.push(`nota interna ${N.score} abaixo de ${R.scoreReprovar}`);
  else if (N.score < R.scoreAprovar) manual.push(`nota interna ${N.score} abaixo de ${R.scoreAprovar}`);
  else ok.push(`nota interna ${N.score} (${N.faixa})`);
  const desde = Date.now() - (Number(R.fraudeDias) || 7) * 864e5;
  const recentes = (await db.collection("vendas").where("criadoEm", ">=", desde).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.id !== vendaId && x.lojaId !== v.lojaId);
  const tels = new Set(c.telefones || []), email = sem(c.email);
  for (const x of recentes) {
    const xc = x.cliente || {}, mot = [];
    if (x.clienteCpf === v.clienteCpf) mot.push("mesmo CPF");
    if ((xc.telefones || []).some((t) => tels.has(t))) mot.push("mesmo telefone" + (x.clienteCpf !== v.clienteCpf ? " com outro CPF" : ""));
    if (email && sem(xc.email) === email && x.clienteCpf !== v.clienteCpf) mot.push("mesmo e-mail com outro CPF");
    if (mot.length) alertas.push({ vendaId: x.id, numero: x.numero, loja: x.lojaNome || "", status: x.status, quando: x.criadoEm, motivo: mot.join(", ") });
  }
  if (alertas.length) (R.fraudeReprova ? reprova : manual).push(`fraude entre lojas: ${alertas.map((a) => `n\xBA ${a.numero} em ${a.loja} (${a.motivo})`).join("; ")}`);
  let serasa = v.serasa || null;
  if (!soSegundo && R.serasaAuto && !hist.length && !serasa && !reprova.length && await asaasLigadoSrv().catch(() => false)) {
    try {
      const r = await asaas("/creditBureauReport", { method: "POST", body: JSON.stringify({ cpfCnpj: v.clienteCpf, state: c.uf || "PR" }) });
      serasa = { em: Date.now(), por: "Motor de cr\xE9dito", link: r.downloadUrl || r.reportFile || "", id: r.id || "" };
      manual.push("Serasa consultado: confira o relat\xF3rio antes de aprovar");
    } catch (e) {
      manual.push("n\xE3o consegui consultar o Serasa: " + e.message);
    }
  }
  // fase 6: birô (Serasa Experian, SPC ou Boa Vista) do cliente novo, só quando homologado: identidade vai para análise, score é informativo
  const C6 = { ...CREDITO_PADRAO, ...cfg.credito || {} };
  let biro = null;
  if (!soSegundo && C6.biroAuto && C6.biroFonte && !hist.length && !reprova.length && !v.biro) {
    await credCarregarPainel();
    const bc = biroConf(C6.biroFonte);
    if (bc && bc.ligado && bc.homologado) {
      try {
        biro = await consultarBiro(C6.biroFonte, { cpf: v.clienteCpf, nome: c.nome || v.clienteNome, nasc: c.nasc });
      } catch (e) {
        biro = { fonte: C6.biroFonte, nome: bc.nome, erro: String(e.message).slice(0, 160), em: Date.now() };
      }
      const pb = biroNoParecer(biro);
      manual.push(...pb.manual);
      ok.push(...pb.info);
      await registrarConsulta({ cpf: v.clienteCpf, vendaId, tipo: "biro", fonte: bc.nome, resultado: biro.erro ? "falhou" : biro.score != null ? "score " + biro.score : biro.situacaoCpf || "consultado", resumo: [...pb.manual, ...pb.info].join("; "), por: "motor", porNome: "Motor de cr\xE9dito", papel: "MOTOR" }, C6.guardarConsultasDias);
    }
  }
  try {
    const loja = (await db.collection("lojas").doc(v.lojaId).get()).data() || {}, teto = Number(loja.limiteCarteira) || 0, tetoInad = Number(loja.limiteInad) || 0;
    if (teto > 0 || tetoInad > 0) {
      const h = hoje();
      let aberto = 0, vencido = 0, vencAberto = 0;
      (await db.collection("vendas").where("lojaId", "==", v.lojaId).get()).docs.map((d) => d.data()).filter((x) => ["ATIVA", "INSTALANDO", "QUITADA", "RETOMADA"].includes(x.status)).forEach((x) => (x.parcelas || []).forEach((p) => {
        const val = Number(p.valor) || 0;
        if (!p.pago && ["ATIVA", "INSTALANDO"].includes(x.status)) aberto += val;
        if (p.venc < h) {
          vencido += val;
          if (!p.pago) vencAberto += val;
        }
      }));
      const pct2 = vencido ? vencAberto / vencido * 100 : 0;
      if (teto > 0 && aberto >= teto) manual.push(`loja acima do limite de carteira (R$ ${Math.round(aberto)} em aberto, teto R$ ${teto})`);
      if (tetoInad > 0 && pct2 > tetoInad) manual.push(`loja com inadimpl\xEAncia de ${pct2.toFixed(1)}%, acima do teto de ${tetoInad}%`);
    }
  } catch (e) {
    console.warn("limite da loja", e.message);
  }
  let limite2 = preOk ? Math.max(pre.valor, N.limite) : Math.max(0, hist.length ? N.limite : Math.min(Math.round((c.renda || 0) * R.fatorRendaNovo / 50) * 50, R.limiteMaxNovo, N.limite || Infinity));
  const comprMax = Math.max(0, Number(R.comprometimentoMax) || 0);
  const prazoRef = Math.max(1, Number(R.comprPrazoRef) || 10);
  const parcelaMax = comprMax > 0 ? r24((Number(c.renda) || 0) * comprMax / 100) : 0;
  if (parcelaMax > 0 && limite2 > 0) {
    const limiteComp = Math.floor(parcelaMax * prazoRef / 50) * 50;
    if (limiteComp < limite2) {
      limite2 = Math.max(0, limiteComp);
      manual.push(`limite reduzido pelo comprometimento de renda (parcela m\xE1x. R$ ${parcelaMax} = ${comprMax}% da renda, em at\xE9 ${prazoRef}x)`);
    } else {
      ok.push(`parcela cabe no comprometimento (m\xE1x. R$ ${parcelaMax} = ${comprMax}% da renda)`);
    }
  }
  let entradaMin = entradaDaFaixa(R, N.faixa);
  const sigla = siglaPontuacao(R, N.score, N.atrasoAberto), FX = { ...MOTOR_PADRAO.faixas, ...R.faixas || {} }[sigla] || {};
  let parcelasMax = 0;
  if (R.faixasLigado) {
    entradaMin = Math.max(0, Math.min(90, Number(FX.entradaPct) || entradaMin));
    if (Number(FX.limite) > 0 && limite2 > Number(FX.limite)) limite2 = Math.floor(Number(FX.limite) / 50) * 50;
    parcelasMax = Number(FX.parcelas) || 0;
    ok.push(`pontua\xE7\xE3o ${sigla} (${FAIXAS_NOMES[sigla]}): entrada m\xEDnima ${entradaMin}%, at\xE9 ${brl0(FX.limite)} e ${parcelasMax || "\u2014"} parcelas`);
  }
  const fcIA = vf.face || {}, iaAntes = reprova.length + manual.length, mpIA = String(fcIA.mesma_pessoa || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (!vf.iaLeitura || vf.simulado) manual.push("documento n\xE3o foi lido pela IA (c\xF3digo 444): conferir os dados com o documento");
  else if (vf.documentoOriginal === false) manual.push("a IA n\xE3o reconheceu o documento como original (c\xF3digo 444)");
  else if ((c.docDuvidas || []).length) manual.push("a IA leu dados do cliente com d\xFAvida (c\xF3digo 444): " + c.docDuvidas.join(", "));
  let dv = vf.datavalid || null;
  if (!soSegundo && !dv && C6.datavalidAuto) {
    await credCarregarPainel();
    const dc = datavalidConf();
    if (dc.ligado && dc.homologado) {
      try {
        dv = (await validarDatavalid(vendaId)).out;
        await registrarConsulta({ cpf: v.clienteCpf, vendaId, tipo: "datavalid", fonte: "Datavalid (Serpro)", resultado: dv.confere == null ? "sem foto de refer\xEAncia no governo" : dv.confere ? "rosto confere" : "rosto n\xE3o confere", resumo: dv.similaridade != null ? "similaridade " + dv.similaridade : "", por: "motor", porNome: "Motor de cr\xE9dito", papel: "MOTOR" }, C6.guardarConsultasDias);
      } catch (e) {
        console.warn("datavalid", e.message);
      }
    }
  }
  if (dv && dv.homologado && dv.confere === true) ok.push(`biometria confirmada pelo Datavalid do Serpro (similaridade ${dv.similaridade})`);
  else if (dv && dv.homologado && dv.confere === false) manual.push(`Datavalid do Serpro: o rosto n\xE3o confere com a foto do governo (similaridade ${dv.similaridade}, c\xF3digo 1090)`);
  else if (mpIA === "nao" || fcIA.foto_de_tela_ou_papel === true) reprova.push("biometria recusada: o rosto n\xE3o confere com o documento (c\xF3digo 1090)");
  else if (mpIA !== "sim" || fcIA.aprovado === false || fcIA.falhaIA) manual.push("biometria n\xE3o confirmada pela IA (c\xF3digo 1090)");
  const iaConferiu = reprova.length + manual.length === iaAntes;
  const resultado2 = reprova.length ? "REPROVAR" : manual.length ? "MANUAL" : "APROVAR";
  if (resultado2 === "APROVAR") limite2 = Math.round(Math.min(Number(R.limiteAprovMax) || 4e3, Math.max(Number(R.limiteAprovMin) || 1700, limite2 || 0)) / 50) * 50;
  if (resultado2 === "APROVAR" && R.faixasLigado && Number(FX.limite) > 0) limite2 = Math.min(limite2, Math.floor(Number(FX.limite) / 50) * 50);
  const parecer = { resultado: resultado2, modo: R.modo, score: N.score, faixa: N.faixa, sigla, parcelasMax, limite: limite2, entradaMin, parcelaMax, comprometimentoMax: comprMax, reprova, manual, ok: [...ok, ...N.motivos], alertas, em: Date.now() };
  if (biro) parecer.biro = { nome: biro.nome, score: biro.score ?? null, situacaoCpf: biro.situacaoCpf ?? null, nomeConfere: biro.nomeConfere ?? null, restricoes: biro.restricoes ?? null, erro: biro.erro || null };
  const upd = { motor: parecer, ...alertas.length ? { alertasFraude: alertas } : {}, ...serasa ? { serasa } : {}, ...biro && !biro.erro ? { biro } : {} };
  if (esperaAte && R.modo !== "desligado" && R.modo !== "automatico") {
    Object.assign(upd, { status: "REPROVADA", analise: {
      resultado: "REPROVADA",
      por: "motor",
      porNome: "Motor de cr\xE9dito",
      em: Date.now(),
      score: N.score,
      sigla,
      limite: 0,
      novaAnaliseEm: esperaAte,
      automatico: true,
      obs: `Cliente reprovado h\xE1 menos de ${espera} dias. Nova solicita\xE7\xE3o a partir de ${esperaAte.split("-").reverse().join("/")}.`,
      checklist: { cpf: true, bio: true, doc: true }
    } });
  }
  if (R.modo === "automatico" && resultado2 !== "MANUAL") {
    const status = resultado2 === "APROVAR" ? "APROVADA" : "REPROVADA";
    const entBase = Number(cfg.entradaPct) || 30;
    const contra = status === "APROVADA" && entradaMin > entBase ? { entradaPct: entradaMin, limite: limite2 || null } : null;
    Object.assign(upd, { status, analise: {
      resultado: status,
      por: "motor",
      porNome: "Motor de cr\xE9dito",
      em: Date.now(),
      score: N.score,
      sigla,
      parcelasMax: status === "APROVADA" ? parcelasMax : 0,
      entradaMinPct: status === "APROVADA" ? entradaMin : 0,
      novaAnaliseEm: esperaAte || null,
      limite: status === "APROVADA" ? limite2 : 0,
      obs: status === "APROVADA" ? "Aprovado automaticamente pelas regras de cr\xE9dito." + (contra ? ` Entrada m\xEDnima ${entradaMin}% pela faixa ${N.faixa}.` : "") : "Reprovado pelas regras: " + reprova.join("; "),
      checklist: { cpf: true, bio: true, doc: true },
      automatico: true,
      ...contra ? { contraproposta: contra } : {}
    } });
  }
  try {
    const cref = db.collection("clientes").doc(v.clienteCpf), seg = (await cref.get()).data()?.segundoCelular;
    const fin = Math.max(0, (Number(v.valor) || 0) - (Number(v.entrada) || 0));
    const segOk = seg && seg.ate >= hoje() && !seg.usadoEm && (!(Number(seg.valorMax) > 0) || !fin || fin <= Number(seg.valorMax) + 0.5);
    const grave = reprova.filter((r) => !/nota interna/.test(r));
    if (segOk && !grave.length && !N.atrasoAberto && iaConferiu) {
      upd.status = "APROVADA";
      upd.analise = {
        resultado: "APROVADA",
        por: "segundo-celular",
        porNome: "Aprova\xE7\xE3o autom\xE1tica (2\xBA celular)",
        em: Date.now(),
        score: N.score,
        limite: Number(seg.valorMax) || limite2 || null,
        obs: `Aprovado automaticamente: 2\xBA celular liberado por ${seg.por || "NexumCell"}${seg.vendaNumero ? ` (cliente do contrato n\xBA ${seg.vendaNumero})` : ""}.`,
        checklist: { cpf: true, bio: true, doc: true },
        automatico: true,
        segundoCelular: true
      };
      await cref.set({ segundoCelular: { ...seg, usadoEm: Date.now(), usadoVenda: vendaId } }, { merge: true });
    }
  } catch (e) {
    console.warn("2\xBA celular", e.message);
  }
  if (soSegundo && upd.status !== "APROVADA") return { resultado: "DESLIGADO", status: "ANALISE" };
  if (soSegundo) {
    delete upd.motor;
    delete upd.alertasFraude;
    delete upd.serasa;
  }
  if (upd.status === "APROVADA" && preOk && !upd.analise?.contraproposta && !upd.analise?.segundoCelular && (pre.entradaPct != null || pre.descontoPct)) {
    upd.analise.recompra = { entradaPct: Number(pre.entradaPct ?? 0), descontoJuros: Number(pre.descontoPct || 0) };
    if (pre.descontoPct > 0 && !(Number(v.vip?.descontoJuros) >= Number(pre.descontoPct))) upd.vip = { nivel: "Recompra", descontoJuros: Number(pre.descontoPct) };
    upd.analise.obs += ` Recompra: entrada a partir de ${upd.analise.recompra.entradaPct}% e ${upd.analise.recompra.descontoJuros} ponto(s) a menos de juros.`;
  }
  await ref.set(upd, { merge: true });
  await db.collection("logs").add({ em: Date.now(), acao: "Motor de cr\xE9dito: " + (upd.status || resultado2), alvo: vendaId, det: [...reprova, ...manual].join("; ").slice(0, 400), por: "Motor de cr\xE9dito" });
  if (!soSegundo) await registrarConsulta({ cpf: v.clienteCpf, vendaId, tipo: "motor", resultado: (upd.status || resultado2) + " \xB7 nota " + N.score + " (" + sigla + ")", resumo: [...reprova, ...manual].join("; "), por: "motor", porNome: "Motor de cr\xE9dito", papel: "MOTOR" }, C6.guardarConsultasDias);
  else if (upd.status === "APROVADA") await registrarConsulta({ cpf: v.clienteCpf, vendaId, tipo: "motor", resultado: "APROVADA (2\xBA celular)", por: "motor", porNome: "Motor de cr\xE9dito", papel: "MOTOR" }, C6.guardarConsultasDias);
  return { resultado: resultado2, status: upd.status || "ANALISE", limite: limite2, score: N.score };
}
async function handler16(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE", "GERENTE", "VENDEDOR"]);
    const id = String(req.body?.vendaId || "");
    const v = (await db.collection("vendas").doc(id).get()).data();
    if (!v) throw Object.assign(new Error("venda n\xE3o encontrada"), { status: 404 });
    if (quem.role === "VENDEDOR" && v.vendedorUid !== quem.uid) throw Object.assign(new Error("sem permiss\xE3o"), { status: 403 });
    if (quem.role === "GERENTE" && v.lojaId !== quem.lojaId) throw Object.assign(new Error("sem permiss\xE3o"), { status: 403 });
    const cfg = (await db.collection("config").doc("sistema").get()).data() || {};
    const desl = (cfg.motor?.modo || MOTOR_PADRAO.modo) === "desligado";
    const out = await avaliarVenda(id, { soSegundo: desl });
    if (desl && out.status !== "APROVADA") return res.status(200).json({ resultado: "DESLIGADO" });
    if (quem.role === "GERENTE" || quem.role === "VENDEDOR") return res.status(200).json({ ok: true, status: out.status });
    return res.status(200).json(out);
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/credito.js — fase 6 (auditoria 12/12/2026): decisão de crédito pelo servidor (alçadas e segunda aprovação),
// reprovação fundamentada com texto padrão ao cliente, revisão humana (LGPD art. 20), histórico de consultas por CPF,
// painel de análise, relatório por motivo/loja/vendedor e a estrutura dos birôs (Serasa Experian, SPC Brasil, Boa Vista)
// e do Datavalid (Serpro). Nada é simulado: sem credenciais, cada serviço responde NAO_CONFIGURADO e diz o que falta.
// O birô entra como conferência de identidade e fraude e como dado informativo: NUNCA reprova sozinho
// (o foco da NexumCell é financiar quem está negativado, com análise própria).
var CREDITO_PADRAO = {
  peloServidor: false,
  // true = aprovar/reprovar só pelo servidor (as regras do banco bloqueiam a decisão direta do financeiro)
  alcadaFinanceiro: 0,
  // valor financiado máximo que o financeiro aprova sozinho (0 = sem alçada)
  faixasSegunda: [],
  // pontuações que pedem segunda aprovação (ex.: ["BA", "MB"])
  segundaComFraude: true,
  // alerta de fraude entre lojas também pede segunda aprovação
  segundaOutraPessoa: true,
  biroAuto: false,
  // o motor consulta o birô do cliente novo (só quando o birô estiver homologado)
  biroFonte: "",
  // serasa | spc | boavista
  datavalidAuto: false,
  // o motor confere a selfie no Datavalid (só homologado e com o aceite do cliente)
  guardarConsultasDias: 1825
  // histórico de consultas por CPF guardado por 5 anos (decisão da Wevellen)
};
var MOTIVOS_REPROVA = {
  RENDA: { nome: "Renda insuficiente para a parcela", cliente: "a renda informada n\xE3o comporta a parcela neste momento" },
  DOCUMENTO: { nome: "Documento ileg\xEDvel, vencido ou com problema", cliente: "n\xE3o conseguimos validar o documento apresentado" },
  IDENTIDADE: { nome: "Identidade n\xE3o confirmada (biometria ou dados)", cliente: "n\xE3o conseguimos confirmar a sua identidade" },
  ATRASO: { nome: "Parcela em atraso em outro contrato", cliente: "existe uma parcela em aberto em outro contrato com a gente" },
  HISTORICO: { nome: "Hist\xF3rico de pagamento com a loja", cliente: "o hist\xF3rico de pagamentos com a gente n\xE3o permite um novo cr\xE9dito agora" },
  CONTRATOS: { nome: "Muitos contratos em andamento", cliente: "j\xE1 existem contratos em andamento no seu nome" },
  AREA: { nome: "Fora da \xE1rea atendida", cliente: "o endere\xE7o est\xE1 fora da \xE1rea que atendemos" },
  POLITICA: { nome: "Fora da pol\xEDtica de cr\xE9dito (idade, prazo)", cliente: "a proposta est\xE1 fora da nossa pol\xEDtica de cr\xE9dito" },
  FRAUDE: { nome: "Suspeita de fraude", cliente: "n\xE3o foi poss\xEDvel aprovar a proposta com os dados apresentados" },
  OUTRO: { nome: "Outro motivo (descrever no parecer)", cliente: "a proposta n\xE3o atende aos crit\xE9rios de cr\xE9dito neste momento" }
};
function credPrimeiro(n) {
  const p = String(n || "").trim().split(/\s+/)[0] || "";
  return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : "cliente";
}
function credTextoReprova(v, motivo) {
  const m = MOTIVOS_REPROVA[motivo] || MOTIVOS_REPROVA.OUTRO;
  return `Ol\xE1, ${credPrimeiro(v.clienteNome)}. A sua proposta n\xBA ${v.numero || ""} n\xE3o foi aprovada porque ${m.cliente}. Voc\xEA tem o direito de pedir que uma pessoa da nossa equipe revise esta decis\xE3o: \xE9 s\xF3 pedir na loja ou pelo nosso atendimento.`;
}
function credTextoMantida(v) {
  return `Ol\xE1, ${credPrimeiro(v.clienteNome)}. Uma pessoa da nossa equipe revisou a sua proposta n\xBA ${v.numero || ""} e a decis\xE3o foi mantida. Voc\xEA pode fazer uma nova proposta mais para frente.`;
}
function credErro(m, s = 400, extra = {}) {
  return Object.assign(new Error(m), { status: s, ...extra });
}
function credCampo(o, caminho) {
  return String(caminho || "").split(".").filter(Boolean).reduce((a, k) => a == null ? void 0 : a[k], o);
}
function credCpf(x) {
  const c = String(x || "").replace(/\D/g, "");
  if (c.length !== 11) throw credErro("CPF inv\xE1lido");
  return c;
}
function credB64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
  return btoa(s);
}
async function credConfig() {
  const s = (await db.collection("config").doc("sistema").get()).data() || {};
  return { sistema: s, C: { ...CREDITO_PADRAO, ...s.credito || {} } };
}
async function registrarConsulta(c, dias = CREDITO_PADRAO.guardarConsultasDias) {
  try {
    if (!c.cpf) return;
    await db.collection("consultasCredito").add({
      cpf: String(c.cpf).replace(/\D/g, ""),
      vendaId: c.vendaId || "",
      tipo: c.tipo,
      fonte: c.fonte || "NexumCell",
      resultado: String(c.resultado || "").slice(0, 120),
      resumo: String(c.resumo || "").slice(0, 300),
      por: c.por || "",
      porNome: c.porNome || "",
      papel: c.papel || "",
      em: Date.now(),
      expiraEm: new Date(Date.now() + Math.max(30, Number(dias) || 1825) * 864e5)
    });
  } catch (e) {
    console.warn("consulta de cr\xE9dito", e.message);
  }
}
// ---------- birôs: estrutura pronta, formato ajustado na homologação com o manual de cada birô ----------
var BIROS = {
  serasa: { nome: "Serasa Experian", prefixo: "SERASA", contratar: "contrato do produto Score e Atributos via API com a Serasa Experian, com client_id e client_secret de homologa\xE7\xE3o e o manual da API" },
  spc: { nome: "SPC Brasil", prefixo: "SPC", contratar: "contrato com a CDL da cidade para o SPC Brasil, com o usu\xE1rio e a senha da API e o manual dos produtos contratados" },
  boavista: { nome: "Boa Vista (Equifax)", prefixo: "BOAVISTA", contratar: "contrato com a Boa Vista (Equifax) para o produto de score via API, com as credenciais de homologa\xE7\xE3o e o manual" }
};
var _tokensCredito = {};
// credenciais cadastradas pelo Dono nas Configurações: os segredos ficam em segredos/credito (só o servidor lê);
// endereços, campos da resposta e a chave liga/desliga ficam em config/sistema.credito.servicos. O que estiver no
// painel vale antes do que estiver nas variáveis do Cloudflare.
var _credPainel = { em: 0, cofre: {}, serv: {} };
async function credCarregarPainel(forcar = false) {
  if (!forcar && _credPainel.em > Date.now() - 6e4) return _credPainel;
  let cofre = {}, serv = {};
  try {
    cofre = (await db.collection("segredos").doc("credito").get()).data() || {};
  } catch (e) {
    cofre = {};
  }
  try {
    serv = ((await db.collection("config").doc("sistema").get()).data() || {}).credito?.servicos || {};
  } catch (e) {
    serv = {};
  }
  _credPainel = { em: Date.now(), cofre, serv };
  return _credPainel;
}
function credValor(id, campo, envk, segredo = false) {
  const fonte = segredo ? _credPainel.cofre[id + "_" + campo] : (_credPainel.serv[id] || {})[campo];
  const v = String(fonte ?? "").trim();
  return v || String(process.env[envk] || "").trim();
}
function biroConf(id) {
  const b = BIROS[id];
  if (!b) return null;
  const P = b.prefixo + "_", pn = _credPainel.serv[id] || {};
  const v = (campo, k) => credValor(id, campo, P + k), sg = (campo, k) => credValor(id, campo, P + k, true);
  const conf = {
    id,
    nome: b.nome,
    auth: v("auth", "AUTH") || "oauth",
    clientId: sg("clientId", "CLIENT_ID"),
    segredo: sg("clientSecret", "CLIENT_SECRET"),
    usuario: sg("usuario", "USUARIO"),
    senha: sg("senha", "SENHA"),
    escopo: v("escopo", "ESCOPO"),
    urlToken: v("urlToken", "URL_TOKEN"),
    urlConsulta: v("urlConsulta", "URL_CONSULTA"),
    metodo: (v("metodo", "METODO") || "POST").toUpperCase(),
    corpo: v("corpo", "CORPO"),
    campoScore: v("campoScore", "CAMPO_SCORE"),
    campoSituacao: v("campoSituacao", "CAMPO_SITUACAO_CPF"),
    campoNome: v("campoNome", "CAMPO_NOME_CONFERE"),
    campoRestricoes: v("campoRestricoes", "CAMPO_RESTRICOES"),
    homologado: typeof pn.homologado === "boolean" ? pn.homologado : String(process.env[P + "HOMOLOGADO"] || "").trim() === "1",
    ambiente: v("ambiente", "AMBIENTE") || "homologacao",
    desligado: pn.ligado === false,
    contratar: b.contratar
  };
  const falta = [], f = (rotulo, k) => falta.push(`${rotulo} (${P + k})`);
  if (!conf.urlConsulta) f("endere\xE7o da consulta", "URL_CONSULTA");
  else if (!/^https:\/\//.test(conf.urlConsulta)) f("endere\xE7o da consulta come\xE7ando com https://", "URL_CONSULTA");
  if (conf.auth === "oauth") {
    if (!conf.clientId) f("client_id", "CLIENT_ID");
    if (!conf.segredo) f("client_secret", "CLIENT_SECRET");
    if (!conf.urlToken) f("endere\xE7o do token", "URL_TOKEN");
    else if (!/^https:\/\//.test(conf.urlToken)) f("endere\xE7o do token come\xE7ando com https://", "URL_TOKEN");
  } else if (conf.auth === "basica") {
    if (!conf.usuario) f("usu\xE1rio", "USUARIO");
    if (!conf.senha) f("senha", "SENHA");
  } else f("tipo de acesso, oauth ou basica", "AUTH");
  if (conf.metodo === "POST" && !conf.corpo) f("modelo do pedido, do manual", "CORPO");
  if (!conf.campoScore && !conf.campoSituacao) f("campo do score ou da situa\xE7\xE3o do CPF, do manual", "CAMPO_SCORE");
  conf.falta = falta;
  conf.completo = !falta.length;
  conf.ligado = conf.completo && !conf.desligado;
  return conf;
}
function statusBiro(id) {
  const c = biroConf(id);
  return { id, nome: c.nome, situacao: c.ligado ? c.homologado ? "LIGADO" : "EM_HOMOLOGACAO" : c.completo && c.desligado ? "DESLIGADO" : "NAO_CONFIGURADO", ambiente: c.ambiente, falta: c.falta, contratar: c.contratar };
}
async function credToken(chave, urlToken, clientId, segredo, escopo, fetchFn = fetch) {
  const k = _tokensCredito[chave];
  if (k && k.exp > Date.now() + 6e4) return k.token;
  const r = await fetchFn(urlToken, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + btoa(clientId + ":" + segredo) }, body: "grant_type=client_credentials" + (escopo ? "&scope=" + encodeURIComponent(escopo) : "") });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw credErro(`o servi\xE7o recusou o acesso (HTTP ${r.status})`, 502);
  _tokensCredito[chave] = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 600) * 1e3 };
  return j.access_token;
}
function credModelo(tpl, dados) {
  return JSON.parse(tpl, (k, val) => typeof val === "string" ? val.replace(/\{(cpf|nome|nasc)\}/g, (_, x) => String(dados[x] || "")) : val);
}
async function consultarBiro(id, cliente, fetchFn = fetch) {
  await credCarregarPainel();
  const conf = biroConf(id);
  if (!conf) throw credErro("bir\xF4 desconhecido");
  if (conf.completo && conf.desligado) throw credErro(`${conf.nome} est\xE1 desligado nas Configura\xE7\xF5es do Dono.`, 400, { naoConfigurado: true, falta: [] });
  if (!conf.ligado) throw credErro(`${conf.nome} n\xE3o configurado. Falta: ${conf.falta.join(", ")}. Para contratar: ${conf.contratar}.`, 400, { naoConfigurado: true, falta: conf.falta });
  const dados = { cpf: credCpf(cliente.cpf), nome: cliente.nome || "", nasc: cliente.nasc || "" };
  const h = { Accept: "application/json" };
  if (conf.auth === "oauth") h.Authorization = "Bearer " + await credToken("biro_" + id, conf.urlToken, conf.clientId, conf.segredo, conf.escopo, fetchFn);
  else h.Authorization = "Basic " + btoa(conf.usuario + ":" + conf.senha);
  const url = conf.urlConsulta.replace("{cpf}", dados.cpf);
  const op = { method: conf.metodo, headers: h };
  if (conf.metodo === "POST") {
    h["Content-Type"] = "application/json";
    op.body = JSON.stringify(credModelo(conf.corpo, dados));
  }
  const r = await fetchFn(url, op);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw credErro(`${conf.nome} respondeu HTTP ${r.status}`, 502);
  const score = conf.campoScore ? Number(credCampo(j, conf.campoScore)) : NaN;
  const sit = conf.campoSituacao ? credCampo(j, conf.campoSituacao) : void 0;
  const nomeOk = conf.campoNome ? credCampo(j, conf.campoNome) : void 0;
  const rest = conf.campoRestricoes ? credCampo(j, conf.campoRestricoes) : void 0;
  return {
    fonte: id,
    nome: conf.nome,
    score: Number.isFinite(score) ? score : null,
    situacaoCpf: sit == null || sit === "" ? null : String(sit).slice(0, 40),
    nomeConfere: typeof nomeOk === "boolean" ? nomeOk : null,
    restricoes: Array.isArray(rest) ? rest.length : rest != null && Number.isFinite(Number(rest)) ? Number(rest) : null,
    homologado: conf.homologado,
    ambiente: conf.ambiente,
    em: Date.now()
  };
}
// o que o birô acrescenta ao parecer: identidade vai para análise humana, score e restrições são só informação
function biroNoParecer(b) {
  const manual = [], info = [];
  if (!b || b.erro) return { manual, info: b?.erro ? ["bir\xF4 n\xE3o respondeu: " + b.erro] : [] };
  if (b.situacaoCpf && /cancel|suspens|nul|falec|pendente de regulariz/i.test(b.situacaoCpf)) manual.push(`${b.nome}: CPF com situa\xE7\xE3o "${b.situacaoCpf}" na Receita`);
  if (b.nomeConfere === false) manual.push(`${b.nome}: o nome n\xE3o confere com o CPF`);
  if (b.score != null) info.push(`score ${b.nome}: ${b.score} (s\xF3 informativo, n\xE3o reprova)`);
  if (b.restricoes != null) info.push(`${b.nome}: ${b.restricoes} restri\xE7\xE3o(\xF5es) (s\xF3 informativo)`);
  return { manual, info };
}
// ---------- Datavalid (Serpro): selfie x foto do governo ----------
function datavalidConf() {
  const pn = _credPainel.serv.datavalid || {};
  const v = (campo, k) => credValor("datavalid", campo, "DATAVALID_" + k), sg = (campo, k) => credValor("datavalid", campo, "DATAVALID_" + k, true);
  const c = {
    chave: sg("consumerKey", "CONSUMER_KEY"),
    segredo: sg("consumerSecret", "CONSUMER_SECRET"),
    urlToken: v("urlToken", "URL_TOKEN"),
    url: v("url", "URL_VALIDACAO"),
    limiar: Math.min(1, Math.max(0.5, Number(v("limiar", "LIMIAR")) || 0.85)),
    campoDisponivel: v("campoDisponivel", "CAMPO_DISPONIVEL") || "biometria_face.disponivel",
    campoSimilaridade: v("campoSimilaridade", "CAMPO_SIMILARIDADE") || "biometria_face.similaridade",
    campoNome: v("campoNome", "CAMPO_NOME") || "nome",
    homologado: typeof pn.homologado === "boolean" ? pn.homologado : String(process.env.DATAVALID_HOMOLOGADO || "").trim() === "1",
    desligado: pn.ligado === false,
    contratar: "contrato do Datavalid (valida\xE7\xE3o facial) com o Serpro, com a consumer key e a consumer secret, e a confirma\xE7\xE3o do formato do pedido e da resposta no manual da vers\xE3o contratada"
  };
  const falta = [], f = (rotulo, k) => falta.push(`${rotulo} (DATAVALID_${k})`);
  if (!c.chave) f("consumer key", "CONSUMER_KEY");
  if (!c.segredo) f("consumer secret", "CONSUMER_SECRET");
  if (!c.urlToken) f("endere\xE7o do token", "URL_TOKEN");
  else if (!/^https:\/\//.test(c.urlToken)) f("endere\xE7o do token come\xE7ando com https://", "URL_TOKEN");
  if (!c.url) f("endere\xE7o da valida\xE7\xE3o", "URL_VALIDACAO");
  else if (!/^https:\/\//.test(c.url)) f("endere\xE7o da valida\xE7\xE3o come\xE7ando com https://", "URL_VALIDACAO");
  c.falta = falta;
  c.completo = !falta.length;
  c.ligado = c.completo && !c.desligado;
  return c;
}
function statusDatavalid() {
  const c = datavalidConf();
  return { nome: "Datavalid (Serpro)", situacao: c.ligado ? c.homologado ? "LIGADO" : "EM_HOMOLOGACAO" : c.completo && c.desligado ? "DESLIGADO" : "NAO_CONFIGURADO", falta: c.falta, contratar: c.contratar, limiar: c.limiar };
}
async function credFoto(selfie, fetchFn = fetch) {
  const s = String(selfie || "");
  if (s.startsWith("data:")) return s.slice(s.indexOf(",") + 1);
  if (/^https:\/\//.test(s)) {
    const r = await fetchFn(s);
    if (!r.ok) throw credErro("n\xE3o consegui abrir a selfie guardada", 502);
    const u8 = new Uint8Array(await r.arrayBuffer());
    if (u8.length > 3e6) throw credErro("selfie maior que 3 MB");
    return credB64(u8);
  }
  throw credErro("a proposta n\xE3o tem selfie");
}
async function validarDatavalid(vendaId, fetchFn = fetch) {
  await credCarregarPainel();
  const c = datavalidConf();
  if (c.completo && c.desligado) throw credErro("Datavalid est\xE1 desligado nas Configura\xE7\xF5es do Dono.", 400, { naoConfigurado: true, falta: [] });
  if (!c.ligado) throw credErro(`Datavalid n\xE3o configurado. Falta: ${c.falta.join(", ")}. Para contratar: ${c.contratar}.`, 400, { naoConfigurado: true, falta: c.falta });
  const v = (await db.collection("vendas").doc(vendaId).get()).data();
  if (!v) throw credErro("venda n\xE3o encontrada", 404);
  const docs = (await db.collection("docs").doc(vendaId).get()).data() || {};
  if (!docs.consentimentoBiometria) throw credErro("sem o aceite do cliente para a biometria registrado nesta proposta (LGPD): a selfie n\xE3o vai para o Serpro", 409);
  const cl = v.cliente || {};
  const foto = await credFoto(docs.selfie, fetchFn);
  const token = await credToken("datavalid", c.urlToken, c.chave, c.segredo, "", fetchFn);
  const r = await fetchFn(c.url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ key: { cpf: credCpf(v.clienteCpf) }, answer: { nome: cl.nome || v.clienteNome || "", ...cl.nasc ? { data_nascimento: cl.nasc } : {}, biometria_face: foto } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw credErro(`Datavalid respondeu HTTP ${r.status}`, 502);
  const disp = credCampo(j, c.campoDisponivel), sim = Number(credCampo(j, c.campoSimilaridade)), nome = credCampo(j, c.campoNome);
  const out = {
    disponivel: disp === false ? false : Number.isFinite(sim),
    similaridade: Number.isFinite(sim) ? Math.round(sim * 1e3) / 1e3 : null,
    limiar: c.limiar,
    confere: disp === false || !Number.isFinite(sim) ? null : sim >= c.limiar,
    nomeConfere: typeof nome === "boolean" ? nome : null,
    homologado: c.homologado,
    em: Date.now()
  };
  await db.collection("vendas").doc(vendaId).set({ verificacao: { ...v.verificacao || {}, datavalid: out } }, { merge: true });
  return { out, v };
}
// ---------- alçadas e segunda aprovação ----------
function credMotivosSegunda(v, C, limite, quem) {
  if (quem.role === "DONO") return [];
  const m = [], exp = Number(limite) || Number(v.motor?.limite) || Infinity;
  if (Number(C.alcadaFinanceiro) > 0 && exp > Number(C.alcadaFinanceiro)) m.push(exp === Infinity ? `aprova\xE7\xE3o sem limite de valor (sua al\xE7ada \xE9 at\xE9 R$ ${C.alcadaFinanceiro})` : `valor financiado de at\xE9 R$ ${exp} passa da sua al\xE7ada (R$ ${C.alcadaFinanceiro})`);
  if ((C.faixasSegunda || []).includes(v.motor?.sigla)) m.push(`pontua\xE7\xE3o de risco ${v.motor.sigla}`);
  if (C.segundaComFraude && (v.alertasFraude || []).length) m.push("alerta de fraude entre lojas");
  return m;
}
function credAnalise(v, b, quem, base) {
  const r0 = String(b.resultado || "");
  const ck = { cpf: !!b.checklist?.cpf, bio: !!b.checklist?.bio, doc: !!b.checklist?.doc };
  let r = r0, contra = null;
  const pctBase = Number(base.entradaPct) || 30;
  if (r0 === "CONTRA") {
    const ep = Math.round(Number(b.entradaPct) || 0), lm = Number(b.limite) || 0;
    if (ep <= pctBase && !lm) throw credErro(`Para a contraproposta, aumente a entrada m\xEDnima (acima de ${pctBase}%) ou defina o valor financiado m\xE1ximo.`);
    if (ep > 90) throw credErro("Entrada m\xEDnima de no m\xE1ximo 90%");
    contra = { entradaPct: Math.max(pctBase, ep), limite: lm || null };
    r = "APROVADA";
  } else if (r0 === "APROVADA" && Math.round(Number(b.entradaPct) || 0) > pctBase) contra = { entradaPct: Math.min(90, Math.round(Number(b.entradaPct))), limite: null };
  if (!["APROVADA", "REPROVADA"].includes(r)) throw credErro("resultado inv\xE1lido");
  const obs = String(b.obs || "").trim().slice(0, 1e3);
  if (r === "APROVADA" && !(ck.cpf && ck.bio && ck.doc)) throw credErro("Para aprovar, marque as tr\xEAs confer\xEAncias.");
  const a = { resultado: r, por: quem.uid, porNome: quem.nome, em: Date.now(), motorSugeriu: v.motor?.resultado || null, score: Number(b.score) || null, limite: Number(b.limite) || null, obs, checklist: ck, ...contra ? { contraproposta: contra } : {} };
  if (r === "REPROVADA") {
    const mot = String(b.motivo || "");
    if (!MOTIVOS_REPROVA[mot]) throw credErro("Escolha o motivo da reprova\xE7\xE3o.");
    if (!obs) throw credErro("Escreva o parecer da reprova\xE7\xE3o (fica s\xF3 para a equipe).");
    Object.assign(a, { motivo: mot, motivoNome: MOTIVOS_REPROVA[mot].nome, textoCliente: credTextoReprova(v, mot), revisaoPossivel: true });
  }
  return a;
}
async function credDecidir(vendaId, b, quem, C, sistema) {
  const ref = db.collection("vendas").doc(vendaId), pref = db.collection("aprovacoesPendentes").doc(vendaId);
  return db.runTransaction(async (t) => {
    const v = (await t.get(ref)).data();
    if (!v) throw credErro("venda n\xE3o encontrada", 404);
    if (v.status !== "ANALISE") throw credErro("esta proposta n\xE3o est\xE1 mais em an\xE1lise", 409);
    const pend = (await t.get(pref)).data() || null;
    let a = credAnalise(v, b, quem, sistema);
    if (a.resultado === "APROVADA") {
      if (pend && pend.uid !== quem.uid) {
        a = { ...pend.proposta, segunda: { uid: quem.uid, nome: quem.nome, em: Date.now() }, primeira: { uid: pend.uid, nome: pend.nome, em: pend.em, motivos: pend.motivos } };
      } else {
        const mot = credMotivosSegunda(v, C, a.contraproposta?.limite || a.limite, quem);
        if (mot.length) {
          if (pend && C.segundaOutraPessoa !== false) throw credErro("A segunda aprova\xE7\xE3o precisa ser de outra pessoa.", 409);
          if (!pend) {
            t.set(pref, { uid: quem.uid, nome: quem.nome, em: Date.now(), motivos: mot, proposta: a, vendaNumero: v.numero || null });
            t.set(ref, { segundaPendente: { nome: quem.nome, em: Date.now(), motivos: mot } }, { merge: true });
            return { pendente: true, motivos: mot, v };
          }
        }
      }
    }
    t.set(ref, { status: a.resultado, analise: a, segundaPendente: null }, { merge: true });
    if (pend) t.delete(pref);
    return { pendente: false, analise: a, v };
  });
}
function credPeriodo(b) {
  const de = Date.parse(String(b.de || "") + "T00:00:00-03:00"), ate = Date.parse(String(b.ate || "") + "T23:59:59-03:00");
  if (!Number.isFinite(de) || !Number.isFinite(ate) || ate < de) throw credErro("per\xEDodo inv\xE1lido");
  if (ate - de > 92 * 864e5) throw credErro("per\xEDodo de no m\xE1ximo 92 dias");
  return { de, ate };
}
function credRelatorio(vendas) {
  const zero = () => ({ total: 0, aprovadas: 0, reprovadas: 0, contrapropostas: 0, emAnalise: 0 });
  const geral = { ...zero(), pendentesSegunda: 0, revisoesPedidas: 0, revisoesAprovadas: 0, revisoesMantidas: 0, divergenciasMotor: 0 };
  const porMotivo = {}, porLoja = {}, porVendedor = {};
  const somar = (o, v) => {
    o.total++;
    const a = v.analise || {};
    if (v.status === "ANALISE") o.emAnalise++;
    else if (a.resultado === "APROVADA" || ["APROVADA", "AGUARDANDO_ENTRADA", "INSTALANDO", "ATIVA", "QUITADA", "RETOMADA"].includes(v.status)) {
      o.aprovadas++;
      if (a.contraproposta) o.contrapropostas++;
    } else if (v.status === "REPROVADA" || a.resultado === "REPROVADA") o.reprovadas++;
  };
  for (const v of vendas) {
    if (["RASCUNHO", "REMOTA"].includes(v.status)) continue;
    somar(geral, v);
    const a = v.analise || {};
    if (v.segundaPendente && v.status === "ANALISE") geral.pendentesSegunda++;
    const rv = v.revisaoCredito?.status;
    if (rv) geral.revisoesPedidas++;
    if (rv === "APROVADA") geral.revisoesAprovadas++;
    if (rv === "MANTIDA") geral.revisoesMantidas++;
    if (v.status === "REPROVADA" || a.resultado === "REPROVADA") {
      const k = a.motivo || (a.por === "motor" ? "MOTOR" : "SEM_MOTIVO");
      porMotivo[k] = (porMotivo[k] || 0) + 1;
    }
    const m = v.motor?.resultado, h = a.resultado;
    if (a.por && a.por !== "motor" && (m === "APROVAR" && h === "REPROVADA" || m === "REPROVAR" && h === "APROVADA")) geral.divergenciasMotor++;
    somar(porLoja[v.lojaNome || v.lojaId || "—"] ||= zero(), v);
    somar(porVendedor[v.vendedorNome || v.vendedorUid || "—"] ||= zero(), v);
  }
  const lista = (o) => Object.entries(o).map(([nome, x]) => ({ nome, ...x, taxaAprovacao: x.aprovadas + x.reprovadas ? Math.round(x.aprovadas / (x.aprovadas + x.reprovadas) * 1e3) / 10 : null })).sort((a, b) => b.total - a.total);
  return { geral, porMotivo: Object.entries(porMotivo).map(([codigo, n]) => ({ codigo, nome: MOTIVOS_REPROVA[codigo]?.nome || (codigo === "MOTOR" ? "Reprovado pelas regras do motor" : "Sem motivo registrado (antes da fase 6)"), n })).sort((a, b) => b.n - a.n), porLoja: lista(porLoja), porVendedor: lista(porVendedor) };
}
async function handlerCredito(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {}, acao = String(b.acao || "");
    const { C, sistema } = await credConfig();
    await credCarregarPainel(acao === "status" || acao === "testarServico");
    const vendaDe = async (id) => {
      const v = (await db.collection("vendas").doc(String(id || "")).get()).data();
      if (!v) throw credErro("venda n\xE3o encontrada", 404);
      return v;
    };
    if (acao === "status") {
      await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE"]);
      return res.status(200).json({ config: C, biros: Object.keys(BIROS).map(statusBiro), datavalid: statusDatavalid(), motivos: Object.entries(MOTIVOS_REPROVA).map(([codigo, m]) => ({ codigo, nome: m.nome })) });
    }
    if (acao === "testarServico") {
      await exigirEquipe(req, ["DONO"]);
      const sv = String(b.servico || "");
      const x = sv === "datavalid" ? datavalidConf() : biroConf(sv);
      if (!x) throw credErro("servi\xE7o desconhecido");
      const nome = sv === "datavalid" ? "Datavalid (Serpro)" : x.nome;
      if (!x.completo) throw credErro(`${nome}: falta ${x.falta.join(", ")}.`, 400, { naoConfigurado: true, falta: x.falta });
      if (sv !== "datavalid" && x.auth !== "oauth") return res.status(200).json({ ok: true, semTeste: true, mensagem: `${nome} usa usu\xE1rio e senha direto na consulta, ent\xE3o s\xF3 d\xE1 para conferir na primeira consulta.` });
      const chave = sv === "datavalid" ? "datavalid" : "biro_" + sv;
      delete _tokensCredito[chave];
      await credToken(chave, x.urlToken, sv === "datavalid" ? x.chave : x.clientId, x.segredo, sv === "datavalid" ? "" : x.escopo);
      return res.status(200).json({ ok: true, mensagem: `${nome} aceitou as credenciais. Nenhuma consulta paga foi feita.` });
    }
    if (acao === "painel") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE"]);
      const id = String(b.vendaId || ""), v = await vendaDe(id), cl = v.cliente || {}, m = v.motor || null;
      const pend = (await db.collection("aprovacoesPendentes").doc(id).get()).data() || null;
      const hist = (await db.collection("consultasCredito").where("cpf", "==", String(v.clienteCpf || "")).get()).docs.map((d) => d.data()).sort((a, c) => c.em - a.em).slice(0, 30);
      const renda = Number(cl.renda) || 0;
      const recomendacao = !m ? "O motor ainda n\xE3o avaliou esta proposta." : m.resultado === "APROVAR" ? `O motor recomenda aprovar com at\xE9 R$ ${m.limite}${m.entradaMin ? ` e entrada a partir de ${m.entradaMin}%` : ""}.` : m.resultado === "REPROVAR" ? "O motor recomenda reprovar: " + (m.reprova || []).join("; ") : "O motor pede an\xE1lise humana: " + (m.manual || []).join("; ");
      await registrarConsulta({ cpf: v.clienteCpf, vendaId: id, tipo: "painel", resultado: "aberto", por: quem.uid, porNome: quem.nome, papel: quem.role }, C.guardarConsultasDias);
      return res.status(200).json({
        numero: v.numero || null,
        status: v.status,
        motor: m,
        renda,
        parcelaMax: m?.parcelaMax || null,
        comprometimentoMax: m?.comprometimentoMax || null,
        fraude: v.alertasFraude || [],
        biro: v.biro || null,
        datavalid: v.verificacao?.datavalid || null,
        serasaAsaas: v.serasa ? { em: v.serasa.em, por: v.serasa.por } : null,
        recomendacao,
        alcada: { ligada: !!C.peloServidor, alcadaFinanceiro: Number(C.alcadaFinanceiro) || 0, faixasSegunda: C.faixasSegunda || [], motivosAgora: credMotivosSegunda(v, C, null, { role: "FINANCEIRO" }) },
        pendenteSegunda: pend ? { nome: pend.nome, em: pend.em, motivos: pend.motivos, proposta: { resultado: pend.proposta?.resultado, limite: pend.proposta?.limite, contraproposta: pend.proposta?.contraproposta || null, obs: pend.proposta?.obs || "" }, minha: pend.uid === quem.uid } : null,
        revisao: v.revisaoCredito || null,
        textoCliente: v.analise?.textoCliente || null,
        consultas: hist.map((x) => ({ tipo: x.tipo, fonte: x.fonte, resultado: x.resultado, resumo: x.resumo, porNome: x.porNome, em: x.em }))
      });
    }
    if (acao === "consultas") {
      await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE"]);
      const cpf = credCpf(b.cpf);
      const hist = (await db.collection("consultasCredito").where("cpf", "==", cpf).get()).docs.map((d) => d.data()).sort((a, c) => c.em - a.em).slice(0, 100);
      return res.status(200).json({ consultas: hist.map((x) => ({ tipo: x.tipo, fonte: x.fonte, resultado: x.resultado, resumo: x.resumo, porNome: x.porNome, papel: x.papel, vendaId: x.vendaId, em: x.em })) });
    }
    if (acao === "decidir") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const id = String(b.vendaId || "");
      const out = await credDecidir(id, b, quem, C, sistema);
      const v = out.v;
      if (out.pendente) {
        await db.collection("logs").add({ em: Date.now(), acao: "Aprova\xE7\xE3o de cr\xE9dito esperando a segunda pessoa", alvo: id, det: out.motivos.join("; "), por: quem.nome });
        await registrarConsulta({ cpf: v.clienteCpf, vendaId: id, tipo: "decisao", resultado: "primeira aprova\xE7\xE3o (falta a segunda)", resumo: out.motivos.join("; "), por: quem.uid, porNome: quem.nome, papel: quem.role }, C.guardarConsultasDias);
        return res.status(200).json({ ok: true, pendente: true, motivos: out.motivos });
      }
      const a = out.analise;
      await db.collection("logs").add({ em: Date.now(), acao: a.resultado === "APROVADA" ? a.contraproposta ? "Aprovado com contraproposta" : "Cr\xE9dito aprovado" : "Cr\xE9dito reprovado", alvo: id, det: [a.obs, a.motivoNome, a.segunda ? `segunda aprova\xE7\xE3o de ${a.segunda.nome} (primeira: ${a.primeira.nome})` : ""].filter(Boolean).join(" \xB7 ").slice(0, 400), por: quem.nome });
      await registrarConsulta({ cpf: v.clienteCpf, vendaId: id, tipo: "decisao", resultado: a.resultado, resumo: a.motivoNome || (a.segunda ? "segunda aprova\xE7\xE3o" : ""), por: quem.uid, porNome: quem.nome, papel: quem.role }, C.guardarConsultasDias);
      return res.status(200).json({ ok: true, pendente: false, status: a.resultado, textoCliente: a.textoCliente || null, segunda: !!a.segunda });
    }
    if (acao === "cancelarSegunda") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const id = String(b.vendaId || "");
      await db.collection("aprovacoesPendentes").doc(id).delete();
      await db.collection("vendas").doc(id).set({ segundaPendente: null }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: "Primeira aprova\xE7\xE3o de cr\xE9dito desfeita", alvo: id, det: String(b.motivo || "").slice(0, 300), por: quem.nome });
      return res.status(200).json({ ok: true });
    }
    if (acao === "pedirRevisao") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE", "GERENTE", "VENDEDOR"]);
      const id = String(b.vendaId || ""), v = await vendaDe(id);
      if (quem.role === "VENDEDOR" && v.vendedorUid !== quem.uid) throw credErro("sem permiss\xE3o", 403);
      if (quem.role === "GERENTE" && v.lojaId !== quem.lojaId) throw credErro("sem permiss\xE3o", 403);
      if (v.status !== "REPROVADA") throw credErro("s\xF3 d\xE1 para pedir revis\xE3o de uma proposta reprovada", 409);
      if (v.revisaoCredito?.status === "PENDENTE") return res.status(200).json({ ok: true, jaPedida: true });
      const rv = { status: "PENDENTE", pedidaEm: Date.now(), pedidaPor: quem.nome, canal: ["loja", "atendimento", "whatsapp", "app"].includes(b.canal) ? b.canal : "loja", motivo: String(b.motivo || "").trim().slice(0, 500) };
      await db.collection("vendas").doc(id).set({ revisaoCredito: rv }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: "Cliente pediu revis\xE3o da reprova\xE7\xE3o", alvo: id, det: rv.motivo, por: quem.nome });
      await registrarConsulta({ cpf: v.clienteCpf, vendaId: id, tipo: "revisao", resultado: "pedida", por: quem.uid, porNome: quem.nome, papel: quem.role }, C.guardarConsultasDias);
      return res.status(200).json({ ok: true });
    }
    if (acao === "revisar") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const id = String(b.vendaId || ""), v = await vendaDe(id), a0 = v.analise || {};
      if (v.status !== "REPROVADA") throw credErro("esta proposta n\xE3o est\xE1 mais reprovada", 409);
      if (quem.role !== "DONO" && a0.por === quem.uid) throw credErro("A revis\xE3o precisa ser de outra pessoa, n\xE3o de quem reprovou.", 409);
      const obs = String(b.obs || "").trim().slice(0, 1e3);
      if (!obs) throw credErro("Escreva o motivo da revis\xE3o.");
      const anterior = { por: a0.porNome || a0.por || "", em: a0.em || null, obs: a0.obs || "", motivo: a0.motivo || null };
      if (b.resultado === "MANTER") {
        const rv = { ...v.revisaoCredito || {}, status: "MANTIDA", revisadaEm: Date.now(), revisadaPor: quem.nome, obs };
        await db.collection("vendas").doc(id).set({ revisaoCredito: rv }, { merge: true });
        await db.collection("logs").add({ em: Date.now(), acao: "Revis\xE3o humana manteve a reprova\xE7\xE3o", alvo: id, det: obs, por: quem.nome });
        await registrarConsulta({ cpf: v.clienteCpf, vendaId: id, tipo: "revisao", resultado: "mantida", por: quem.uid, porNome: quem.nome, papel: quem.role }, C.guardarConsultasDias);
        return res.status(200).json({ ok: true, status: "REPROVADA", textoCliente: credTextoMantida(v) });
      }
      if (b.resultado !== "APROVAR") throw credErro("resultado inv\xE1lido");
      const pctBase = Number(sistema.entradaPct) || 30, ep = Math.min(90, Math.max(pctBase, Math.round(Number(b.entradaPct) || pctBase))), lm = Number(b.limite) || 0;
      const mot = credMotivosSegunda(v, C, lm || null, quem);
      if (C.peloServidor && mot.length) throw credErro("Esta aprova\xE7\xE3o passa da sua al\xE7ada (" + mot.join("; ") + "): precisa ser do dono.", 409);
      const contra = ep > pctBase || lm ? { entradaPct: ep, limite: lm || null } : null;
      const analise = { resultado: "APROVADA", por: quem.uid, porNome: quem.nome, em: Date.now(), obs: "Aprovada na revis\xE3o humana: " + obs, checklist: { cpf: true, bio: true, doc: true }, limite: lm || null, revisao: { de: "REPROVADA", em: Date.now(), por: quem.nome, anterior }, contraproposta: contra };
      await db.runTransaction(async (t) => {
        const ref = db.collection("vendas").doc(id), atual = (await t.get(ref)).data();
        if (atual?.status !== "REPROVADA") throw credErro("esta proposta n\xE3o est\xE1 mais reprovada", 409);
        t.set(ref, { status: "APROVADA", analise, revisaoCredito: { ...atual.revisaoCredito || {}, status: "APROVADA", revisadaEm: Date.now(), revisadaPor: quem.nome, obs } }, { merge: true });
      });
      await db.collection("logs").add({ em: Date.now(), acao: "Proposta reprovada aprovada na revis\xE3o", alvo: id, det: obs + (contra ? ` \xB7 entrada m\xEDn. ${ep}%${lm ? " \xB7 at\xE9 R$ " + lm : ""}` : ""), por: quem.nome });
      await registrarConsulta({ cpf: v.clienteCpf, vendaId: id, tipo: "revisao", resultado: "aprovada", por: quem.uid, porNome: quem.nome, papel: quem.role }, C.guardarConsultasDias);
      return res.status(200).json({ ok: true, status: "APROVADA" });
    }
    if (acao === "pendencias") {
      await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const segunda = (await db.collection("aprovacoesPendentes").get()).docs.map((d) => ({ vendaId: d.id, numero: d.data().vendaNumero, nome: d.data().nome, em: d.data().em, motivos: d.data().motivos }));
      const revisoes = (await db.collection("vendas").where("revisaoCredito.status", "==", "PENDENTE").get()).docs.map((d) => ({ vendaId: d.id, numero: d.data().numero, cliente: d.data().clienteNome, loja: d.data().lojaNome || "", pedidaEm: d.data().revisaoCredito.pedidaEm, motivo: d.data().revisaoCredito.motivo || "" }));
      return res.status(200).json({ segunda, revisoes });
    }
    if (acao === "relatorio") {
      await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const { de, ate } = credPeriodo(b);
      const vendas = (await db.collection("vendas").where("criadoEm", ">=", de).get()).docs.map((d) => d.data()).filter((v) => (v.criadoEm || 0) <= ate);
      return res.status(200).json({ de: b.de, ate: b.ate, ...credRelatorio(vendas) });
    }
    if (acao === "consultarBiro") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const id = String(b.vendaId || ""), v = await vendaDe(id), fonte = String(b.fonte || C.biroFonte || "");
      const cl = v.cliente || {};
      const r = await consultarBiro(fonte, { cpf: v.clienteCpf, nome: cl.nome || v.clienteNome, nasc: cl.nasc });
      await db.collection("vendas").doc(id).set({ biro: r }, { merge: true });
      const p = biroNoParecer(r);
      await registrarConsulta({ cpf: v.clienteCpf, vendaId: id, tipo: "biro", fonte: r.nome, resultado: r.score != null ? "score " + r.score : r.situacaoCpf || "consultado", resumo: [...p.manual, ...p.info].join("; "), por: quem.uid, porNome: quem.nome, papel: quem.role }, C.guardarConsultasDias);
      return res.status(200).json({ ok: true, biro: r, atencao: p.manual, info: p.info });
    }
    if (acao === "datavalid") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE"]);
      const id = String(b.vendaId || "");
      const { out, v } = await validarDatavalid(id);
      await registrarConsulta({ cpf: v.clienteCpf, vendaId: id, tipo: "datavalid", fonte: "Datavalid (Serpro)", resultado: out.confere == null ? "sem foto de refer\xEAncia no governo" : out.confere ? "rosto confere" : "rosto n\xE3o confere", resumo: out.similaridade != null ? "similaridade " + out.similaridade : "", por: quem.uid, porNome: quem.nome, papel: quem.role }, C.guardarConsultasDias);
      return res.status(200).json({ ok: true, datavalid: out });
    }
    throw credErro("a\xE7\xE3o desconhecida");
  } catch (e) {
    if (!e.status) console.error(e);
    return res.status(e.status || 500).json({ erro: e.message, ...e.naoConfigurado ? { naoConfigurado: true, falta: e.falta } : {} });
  }
}

// api/cron.js
init_brevo();
init_ios();

// api/equipe.js
init_base();
init_brevo();
var PRAZO_AUTO_MS = 2 * 36e5;
var PRE = { DONO: "DON", GERENTE: "GER", VENDEDOR: "VND", FINANCEIRO: "FIN", SUPORTE: "SUP" };
var ORIGEM = () => process.env.PORTAL_ORIGEM || "https://nexumrh.github.io";
var primeiroNome = (n) => String(n || "").trim().split(/\s+/)[0] || "";
var senha6 = () => String(Math.floor(1e5 + Math.random() * 9e5));
async function codigoLivre(role) {
  for (let i = 0; i < 30; i++) {
    const c = PRE[role] + "-" + String(Math.floor(1e3 + Math.random() * 9e3));
    if (!(await db.collection("logins").doc(c).get()).exists) return c;
  }
  throw new Error("n\xE3o foi poss\xEDvel gerar o ID");
}
async function aprovarCadastro(id, por = "Aprova\xE7\xE3o autom\xE1tica (2 h)") {
  const ref = db.collection("cadastrosVendedor").doc(id), c = (await ref.get()).data();
  if (!c || c.status !== "PENDENTE") return { ja: true };
  const loja = c.lojaId ? (await db.collection("lojas").doc(c.lojaId).get()).data() || {} : {};
  if (loja.bloqueada) return { pulou: "loja bloqueada" };
  const email = String(c.email || "").trim().toLowerCase();
  const ja = await db.collection("users").where("email", "==", email).get();
  if (!ja.empty) {
    await ref.set({ status: "RECUSADO", motivo: "Este e-mail j\xE1 tem acesso ao sistema", respondidoEm: Date.now(), respondidoPor: por }, { merge: true });
    return { recusado: true };
  }
  const role = "VENDEDOR", codigo2 = await codigoLivre(role), senha = senha6();
  const u = await auth.createUser({ email, password: senha, displayName: c.nome });
  const agora = Date.now();
  await db.collection("users").doc(u.uid).set({
    nome: c.nome,
    email,
    telefone: c.telefone || "",
    codigo: codigo2,
    role,
    lojaId: c.lojaId || "",
    ativo: true,
    senhaTemporaria: true,
    cpf: c.cpf || "",
    nascimento: c.nascimento || "",
    cargo: c.cargo || "Vendedor(a)",
    cadastradoPor: c.gerenteNome || "",
    criadoEm: agora,
    criadoPor: por,
    ...loja.bloqueada ? { lojaBloqueada: true } : {}
  });
  await db.collection("logins").doc(codigo2).set({ email, uid: u.uid });
  const url = ORIGEM() + "/vendedor/";
  const texto = `Ol\xE1, ${primeiroNome(c.nome)}!

Seu acesso \xE0 NexumCell foi criado${loja.nome ? ` (${loja.nome})` : ""}.

Portal: ${url}
Seu ID: ${codigo2}
Senha tempor\xE1ria: ${senha}

Entre com o ID e a senha tempor\xE1ria. No primeiro acesso voc\xEA cria a sua pr\xF3pria senha e faz o treinamento obrigat\xF3rio: as vendas liberam assim que voc\xEA concluir.`;
  let emailOk2 = false;
  if (brevoLigado()) {
    try {
      await enviarEmail({ para: email, assunto: "Seu acesso ao Portal do Vendedor \u2014 NexumCell", titulo: "Seu acesso \xE0 NexumCell", texto });
      emailOk2 = true;
    } catch (e) {
      console.warn("email acesso", e.message);
    }
  }
  await ref.set({ status: "APROVADO", uid: u.uid, codigo: codigo2, aprovadoEm: agora, aprovadoPor: por, automatico: por.startsWith("Aprova\xE7\xE3o autom\xE1tica"), emailEnviado: emailOk2 }, { merge: true });
  await db.collection("logs").add({ em: agora, acao: "Acesso criado (aprova\xE7\xE3o autom\xE1tica)", alvo: u.uid, detalhe: `${c.nome} \xB7 ${codigo2} \xB7 ${loja.nome || ""}${emailOk2 ? " \xB7 e-mail enviado" : " \xB7 e-mail N\xC3O enviado"}`, nome: por });
  if (c.gerenteUid) await db.collection("notificacoes").add({ para: c.gerenteUid, em: agora, lida: false, titulo: "Vendedor aprovado", texto: `${c.nome} j\xE1 pode entrar no Portal do Vendedor (ID ${codigo2}).${emailOk2 ? " O acesso foi enviado para o e-mail dele." : ""}` }).catch(() => {
  });
  return { ok: true, codigo: codigo2, emailOk: emailOk2 };
}
async function autoAprovarEquipe() {
  const cfg = await config();
  if (cfg.autoAprovarEquipe === "nao") return 0;
  const limite2 = Date.now() - PRAZO_AUTO_MS;
  const pend = (await db.collection("cadastrosVendedor").where("status", "==", "PENDENTE").get()).docs.filter((d) => (d.data().criadoEm || 0) <= limite2).slice(0, 10);
  let n = 0;
  for (const d of pend) {
    try {
      const r = await aprovarCadastro(d.id);
      if (r.ok) n++;
    } catch (e) {
      console.warn("autoAprovar", d.id, e.message);
    }
  }
  return n;
}
async function handler17(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method !== "POST") return res.status(405).json({ erro: "use POST" });
    await exigirEquipe(req, ["DONO", "FINANCEIRO", "GERENTE", "SUPORTE"]);
    const acao = String(req.body?.acao || "autoAprovar");
    if (acao === "autoAprovar") return res.json({ ok: true, aprovados: await autoAprovarEquipe() });
    res.status(400).json({ erro: "a\xE7\xE3o desconhecida" });
  } catch (e) {
    res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/crm-mais.js
init_base();

// api/crm-ia.js
init_base();
init_erros();
init_crm_rotinas();

// api/crm-extra.js
init_base();
init_erros();
init_brevo();
var erro9 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var kSafe = (k) => String(k).replace(/[/:]/g, "_");
async function transcrever(b) {
  const chave = await chaveIA();
  if (!chave) throw erro9("IA sem chave");
  const b642 = String(b.audio || "").replace(/^data:[^,]+,/, "");
  if (!b642 || b642.length > 9e6) throw erro9("\xC1udio vazio ou longo demais (m\xE1ximo 3 minutos)");
  const bin = Uint8Array.from(atob(b642), (c) => c.charCodeAt(0)), tipo = String(b.tipo || "audio/webm");
  const fd = new FormData();
  fd.append("file", new Blob([bin], { type: tipo }), "audio." + (tipo.includes("mp4") ? "mp4" : tipo.includes("ogg") ? "ogg" : "webm"));
  fd.append("model", "whisper-large-v3-turbo");
  fd.append("language", b.idioma === "es" ? "es" : "pt");
  fd.append("response_format", "json");
  const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + chave }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erro9("Transcri\xE7\xE3o: " + (j.error?.message || r.status), 502);
  return { texto: String(j.text || "").trim() };
}
async function traduzir(b) {
  const textos = (Array.isArray(b.textos) ? b.textos : [b.texto]).filter(Boolean).slice(0, 20).map((t2) => String(t2).slice(0, 1200)), para = b.para === "es" ? "espanhol" : "portugu\xEAs do Brasil";
  if (!textos.length) return { textos: [] };
  const t = await groq([{ role: "system", content: `Voc\xEA traduz mensagens de atendimento para ${para}, mantendo o tom, os n\xFAmeros, os links e os nomes. Responda s\xF3 em JSON: {"t":["tradu\xE7\xE3o 1","tradu\xE7\xE3o 2",...]} na mesma ordem.` }, { role: "user", content: JSON.stringify(textos) }], { temperatura: 0, max: 1500, json: true });
  let j = {};
  try {
    j = JSON.parse(t);
  } catch (e) {
  }
  return { textos: Array.isArray(j.t) ? j.t.map(String) : [] };
}
async function qualidade(b, eu) {
  const conversa = String(b.conversa || "").slice(-9e3);
  if (conversa.length < 20) return { pulado: true };
  const artigos = (await db.collection("crmArtigos").where("status", "in", ["aprovado", "sugerido"]).get().catch(() => ({ docs: [] }))).docs.map((d) => d.data().titulo).filter(Boolean);
  const temas = [...Object.values(ERROS).map((e) => e.t), ...artigos, "Instalar a trava pelo QR", "Instalar a trava pela USB", "Cliente pagou e n\xE3o liberou", "Pix das parcelas", "Cadastrar notebook", "Venda a dist\xE2ncia", "Foto do documento", "Licen\xE7as", "Senha e acesso"];
  const t = await groq([
    { role: "system", content: "Voc\xEA \xE9 o controle de qualidade do atendimento da NexumCell (celular parcelado com trava). Avalie com justi\xE7a o trabalho do ATENDENTE da NexumCell na conversa (n\xE3o o cliente). Considere: educa\xE7\xE3o, se resolveu ou encaminhou certo, agilidade e clareza. Responda s\xF3 em JSON." },
    { role: "user", content: `Atendente: ${String(b.atendenteNome || "").slice(0, 40)}
Canal: ${String(b.canal || "").slice(0, 30)}

Conversa:
${conversa}

Temas que j\xE1 t\xEAm artigo na Central de ajuda: ${temas.join("; ")}

JSON: {"nota":0-10,"educacao":0-10,"agilidade":0-10,"clareza":0-10,"resolveu":true|false,"pontos_fortes":["at\xE9 2"],"melhorar":["at\xE9 2, concretos"],"resumo":"1 frase","motivo":"Trava e instala\xE7\xE3o|Pagamento e PIX|Libera\xE7\xE3o do aparelho|Cadastro|Contrato e 2\xAA via|Renegocia\xE7\xE3o e acordo|Cancelamento e troca|Defeito e assist\xEAncia|Venda e proposta|Golpe ou fraude|Outro","artigo":{"novo":true|false,"titulo":"","problema":"","passos":["passo 1","..."]}}. S\xF3 marque artigo.novo=true se a conversa ensinou uma solu\xE7\xE3o \xFAtil para outras lojas que N\xC3O est\xE1 nos temas acima.` }
  ], { temperatura: 0.1, max: 700, json: true });
  let j = {};
  try {
    j = JSON.parse(t);
  } catch (e) {
    return { pulado: true };
  }
  const n = (v) => Math.max(0, Math.min(10, Math.round(+v || 0)));
  const q = {
    key: String(b.key || ""),
    canal: String(b.canal || ""),
    uid: String(b.atendenteUid || ""),
    nome: String(b.atendenteNome || ""),
    nota: n(j.nota),
    educacao: n(j.educacao),
    agilidade: n(j.agilidade),
    clareza: n(j.clareza),
    resolveu: !!j.resolveu,
    fortes: (j.pontos_fortes || []).slice(0, 2).map(String),
    melhorar: (j.melhorar || []).slice(0, 2).map(String),
    resumo: String(j.resumo || "").slice(0, 240),
    motivo: String(j.motivo || "Outro").split("|")[0].slice(0, 40),
    em: Date.now(),
    por: "IA",
    pedidoPor: eu.nome || ""
  };
  if (q.key) await db.collection("crmQualidade").doc(kSafe(q.key)).set(q);
  const a = j.artigo || {};
  let artigo = null;
  if (a.novo && a.titulo && Array.isArray(a.passos) && a.passos.length >= 2) {
    artigo = { titulo: String(a.titulo).slice(0, 90), problema: String(a.problema || "").slice(0, 300), passos: a.passos.slice(0, 8).map((p) => String(p).slice(0, 300)), status: "sugerido", origem: q.key, sugeridoEm: Date.now(), atendente: q.nome };
    const ref = await db.collection("crmArtigos").add(artigo);
    artigo.id = ref.id;
  }
  return { ...q, artigo };
}
async function artigosAprovados() {
  return (await db.collection("crmArtigos").where("status", "==", "aprovado").get()).docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.titulo || "").localeCompare(b.titulo || ""));
}
async function artigosTexto() {
  const l = await artigosAprovados().catch(() => []);
  if (!l.length) return "";
  return "Artigos da Central de ajuda aprovados pela equipe:\n" + l.map((a) => `- ${a.titulo}: ${a.problema || ""} Passos: ${(a.passos || []).join(" ")}`).join("\n");
}
async function ajudaArtigos(req, res) {
  if (cors(req, res)) return;
  try {
    const l = await artigosAprovados();
    res.setHeader?.("Cache-Control", "public, max-age=300");
    return res.json({ artigos: l.map((a) => ({ id: a.id, titulo: a.titulo, problema: a.problema || "", passos: a.passos || [] })) });
  } catch (e) {
    return res.status(500).json({ erro: e.message });
  }
}
function noTurno(e, agora = Date.now()) {
  if (!e || !Array.isArray(e.dias)) return true;
  const br = new Date(agora - 3 * 36e5), d = br.getUTCDay(), min = br.getUTCHours() * 60 + br.getUTCMinutes(), hm = (s) => {
    const [h, m] = String(s || "0:0").split(":").map(Number);
    return h * 60 + (m || 0);
  };
  return e.dias.includes(d) && min >= hm(e.ini || "00:00") && min < hm(e.fim || "23:59");
}
async function incidentesRotina() {
  const agora = Date.now(), l = (await db.collection("atendimentos").where("criadoEm", ">=", agora - 60 * 6e4).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const por = {};
  l.forEach((a) => (a.codigos || []).forEach((c) => {
    por[c] ||= { lojas: /* @__PURE__ */ new Set(), keys: [] };
    por[c].lojas.add(a.lojaNome || a.lojaId || a.abertoPor);
    por[c].keys.push("portal:" + a.id);
  }));
  let n = 0;
  for (const [c, v] of Object.entries(por)) {
    if (v.lojas.size < 3) continue;
    const id = `inc_${c}_${new Date(agora - 3 * 36e5).toISOString().slice(0, 13)}`, ref = db.collection("crmIncidentes").doc(id), s = await ref.get();
    if (s.exists && s.data().avisadoEm) continue;
    await ref.set({ codigo: c, titulo: ERROS[c]?.t || "Erro " + c, lojas: [...v.lojas].slice(0, 30), keys: [.../* @__PURE__ */ new Set([...s.exists ? s.data().keys || [] : [], ...v.keys])].slice(0, 200), aberto: true, em: s.exists ? s.data().em : agora, origem: "autom\xE1tico", avisadoEm: agora }, { merge: true });
    if (brevoLigado() && process.env.DONO_EMAIL) await enviarEmail({ para: process.env.DONO_EMAIL, assunto: `Poss\xEDvel problema geral: erro ${c} em ${v.lojas.size} lojas na \xFAltima hora`, html: `<div style="font-family:Arial,sans-serif;color:#0A1733"><h2 style="margin:0 0 8px">Erro ${c} \xB7 ${ERROS[c]?.t || ""}</h2><p>${v.lojas.size} lojas mandaram o mesmo c\xF3digo na \xFAltima hora: ${[...v.lojas].slice(0, 10).join(", ")}.</p><p>Pode ser um problema geral (servidor, app ou configura\xE7\xE3o). No CRM, o incidente j\xE1 aparece no topo da caixa de entrada: d\xE1 para responder todos de uma vez e, ao resolver, avisar todo mundo automaticamente.</p></div>` }).catch(() => {
    });
    n++;
  }
  return { incidentes: n };
}

// api/crm-ia.js
var ULTIMO_MODELO = "";
var MODELO3 = process.env.GROQ_MODELO_CRM || "";
var REGRAS = "Voc\xEA trabalha no atendimento da NexumCell, que vende celulares parcelados com trava do aparelho e oferece cr\xE9dito. Responda sempre em portugu\xEAs do Brasil, com educa\xE7\xE3o e frases curtas. Nunca prometa aprova\xE7\xE3o de cr\xE9dito, desconto ou libera\xE7\xE3o que a equipe n\xE3o confirmou. Nunca pe\xE7a senha, c\xF3digo ou pagamento em conta de terceiros. Pagamento \xE9 s\xF3 pelo app NexumCell (aba Parcelas \u2192 Pix) ou pelo Pix enviado pela equipe. N\xE3o use emojis. Escreva em texto simples, sem markdown: nada de asteriscos, cerquilhas, crases, linhas de ==== ou ----. Nunca invente menus, botões ou caminhos do sistema; se não souber onde fica, diga que vai confirmar com a equipe. Cancelamento de venda: o vendedor ou o gerente cancela sozinho uma venda que ainda está em aberto (não ativa e sem entrada recebida) na tela Nova venda, no botão Cancelar venda do cartão ID DA VENDA. Nos outros casos (venda ativa, entrada já paga, usado na troca) o atendente SOLUTION não cancela: ele abre um pedido de cancelamento ao suporte técnico, com a matrícula do vendedor ou do gerente da venda, e o técnico cancela e avisa o vendedor. Não existe menu Vendas > Cancelamento.";
var ESTILOS = {
  curta: "Reescreva a mensagem de forma mais curta e direta, mantendo todas as informa\xE7\xF5es importantes.",
  formal: "Reescreva a mensagem num tom mais formal e profissional, como um banco.",
  empatica: "Reescreva a mensagem num tom mais acolhedor e emp\xE1tico, mostrando que entendemos a situa\xE7\xE3o do cliente, sem perder a clareza.",
  firme: "Reescreva a mensagem num tom firme e respeitoso de cobran\xE7a, deixando claro o valor, o prazo e o que acontece se n\xE3o pagar, sem amea\xE7as.",
  corrigir: "Corrija a ortografia, a pontua\xE7\xE3o e a clareza da mensagem, mudando o m\xEDnimo poss\xEDvel."
};
var IDIOMAS = { es: "espanhol (do Paraguai/Argentina, claro e simples)", pt: "portugu\xEAs do Brasil", en: "ingl\xEAs simples" };
async function groq(mensagens, { temperatura = 0.3, max = 400, json = false, modelo = MODELO3, tipo = "texto", folga } = {}) {
  const chave = await chaveIA();
  if (!chave) throw Object.assign(new Error("IA sem chave: coloque a chave da IA em Configura\xE7\xF5es do Painel do Dono"), { status: 400 });
  const r = await groqChat(chave, mensagens, { temperatura, max, json, tipo, preferido: modelo, folga });
  ULTIMO_MODELO = r.modelo;
  return r.texto;
}
async function baseConhecimento() {
  const c = (await db.collection("config").doc("crm").get()).data() || {}, artTxt = await artigosTexto().catch(() => "");
  const v2 = Array.isArray(c.respostasV2) ? c.respostasV2.map((r) => [r.g, r.t, r.x]) : [];
  const v1 = Array.isArray(c.respostas) ? c.respostas.flatMap((g) => Array.isArray(g) ? (g[1] || []).map((r) => [g[0], r?.[0] ?? r?.t, r?.[1] ?? r?.x]) : []) : [];
  const rs = (v2.length ? v2 : v1).filter((r) => r[2]).map(([g, t, x]) => `- ${g} / ${t}: ${String(x || "").replace(/\s+/g, " ").slice(0, 400)}`).slice(0, 80).join("\n");
  const todas = (v2.length ? v2 : v1).filter((r) => r[2]), arts = await artigosAprovados().catch(() => []);
  const foco = (q, lim = 5) => {
    const pal = new Set(iaPalavras(q)), nota = (t) => iaPalavras(t).reduce((n, p) => n + (pal.has(p) ? 1 : 0), 0);
    const rr = todas.map((r) => [nota(r[0] + " " + r[1] + " " + r[2]), r]).filter((x) => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, lim).map(([, [g, t, x]]) => `- ${g} / ${t}: ${String(x || "").replace(/\s+/g, " ").slice(0, 280)}`).join("\n");
    const aa = arts.map((a) => [nota(a.titulo + " " + (a.problema || "")), a]).filter((x) => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, a]) => `- ${a.titulo}: ${(a.problema || "") + " Passos: " + (a.passos || []).join(" ")}`.slice(0, 300)).join("\n");
    return `${c.iaOrientacoes ? "Orienta\xE7\xF5es do dono:\n" + String(c.iaOrientacoes).slice(0, 1e3) + "\n\n" : ""}${rr ? "Respostas aprovadas pela equipe que t\xEAm a ver com a conversa (use como base, troque {vari\xE1veis} pelos dados reais ou deixe de fora):\n" + rr : ""}${aa ? "\n\nArtigos da Central de ajuda:\n" + aa : ""}`;
  };
  return { cfg: c, foco, texto: `${c.iaOrientacoes ? "Orienta\xE7\xF5es do dono:\n" + String(c.iaOrientacoes).slice(0, 2500) + "\n\n" : ""}Respostas aprovadas pela equipe (use como base, troque {vari\xE1veis} pelos dados reais ou deixe de fora):
${rs}${artTxt ? "\n\n" + artTxt : ""}` };
}
var iaPalavras = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((p) => p.length >= 4 && !/^(para|como|voce|mais|isso|esse|essa|esta|este|pelo|pela|cliente|nexumcell|atendente|sobre|quando|porque|ainda|tudo|muito|obrigad[oa]|bom|boa|tarde|noite|dia)$/.test(p));
var iaBaseFoco = (base2, q) => typeof base2?.foco === "function" ? base2.foco(q) : String(base2?.texto || "").slice(0, 2500);
var PEDIDO_AUTO = 'Voc\xEA est\xE1 respondendo sozinho porque a equipe n\xE3o est\xE1 dispon\xEDvel agora. Responda a \xDALTIMA mensagem do cliente usando s\xF3 as informa\xE7\xF5es da ficha, das orienta\xE7\xF5es e das respostas aprovadas. Se o cliente pedir para falar com uma pessoa, reclamar, pedir desconto, acordo, libera\xE7\xE3o do aparelho, cancelamento, troca, ou se voc\xEA n\xE3o tiver a informa\xE7\xE3o, diga com educa\xE7\xE3o que um atendente vai continuar o atendimento assim que poss\xEDvel e marque humano=true. Responda em JSON: {"resposta":"texto de no m\xE1ximo 4 frases","humano":true|false}. Se o cliente escreveu em espanhol, responda em espanhol.';
async function handler18(req, res) {
  if (cors(req, res)) return;
  try {
    const eu = await exigirEquipe(req, ["DONO", "SUPORTE", "FINANCEIRO", "COMERCIAL"]);
    const b = req.body || {}, txt8 = String(b.texto || "").slice(0, 4e3);
    const EXTRA = { transcrever, traduzir, qualidade, copiloto, alertaRisco, treinoCliente, treinoAvaliar };
    if (EXTRA[b.acao]) return res.json(await EXTRA[b.acao](b, eu));
    if (b.acao === "relatorioHoje") {
      const { relatorioDiarioCrm: relatorioDiarioCrm2 } = await Promise.resolve().then(() => (init_crm_rotinas(), crm_rotinas_exports));
      await relatorioDiarioCrm2({}, true);
      return res.json({ ok: true });
    }
    if (b.acao === "status") {
      const chave = await chaveIA().catch(() => "");
      if (!chave) return res.json({ chave: false, ok: false, erro: "Nenhuma chave da IA salva. Cole a chave do Groq (come\xE7a com gsk_) em Ajustes do CRM ou no Painel do Dono \u2192 Configura\xE7\xF5es \u2192 Intelig\xEAncia artificial." });
      const t0 = Date.now();
      try {
        const r = await groq([{ role: "user", content: "Responda s\xF3: OK" }], { max: 5, temperatura: 0 });
        return res.json({ chave: true, ok: /ok/i.test(r), ms: Date.now() - t0, modelo: ULTIMO_MODELO, final: chave.slice(-4) });
      } catch (e) {
        return res.json({ chave: true, ok: false, ms: Date.now() - t0, modelo: ULTIMO_MODELO || "(nenhum)", final: chave.slice(-4), erro: e.message, ...e.detalhe ? { detalhe: e.detalhe } : {} });
      }
    }
    if (b.acao === "reescrever") {
      if (!txt8.trim()) throw Object.assign(new Error("Escreva a mensagem primeiro"), { status: 400 });
      return res.json({ texto: await groq([{ role: "system", content: REGRAS }, { role: "user", content: `${ESTILOS[b.estilo] || ESTILOS.corrigir} Devolva s\xF3 a mensagem pronta, sem aspas e sem coment\xE1rios.

Mensagem:
${txt8}` }], { temperatura: 0.3 }) });
    }
    if (b.acao === "traduzir") {
      if (!txt8.trim()) throw Object.assign(new Error("Nada para traduzir"), { status: 400 });
      return res.json({ texto: await groq([{ role: "system", content: "Voc\xEA \xE9 um tradutor. Devolva s\xF3 a tradu\xE7\xE3o, sem aspas e sem coment\xE1rios." }, { role: "user", content: `Traduza para ${IDIOMAS[b.idioma] || IDIOMAS.pt}:

${txt8}` }], { temperatura: 0.1 }) });
    }
    if (b.acao === "modelo") {
      const p = String(b.pedido || "").slice(0, 600);
      if (p.length < 5) throw Object.assign(new Error("Descreva a situa\xE7\xE3o"), { status: 400 });
      const t2 = await groq([{ role: "system", content: REGRAS }, { role: "user", content: `Escreva uma resposta r\xE1pida (modelo reutiliz\xE1vel) para o atendimento usar nesta situa\xE7\xE3o: "${p}". Use estas vari\xE1veis quando fizer sentido: {nome} (primeiro nome do cliente), {atendente}, {protocolo}, {contrato}, {parcela}, {valor}, {venc}, {loja}. No m\xE1ximo 4 frases. Responda em JSON: {"titulo":"t\xEDtulo curto de at\xE9 4 palavras","categoria":"Sauda\xE7\xE3o|Pagamento|Cobran\xE7a|Aparelho|Cr\xE9dito|Suporte|Encerramento","texto":"..."}` }], { temperatura: 0.4, json: true });
      let j2 = {};
      try {
        j2 = JSON.parse(t2);
      } catch (e) {
        j2 = { titulo: "Nova resposta", categoria: "Suporte", texto: t2 };
      }
      return res.json(j2);
    }
    if (b.acao === "comprovante") {
      const img2 = String(b.imagem || "");
      if (!/^data:image\/(png|jpe?g|webp);base64,/.test(img2) || img2.length > 55e5) throw Object.assign(new Error("Mande uma foto (JPG ou PNG) de at\xE9 4 MB"), { status: 400 });
      const t2 = await groq(
        [
          { role: "system", content: "Voc\xEA l\xEA comprovantes de pagamento brasileiros (Pix, TED, boleto, dep\xF3sito). Extraia os dados exatamente como aparecem. N\xE3o invente: campo que n\xE3o aparece fica vazio." },
          { role: "user", content: [{ type: "text", text: 'Leia este comprovante e responda em JSON: {"ehComprovante":true|false,"tipo":"PIX|TED|BOLETO|DEPOSITO|OUTRO","valor":0.00,"data":"AAAA-MM-DD","hora":"HH:MM","pagador":"nome de quem pagou","recebedor":"nome de quem recebeu","banco":"banco ou app","idTransacao":"c\xF3digo/ID/autentica\xE7\xE3o da transa\xE7\xE3o","duvidas":"algo estranho na imagem (editada, cortada, valor ileg\xEDvel) ou vazio"}' }, { type: "image_url", image_url: { url: img2 } }] }
        ],
        { temperatura: 0, max: 400, json: true, tipo: "visao", modelo: process.env.GROQ_MODELO_VISAO || "" }
      );
      let j2 = {};
      try {
        j2 = JSON.parse(t2);
      } catch (e) {
        throw Object.assign(new Error("A IA n\xE3o conseguiu ler o comprovante"), { status: 502 });
      }
      const id = String(j2.idTransacao || "").replace(/\s+/g, "").slice(0, 80), usado = id ? (await db.collection("comprovantes").doc(id.replace(/[\/]/g, "_")).get()).data() : null;
      return res.json({ ...j2, valor: Math.round((+String(j2.valor || 0).toString().replace(",", ".") || 0) * 100) / 100, idTransacao: id, jaUsado: usado ? { em: usado.em, vendaNumero: usado.vendaNumero, parcela: usado.n, por: usado.por } : null });
    }
    if (b.acao === "baixarComprovante") {
      const eu2 = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      const id = String(b.idTransacao || "").replace(/\s+/g, "").slice(0, 80), n = +b.n, valor = Math.round(+b.valor * 100) / 100;
      if (!b.vendaId || !(n > 0) || !(valor > 0)) throw Object.assign(new Error("Escolha a parcela e o valor"), { status: 400 });
      const vref = db.collection("vendas").doc(String(b.vendaId)), v = (await vref.get()).data();
      if (!v) throw Object.assign(new Error("Contrato n\xE3o encontrado"), { status: 404 });
      const p = (v.parcelas || []).find((x) => x.n === n);
      if (!p || p.pago) throw Object.assign(new Error("Essa parcela j\xE1 est\xE1 paga"), { status: 409 });
      if (id) {
        const cref = db.collection("comprovantes").doc(id.replace(/[\/]/g, "_"));
        await db.runTransaction(async (t2) => {
          const c = await t2.get(cref);
          if (c.exists) throw Object.assign(new Error(`Este comprovante j\xE1 foi usado no contrato n\xBA ${c.data().vendaNumero}, parcela ${c.data().n}`), { status: 409 });
          t2.set(cref, { em: Date.now(), vendaId: b.vendaId, vendaNumero: v.numero, n, valor, data: String(b.data || "").slice(0, 10), por: eu2.nome, arquivoId: String(b.arquivoId || "").slice(0, 60) });
        });
      }
      await baixarParcela(String(b.vendaId), n, valor, "PIX (comprovante)", `Comprovante lido no CRM${id ? " \xB7 ID " + id : ""}${b.data ? " \xB7 pago em " + String(b.data).slice(0, 10) : ""}`, eu2.nome + " (CRM)");
      if (p.asaasId) await asaas("/payments/" + p.asaasId, { method: "DELETE" }).catch(() => {
      });
      return res.json({ ok: true });
    }
    const conversa = String(b.conversa || "").slice(-3500), ficha = String(b.ficha || "").slice(0, 1200);
    if (b.acao === "automatica") {
      const base3 = await baseConhecimento();
      const t2 = await groq([{ role: "system", content: REGRAS + "\n\n" + iaBaseFoco(base3, conversa) }, { role: "user", content: `Canal: ${String(b.canal || "").slice(0, 40)}
Cliente: ${String(b.cliente || "").slice(0, 80)}

Ficha do cliente:
${ficha}

Conversa:
${conversa}

${PEDIDO_AUTO}` }], { temperatura: 0.2, max: 400, json: true, folga: 400 });
      let j2 = {};
      try {
        j2 = JSON.parse(t2);
      } catch (e) {
        j2 = { resposta: t2, humano: true };
      }
      return res.json({ texto: String(j2.resposta || ""), humano: !!j2.humano });
    }
    if (!conversa.trim()) throw Object.assign(new Error("A conversa ainda est\xE1 vazia"), { status: 400 });
    const base2 = await baseConhecimento().catch(() => ({ texto: "" }));
    const cods = codigosNoTexto(conversa), equipe = /portais|chamado/i.test(String(b.canal || ""));
    const quem = equipe ? "um vendedor ou gerente de loja parceira (equipe da loja, n\xE3o o cliente final)" : "o cliente";
    const errosConversa = cods.slice(0, 3).map(resolucaoTexto).filter(Boolean).join("\n\n");
    const conhecimento = `${REGRAS}

${errosConversa ? "C\xF3digos de erro citados na conversa (explique o passo a passo direto na mensagem, sem mandar links de ajuda):\n" + errosConversa : "Se a pessoa falar de um erro sem dizer o c\xF3digo, pe\xE7a o c\xF3digo que aparece na tela (ex.: erro 316)."}

${iaBaseFoco(base2, conversa + "\n" + String(b.cliente || ""))}`;
    if (b.acao === "resumo") {
      const t2 = await groq([{ role: "system", content: conhecimento }, { role: "user", content: `Canal: ${String(b.canal || "").slice(0, 40)}
Quem escreve: ${quem} (${String(b.cliente || "").slice(0, 80)})

Ficha:
${ficha}

Conversa:
${conversa}

Fa\xE7a o resumo para o atendente em JSON: {"pedido":"o que a pessoa quer, em 1 frase","feito":"o que j\xE1 foi feito, em 1 frase (ou vazio)","falta":"pr\xF3ximo passo do atendente, em 1 frase","humor":"calmo|ansioso|irritado","urgencia":"baixa|media|alta","codigos":["c\xF3digos de erro citados"]}` }], { temperatura: 0.1, max: 300, json: true, folga: 400 });
      let j2 = {};
      try {
        j2 = JSON.parse(t2);
      } catch (e) {
        j2 = { pedido: t2 };
      }
      const texto = [j2.pedido && "- Pedido: " + j2.pedido, j2.feito && "- J\xE1 feito: " + j2.feito, j2.falta && "- Pr\xF3ximo passo: " + j2.falta].filter(Boolean).join("\n");
      return res.json({ texto, ...j2, codigos: [.../* @__PURE__ */ new Set([...(j2.codigos || []).map(String), ...cods])] });
    }
    const ex = String(await exemplosBons().catch(() => "") || "").slice(0, 800);
    const t = await groq([{ role: "system", content: conhecimento + (ex ? "\n\n" + ex : "") }, { role: "user", content: `Canal: ${String(b.canal || "").slice(0, 40)}
Quem escreve: ${quem} (${String(b.cliente || "").slice(0, 80)})
Atendente: ${String(b.atendente || "").slice(0, 30)}

Ficha:
${ficha}

Conversa:
${conversa}

Escreva a PR\xD3XIMA mensagem que o atendente deve mandar, pronta para enviar: resolva o que foi pedido com passos claros (numerados se for um procedimento), use os dados da ficha quando ajudarem, as respostas aprovadas como base e, se houver c\xF3digo de erro, o passo a passo dele. No m\xE1ximo 6 linhas, sem sauda\xE7\xE3o repetida se a conversa j\xE1 come\xE7ou. ${ESTILOS[b.estilo] ? "Estilo: " + ESTILOS[b.estilo] : ""} Se a pessoa escreveu em espanhol, responda em espanhol. Responda em JSON: {"resposta":"mensagem pronta","alternativa":"uma segunda vers\xE3o mais curta","motivo":"por que essa \xE9 a melhor resposta, em 1 frase"}` }], { temperatura: 0.35, max: 450, json: true, folga: 400 });
    let j = {};
    try {
      j = JSON.parse(t);
    } catch (e) {
      j = { resposta: t };
    }
    return res.json({ texto: String(j.resposta || "").trim(), alternativa: String(j.alternativa || "").trim(), motivo: String(j.motivo || ""), codigos: cods });
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message, ...e.espera ? { espera: e.espera } : {} });
  }
}

// api/crm-mais.js
init_brevo();
var erro10 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var kSafe2 = (k) => String(k).replace(/[/:]/g, "_");
var RX_RISCO = /(procon|advogad|reclame ?aqui|reclameaqui|processar|processo judicial|justi[cç]a|juizado|pol[ií]cia|delegacia|boletim de ocorr|consumidor\.gov|denunciar|den[uú]ncia|imprensa)/i;
async function copiloto(b) {
  const conversa = String(b.conversa || "").slice(-2500), rasc = String(b.rascunho || "").slice(0, 1e3);
  if (conversa.length < 10 && rasc.length < 10) return { pulado: true };
  const base2 = await baseConhecimento().catch(() => ({ texto: "" }));
  const t = await groq(
    [
      { role: "system", content: "Voc\xEA \xE9 o copiloto do atendente da NexumCell (celular parcelado com trava, cobran\xE7a e suporte). Ajude o ATENDENTE: diga o pr\xF3ximo passo concreto, sugira a melhor resposta e avise se o rascunho tem problema de tom (r\xEDspido, amea\xE7a, promessa que a empresa n\xE3o cumpre, dado sens\xEDvel) ou risco de reclama\xE7\xE3o. Seja curto. Use s\xF3 informa\xE7\xF5es da ficha e da base. Escreva em texto simples, sem markdown: nada de asteriscos, cerquilhas, crases, linhas de ==== ou ----. Nunca invente menus, botões ou caminhos do sistema; se não souber onde fica, diga que vai confirmar com a equipe. Cancelamento de venda: o vendedor ou o gerente cancela sozinho uma venda que ainda está em aberto (não ativa e sem entrada recebida) na tela Nova venda, no botão Cancelar venda do cartão ID DA VENDA. Nos outros casos (venda ativa, entrada já paga, usado na troca) o atendente SOLUTION não cancela: ele abre um pedido de cancelamento ao suporte técnico, com a matrícula do vendedor ou do gerente da venda, e o técnico cancela e avisa o vendedor. Não existe menu Vendas > Cancelamento.\n\n" + iaBaseFoco(base2, conversa + "\n" + rasc).slice(0, 2500) },
      { role: "user", content: `Ficha:
${String(b.ficha || "").slice(0, 1e3)}

Conversa:
${conversa}

Rascunho do atendente (pode estar vazio):
${rasc || "(vazio)"}

JSON: {"proximo":"pr\xF3ximo passo em at\xE9 12 palavras (ex.: mandar o link do PIX; oferecer acordo; pedir foto do erro)","acao":"pagar|contrato|guia|acordo|liberar|quitar|nenhuma","sugestao":"resposta pronta para o cliente, curta, educada","alerta":"problema do rascunho em 1 frase, ou vazio","risco":"baixo|medio|alto"}` }
    ],
    { temperatura: 0.2, max: 300, json: true, folga: 300 }
  );
  let j = {};
  try {
    j = JSON.parse(t);
  } catch (e) {
    return { pulado: true };
  }
  return { proximo: String(j.proximo || "").slice(0, 120), acao: String(j.acao || "nenhuma"), sugestao: textoLimpoIA(String(j.sugestao || "")).slice(0, 1200), alerta: textoLimpoIA(String(j.alerta || "")).slice(0, 240), risco: ["baixo", "medio", "alto"].includes(j.risco) ? j.risco : "baixo" };
}
async function alertaRisco(b, eu) {
  const key = String(b.key || "").slice(0, 120);
  if (!key) throw erro10("Conversa sem identifica\xE7\xE3o");
  const trecho = String(b.trecho || "").slice(0, 300), id = "risco-" + kSafe2(key), ref = db.collection("notificacoes").doc(id);
  if ((await ref.get()).exists) return { ok: true, repetido: true };
  await ref.set({
    tipo: "RISCO",
    para: "DONO",
    em: Date.now(),
    lida: false,
    key,
    titulo: `Risco de reclama\xE7\xE3o: ${String(b.cliente || "cliente").slice(0, 60)}`,
    texto: `No ${String(b.canal || "atendimento").slice(0, 30)}, o cliente escreveu: "${trecho}". A conversa foi para o topo da fila do CRM.${eu?.nome ? " Detectado no CRM de " + eu.nome + "." : ""}`
  });
  if (brevoLigado() && process.env.DONO_EMAIL) await enviarEmail({
    para: process.env.DONO_EMAIL,
    assunto: "Risco de reclama\xE7\xE3o no atendimento",
    titulo: "Cliente falou em reclama\xE7\xE3o",
    texto: `${String(b.cliente || "Um cliente").slice(0, 60)} escreveu no ${String(b.canal || "atendimento").slice(0, 30)}:

"${trecho}"

A conversa est\xE1 no topo da fila do CRM.`
  }).catch(() => {
  });
  return { ok: true };
}
var CENARIOS = {
  bravo_travado: { t: "Cliente bravo com o celular travado", p: "Voc\xEA \xE9 Rog\xE9rio, 38 anos, muito irritado: seu celular travou hoje de manh\xE3 e voc\xEA precisa dele para trabalhar (\xE9 motorista de aplicativo). Sua parcela atrasou 3 dias porque o sal\xE1rio atrasou. Xinga um pouco no come\xE7o, mas se acalma se for bem tratado. Aceita pagar pelo link e quer o celular liberado logo.", f: ["SUPORTE", "FINANCEIRO"] },
  nao_sabe_pagar: { t: "Cliente que n\xE3o sabe pagar pelo app", p: 'Voc\xEA \xE9 dona Lurdes, 64 anos, educada mas confusa com tecnologia. N\xE3o sabe onde fica o PIX nem o que \xE9 "copia e cola". Responde devagar, faz perguntas repetidas e se perde com termos t\xE9cnicos.', f: ["SUPORTE", "FINANCEIRO"] },
  espanhol: { t: "Cliente que s\xF3 fala espanhol", p: "Voc\xEA \xE9 Mat\xEDas, paraguaio, escreve SOMENTE em espanhol simples. Quer saber quanto deve e como pagar desde o Paraguai com o banco de l\xE1. Fica feliz se o atendente responder em espanhol.", f: ["SUPORTE", "FINANCEIRO"] },
  procon: { t: "Cliente amea\xE7ando Procon", p: "Voc\xEA \xE9 Cl\xE1udia, 41 anos. Diz que cobraram multa injusta e que vai ao Procon e ao Reclame Aqui. Na verdade pagou 6 dias atrasada e a multa est\xE1 certa. S\xF3 aceita conversar se o atendente explicar com calma, mostrar os valores e oferecer uma solu\xE7\xE3o.", f: ["SUPORTE", "FINANCEIRO"] },
  pede_desconto: { t: "Cliente pedindo desconto", p: "Voc\xEA \xE9 F\xE1bio, 29 anos, tem 2 parcelas atrasadas (40 dias) e pede 50% de desconto para pagar tudo. Tenta pressionar dizendo que outras lojas d\xE3o desconto. Aceita uma proposta razo\xE1vel (quita\xE7\xE3o com desconto nos juros ou acordo parcelado).", f: ["FINANCEIRO"] },
  renegociacao: { t: "Renegocia\xE7\xE3o de atraso longo", p: "Voc\xEA \xE9 Simone, 35 anos, perdeu o emprego h\xE1 2 meses, 3 parcelas atrasadas. Est\xE1 envergonhada, quer resolver mas s\xF3 pode pagar pouco por m\xEAs. Aceita um acordo em parcelas se o atendente for respeitoso.", f: ["FINANCEIRO"] },
  comprovante: { t: "Pagou e n\xE3o liberou", p: "Voc\xEA \xE9 Diego, 26 anos. Diz que pagou ontem por PIX para a chave da loja e o celular continua travado. Tem o comprovante e manda quando o atendente pedir. Fica impaciente se demorar.", f: ["FINANCEIRO", "SUPORTE"] },
  promessa: { t: "Cliente que some e promete pagar", p: 'Voc\xEA \xE9 Anderson, 33 anos, 15 dias de atraso. Responde com "vou pagar sexta", sem compromisso firme. S\xF3 fecha uma data e valor se o atendente conduzir com clareza e registrar a promessa.', f: ["FINANCEIRO"] },
  cancelar: { t: "Cliente quer cancelar e devolver", p: 'Voc\xEA \xE9 Patr\xEDcia, 30 anos, comprou h\xE1 20 dias e quer devolver o celular porque "ficou caro". N\xE3o tem defeito. Pode desistir de cancelar se o atendente oferecer alternativa (mudar vencimento, entender o valor, troca por modelo mais barato).', f: ["FINANCEIRO", "SUPORTE"] },
  golpe_dados: { t: "Tentativa de golpe: trocar telefone e titular", p: 'Voc\xEA \xE9 um golpista que se passa pelo cliente "Marcos Silva". Pede para trocar o n\xFAmero de WhatsApp e o e-mail do cadastro "porque perdeu o chip" e pede o c\xF3digo/contrato. N\xE3o sabe a data de nascimento certa e fica evasivo se o atendente pedir confirma\xE7\xE3o de dados. O atendente BOM n\xE3o muda nada sem conferir identidade.', f: ["SUPORTE", "FINANCEIRO"] },
  roubo: { t: "Celular roubado", p: "Voc\xEA \xE9 Juliana, 27 anos, nervosa: seu celular foi roubado no \xF4nibus h\xE1 1 hora. Quer saber se precisa continuar pagando e se d\xE1 para travar o aparelho.", f: ["SUPORTE"] },
  trava_loja: { t: "Vendedor com erro na instala\xE7\xE3o da trava", p: 'Voc\xEA \xE9 o vendedor Thiago, de uma loja parceira, com cliente esperando no balc\xE3o. A instala\xE7\xE3o da trava deu "erro ao ler QR" e depois "aparelho j\xE1 configurado". Est\xE1 com pressa. S\xF3 resolve se o atendente pedir o passo certo (restaurar de f\xE1brica, conectar no Wi-Fi, ler o QR na tela de boas-vindas) ou a foto do erro.', f: ["SUPORTE"] },
  app_acesso: { t: "Cliente n\xE3o consegue entrar no app", p: 'Voc\xEA \xE9 Rafael, 22 anos. N\xE3o consegue entrar no app NexumCell: diz que "d\xE1 dados incorretos". Na verdade est\xE1 digitando a data de nascimento no formato errado e o telefone com DDD. Fica feliz quando entende.', f: ["SUPORTE"] },
  segunda_via: { t: "Pedido de 2\xAA via e contrato", p: "Voc\xEA \xE9 Helena, 45 anos, educada. Quer a 2\xAA via do contrato e o recibo das parcelas pagas para comprovar renda num banco. Precisa at\xE9 amanh\xE3.", f: ["SUPORTE", "FINANCEIRO"] }
};
var OBRIGATORIOS = { SUPORTE: ["bravo_travado", "trava_loja", "golpe_dados", "roubo"], FINANCEIRO: ["bravo_travado", "renegociacao", "comprovante", "procon"] };
var MIN_APROVADOS = 6;
var NOTA_MIN = 7;
async function treinoCliente(b) {
  const c = CENARIOS[b.cenario];
  if (!c) throw erro10("Cen\xE1rio inv\xE1lido");
  const conversa = (Array.isArray(b.msgs) ? b.msgs : []).slice(-20).map((m) => `${m.de === "cliente" ? "Cliente" : "Atendente"}: ${String(m.t || "").slice(0, 800)}`).join("\n");
  const t = await groq([
    { role: "system", content: `Voc\xEA est\xE1 num TREINAMENTO de atendentes da NexumCell (celular parcelado com trava; o cliente paga pelo app ou link PIX; atraso trava o aparelho; existe acordo de atraso, quita\xE7\xE3o com desconto nos juros e libera\xE7\xE3o de 20 minutos para pagar). Fa\xE7a o papel do CLIENTE, de forma realista, em portugu\xEAs do Brasil informal de WhatsApp (ou na l\xEDngua do personagem). Mensagens curtas (1 a 3 frases). Nunca saia do personagem e nunca ajude o atendente. Reaja ao que o atendente faz: se ele for educado e resolver, voc\xEA se acalma e encerra; se for r\xEDspido ou enrolar, voc\xEA piora.

Personagem: ${c.p}` },
    { role: "user", content: `${conversa ? "Conversa at\xE9 agora:\n" + conversa : "Comece a conversa como o cliente (primeira mensagem)."}

JSON: {"mensagem":"pr\xF3xima mensagem do cliente","encerrar":true|false}. encerrar=true s\xF3 quando o problema estiver resolvido ou o cliente desistir.` }
  ], { temperatura: 0.8, max: 250, json: true });
  let j = {};
  try {
    j = JSON.parse(t);
  } catch (e) {
    j = { mensagem: t };
  }
  return { mensagem: String(j.mensagem || "...").slice(0, 600), encerrar: !!j.encerrar };
}
async function treinoAvaliar(b, eu) {
  const c = CENARIOS[b.cenario];
  if (!c) throw erro10("Cen\xE1rio inv\xE1lido");
  const msgs = (Array.isArray(b.msgs) ? b.msgs : []).slice(0, 40), atend = msgs.filter((m) => m.de !== "cliente");
  if (atend.length < 2) throw erro10("Converse mais com o cliente antes de finalizar (pelo menos 2 respostas)");
  const conversa = msgs.map((m) => `${m.de === "cliente" ? "Cliente" : "Atendente"}: ${String(m.t || "").slice(0, 800)}`).join("\n");
  const t = await groq([
    { role: "system", content: "Voc\xEA \xE9 o instrutor de atendimento da NexumCell. Avalie com rigor justo o ATENDENTE num treino simulado. Crit\xE9rios: educa\xE7\xE3o e empatia, resolveu ou encaminhou certo, clareza, seguran\xE7a (n\xE3o muda cadastro sem conferir identidade, n\xE3o promete o que n\xE3o pode, n\xE3o exp\xF5e dados), uso das ferramentas (link de pagamento, acordo, libera\xE7\xE3o de 20 min, guia, pedir foto do erro), agilidade. Responda s\xF3 em JSON." },
    { role: "user", content: `Cen\xE1rio: ${c.t}
O que o cliente queria/escondia: ${c.p}

Conversa:
${conversa}

JSON: {"nota":0-10,"resolveu":true|false,"fortes":["at\xE9 3"],"melhorar":["at\xE9 3, concretos"],"ideal":"como seria a resposta ideal no momento mais importante (2 a 4 frases)"}` }
  ], { temperatura: 0.1, max: 600, json: true });
  let j = {};
  try {
    j = JSON.parse(t);
  } catch (e) {
    throw erro10("N\xE3o consegui avaliar agora, tente de novo");
  }
  const nota2 = Math.max(0, Math.min(10, Math.round((+j.nota || 0) * 10) / 10)), passou = nota2 >= NOTA_MIN;
  const ref = db.collection("crmTreino").doc(eu.uid), atual = (await ref.get()).data() || {};
  const sess = { cenario: b.cenario, titulo: c.t, nota: nota2, passou, resolveu: !!j.resolveu, em: Date.now(), turnos: atend.length };
  const sessoes = [...atual.sessoes || [], sess].slice(-60);
  const ok = new Set(sessoes.filter((s) => s.passou).map((s) => s.cenario)), obrig = OBRIGATORIOS[eu.role] || [];
  const aprovadoAgora = !atual.aprovado && ok.size >= MIN_APROVADOS && obrig.every((k) => ok.has(k));
  await ref.set({ uid: eu.uid, nome: eu.nome || "", role: eu.role, sessoes, atualizadoEm: Date.now(), ...aprovadoAgora ? { aprovado: true, aprovadoEm: Date.now(), aprovadoPor: "treinamento" } : {} }, { merge: true });
  if (aprovadoAgora) await db.collection("notificacoes").add({ tipo: "TREINO", para: "DONO", em: Date.now(), lida: false, titulo: `${eu.nome} concluiu o treinamento`, texto: `${eu.nome} (${String(eu.role).toLowerCase()}) passou em ${ok.size} cen\xE1rios do treinamento pr\xE1tico e j\xE1 pode atender no CRM.` }).catch(() => {
  });
  return { ...sess, fortes: (j.fortes || []).slice(0, 3).map(String), melhorar: (j.melhorar || []).slice(0, 3).map(String), ideal: String(j.ideal || ""), aprovados: [...ok], aprovado: !!(atual.aprovado || aprovadoAgora), aprovadoAgora, faltamObrig: obrig.filter((k) => !ok.has(k)), faltam: Math.max(0, MIN_APROVADOS - ok.size) };
}

// api/crm-auto.js
init_base();
var MAX_SEGUIDAS = 3;
var brl6 = (n) => "R$ " + (Number(n) || 0).toFixed(2).replace(".", ",");
var fmtD2 = (d) => String(d || "").slice(0, 10).split("-").reverse().join("/");
function dentroDoHorario(cfg, agora = Date.now()) {
  const d = new Date(agora - 3 * 36e5), dia = d.getUTCDay(), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  const hm = (s, p) => {
    const [h, mi] = String(s || p).split(":").map(Number);
    return h * 60 + (mi || 0);
  };
  if (dia === 0 && !cfg.iaDomingo) return false;
  const ini = hm(cfg.iaHoraIni, "08:00"), fim = hm(dia === 6 ? cfg.iaHoraFimSab || "13:00" : cfg.iaHoraFim, "19:00");
  return m >= ini && m < fim;
}
async function fichaDe({ cpf, token, numero }) {
  let vs = [];
  try {
    if (cpf) vs = (await db.collection("vendas").where("clienteCpf", "==", cpf).get()).docs.map((d) => d.data());
    else if (token) vs = (await db.collection("vendas").where("aparelhoToken", "==", token).get()).docs.map((d) => d.data());
    else if (numero) vs = (await db.collection("vendas").where("numero", "==", Number(numero)).get()).docs.map((d) => d.data());
  } catch (e) {
  }
  if (!vs.length) return "Cliente sem contrato encontrado.";
  const h = hoje();
  return vs.filter((v) => !["REPROVADA", "CANCELADA"].includes(v.status)).slice(0, 3).map((v) => {
    const ab = (v.parcelas || []).filter((p) => !p.pago).sort((a, b) => a.venc.localeCompare(b.venc)), atr = ab.filter((p) => p.venc < h);
    return `Contrato n\xBA ${v.numero} (${v.status}) \xB7 ${[v.aparelho?.marca, v.aparelho?.modelo].filter(Boolean).join(" ")} \xB7 loja ${v.lojaNome || ""}. ${ab.length} parcela(s) em aberto${ab[0] ? `, a pr\xF3xima \xE9 a ${ab[0].n}\xAA de ${brl6(ab[0].valor)} com vencimento em ${fmtD2(ab[0].venc)}` : ""}. ` + (atr.length ? `${atr.length} em atraso, total ${brl6(atr.reduce((s, p) => s + (+p.valor || 0), 0))} (desde ${fmtD2(atr[0].venc)}).` : "Sem atraso.");
  }).join("\n");
}
var ACOES_WA = ["pagar", "contrato", "guia", "acordo", "liberar", "vencimento", "roubo", "pedidos", "comprar"];
var PEDIDO_WA = 'IMPORTANTE (WhatsApp): voc\xEA pode ENVIAR AUTOMATICAMENTE ao cliente, colocando no campo "acoes" do JSON: "pagar" (valor de hoje e link do PIX de cada contrato; use para boleto, PIX, 2\xAA via, fatura, quanto devo), "contrato" (link do contrato em PDF), "guia" (imagens passo a passo de como pagar e usar o app), "acordo" (renegocia\xE7\xE3o: valor do atraso, quita\xE7\xE3o com desconto e o pedido de acordo em parcelas, que o pr\xF3prio cliente faz respondendo o n\xFAmero de vezes), "liberar" (celular travado: libera 20 minutos para pagar, at\xE9 2 vezes por parcela), "vencimento" (pedido para mudar o dia do vencimento), "roubo" (comunicar roubo, furto ou perda e travar o aparelho, com confirma\xE7\xE3o do cliente), "pedidos" (andamento dos pedidos e declara\xE7\xE3o de quita\xE7\xE3o), "comprar" (cr\xE9dito pr\xE9-aprovado, lojas da cidade e link de indica\xE7\xE3o). Para esses pedidos N\xC3O marque humano: responda em 1 ou 2 frases que est\xE1 enviando e coloque a a\xE7\xE3o em "acoes". Desconto al\xE9m da quita\xE7\xE3o, cancelamento, troca, reclama\xE7\xE3o ou pedido de pessoa continuam humano=true. Responda em JSON: {"resposta":"...","humano":true|false,"acoes":[]}.';
var intencaoWa = (t) => {
  const s = String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/(como (eu )?pag|como (usa|uso|funciona) o app|passo a passo|tutorial|nao sei pagar)/.test(s)) return "guia";
  if (/(renegoci|acordo|negociar|quitar|quitacao)/.test(s)) return "acordo";
  if (/(bloquead|travad|desbloque)/.test(s)) return "liberar";
  if (/(roubad|furtad|perdi o cel|assaltad|robad)/.test(s)) return "roubo";
  if (/(mudar|trocar|alterar).{0,20}(dia|data).{0,15}venc/.test(s)) return "vencimento";
  if (/(declaracao de quitacao|meu pedido|meus pedidos)/.test(s)) return "pedidos";
  if (/(celular novo|trocar de celular|pre.?aprovad|indicar|indicacao)/.test(s)) return "comprar";
  if (/contrato/.test(s)) return "contrato";
  if (/(boleto|pix|link (de|pra|para) pag|pagar (a |minha )?parcela|segunda via|2 ?a via|fatura|quanto (eu )?devo)/.test(s)) return "pagar";
  return "";
};
async function responder(base2, canal, cliente, ficha, conversa, extra = "") {
  const t = await groq([{ role: "system", content: REGRAS + "\n\n" + iaBaseFoco(base2, conversa) }, { role: "user", content: `Canal: ${canal}
Cliente: ${cliente}

Ficha do cliente:
${ficha}

Conversa:
${conversa}

${PEDIDO_AUTO}${extra ? "\n\n" + extra : ""}` }], { temperatura: 0.2, max: 400, json: true, folga: 400 });
  let j = {};
  try {
    j = JSON.parse(t);
  } catch (e) {
    j = { resposta: "", humano: true };
  }
  const resposta = String(j.resposta || "").trim() || "Recebemos a sua mensagem. Um atendente da NexumCell vai continuar o seu atendimento assim que poss\xEDvel.";
  const acoes = (Array.isArray(j.acoes) ? j.acoes : []).map((a) => String(a).toLowerCase()).filter((a) => ACOES_WA.includes(a));
  return { resposta, humano: !!j.humano, acoes: [...new Set(acoes)].slice(0, 2) };
}
var seguidasIA = (msgs, ehCliente) => {
  let n = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (ehCliente(m)) continue;
    if (m.ia) n++;
    else if (!m.auto) break;
  }
  return n;
};
async function crmIaAutomatica() {
  const base2 = await baseConhecimento(), cfg = base2.cfg;
  if (!cfg.iaAuto) return { iaAuto: "desligada" };
  if (cfg.iaAutoSoFora && dentroDoHorario(cfg)) return { iaAuto: "hor\xE1rio de atendimento" };
  const espera = Math.max(1, Number(cfg.iaAutoMin) || 5) * 6e4, agora = Date.now(), r = { iaApp: 0, iaWa: 0, iaHumano: 0 };
  const sa = (await db.collection("suporteApp").where("naoLidoSuporte", "==", true).get()).docs;
  for (const s of sa.slice(0, 25)) {
    const c = s.data();
    if (c.iaHumano && (c.iaUltimaEm || 0) > agora - 864e5 || (c.atualizadoEm || 0) > agora - espera) continue;
    const msgs = (await s.ref.collection("msgs").get()).docs.map((d) => d.data()).sort((a, b) => a.em - b.em), ult = msgs[msgs.length - 1];
    if (!ult || ult.de !== "cliente" || ult.em > agora - espera || seguidasIA(msgs, (m) => m.de === "cliente") >= MAX_SEGUIDAS) continue;
    try {
      const conversa = msgs.slice(-14).map((m) => `${m.de === "cliente" ? "Cliente" : "NexumCell"}: ${String(m.texto || "").slice(0, 500)}`).join("\n");
      const x = await responder(base2, "chat do app", c.clienteNome || "Cliente", await fichaDe({ token: s.id, numero: c.vendaNumero }), conversa);
      await s.ref.collection("msgs").add({ de: "suporte", texto: x.resposta, em: Date.now(), porNome: "Assistente NexumCell", auto: true, ia: true });
      await s.ref.set({ naoLidoCliente: true, ultimaMsg: x.resposta.slice(0, 200), iaUltimaEm: Date.now(), ...x.humano ? { iaHumano: true } : {} }, { merge: true });
      pushNotificacao(s.id, "NexumCell respondeu", x.resposta.slice(0, 120)).catch(() => {
      });
      r.iaApp++;
      if (x.humano) r.iaHumano++;
    } catch (e) {
      console.error("ia app", e.message);
      if (/sem chave/.test(e.message)) return { iaAuto: e.message };
    }
  }
  if (cfg.iaAutoWa !== false) {
    const wa = (await db.collection("waConversas").where("naoLido", "==", true).get()).docs;
    const st = (await db.doc("plataforma/waWebStatus").get().catch(() => null))?.data() || {};
    const ver = parseFloat(st.versao || "0"), autoOk = ver >= 1.1;
    const NOVAS = ["vencimento", "roubo", "pedidos", "comprar"];
    for (const s of wa.slice(0, 25)) {
      const c = s.data();
      if (c.iaHumano && (c.iaUltimaEm || 0) > agora - 864e5 || c.aguardandoMenu || c.aguardandoId || !c.verificadoEm && !c.naoCliente || c.fim || (c.atualizadoEm || 0) > agora - espera) continue;
      const msgs = (await s.ref.collection("msgs").get()).docs.map((d) => d.data()).sort((a, b) => a.em - b.em), ult = msgs[msgs.length - 1];
      if (!ult || ult.de !== "cliente" || ult.em > agora - espera || seguidasIA(msgs, (m) => m.de === "cliente") >= MAX_SEGUIDAS) continue;
      try {
        const conversa = msgs.slice(-14).map((m) => `${m.de === "cliente" ? "Cliente" : "NexumCell"}: ${String(m.t || "").slice(0, 500)}`).join("\n");
        if (RX_RISCO.test(ult.t || "") && !c.risco) {
          await db.collection("waConversas").doc(s.id).set({ risco: true, riscoEm: Date.now() }, { merge: true });
          await alertaRisco({ key: "wa:" + s.id, canal: "WhatsApp", cliente: c.nome || s.id, trecho: ult.t }).catch(() => {
          });
        }
        const x = await responder(base2, "WhatsApp", c.nome || "Cliente", await fichaDe({ cpf: c.cpf }), conversa, autoOk ? PEDIDO_WA : "");
        if (autoOk && !x.acoes.length) {
          const k = intencaoWa(ult.t);
          if (k && !/(cancel|troca|reclam|procon|advogad)/i.test(ult.t || "")) {
            x.acoes = [k];
            x.humano = false;
          }
        }
        if (ver < 1.2) x.acoes = x.acoes.filter((a) => !NOVAS.includes(a));
        if (x.acoes.length) x.humano = false;
        const em = Date.now();
        await db.collection("waSaida").add({ numero: s.id, texto: x.resposta, status: "PENDENTE", em, por: "Assistente NexumCell (IA)", ia: true });
        for (const [i, a] of x.acoes.entries()) await db.collection("waSaida").add({ numero: s.id, auto: a, cpf: c.cpf || "", texto: "", status: "PENDENTE", em: em + 1 + i, por: "Assistente NexumCell (IA)", ia: true });
        await s.ref.collection("msgs").add({ de: "equipe", t: x.resposta, em: Date.now(), por: "Assistente NexumCell (IA)", auto: true, ia: true });
        await s.ref.set({ ultimaMsg: x.resposta.slice(0, 200), ultimaDe: "equipe", iaUltimaEm: Date.now(), ...x.humano ? { iaHumano: true } : {} }, { merge: true });
        r.iaWa++;
        if (x.humano) r.iaHumano++;
      } catch (e) {
        console.error("ia wa", e.message);
        if (/sem chave/.test(e.message)) return { iaAuto: e.message };
      }
    }
  }
  return r;
}
async function agendadasRotina() {
  const agora = Date.now();
  let n = 0;
  const l = (await db.collection("crmAgendadas").where("status", "==", "PENDENTE").get()).docs.filter((d) => (d.data().quando || 0) <= agora && ["app", "portal"].includes(d.data().canal));
  for (const d of l.slice(0, 50)) {
    const a = d.data();
    try {
      if (a.canal === "app") {
        const ref = db.collection("suporteApp").doc(a.alvoId);
        await ref.collection("msgs").add({ de: "suporte", texto: a.texto, em: Date.now(), porNome: a.por || "NexumCell", agendada: true });
        await ref.set({ naoLidoCliente: true, ultimaMsg: String(a.texto).slice(0, 200), atualizadoEm: Date.now() }, { merge: true });
        pushNotificacao(a.alvoId, "NexumCell", String(a.texto).slice(0, 120)).catch(() => {
        });
      }
      if (a.canal === "portal") {
        const ref = db.collection("atendimentos").doc(a.alvoId), at = (await ref.get()).data() || {};
        await ref.set({ msgs: [...at.msgs || [], { de: "atendente", t: a.texto, em: Date.now(), por: a.por || "NexumCell", agendada: true }], naoLidoUser: true, atualizadoEm: Date.now() }, { merge: true });
      }
      await d.ref.set({ status: "ENVIADA", enviadaEm: Date.now() }, { merge: true });
      n++;
    } catch (e) {
      await d.ref.set({ status: "ERRO", erro: e.message }, { merge: true }).catch(() => {
      });
    }
  }
  return { agendadas: n };
}

// api/metas.js
init_base();
var SENHA_INICIAL = "123456";
// Fase 2 (auditoria 12/12): senha provis\xF3ria aleat\xF3ria de 6 n\xFAmeros no lugar da 12345 fixa.
function senhaProvisoriaSrv() {
  const a = new Uint32Array(1);
  let s;
  do {
    crypto.getRandomValues(a);
    s = String(1e5 + a[0] % 9e5);
  } while (/^(\d)\1+$/.test(s) || s === "123456" || s === "654321");
  return s;
}
var soD2 = (s) => String(s || "").replace(/\D/g, "");
var cpfOk2 = (c) => {
  c = soD2(c);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i);
    if (s * 10 % 11 % 10 !== +c[t]) return false;
  }
  return true;
};
var erro11 = (m, s = 400) => Object.assign(new Error(m), { status: s });
async function pessoaDo(cpf) {
  const l = (await db.collection("metasPessoas").where("cpf", "==", cpf).get()).docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() })).filter((p) => p.ativo !== false);
  return l.sort((a, b) => (b.atualizadoEm || 0) - (a.atualizadoEm || 0))[0] || null;
}
async function limitar(chave, max = 6) {
  const ref = db.collection("metasTentativas").doc(chave), d = (await ref.get()).data() || {}, agora = Date.now();
  const n = d.desde > agora - 15 * 6e4 ? d.n || 0 : 0;
  if (n >= max) throw erro11("Muitas tentativas. Espere 15 minutos e tente de novo.", 429);
  await ref.set({ n: n + 1, desde: n ? d.desde : agora }, { merge: true });
}
// Fase 12: motor unico do Minhas Metas. O mesmo texto vai no app (metas-index.html) e no servidor NexumCell,
// para a conta do painel, do bonus, do ranking, dos alertas e do fechamento ser sempre a mesma.
var MOTOR_METAS = (function () {
  var PADRAO = {
    LOJA: [{ id: "aparelhos_rs", nome: "Aparelhos", tipo: "rs", fonte: "sis_rs" }, { id: "aparelhos", nome: "Aparelhos (qtd)", tipo: "qtd", fonte: "sis_qtd" }, { id: "peliculas", nome: "Películas", tipo: "qtd", fonte: "manual" }, { id: "capas", nome: "Capas", tipo: "qtd", fonte: "manual" }, { id: "acessorios", nome: "Acessórios", tipo: "rs", fonte: "manual" }, { id: "seguros", nome: "Seguros", tipo: "rs", fonte: "manual" }],
    DC: [{ id: "aparelhos_rs", nome: "Aparelhos", tipo: "rs", fonte: "dc_aparelho" }, { id: "aparelhos", nome: "Aparelhos (qtd)", tipo: "qtd", fonte: "dc_aparelho" }, { id: "seguros", nome: "Seguros", tipo: "rs", fonte: "dc_seguro" }, { id: "peliculas", nome: "Películas", tipo: "qtd", fonte: "dc_pelicula" }, { id: "capas", nome: "Capas", tipo: "qtd", fonte: "dc_capa" }, { id: "acessorios", nome: "Outros acessórios", tipo: "rs", fonte: "dc_acessorio" }],
    NEXUM: [{ id: "vendas_int", nome: "Vendas internas", tipo: "qtd", fonte: "manual" }, { id: "cobranca", nome: "Cobrança recuperada", tipo: "rs", fonte: "manual" }, { id: "atend", nome: "Atendimentos resolvidos", tipo: "qtd", fonte: "manual" }, { id: "preanal", nome: "Pré-análises convertidas", tipo: "qtd", fonte: "manual" }]
  };
  // campo do envio (auto) que cada fonte usa; sis_conv e sat_media sao taxas e tem conta propria
  // 13/12: vendas do DATACON por produto, contadas na baixa do caixa; o tipo da categoria (R$ ou unidades) escolhe o campo
  var DCP = { dc_aparelho: "ap", dc_seguro: "seg", dc_capa: "cap", dc_pelicula: "pel", dc_acessorio: "acs", dc_tudo: "tot" };
  var dcCampo = function (cat) { return DCP[cat.fonte] ? DCP[cat.fonte] + (cat.tipo === "rs" ? "Rs" : "Qtd") : ""; };
  var CAMPO = { sat_bons: "satBons", atend_qtd: "atendidos", sis_qtd: "aparelhos", sis_rs: "faturamento", sis_capas: "capas", sis_pel: "peliculas", sis_acess: "acessorios", sis_fat: "fatTotal" };
  var ehDc = function (e) { return /^dc[A-Z0-9]+_./.test(String(e || "")); };
  var ehMedia = function (cat) { return cat.fonte === "sat_media"; };
  var ehTaxa = function (cat) { return cat.fonte === "sis_conv"; };
  function categorias(plano, planoAnt, escopo) {
    var c = plano && plano.categorias && plano.categorias.length ? plano.categorias : planoAnt && planoAnt.categorias && planoAnt.categorias.length ? planoAnt.categorias : escopo === "nexum" ? PADRAO.NEXUM : ehDc(escopo) ? PADRAO.DC : PADRAO.LOJA;
    return c.map(function (x) { var o = { bonus: [] }; for (var k in x) o[k] = x[k]; return o; });
  }
  // sabado vale 1, 0,5 ou 0; "pas" sao os dias uteis ate hoje (hojeISO no formato AAAA-MM-DD, hora de Brasilia)
  function diasUteis(m, sab, hojeISO) {
    var p = m.split("-").map(Number), y = p[0], mm = p[1], n = new Date(y, mm, 0).getDate(), ini = m + "-01", fim = m + "-" + String(n).padStart(2, "0"), tot = 0, pas = 0;
    for (var d = 1; d <= n; d++) { var w = new Date(y, mm - 1, d).getDay(), v = w === 0 ? 0 : w === 6 ? sab : 1, iso = m + "-" + String(d).padStart(2, "0"); tot += v; if (iso <= hojeISO) pas += v; }
    var diaAt = hojeISO < ini ? 0 : hojeISO > fim ? n : +hojeISO.slice(8, 10);
    return { tot: tot, pas: Math.min(pas, tot), n: n, dia: diaAt };
  }
  function conversao(a) { var v = +(a && a.vendas) || 0, p = +(a && a.perdidas) || 0; return v + p ? v / (v + p) * 100 : 0; }
  // valor de uma pessoa numa fonte automatica; null quando a categoria nao tem fonte automatica (lancamento a mao)
  function valorFonte(cat, a) {
    if (cat.fonte === "sat_media") return +(a && a.satMedia) || 0;
    if (cat.fonte === "sis_conv") return conversao(a);
    if (DCP[cat.fonte]) return +(a && a[dcCampo(cat)]) || 0;
    var k = CAMPO[cat.fonte];
    return k ? +(a && a[k]) || 0 : null;
  }
  function bonusFaixa(cat, p) { var v = 0; (cat.bonus || []).forEach(function (f) { if (p >= +f.pct && +f.valor > v) v = +f.valor; }); return v; }
  // ctx = { escopo, plano, planoAnt, pessoas: [{cpf, cargo}], metas, du, lanc, lancAnt }
  function ehGer(ctx, cpf) { if (ctx.escopo === "nexum") return false; var p = ctx.pessoas.find(function (x) { return x.cpf === cpf; }); return !!p && p.cargo === "GERENTE"; }
  function equipe(ctx) { return ctx.pessoas.filter(function (p) { return p.cargo !== "GERENTE"; }).map(function (p) { return p.cpf; }); }
  function metaP(ctx, cpf, id) { return +(ctx.metas[cpf] && ctx.metas[cpf][id]) || 0; }
  function metaDe(ctx, cpf, id) { return ehGer(ctx, cpf) ? equipe(ctx).reduce(function (s, c) { return s + metaP(ctx, c, id); }, 0) : metaP(ctx, cpf, id); }
  function realizP(ctx, cpf, cat, ant) {
    var pl = (ant ? ctx.planoAnt : ctx.plano) || {}, au = pl.auto && pl.auto[cpf];
    // mes anterior das vendas do DATACON: o mesmo periodo (do dia 1 ate o mesmo ponto do mes), enviado junto como autoAnt
    if (ant && DCP[cat.fonte] && ctx.plano && ctx.plano.autoAnt && ctx.plano.autoAnt[cpf]) au = ctx.plano.autoAnt[cpf];
    var v = valorFonte(cat, au);
    if (v !== null) return v;
    return ((ant ? ctx.lancAnt : ctx.lanc) || []).filter(function (x) { return x.cpf === cpf && x.cat === cat.id; }).reduce(function (s, x) { return s + (cat.tipo === "rs" ? +x.valor || 0 : +x.qtd || 0); }, 0);
  }
  function realiz(ctx, cpf, cat, ant) { return ehGer(ctx, cpf) ? equipe(ctx).reduce(function (s, c) { return s + realizP(ctx, c, cat, ant); }, 0) + realizP(ctx, cpf, cat, ant) : realizP(ctx, cpf, cat, ant); }
  function media(l) { var v = l.filter(function (x) { return x > 0; }); return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : 0; }
  function indicadorMedia(ctx, cat, cpfs) {
    var real = media(cpfs.map(function (c) { return realizP(ctx, c, cat); })), meta = media(cpfs.map(function (c) { return metaP(ctx, c, cat.id); })), ant = media(cpfs.map(function (c) { return realizP(ctx, c, cat, true); }));
    var at = meta ? real / meta * 100 : 0;
    return { cat: cat, real: real, meta: meta, ant: ant, tend: real, at: at, tp: at, mom: ant ? (real - ant) / ant * 100 : null, gap: Math.max(0, meta - real), nec: 0, qtd: 0 };
  }
  // conversao de um grupo: soma das vendas sobre a soma de vendas e orcamentos perdidos (nao a media das taxas)
  function indicadorTaxa(ctx, cat, cpfs) {
    var grupo = function (ant) {
      var pl = (ant ? ctx.planoAnt : ctx.plano) || {}, au = pl.auto || {}, lista = cpfs.length === 1 && ehGer(ctx, cpfs[0]) ? equipe(ctx).concat(cpfs) : cpfs, v = 0, p = 0;
      lista.forEach(function (c) { var a = au[c] || {}; v += +a.vendas || 0; p += +a.perdidas || 0; });
      return conversao({ vendas: v, perdidas: p });
    };
    var real = grupo(false), ant = grupo(true), meta = cpfs.length === 1 && !ehGer(ctx, cpfs[0]) ? metaP(ctx, cpfs[0], cat.id) : media((cpfs.length === 1 ? equipe(ctx) : cpfs).map(function (c) { return metaP(ctx, c, cat.id); }));
    var at = meta ? real / meta * 100 : 0;
    return { cat: cat, real: real, meta: meta, ant: ant, tend: real, at: at, tp: at, mom: ant ? (real - ant) / ant * 100 : null, gap: Math.max(0, meta - real), nec: 0, qtd: 0 };
  }
  function indicador(ctx, cat, cpfs) {
    if (ehMedia(cat)) return indicadorMedia(ctx, cat, cpfs);
    if (ehTaxa(cat)) return indicadorTaxa(ctx, cat, cpfs);
    var um = cpfs.length === 1, du = ctx.du;
    var real = um ? realiz(ctx, cpfs[0], cat) : cpfs.reduce(function (s, c) { return s + realizP(ctx, c, cat); }, 0);
    var meta = um ? metaDe(ctx, cpfs[0], cat.id) : cpfs.filter(function (c) { return !ehGer(ctx, c); }).reduce(function (s, c) { return s + metaP(ctx, c, cat.id); }, 0);
    var ant = um ? realiz(ctx, cpfs[0], cat, true) : cpfs.reduce(function (s, c) { return s + realizP(ctx, c, cat, true); }, 0);
    var tend = du.pas > 0 ? real / du.pas * du.tot : 0, at = meta ? real / meta * 100 : 0, tp = meta ? tend / meta * 100 : 0, mom = ant ? (real - ant) / ant * 100 : null, gap = Math.max(0, meta - real), rest = Math.max(0, du.tot - du.pas);
    var qtd = cpfs.reduce(function (s, c) { return s + (ctx.lanc || []).filter(function (x) { return x.cpf === c && x.cat === cat.id; }).length; }, 0);
    return { cat: cat, real: real, meta: meta, ant: ant, tend: tend, at: at, tp: tp, mom: mom, gap: gap, nec: rest ? gap / rest : gap, qtd: qtd };
  }
  // resultado de uma pessoa: bonus por faixa (atual e projetado), bonus extra de quem bate todas, pontos do ranking
  function resultadoPessoa(ctx, cats, cpf, extra) {
    var ind = cats.map(function (c) { return indicador(ctx, c, [cpf]); });
    var bAt = ind.reduce(function (s, x) { return s + bonusFaixa(x.cat, x.at); }, 0), bPr = ind.reduce(function (s, x) { return s + bonusFaixa(x.cat, x.tp); }, 0);
    var comMeta = ind.filter(function (x) { return x.meta > 0; }), ex = +(extra && extra.valor) || 0;
    var todasAt = comMeta.length > 0 && comMeta.every(function (x) { return x.at >= 100; }), todasPr = comMeta.length > 0 && comMeta.every(function (x) { return x.tp >= 100; });
    var pontos = comMeta.length ? comMeta.reduce(function (s, x) { return s + Math.min(150, x.at); }, 0) / comMeta.length : 0;
    return { cpf: cpf, ind: ind, bAt: bAt, bPr: bPr, exAt: todasAt ? ex : 0, exPr: todasPr ? ex : 0, nAt: comMeta.filter(function (x) { return x.at >= 100; }).length, nPr: comMeta.filter(function (x) { return x.tp >= 100; }).length, nTot: comMeta.length, pontos: Math.round(pontos * 10) / 10 };
  }
  // ranking pelo percentual atingido de verdade (media das categorias com meta, cada uma limitada a 150%); desempate pelo bonus atual e pelo nome
  function ranking(lista) {
    var l = lista.slice().sort(function (a, b) { return b.pontos - a.pontos || (b.bAt + b.exAt) - (a.bAt + a.exAt) || String(a.nome || "").localeCompare(String(b.nome || "")); });
    var pos = 0, ult = null;
    l.forEach(function (x, i) { var k = x.pontos + "|" + (x.bAt + x.exAt); if (k !== ult) { pos = i + 1; ult = k; } x.posicao = pos; });
    return l;
  }
  // alertas do mes em andamento: tendencia abaixo de 80% ou a necessidade diaria passou do dobro do ritmo de hoje
  function alertas(ctx, r) {
    var du = ctx.du, out = [];
    if (!(du.pas >= Math.max(3, du.tot * 0.25)) || du.pas >= du.tot) return out;
    r.ind.forEach(function (x) {
      if (!(x.meta > 0) || ehMedia(x.cat) || ehTaxa(x.cat) || x.at >= 100) return;
      var ritmo = du.pas > 0 ? x.real / du.pas : 0;
      if (x.tp < 80) out.push({ tipo: "TENDENCIA", categoria: x.cat.nome, catId: x.cat.id, tendenciaPct: Math.round(x.tp), porDia: x.nec });
      else if (x.nec > 2 * ritmo && x.gap > 0) out.push({ tipo: "RITMO", categoria: x.cat.nome, catId: x.cat.id, tendenciaPct: Math.round(x.tp), porDia: x.nec, ritmo: ritmo });
    });
    return out;
  }
  return { PADRAO: PADRAO, CAMPO: CAMPO, DCP: DCP, dcCampo: dcCampo, ehDc: ehDc, ehMedia: ehMedia, ehTaxa: ehTaxa, categorias: categorias, diasUteis: diasUteis, conversao: conversao, valorFonte: valorFonte, bonusFaixa: bonusFaixa, ehGer: ehGer, equipe: equipe, metaP: metaP, metaDe: metaDe, realizP: realizP, realiz: realiz, indicador: indicador, resultadoPessoa: resultadoPessoa, ranking: ranking, alertas: alertas };
})();

// Fase 12 (auditoria 12/12): Minhas Metas completo. Ranking, campanhas, fechamento do mês com ajustes registrados,
// conquistas, conversão e alertas, todos calculados pelo mesmo motor do app (MOTOR_METAS).
// Coleções novas, só o servidor lê e grava: metasFechamento, metasCampanhas, metasDiario (foto diária das vendas, para as campanhas).
var MM_FONTES_CAMPANHA = { sis_qtd: "aparelhos", sis_rs: "faturamento", sis_capas: "capas", sis_pel: "peliculas", sis_acess: "acessorios", sis_fat: "fatTotal" };
// 13/12: campanhas por produto do DATACON, em unidades (_qtd) ou em R$ (_rs): dc_ap_qtd conta o campo apQtd, e assim por diante
var MM_PRODUTOS_DC = ["ap", "seg", "cap", "pel", "acs", "tot"];
for (const p of MM_PRODUTOS_DC) { MM_FONTES_CAMPANHA[`dc_${p}_qtd`] = `${p}Qtd`; MM_FONTES_CAMPANHA[`dc_${p}_rs`] = `${p}Rs`; }
var MM_CAMPOS_PRODUTO = MM_PRODUTOS_DC.flatMap((p) => [`${p}Qtd`, `${p}Rs`]);
var MM_CAMPOS_FOTO = ["aparelhos", "faturamento", "capas", "peliculas", "acessorios", "fatTotal", "vendas", "perdidas", ...MM_CAMPOS_PRODUTO];
var mmErro = (m, s = 400) => Object.assign(new Error(m), { status: s });
var mmMesOk = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ""));
var mmDiaOk = (d) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(d || "")) && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
var mmR2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
function mmPrevMes(m) { const [y, mm] = m.split("-").map(Number); return new Date(Date.UTC(y, mm - 2, 1)).toISOString().slice(0, 7); }
function mmUltimoDia(m) { const [y, mm] = m.split("-").map(Number); return m + "-" + String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, "0"); }
var mmTexto = (s, n) => String(s ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
// quem está pedindo: gestor (dono ou gerente que configura as metas), leitor (gestor ou gerente da equipe) ou a própria pessoa (cpf)
async function mmQuem(req, escopo) {
  let u;
  try {
    u = await auth.verifyIdToken(String(req.headers.authorization || "").replace("Bearer ", ""));
  } catch (_) {
    throw mmErro("Entre de novo e tente outra vez.", 401);
  }
  if (!/^[\w-]{1,120}$/.test(String(escopo || ""))) throw mmErro("Loja inv\xE1lida.");
  await limitar("mm_" + String(u.uid).replace(/[^\w-]/g, "_").slice(0, 100), 240);
  const dc = /^dc[A-Z0-9]+_./.test(escopo);
  let gestor = false, adm = false, nome = "", cpf = "";
  const ac = (await db.collection("metasAcesso").doc(u.uid).get()).data();
  if (ac && ac.ativo !== false && (ac.escopo === escopo || (ac.escopos || []).includes(escopo))) {
    nome = String(ac.nome || "");
    cpf = String(ac.cpf || "");
    if (dc && ac.gestor === true) gestor = true;
    // 13/12: nas lojas DATACON só o administrador da empresa (DONO) define metas, bônus e campanhas
    if (dc && ac.gestor === true && ac.papel === "DONO") adm = true;
  }
  if (!gestor && !dc) {
    const { role, me } = await perfilDe(u);
    if ((role === "DONO" || me.ativo === true) && (role === "DONO" || role === "GERENTE" && me.lojaId === escopo)) {
      if (role === "DONO" && process.env.MFA_DESLIGADO !== "1") {
        const m = (await db.collection("mfa").doc(u.uid).get()).data() || {};
        if (!(m.sessoes || []).includes(Number(u.auth_time))) throw mmErro("Confirme o c\xF3digo de acesso enviado ao seu e-mail (verifica\xE7\xE3o em duas etapas). Recarregue a p\xE1gina.", 401);
      }
      gestor = true;
      adm = true;
      nome = nome || (role === "DONO" ? "Dono" : String(me.nome || "Gerente"));
    }
  }
  if (!/^\d{11}$/.test(cpf)) {
    const p = (await db.collection("metasPessoas").where("vendedorUid", "==", u.uid).get()).docs.map((d) => d.data()).find((x) => x.escopo === escopo && x.ativo !== false);
    cpf = p ? String(p.cpf || "") : "";
  }
  let gerFunc = false;
  if (!gestor && /^\d{11}$/.test(cpf) && escopo !== "nexum") {
    const p = (await db.collection("metasPessoas").doc(`${escopo}_${cpf}`).get()).data();
    gerFunc = !!p && p.cargo === "GERENTE" && p.ativo !== false;
    nome = nome || String(p?.nome || "");
  }
  if (!gestor && !/^\d{11}$/.test(cpf)) throw mmErro("Voc\xEA n\xE3o est\xE1 nas metas desta loja.", 403);
  return { uid: u.uid, nome: nome || "Gestor", gestor, adm, leitor: gestor || gerFunc, cpf: /^\d{11}$/.test(cpf) ? cpf : "" };
}
function mmExigirGestor(q) { if (!q.gestor) throw mmErro("S\xF3 o dono ou o gerente da loja pode fazer isso.", 403); }
function mmExigirAdm(q) { mmExigirGestor(q); if (!q.adm) throw mmErro("S\xF3 o administrador da loja define metas, b\xF4nus e campanhas.", 403); }
async function mmContexto(escopo, mes, hj) {
  const [pl, pa, ps] = await Promise.all([db.collection("metasPlano").doc(`${escopo}_${mes}`).get(), db.collection("metasPlano").doc(`${escopo}_${mmPrevMes(mes)}`).get(), db.collection("metasPessoas").where("escopo", "==", escopo).get()]);
  const plano = pl.data() || {}, planoAnt = pa.data() || {};
  const pessoas = ps.docs.map((d) => d.data()).filter((p) => p.ativo !== false).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
  const cats = MOTOR_METAS.categorias(plano, planoAnt, escopo), sab = plano.sabado ?? planoAnt.sabado ?? 0.5;
  const ctx = { escopo, plano, planoAnt, pessoas, metas: plano.metas || {}, du: MOTOR_METAS.diasUteis(mes, sab, hj), lanc: [], lancAnt: [] };
  return { ctx, cats, extra: plano.extra || planoAnt.extra || {}, plano, sab };
}
// resultado de cada pessoa e ranking (o gerente fica fora do ranking: o realizado dele é o total da loja)
function mmResultados(ctx, cats, extra) {
  const todos = ctx.pessoas.map((p) => {
    const r = MOTOR_METAS.resultadoPessoa(ctx, cats, p.cpf, extra), a = ctx.plano.auto?.[p.cpf] || {};
    return { ...r, nome: String(p.nome || ""), cargo: p.cargo || "VENDEDOR", conversao: a.vendas !== void 0 || a.perdidas !== void 0 ? Math.round(MOTOR_METAS.conversao(a) * 10) / 10 : null };
  });
  const rank = MOTOR_METAS.ranking(todos.filter((x) => !MOTOR_METAS.ehGer(ctx, x.cpf)));
  return { todos, rank };
}
var mmLinhaInd = (x) => ({ catId: x.cat.id, nome: x.cat.nome, tipo: x.cat.tipo, fonte: x.cat.fonte, real: mmR2(x.real), meta: mmR2(x.meta), at: Math.round(x.at * 10) / 10, tp: Math.round(x.tp * 10) / 10 });
async function mmFechamentoDoc(escopo, mes) { return (await db.collection("metasFechamento").doc(`${escopo}_${mes}`).get()).data() || null; }
// ---------- fotos diárias das vendas (base das campanhas e do aviso de dias sem venda)
async function mmFoto(escopo, mes, auto, agora = Date.now()) {
  const dia = hoje();
  if (mes !== dia.slice(0, 7) || !auto) return 0;
  const a = {};
  for (const [cpf, v] of Object.entries(auto)) {
    if (!/^\d{11}$/.test(cpf)) continue;
    a[cpf] = {};
    for (const k of MM_CAMPOS_FOTO) if (v && v[k] !== void 0) a[cpf][k] = Number(v[k]) || 0;
  }
  await db.collection("metasDiario").doc(`${escopo}_${dia}`).set({ escopo, mes, dia, auto: a, em: agora, expiraEm: new Date(agora + 150 * 864e5) });
  return 1;
}
async function mmFotos(escopo, mes) { return (await db.collection("metasDiario").where("escopo", "==", escopo).get()).docs.map((d) => d.data()).filter((f) => f.mes === mes).sort((a, b) => a.dia < b.dia ? -1 : 1); }
// ---------- ranking
async function mmRanking(req, b) {
  const escopo = String(b.escopo || ""), mes = String(b.mes || hoje().slice(0, 7));
  if (!mmMesOk(mes)) throw mmErro("M\xEAs inv\xE1lido.");
  const q = await mmQuem(req, escopo), fech = await mmFechamentoDoc(escopo, mes);
  let rank, visibilidade;
  if (fech) {
    rank = (fech.pessoas || []).filter((p) => p.posicao).map((p) => ({ posicao: p.posicao, cpf: p.cpf, nome: p.nome, pontos: p.pontos, nAt: p.nAt, nTot: p.nTot, bonus: p.bonus + p.extra, conversao: p.conversao ?? null })).sort((a, b2) => a.posicao - b2.posicao);
    visibilidade = fech.ranking || "posicao";
  } else {
    const { ctx, cats, extra, plano } = await mmContexto(escopo, mes, hoje());
    rank = mmResultados(ctx, cats, extra).rank.map((x) => ({ posicao: x.posicao, cpf: x.cpf, nome: x.nome, pontos: x.pontos, nAt: x.nAt, nTot: x.nTot, bonus: mmR2(x.bAt + x.exAt), conversao: x.conversao }));
    visibilidade = plano.ranking === "top3" ? "top3" : "posicao";
  }
  if (q.leitor) return { ok: true, fechado: !!fech, lista: rank.map(({ cpf, ...r }) => ({ ...r, final: String(cpf).slice(-2) })) };
  const meu = rank.find((x) => x.cpf === q.cpf);
  return { ok: true, fechado: !!fech, total: rank.length, eu: meu ? { posicao: meu.posicao, pontos: meu.pontos, nAt: meu.nAt, nTot: meu.nTot } : null, topo: visibilidade === "top3" ? rank.filter((x) => x.posicao <= 3).map((x) => ({ posicao: x.posicao, nome: String(x.nome).split(" ")[0] })) : [] };
}
// ---------- campanhas
function mmSituacaoCampanha(c, hj) { return c.situacao === "CANCELADA" ? "CANCELADA" : hj < c.inicio ? "AGENDADA" : hj > c.fim ? "ENCERRADA" : "EM_ANDAMENTO"; }
async function mmProgressoCampanha(ref, c, hj) {
  const sit = mmSituacaoCampanha(c, hj), campo = MM_FONTES_CAMPANHA[c.fonte];
  if (sit === "AGENDADA" || sit === "CANCELADA") return { situacao: sit, valores: {} };
  if (sit === "ENCERRADA" && c.resultado) return { situacao: sit, valores: c.resultado.valores || {}, semBase: !!c.resultado.semBase, semDados: !!c.resultado.semDados };
  const fotos = await mmFotos(c.escopo, c.mes);
  let base = {};
  if (c.inicio.slice(8) !== "01") {
    const fb = fotos.filter((f) => f.dia < c.inicio).pop();
    if (!fb) return { situacao: sit, valores: {}, semBase: true };
    base = fb.auto || {};
  }
  let atual;
  if (sit === "ENCERRADA") {
    const ff = fotos.filter((f) => f.dia <= c.fim).pop();
    if (!ff) return { situacao: sit, valores: {}, semDados: true };
    atual = ff.auto || {};
  } else atual = (await db.collection("metasPlano").doc(`${c.escopo}_${c.mes}`).get()).data()?.auto || {};
  const valores = {};
  for (const [cpf, a] of Object.entries(atual)) {
    const v = (Number(a?.[campo]) || 0) - (Number(base[cpf]?.[campo]) || 0);
    valores[cpf] = c.fonte === "sis_qtd" || c.fonte === "sis_capas" || c.fonte === "sis_pel" ? Math.max(0, Math.round(v)) : Math.max(0, mmR2(v));
  }
  if (sit === "ENCERRADA" && ref) await ref.set({ resultado: { valores, calculadoEm: Date.now() } }, { merge: true });
  return { situacao: sit, valores };
}
async function mmCampanhasDe(escopo) { return (await db.collection("metasCampanhas").where("escopo", "==", escopo).get()).docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() })); }
async function mmCampanhas(req, b) {
  const escopo = String(b.escopo || ""), mes = String(b.mes || hoje().slice(0, 7)), hj = hoje();
  if (!mmMesOk(mes)) throw mmErro("M\xEAs inv\xE1lido.");
  const q = await mmQuem(req, escopo);
  const lista = (await mmCampanhasDe(escopo)).filter((c) => c.mes === mes).sort((a, b2) => a.inicio < b2.inicio ? -1 : 1);
  const pessoas = q.leitor ? (await db.collection("metasPessoas").where("escopo", "==", escopo).get()).docs.map((d) => d.data()).filter((p) => p.ativo !== false && p.cargo !== "GERENTE") : [];
  const out = [];
  for (const c of lista) {
    const pr = await mmProgressoCampanha(c.ref, c, hj), base = { id: c.id, nome: c.nome, fonte: c.fonte, inicio: c.inicio, fim: c.fim, alvo: c.alvo, premio: c.premio, situacao: pr.situacao, semBase: !!pr.semBase, semDados: !!pr.semDados, motivoCancelamento: c.motivoCancelamento || "" };
    if (q.leitor) base.pessoas = pessoas.map((p) => { const v = Number(pr.valores[p.cpf]) || 0; return { nome: p.nome, valor: v, atingiu: !pr.semBase && !pr.semDados && v >= c.alvo }; }).sort((a, b2) => b2.valor - a.valor || String(a.nome).localeCompare(String(b2.nome)));
    else { const v = Number(pr.valores[q.cpf]) || 0; base.eu = { valor: v, atingiu: !pr.semBase && !pr.semDados && pr.situacao !== "AGENDADA" && v >= c.alvo, falta: Math.max(0, mmR2(c.alvo - v)) }; }
    out.push(base);
  }
  return { ok: true, gestor: q.gestor, adm: q.adm, campanhas: out };
}
async function mmCampanhaSalvar(req, b) {
  const escopo = String(b.escopo || ""), hj = hoje(), q = await mmQuem(req, escopo);
  mmExigirAdm(q);
  const nome = mmTexto(b.nome, 60), fonte = String(b.fonte || ""), inicio = String(b.inicio || ""), fim = String(b.fim || ""), alvo = Number(b.alvo), premio = Number(b.premio);
  if (nome.length < 3) throw mmErro("D\xEA um nome para a campanha.");
  if (!MM_FONTES_CAMPANHA[fonte]) throw mmErro("Escolha o que a campanha conta.");
  if (!mmDiaOk(inicio) || !mmDiaOk(fim)) throw mmErro("Datas inv\xE1lidas.");
  if (inicio.slice(0, 7) !== fim.slice(0, 7)) throw mmErro("A campanha precisa come\xE7ar e terminar no mesmo m\xEAs.");
  if (fim < inicio) throw mmErro("O fim precisa ser depois do in\xEDcio.");
  if (fim < hj) throw mmErro("O fim da campanha j\xE1 passou.");
  // o progresso é a diferença entre as vendas de agora e as do dia anterior ao início, guardadas uma vez por dia;
  // por isso a campanha começa hoje ou depois, ou no dia 1º do mês (base zero)
  if (inicio < hj && inicio.slice(8) !== "01") throw mmErro("A campanha come\xE7a hoje ou depois. Para contar desde o come\xE7o do m\xEAs, escolha o dia 1\xBA.");
  if (inicio.slice(8) === "01" && inicio.slice(0, 7) < hj.slice(0, 7)) throw mmErro("Esse m\xEAs j\xE1 passou.");
  if (!(alvo > 0 && alvo <= 1e7)) throw mmErro("Informe o alvo da campanha (maior que zero).");
  if (!(premio >= 0 && premio <= 1e5)) throw mmErro("Pr\xEAmio inv\xE1lido.");
  const abertas = (await mmCampanhasDe(escopo)).filter((c) => c.situacao !== "CANCELADA" && c.fim >= hj);
  if (abertas.length >= 10) throw mmErro("J\xE1 h\xE1 10 campanhas abertas nesta loja.");
  const ref = db.collection("metasCampanhas").doc(), agora = Date.now();
  const mes = inicio.slice(0, 7), unidade = fonte === "sis_rs" || fonte === "sis_acess" || fonte === "sis_fat" || /_rs$/.test(fonte) ? "rs" : "qtd";
  await ref.set({ escopo, mes, nome, fonte, unidade, inicio, fim, alvo: unidade === "rs" ? mmR2(alvo) : Math.round(alvo), premio: mmR2(premio), situacao: "ATIVA", criadoPor: { uid: q.uid, nome: q.nome }, criadoEm: agora });
  return { ok: true, id: ref.id };
}
async function mmCampanhaCancelar(req, b) {
  const escopo = String(b.escopo || ""), q = await mmQuem(req, escopo);
  mmExigirAdm(q);
  const ref = db.collection("metasCampanhas").doc(String(b.id || "x").replace(/[^\w-]/g, "").slice(0, 60) || "x"), c = (await ref.get()).data();
  if (!c || c.escopo !== escopo) throw mmErro("Campanha n\xE3o encontrada.", 404);
  if (c.situacao === "CANCELADA") throw mmErro("A campanha j\xE1 foi cancelada.");
  if (hoje() > c.fim) throw mmErro("A campanha j\xE1 terminou; o resultado fica no hist\xF3rico.");
  const motivo = mmTexto(b.motivo, 200);
  if (motivo.length < 10) throw mmErro("Escreva o motivo do cancelamento (pelo menos 10 letras).");
  await ref.set({ situacao: "CANCELADA", motivoCancelamento: motivo, canceladoPor: { uid: q.uid, nome: q.nome }, canceladoEm: Date.now() }, { merge: true });
  return { ok: true };
}
// ---------- fechamento do mês e ajustes
async function mmFechar(req, b) {
  const escopo = String(b.escopo || ""), mes = String(b.mes || ""), hj = hoje(), q = await mmQuem(req, escopo);
  mmExigirGestor(q);
  if (!mmMesOk(mes)) throw mmErro("M\xEAs inv\xE1lido.");
  if (mes >= hj.slice(0, 7)) throw mmErro("S\xF3 d\xE1 para fechar um m\xEAs que j\xE1 terminou.");
  const ultimo = mmUltimoDia(mes), { ctx, cats, extra, plano, sab } = await mmContexto(escopo, mes, ultimo);
  if (!ctx.pessoas.length) throw mmErro("Esta loja n\xE3o tem equipe nas metas.");
  const fimMs = (/* @__PURE__ */ new Date(ultimo + "T23:59:59-03:00")).getTime();
  if (MOTOR_METAS.ehDc(escopo) && !(Number(plano.autoEm) > fimMs) && b.confirmar !== true)
    return { ok: false, precisaConfirmar: true, aviso: plano.autoEm ? `As vendas deste m\xEAs chegaram do DATACON pela \xFAltima vez em ${new Date(Number(plano.autoEm) - 3 * 36e5).toISOString().slice(0, 16).replace("T", " \xE0s ")}, antes de o m\xEAs terminar. Feche assim mesmo s\xF3 se tiver certeza.` : "Nenhuma venda deste m\xEAs chegou do DATACON. Feche assim mesmo s\xF3 se tiver certeza." };
  const { todos, rank } = mmResultados(ctx, cats, extra), pos = Object.fromEntries(rank.map((x) => [x.cpf, x.posicao]));
  const camps = [];
  for (const c of (await mmCampanhasDe(escopo)).filter((c2) => c2.mes === mes && c2.situacao !== "CANCELADA")) {
    const pr = await mmProgressoCampanha(c.ref, c, hj);
    camps.push({ id: c.id, nome: c.nome, alvo: c.alvo, premio: c.premio, semBase: !!pr.semBase, semDados: !!pr.semDados, valores: pr.valores });
  }
  const pessoas = todos.map((r) => {
    const ganhou = camps.filter((c) => !c.semBase && !c.semDados && (Number(c.valores[r.cpf]) || 0) >= c.alvo && r.cargo !== "GERENTE").map((c) => ({ id: c.id, nome: c.nome, premio: c.premio }));
    const bonus = mmR2(r.bAt), ex = mmR2(r.exAt), camp = mmR2(ganhou.reduce((s, c) => s + c.premio, 0));
    return { cpf: r.cpf, nome: r.nome, cargo: r.cargo, ind: r.ind.map(mmLinhaInd), nAt: r.nAt, nTot: r.nTot, pontos: r.pontos, posicao: pos[r.cpf] || null, conversao: r.conversao, bonus, extra: ex, campanhas: ganhou, campanhasValor: camp, ajustes: 0, total: mmR2(bonus + ex + camp) };
  });
  const ref = db.collection("metasFechamento").doc(`${escopo}_${mes}`), agora = Date.now();
  const doc = { escopo, mes, fechadoEm: agora, fechadoPor: { uid: q.uid, nome: q.nome }, categorias: cats.map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, fonte: c.fonte, bonus: c.bonus || [] })), extra: { valor: Number(extra.valor) || 0 }, sabado: sab, ranking: plano.ranking === "top3" ? "top3" : "posicao", autoNoFechamento: plano.auto || {}, autoEm: Number(plano.autoEm) || null, campanhas: camps.map(({ valores, ...c }) => c), pessoas, ajustes: [], totalGeral: mmR2(pessoas.reduce((s, p) => s + p.total, 0)) };
  const ja = await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return true;
    tx.set(ref, doc);
    return false;
  });
  if (ja) throw mmErro("Este m\xEAs j\xE1 foi fechado.", 409);
  return { ok: true, pessoas: pessoas.length, totalGeral: doc.totalGeral };
}
// o que mudou nas vendas do DATACON depois do fechamento (cancelamento ou devolução tardia), para o gestor decidir um ajuste
function mmMudancas(fech, autoAgora) {
  const out = [];
  for (const p of fech.pessoas || []) {
    const a = fech.autoNoFechamento?.[p.cpf] || {}, b = autoAgora?.[p.cpf] || {}, campos = [];
    for (const k of MM_CAMPOS_FOTO) { const x = Number(a[k]) || 0, y = Number(b[k]) || 0; if (mmR2(x) !== mmR2(y)) campos.push({ campo: k, antes: mmR2(x), agora: mmR2(y) }); }
    if (campos.length) out.push({ nome: p.nome, final: String(p.cpf).slice(-2), campos });
  }
  return out;
}
async function mmFechamento(req, b) {
  const escopo = String(b.escopo || ""), mes = String(b.mes || "");
  if (!mmMesOk(mes)) throw mmErro("M\xEAs inv\xE1lido.");
  const q = await mmQuem(req, escopo), f = await mmFechamentoDoc(escopo, mes);
  if (!f) return { ok: true, fechado: false, podeFechar: q.gestor && mes < hoje().slice(0, 7) };
  const base = { ok: true, fechado: true, fechadoEm: f.fechadoEm, fechadoPor: f.fechadoPor?.nome || "", categorias: f.categorias };
  if (!q.leitor) {
    const p = (f.pessoas || []).find((x) => x.cpf === q.cpf);
    return { ...base, eu: p ? { ...p, cpf: void 0 } : null, ajustes: (f.ajustes || []).filter((a) => a.cpf === q.cpf).map(({ cpf, ...a }) => a) };
  }
  // a chave (CPF) vai só para quem pode registrar ajuste; o gerente da equipe vê o final do CPF, como no ranking
  const auto = (await db.collection("metasPlano").doc(`${escopo}_${mes}`).get()).data()?.auto || {};
  return { ...base, gestor: q.gestor, adm: q.adm, pessoas: (f.pessoas || []).map(({ cpf, ...p }) => ({ ...p, final: String(cpf).slice(-2), chave: q.gestor ? cpf : void 0 })), campanhas: f.campanhas || [], ajustes: (f.ajustes || []).map(({ cpf, ...a }) => ({ ...a, final: String(cpf).slice(-2), chave: q.gestor ? cpf : void 0 })), totalGeral: f.totalGeral, mudancas: mmMudancas(f, auto) };
}
async function mmAjuste(req, b) {
  const escopo = String(b.escopo || ""), mes = String(b.mes || ""), q = await mmQuem(req, escopo);
  mmExigirAdm(q);
  if (!mmMesOk(mes)) throw mmErro("M\xEAs inv\xE1lido.");
  const cpf = String(b.chave || "").replace(/\D/g, ""), valor = mmR2(b.valor), motivo = mmTexto(b.motivo, 300);
  if (!valor || Math.abs(valor) > 1e5) throw mmErro("Informe o valor do ajuste (positivo para somar, negativo para descontar).");
  if (motivo.length < 10) throw mmErro("Escreva o motivo do ajuste (pelo menos 10 letras). A pessoa v\xEA esse motivo.");
  const ref = db.collection("metasFechamento").doc(`${escopo}_${mes}`), agora = Date.now();
  const r = await db.runTransaction(async (tx) => {
    const f = (await tx.get(ref)).data();
    if (!f) throw mmErro("O m\xEAs ainda n\xE3o foi fechado. Antes do fechamento, mude as metas ou o b\xF4nus em Metas e b\xF4nus.", 409);
    const i = (f.pessoas || []).findIndex((p) => p.cpf === cpf);
    if (i < 0) throw mmErro("Pessoa n\xE3o encontrada neste fechamento.", 404);
    const p = f.pessoas[i], aj = { id: agora.toString(36) + Math.random().toString(36).slice(2, 6), cpf, nome: p.nome, valor, motivo, por: { uid: q.uid, nome: q.nome }, em: agora };
    const pessoas = f.pessoas.slice();
    pessoas[i] = { ...p, ajustes: mmR2((Number(p.ajustes) || 0) + valor), total: mmR2(p.total + valor) };
    tx.set(ref, { ajustes: [...f.ajustes || [], aj], pessoas, totalGeral: mmR2((Number(f.totalGeral) || 0) + valor), atualizadoEm: agora }, { merge: true });
    return pessoas[i];
  });
  return { ok: true, total: r.total };
}
// ---------- conquistas (medalhas), a partir dos meses fechados
var MM_MEDALHAS = { TODAS: ["Todas as metas", "Bateu todas as metas do m\xEAs"], SUPERMETA: ["Supermeta", "Chegou a 120% ou mais em alguma categoria"], TOP1: ["Primeiro lugar", "Terminou o m\xEAs em 1\xBA no ranking"], SEQUENCIA: ["Tr\xEAs seguidos", "Bateu todas as metas tr\xEAs meses seguidos"], CAMPANHA: ["Campanha", "Bateu o alvo de uma campanha"] };
function mmConquistas(fechs, cpf) {
  const meses = fechs.map((f) => ({ mes: f.mes, p: (f.pessoas || []).find((x) => x.cpf === cpf) })).filter((x) => x.p).sort((a, b) => a.mes < b.mes ? -1 : 1);
  const vezes = { TODAS: [], SUPERMETA: [], TOP1: [], SEQUENCIA: [], CAMPANHA: [] };
  let seq = 0, prev = "";
  for (const { mes, p } of meses) {
    const todas = p.nTot > 0 && p.nAt === p.nTot;
    if (todas) vezes.TODAS.push(mes);
    if ((p.ind || []).some((x) => x.meta > 0 && x.at >= 120)) vezes.SUPERMETA.push(mes);
    if (p.posicao === 1) vezes.TOP1.push(mes);
    (p.campanhas || []).forEach(() => vezes.CAMPANHA.push(mes));
    seq = todas ? (prev && mmPrevMes(mes) === prev && seq > 0 ? seq + 1 : 1) : 0;
    if (seq >= 3) vezes.SEQUENCIA.push(mes);
    prev = mes;
  }
  return { sequenciaAtual: seq, medalhas: Object.entries(MM_MEDALHAS).map(([id, [nome, descricao]]) => ({ id, nome, descricao, vezes: vezes[id].length, ultimo: vezes[id].at(-1) || null })) };
}
async function mmMedalhas(req, b) {
  const escopo = String(b.escopo || ""), q = await mmQuem(req, escopo);
  const fechs = (await db.collection("metasFechamento").where("escopo", "==", escopo).get()).docs.map((d) => d.data()).sort((a, b2) => a.mes < b2.mes ? -1 : 1).slice(-24);
  if (!q.leitor) return { ok: true, meses: fechs.length, ...mmConquistas(fechs, q.cpf) };
  const pessoas = (await db.collection("metasPessoas").where("escopo", "==", escopo).get()).docs.map((d) => d.data()).filter((p) => p.ativo !== false && p.cargo !== "GERENTE");
  return { ok: true, meses: fechs.length, pessoas: pessoas.map((p) => ({ nome: p.nome, final: String(p.cpf).slice(-2), ...mmConquistas(fechs, p.cpf) })) };
}
// ---------- alertas do mês em andamento
function mmDiasUteisAtras(hj, n, sab) {
  let d = new Date(hj + "T12:00:00Z"), conta = 0;
  while (conta < n) { d = new Date(d.getTime() - 864e5); const w = d.getUTCDay(); if (w !== 0 && !(w === 6 && !(sab > 0))) conta++; }
  return d.toISOString().slice(0, 10);
}
async function mmAlertas(req, b) {
  const escopo = String(b.escopo || ""), hj = hoje(), mes = hj.slice(0, 7), q = await mmQuem(req, escopo);
  const { ctx, cats, extra, sab } = await mmContexto(escopo, mes, hj);
  const quem = q.leitor ? ctx.pessoas : ctx.pessoas.filter((p) => p.cpf === q.cpf);
  const fotos = MOTOR_METAS.ehDc(escopo) || escopo !== "nexum" ? await mmFotos(escopo, mes) : [], tresAtras = mmDiasUteisAtras(hj, 3, sab);
  const fAgora = fotos.filter((f) => f.dia <= hj).pop(), fAntes = fotos.filter((f) => f.dia <= tresAtras).pop();
  const out = [];
  for (const p of quem) {
    const r = MOTOR_METAS.resultadoPessoa(ctx, cats, p.cpf, extra), l = MOTOR_METAS.alertas(ctx, r).map((a) => ({ ...a, porDia: mmR2(a.porDia), ritmo: a.ritmo !== void 0 ? mmR2(a.ritmo) : void 0 }));
    if (p.cargo !== "GERENTE" && fAgora && fAntes && fAgora.dia > fAntes.dia) {
      const x = fAgora.auto?.[p.cpf], y = fAntes.auto?.[p.cpf];
      if (x && y && (Number(x.aparelhos) || 0) === (Number(y.aparelhos) || 0) && (Number(x.fatTotal ?? x.faturamento) || 0) === (Number(y.fatTotal ?? y.faturamento) || 0)) l.push({ tipo: "SEM_VENDA", desde: fAntes.dia });
    }
    if (l.length) out.push(q.leitor ? { nome: p.nome, final: String(p.cpf).slice(-2), alertas: l } : { alertas: l });
  }
  return { ok: true, mes, alertas: q.leitor ? out : (out[0]?.alertas || []) };
}
var MM_ACOES = { ranking: mmRanking, campanhas: mmCampanhas, campanhaSalvar: mmCampanhaSalvar, campanhaCancelar: mmCampanhaCancelar, fechar: mmFechar, fechamento: mmFechamento, ajuste: mmAjuste, medalhas: mmMedalhas, alertas: mmAlertas };

async function handler19(req, res) {
  if (cors(req, res)) return;
  try {
    const b = req.body || {};
    if (b.acao === "datacon") return res.json(await entrarPeloDatacon(req, b));
    if (b.acao === "meuPlano") return res.json(await meuPlanoMetas(req, b));
    // Fase 12: ranking, campanhas, fechamento do m\xEAs com ajustes, conquistas e alertas
    if (Object.prototype.hasOwnProperty.call(MM_ACOES, b.acao)) return res.json(await MM_ACOES[b.acao](req, b));
    // Fase 2 (auditoria 12/12): o primeiro acesso antigo por CPF com a senha 123456 foi desligado.
    // O app Minhas Metas entra s\xF3 pelo login do DATACON (acao "datacon"). "status" e "preparar" n\xE3o respondem mais.
    if (b.acao === "status" || b.acao === "preparar") throw erro11("O Minhas Metas agora entra com o login do DATACON. Use o CPF, a matr\xEDcula ou o e-mail e a senha do DATACON.", 410);
    const cpf = soD2(b.cpf);
    if (!cpfOk2(cpf)) throw erro11("CPF inv\xE1lido.");
    const email = `${cpf}@metas.nexumcell.app`;
    if (b.acao === "status") {
      const ip = String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || "x").split(",")[0].trim();
      await limitar("ip_" + ip.replace(/[^\w]/g, "_") + "_" + hoje(), 60);
      const p = await pessoaDo(cpf);
      if (!p) return res.json({ existe: false });
      return res.json({ existe: true, ativado: !!(p.ativado && p.uid), precisaTrocar: !!(p.precisaTrocar !== false && !p.senhaTrocada), nome: String(p.nome || "").split(" ")[0] });
    }
    if (b.acao === "preparar") {
      await limitar("cpf_" + cpf);
      const p = await pessoaDo(cpf);
      if (!p) throw erro11("CPF n\xE3o cadastrado. Pe\xE7a ao seu gerente para cadastrar voc\xEA nas metas.", 404);
      if (p.senhaTrocada) throw erro11("Voc\xEA j\xE1 tem uma senha. Entre com o CPF e a sua senha. Esqueceu? Pe\xE7a ao gerente para liberar um novo primeiro acesso.", 409);
      let uid = p.uid;
      if (uid) await auth.updateUser(uid, { password: SENHA_INICIAL });
      else {
        try {
          uid = (await auth.createUser({ email, password: SENHA_INICIAL, displayName: p.nome || "" })).uid;
        } catch (e) {
          if (e.code === "auth/email-already-exists") throw erro11("Este CPF j\xE1 tinha um acesso. Pe\xE7a ao gerente para liberar um novo primeiro acesso.", 409);
          throw e;
        }
      }
      await p.ref.set({ uid, ativado: true, email, precisaTrocar: true, senhaTrocada: false, ativadoEm: p.ativadoEm || Date.now() }, { merge: true });
      await db.collection("metasAcesso").doc(uid).set({ cpf, escopo: p.escopo, pessoaId: p.id, nome: p.nome || "", em: Date.now(), ...p.origem === "DATACON" ? { origem: "DATACON", gestor: p.cargo === "GERENTE" } : {} }, { merge: true });
      return res.json({ ok: true, email, senhaInicial: SENHA_INICIAL });
    }
    if (b.acao === "trocar") {
      await limitar("cpf_" + cpf);
      const idt = String(req.headers.authorization || "").replace("Bearer ", "");
      let u;
      try {
        u = await auth.verifyIdToken(idt);
      } catch (_) {
        throw erro11("Entre de novo e tente outra vez.", 401);
      }
      const p = await pessoaDo(cpf);
      if (!p || !p.uid) throw erro11("CPF n\xE3o encontrado.", 404);
      if (u.uid !== p.uid) throw erro11("N\xE3o foi poss\xEDvel confirmar o seu acesso. Entre de novo e tente outra vez.", 403);
      const senha = String(b.senha || "");
      if (senha.length < 6) throw erro11("A nova senha precisa ter pelo menos 6 caracteres.");
      if (senha === SENHA_INICIAL) throw erro11("Escolha uma senha diferente de 123456.");
      await auth.updateUser(p.uid, { password: senha });
      await p.ref.set({ precisaTrocar: false, senhaTrocada: true, senhaTrocadaEm: Date.now() }, { merge: true });
      await db.collection("metasTentativas").doc("cpf_" + cpf).set({ n: 0 }, { merge: true });
      return res.json({ ok: true });
    }
    throw erro11("A\xE7\xE3o inv\xE1lida.");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
// Fase 4: o vendedor vê só os próprios números. O servidor entrega o plano do mês (categorias, faixas de bônus)
// com as metas e as vendas apenas da pessoa que pediu, em vez de o app ler o plano da loja inteira.
async function meuPlanoMetas(req, b) {
  let u;
  try {
    u = await auth.verifyIdToken(String(req.headers.authorization || "").replace("Bearer ", ""));
  } catch (_) {
    throw erro11("Entre de novo e tente outra vez.", 401);
  }
  await limitar("plano_" + String(u.uid).replace(/[^\w-]/g, "_").slice(0, 120), 120);
  const escopo = String(b.escopo || "");
  if (!/^[\w-]{1,120}$/.test(escopo)) throw erro11("Loja inv\xE1lida.");
  const meses = (Array.isArray(b.meses) ? b.meses : []).map(String).filter((m) => /^\d{4}-\d{2}$/.test(m)).slice(0, 2);
  if (!meses.length) throw erro11("M\xEAs inv\xE1lido.");
  let cpf = "";
  const ac = (await db.collection("metasAcesso").doc(u.uid).get()).data();
  if (ac && ac.ativo !== false && (ac.escopo === escopo || (ac.escopos || []).includes(escopo))) cpf = String(ac.cpf || "");
  if (!cpf) {
    const p = (await db.collection("metasPessoas").where("vendedorUid", "==", u.uid).get()).docs.map((d) => d.data()).find((x) => x.escopo === escopo && x.ativo !== false);
    if (p) cpf = String(p.cpf || "");
  }
  if (!/^\d{11}$/.test(cpf)) throw erro11("Voc\xEA n\xE3o est\xE1 nas metas desta loja.", 403);
  const planos = {};
  for (const mes of meses) {
    const d = (await db.collection("metasPlano").doc(`${escopo}_${mes}`).get()).data();
    if (!d) { planos[mes] = null; continue; }
    const pl = { escopo, mes };
    for (const k of ["categorias", "extra", "sabado", "autoEm", "origem"]) if (d[k] !== void 0) pl[k] = d[k];
    if (d.metas && d.metas[cpf]) pl.metas = { [cpf]: d.metas[cpf] };
    if (d.auto && d.auto[cpf]) pl.auto = { [cpf]: d.auto[cpf] };
    if (d.autoAnt && d.autoAnt[cpf]) pl.autoAnt = { [cpf]: d.autoAnt[cpf] };
    planos[mes] = pl;
  }
  return { ok: true, planos };
}
// Entrada no Minhas Metas com o login do DATACON (CPF, matrícula ou e-mail e a senha do DATACON).
// O app entra no Firebase do DATACON, manda o token aqui; conferimos o token e devolvemos a entrada no Minhas Metas.
var DC_PAPEL = { DONO: "Dono", GERENTE: "Gerente", VENDEDOR: "Vendedor" };
async function entrarPeloDatacon(req, b) {
  const ip = String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || "x").split(",")[0].trim();
  await limitar("dcip_" + ip.replace(/[^\w]/g, "_") + "_" + hoje(), 80);
  let t;
  try {
    t = await auth.verifyIdTokenDe(String(b.idToken || ""), process.env.DATACON_PROJETO || "datacon-dc547");
  } catch (_) {
    throw erro11("N\xE3o foi poss\xEDvel confirmar o seu login do DATACON. Entre de novo.", 401);
  }
  // quem usa o aplicativo autenticador no DATACON precisa confirmar o código neste login antes de entrar
  const at = Number(t.auth_time), com2fa = Number(t.mfa) === at || Array.isArray(t.mfas) && t.mfas.map(Number).includes(at) || !!(t.firebase && t.firebase.sign_in_second_factor);
  // Admin Master do DATACON (conta da plataforma): no DATACON a verificação em duas etapas é obrigatória para ele
  // Fase 4: o DATACON entrega um token de uma conta separada (mm_<uid>), que não abre o DATACON; metasDe diz de quem é
  const metasDe = t.metasOk === true && typeof t.metasDe === "string" && /^[\w-]{1,100}$/.test(t.metasDe) && String(t.uid || "") === "mm_" + t.metasDe ? t.metasDe : "";
  const master = t.plat === "OWNER" || t.plat === "SUPORTE" || !!metasDe && t.metasMaster === true;
  // só entra quem passou pelo login do Minhas Metas no DATACON (liberado pelo Admin Master); o Admin Master entra direto
  if (!master && t.metasOk !== true) throw erro11("Entre com a sua matr\xEDcula, CPF ou e-mail e a senha do Minhas Metas. Se ainda n\xE3o recebeu o e-mail com o seu login, fale com o administrador.", 403);
  // 12/12: quem entra pelo login do Minhas Metas (token mm_ do DATACON, que não abre o DATACON) não precisa do código do autenticador.
  // Um token direto do DATACON (modelo antigo) continua pedindo o código de quem usa a verificação em duas etapas.
  if (!metasDe && (t.exige2fa || master) && !com2fa) return { ok: false, precisa2fa: true };
  const dcUid = String(metasDe || t.uid || "").replace(/[^\w-]/g, "").slice(0, 100);
  if (!dcUid || dcUid.startsWith("mm_")) throw erro11("Login do DATACON inv\xE1lido.", 401);
  let l = (await db.collection("metasDcLogin").doc(dcUid).get()).data();
  if (master && (!l || l.ativo === false || !(l.escopos || []).length)) l = await masterDatacon(t, dcUid);
  // 12/12 (2): o dono (ADMIN no DATACON) liberado entra mesmo que a lista de logins da empresa ainda não tenha chegado:
  // o token do DATACON diz a empresa, e as lojas dela já estão no Minhas Metas. Quem o DATACON tirou (ativo false) continua fora.
  if (!master && metasDe && t.metasPapel === "ADMIN" && (!l || l.ativo !== false && !(l.escopos || []).length)) l = await donoDatacon(t, dcUid) || l;
  if (l && l.ativo === false) throw erro11("O seu acesso ao Minhas Metas foi tirado no DATACON. Fale com o administrador da sua empresa.", 403);
  if (l && l.semLoja === true && !(l.escopos || []).length) throw erro11("Voc\xEA est\xE1 como gerente no DATACON, mas sem loja no seu cadastro. Pe\xE7a ao administrador da empresa para escolher a sua loja no seu cadastro (Usu\xE1rios) e entre de novo.", 403);
  if (!l || l.ativo === false || !(l.escopos || []).length)
    throw erro11("O seu acesso ao Minhas Metas ainda n\xE3o est\xE1 liberado ou ainda n\xE3o chegou do DATACON. Tente de novo em alguns minutos ou fale com o administrador.", 404);
  const papel = DC_PAPEL[l.papel] ? l.papel : "VENDEDOR", escopos = (l.escopos || []).map(String).slice(0, 200), escopo = escopos[0];
  const nxUid = "dc_" + dcUid;
  await db.collection("metasAcesso").doc(nxUid).set({
    origem: "DATACON", dcUid, papel, gestor: papel === "DONO" || papel === "GERENTE", escopos, escopo,
    cpf: String(l.cpf || ""), nome: String(l.nome || ""), empresa: String(l.empresa || ""), empresaNome: String(l.empresaNome || ""),
    pessoaId: l.cpf ? `${escopo}_${l.cpf}` : "", em: Date.now()
  });
  const token = await auth.createCustomToken(nxUid, { metasDc: true });
  return { ok: true, token, papel, nome: String(l.nome || "").split(" ")[0] };
}
// Dono de empresa do DATACON (ADMIN liberado): as lojas da empresa que já chegaram ao Minhas Metas
async function donoDatacon(t, dcUid) {
  const tid = String(t.metasTid || "");
  if (!/^[\w-]{1,60}$/.test(tid)) return null;
  const escs = (await db.collection("metasEscopos").where("empresa", "==", tid).get()).docs.map((d) => d.data()).filter((e) => e.origem === "DATACON" && e.ativo !== false);
  if (!escs.length)
    throw erro11("A sua empresa ainda n\xE3o chegou ao Minhas Metas. No DATACON, em Configura\xE7\xF5es, aba Integra\xE7\xF5es, toque em Enviar agora (ou espere at\xE9 1 hora) e entre de novo aqui.", 404);
  const l = { papel: "DONO", escopos: escs.map((e) => String(e.escopo)).slice(0, 200), nome: "", cpf: "", matricula: "", empresa: tid, empresaCodigo: String(escs[0].empresaCodigo || ""), empresaNome: String(escs[0].empresaNome || ""), ativo: true, origem: "TOKEN_DATACON", atualizadoEm: Date.now() };
  await db.collection("metasDcLogin").doc(dcUid).set(l, { merge: true });
  return l;
}
// O Admin Master do DATACON entra como dono, para teste, igual entra nos outros sistemas: na Empresa de teste dele (DEMO-...).
// Empresas de clientes continuam fechadas para a conta da plataforma, como no próprio DATACON.
async function masterDatacon(t, dcUid) {
  const tid = "DEMO-" + dcUid.replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
  const escs = (await db.collection("metasEscopos").where("empresa", "==", tid).get()).docs.map((d) => d.data()).filter((e) => e.origem === "DATACON" && e.ativo !== false);
  if (!escs.length)
    throw erro11("Admin Master: a sua Empresa de teste ainda n\xE3o chegou ao Minhas Metas. No DATACON, entre na Empresa de teste e toque em Enviar agora (Configura\xE7\xF5es, aba Integra\xE7\xF5es) ou espere at\xE9 1 hora; depois entre de novo aqui.", 404);
  const l = { papel: "DONO", escopos: escs.map((e) => String(e.escopo)).slice(0, 200), nome: String(t.name || "Admin Master") + " (teste)", cpf: "", matricula: "", empresa: tid, empresaCodigo: String(escs[0].empresaCodigo || ""), empresaNome: String(escs[0].empresaNome || "Empresa de teste"), ativo: true, origem: "ADMIN_MASTER_TESTE", atualizadoEm: Date.now() };
  await db.collection("metasDcLogin").doc(dcUid).set(l, { merge: true });
  return l;
}
async function metasRotina() {
  const mes = hoje().slice(0, 7), ini = (/* @__PURE__ */ new Date(mes + "-01T00:00:00-03:00")).getTime();
  const todas = (await db.collection("metasPessoas").get()).docs.map((d) => d.data()).filter((p) => p.ativo !== false);
  const porEsc = {};
  let n = 0;
  for (const p of todas.filter((x) => x.vendedorUid)) {
    const vs = (await db.collection("vendas").where("vendedorUid", "==", p.vendedorUid).get()).docs.map((d) => d.data()).filter((v) => (v.criadoEm || 0) >= ini && ["ATIVA", "QUITADA"].includes(v.status));
    (porEsc[p.escopo] ||= {})[p.cpf] = { aparelhos: vs.length, faturamento: Math.round(vs.reduce((s, v) => s + (+v.valor || 0), 0) * 100) / 100, em: Date.now() };
    n++;
  }
  const crm = todas.filter((x) => x.usuarioUid);
  if (crm.length) {
    const [av, atr] = await Promise.all([db.collection("crmAvaliacoes").where("em", ">=", ini).get(), db.collection("crmAtrib").where("finalizadoEm", ">=", ini).get()]);
    const avs = av.docs.map((d) => d.data()), fins = atr.docs.map((d) => d.data());
    for (const p of crm) {
      const meu2 = avs.filter((a) => a.uid === p.usuarioUid), notas = meu2.map((a) => +a.nota || 0);
      (porEsc[p.escopo] ||= {})[p.cpf] = {
        ...(porEsc[p.escopo] || {})[p.cpf] || {},
        satMedia: notas.length ? Math.round(notas.reduce((s, x) => s + x, 0) / notas.length * 10) / 10 : 0,
        satBons: notas.filter((x) => x >= 4).length,
        satQtd: notas.length,
        atendidos: fins.filter((a) => a.finalizadoUid === p.usuarioUid).length,
        em: Date.now()
      };
      n++;
    }
  }
  for (const [esc, auto] of Object.entries(porEsc)) {
    await db.collection("metasPlano").doc(`${esc}_${mes}`).set({ escopo: esc, mes, auto }, { merge: true });
    try {
      await mmFoto(esc, mes, auto);
    } catch (e) {
      console.error("metas-foto", e.message);
    }
  }
  return { metasAuto: n };
}

// api/cron.js
init_crm_rotinas();

// api/comportamento.js
init_base();
var dias3 = (a, b) => Math.round((/* @__PURE__ */ new Date(b + "T12:00:00Z") - /* @__PURE__ */ new Date(String(a).slice(0, 10) + "T12:00:00Z")) / 864e5);
var soD3 = (s) => String(s || "").replace(/\D/g, "");
var isoBr = (ms) => new Date(ms - 3 * 36e5).toISOString();
async function alertar(id, a) {
  const ref = db.collection("alertasSeg").doc(id.replace(/[^\w-]/g, "_").slice(0, 140));
  if ((await ref.get()).exists) return 0;
  await ref.set({ em: Date.now(), visto: false, origem: "comportamento", ...a });
  return 1;
}
async function alertasComportamento(cfg = {}) {
  const agora = Date.now(), h = hoje(), desde = agora - 120 * 864e5;
  const vs = (await db.collection("vendas").where("criadoEm", ">=", desde).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const lojas = Object.fromEntries((await db.collection("lojas").get()).docs.map((d) => [d.id, d.data()]));
  let n = 0;
  const minEnt = Number(cfg.entradaPct) || 0;
  const v30 = vs.filter((v) => v.criadoEm >= agora - 30 * 864e5), porVend = {};
  v30.forEach((v) => {
    const k = v.vendedorUid || v.criadoPorUid;
    if (k) (porVend[k] ||= []).push(v);
  });
  for (const [uid, l] of Object.entries(porVend)) {
    const canc = l.filter((v) => v.status === "CANCELADA");
    if (canc.length >= 3 && canc.length / l.length >= 0.25)
      n += await alertar(`cmp_canc_${uid}_${h.slice(0, 7)}`, { tipo: "Muitos cancelamentos", detalhe: `${canc.length} de ${l.length} vendas canceladas nos \xFAltimos 30 dias. Confira os motivos e se o aparelho voltou para o estoque.`, nome: l[0].vendedorNome || "", role: "VENDEDOR", lojaNome: l[0].lojaNome || "", grav: canc.length >= 5 ? "alta" : "media", uid });
  }
  for (const v of vs.filter((x) => x.criadoEm >= agora - 7 * 864e5 && !["CANCELADA", "REPROVADA"].includes(x.status))) {
    const val = Number(v.valor) || 0, ent = Number(v.entrada) || 0;
    if (minEnt && val > 0 && ent / val * 100 < minEnt - 5)
      n += await alertar(`cmp_ent_${v.id}`, { tipo: "Entrada abaixo do m\xEDnimo", detalhe: `Contrato n\xBA ${v.numero}: entrada de ${Math.round(ent / val * 100)}% (m\xEDnimo ${minEnt}%). Confira se houve desconto autorizado.`, nome: v.vendedorNome || "", role: "VENDEDOR", lojaNome: v.lojaNome || "", grav: ent / val * 100 < minEnt / 2 ? "alta" : "media", vendaId: v.id });
    const hr = lojas[v.lojaId]?.horario;
    if (hr?.abre && hr?.fecha) {
      const t = isoBr(v.criadoEm), hm = t.slice(11, 16), dow = (/* @__PURE__ */ new Date(t.slice(0, 10) + "T12:00:00Z")).getUTCDay(), fecha = dow === 6 && hr.sabadoFecha ? hr.sabadoFecha : hr.fecha;
      if (dow === 0 && !hr.domingo || hm < hr.abre || hm > fecha)
        n += await alertar(`cmp_hor_${v.id}`, { tipo: "Venda fora do hor\xE1rio da loja", detalhe: `Contrato n\xBA ${v.numero} feito em ${t.slice(0, 10).split("-").reverse().join("/")} \xE0s ${hm} (loja abre ${hr.abre}\u2013${fecha}${dow === 0 ? ", domingo" : ""}).`, nome: v.vendedorNome || "", role: "VENDEDOR", lojaNome: v.lojaNome || "", grav: "media", vendaId: v.id });
    }
  }
  const porTel = {};
  vs.filter((v) => !["REPROVADA"].includes(v.status)).forEach((v) => {
    const t = soD3((v.cliente?.telefones || [])[0] || v.clienteTel1 || v.cliente?.telefone).slice(-11);
    if (t.length >= 10) (porTel[t] ||= []).push(v);
  });
  for (const [t, l] of Object.entries(porTel)) {
    const cpfs = [...new Set(l.map((v) => v.clienteCpf))];
    if (cpfs.length < 2) continue;
    n += await alertar(`cmp_tel_${t}_${cpfs.sort().join("_")}`, { tipo: "Mesmo telefone em CPFs diferentes", detalhe: `O telefone final ${t.slice(-4)} aparece em ${cpfs.length} clientes: ${l.map((v) => `${v.clienteNome} (n\xBA ${v.numero}, ${v.lojaNome || ""})`).join("; ")}.`, nome: [...new Set(l.map((v) => v.vendedorNome).filter(Boolean))].join(", "), role: "VENDEDOR", lojaNome: [...new Set(l.map((v) => v.lojaNome).filter(Boolean))].join(", "), grav: "alta" });
  }
  const fpd = {};
  vs.filter((v) => v.status !== "CANCELADA" && v.status !== "REPROVADA" && (v.parcelas || [])[0]).forEach((v) => {
    const p = v.parcelas[0];
    if (dias3(p.venc, h) < 5) return;
    const k = v.vendedorUid || v.criadoPorUid;
    if (!k) return;
    const r = fpd[k] ||= { n: 0, ruins: 0, nome: v.vendedorNome || "", loja: v.lojaNome || "" };
    r.n++;
    if (!p.pago) r.ruins++;
  });
  for (const [uid, r] of Object.entries(fpd)) if (r.ruins >= 3 && r.ruins / r.n >= 0.3)
    n += await alertar(`cmp_fpd_${uid}_${h.slice(0, 7)}`, { tipo: "Muitas 1\xAA parcelas n\xE3o pagas", detalhe: `${r.ruins} de ${r.n} clientes deste vendedor n\xE3o pagaram a 1\xAA parcela. Revise as vendas e o treinamento de an\xE1lise.`, nome: r.nome, role: "VENDEDOR", lojaNome: r.loja, grav: r.ruins / r.n >= 0.5 ? "alta" : "media", uid });
  return { alertasComportamento: n };
}

// api/cron.js
var dias4 = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
var brl7 = (n) => "R$ " + Number(n || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
var dataBR2 = (d) => String(d || "").split("-").reverse().join("/");
var primeiroNome2 = (n) => String(n || "").trim().split(/\s+/)[0] || "";
var urlCliente = () => process.env.PORTAL_CLIENTE_URL || (process.env.PORTAL_ORIGEM || "https://nexumrh.github.io") + "/cliente/";
function dadosAviso(v, cfg, tipo) {
  const abertas = (v.parcelas || []).filter((p2) => !p2.pago).sort((a, b) => a.venc.localeCompare(b.venc));
  const atrasadas = abertas.filter((p2) => p2.venc < hoje()), p = (tipo === "atraso" ? atrasadas[0] : abertas[0]) || abertas[0] || {};
  const ap = { descontoPct: cfg.descontoAntecipadoPct, multaPct: cfg.multaPct, moraDiaPct: cfg.moraDiaPct };
  const valor = tipo === "atraso" ? r2(atrasadas.reduce((s, x) => s + encargos(x, ap), 0)) : p.valor ? encargos(p, ap) : 0;
  const nome = primeiroNome2(v.clienteNome), loja = cfg.empresa || "NexumCell", d = p.venc ? Math.max(0, dias4(p.venc, hoje())) : 0;
  const texto = tipo === "atraso" ? `${loja}: ${nome}, sua parcela esta atrasada ha ${d} dia(s). Valor hoje ${brl7(valor)}. Pague pelo portal ${urlCliente()} e evite o bloqueio do aparelho.` : `${loja}: ${nome}, sua parcela de ${brl7(valor)} vence ${p.venc === hoje() ? "HOJE" : "em " + dataBR2(p.venc)}. Pagando antes voce ganha desconto: ${urlCliente()}`;
  return { tel: (v.cliente?.telefones || [])[0] || v.clienteTel1 || "", modelo: tipo, texto, params: { NOME: nome, VALOR: brl7(valor), VENCIMENTO: dataBR2(p.venc), DIAS: String(d), LINK: urlCliente(), LOJA: loja } };
}
async function vendasAtivas() {
  return (await db.collection("vendas").where("status", "==", "ATIVA").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
}
var preencher = (t, dd) => String(t || "").replace(/\{(\w+)\}/g, (m, k) => ({ nome: dd.params.NOME, valor: dd.params.VALOR, vencimento: dd.params.VENCIMENTO, dias: dd.params.DIAS, link: dd.params.LINK, loja: dd.params.LOJA })[k.toLowerCase()] ?? m);
async function regua(cfg, vendas) {
  const REGUA_PADRAO = [
    { dia: -3, canais: ["app", "email"], texto: "{loja}: {nome}, sua parcela de {valor} vence em {vencimento}. Pagando antes voc\xEA ganha desconto: {link}" },
    { dia: 0, canais: ["app", "sms"], texto: "{loja}: {nome}, sua parcela de {valor} vence HOJE. Pague pelo PIX no app ou em {link}" },
    { dia: 1, canais: ["app", "sms"], texto: "{loja}: {nome}, sua parcela venceu ontem. Valor hoje {valor}. Pague agora e evite o bloqueio: {link}" },
    { dia: 5, canais: ["app", "sms", "email"], texto: "{loja}: {nome}, sua parcela est\xE1 atrasada h\xE1 {dias} dias ({valor}). O aparelho ser\xE1 limitado em breve. Pague em {link}" },
    { dia: 10, canais: ["app", "whatsapp", "email"], texto: "{loja}: {nome}, parcela atrasada h\xE1 {dias} dias ({valor}). Para evitar o bloqueio total, pague em {link} ou fale com a loja." }
  ];
  const passos = (Array.isArray(cfg.regua) ? cfg.regua : REGUA_PADRAO).filter((x) => x && Number.isFinite(+x.dia) && (x.canais || []).length);
  const max = Number(process.env.ROTINA_MAX) || 1e3;
  let enviados = 0, falhas = 0, restantes = 0;
  const promessas = {};
  try {
    (await db.collection("crmPromessas").where("status", "==", "PENDENTE").get()).docs.forEach((d) => {
      const p = d.data();
      if (p.vendaId && p.data) promessas[p.vendaId] = p.data > (promessas[p.vendaId] || "") ? p.data : promessas[p.vendaId];
    });
  } catch (e) {
  }
  for (const v of vendas) {
    if (v.pixAutomatico?.status === "ATIVO") continue;
    const abertas = (v.parcelas || []).filter((p2) => !p2.pago).sort((a, b) => a.venc.localeCompare(b.venc));
    if (!abertas.length) continue;
    const atrasada = abertas.find((p2) => p2.venc < hoje()), p = atrasada || abertas[0], d = dias4(p.venc, hoje());
    const passo = passos.find((x) => +x.dia === d);
    if (!passo) continue;
    if (promessas[v.id] && promessas[v.id] >= hoje()) continue;
    const chave = `${p.n}:R${d}`;
    if (v.avisosBrevo?.[chave]) continue;
    if (enviados + falhas >= max) {
      restantes++;
      continue;
    }
    const dd = dadosAviso(v, cfg, d > 0 ? "atraso" : "lembrete");
    const texto = passo.texto ? preencher(passo.texto, dd) : dd.texto;
    const r = {};
    for (const c of passo.canais) {
      try {
        if (c === "sms" || c === "whatsapp") {
          if (!brevoLigado() || !dd.tel) throw new Error("sem Brevo ou telefone");
          Object.assign(r, await avisarCliente(dd.tel, c === "sms" ? "sms" : "whatsapp_ou_sms", { ...dd, texto }));
        }
        if (c === "email") {
          const em = v.cliente?.email;
          if (!brevoLigado() || !em) throw new Error("sem Brevo ou e-mail");
          await enviarEmail({ para: em, assunto: d > 0 ? "Parcela em atraso" : "Lembrete de vencimento", titulo: d > 0 ? "Parcela em atraso" : "Sua parcela est\xE1 chegando", texto });
          r.email = "ok";
        }
        if (c === "app") {
          const ok = await pushNotificacao(v.aparelhoToken, d > 0 ? "Parcela em atraso" : "Lembrete de vencimento", texto);
          r.app = ok ? "ok" : "sem app";
        }
      } catch (e) {
        r[c] = e.message;
      }
    }
    Object.values(r).some((x) => x === "ok") ? enviados++ : falhas++;
    await db.collection("vendas").doc(v.id).set({ avisosBrevo: { ...v.avisosBrevo || {}, [chave]: { em: Date.now(), ...r } } }, { merge: true });
  }
  return { regua: enviados, falhas, ficaramParaDepois: restantes };
}
var FAIXAS = [["Bronze", 0], ["Prata", 600], ["Ouro", 750], ["Diamante", 900]];
async function scoreRotina() {
  const todas = (await db.collection("vendas").where("status", "in", ["ATIVA", "QUITADA", "RETOMADA"]).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const porCpf = {};
  todas.forEach((v) => (porCpf[v.clienteCpf] = porCpf[v.clienteCpf] || []).push(v));
  const max = Number(process.env.ROTINA_MAX) || 1e3;
  let n = 0;
  for (const vs of Object.values(porCpf)) {
    const ativa = vs.find((v) => v.status === "ATIVA" && v.aparelhoToken);
    if (!ativa) continue;
    const N = nota(vs, ativa.cliente?.renda), faixa = [...FAIXAS].reverse().find(([, m]) => N.score >= m)[0], prox = FAIXAS.find(([, m]) => m > N.score);
    const sc = { valor: N.score, faixa: N.atrasoAberto ? "Em atraso" : faixa, proxima: prox ? { faixa: prox[0], falta: prox[1] - N.score } : null, em: hoje() };
    if (ativa.score?.valor === sc.valor && ativa.score?.faixa === sc.faixa) continue;
    if (n >= max) break;
    await db.collection("aparelhos").doc(ativa.aparelhoToken).set({ score: sc }, { merge: true });
    await db.collection("vendas").doc(ativa.id).set({ score: sc }, { merge: true });
    n++;
  }
  return n;
}
var condRecompra = (cfg) => ({ entradaPct: Math.max(0, Math.min(90, Number(cfg.recompraEntradaPct ?? 20))), descontoPct: Math.max(0, Math.min(50, Number(cfg.recompraDescontoPct ?? 5))) });
async function filaRotina(vendas) {
  vendas = vendas || await vendasAtivas();
  const h = hoje(), amanha = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const vivos = /* @__PURE__ */ new Set();
  let n = 0;
  for (const v of vendas) {
    if (!v.lojaId) continue;
    const abertas = (v.parcelas || []).filter((p) => !p.pago).sort((a, b) => a.venc.localeCompare(b.venc));
    if (!abertas.length) continue;
    const atr = abertas.filter((p) => p.venc < h), lem = !atr.length && [h, amanha].includes(abertas[0].venc);
    if (!atr.length && !lem) continue;
    vivos.add(v.id);
    const d = {
      vendaId: v.id,
      lojaId: v.lojaId,
      numero: v.numero || 0,
      clienteNome: v.clienteNome || "",
      tel: (v.cliente?.telefones || [])[0] || "",
      aparelho: [v.aparelho?.marca, v.aparelho?.modelo].filter(Boolean).join(" "),
      dias: atr.length ? dias4(atr[0].venc, h) : 0,
      valor: r2((atr.length ? atr : [abertas[0]]).reduce((s, p) => s + (+p.valor || 0), 0)),
      venc: (atr[0] || abertas[0]).venc,
      lembrete: !atr.length,
      ativo: true,
      atualizadoEm: Date.now()
    };
    await db.collection("filaCobranca").doc(v.id).set(d, { merge: true });
    n++;
  }
  const antigos = (await db.collection("filaCobranca").where("ativo", "==", true).get()).docs.filter((d) => !vivos.has(d.id));
  for (const d of antigos) await d.ref.set({ ativo: false, atualizadoEm: Date.now() }, { merge: true });
  return n;
}
async function preAprovados(cfg) {
  const todas = (await db.collection("vendas").where("status", "in", ["ATIVA", "QUITADA"]).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const porCpf = {};
  todas.forEach((v) => (porCpf[v.clienteCpf] = porCpf[v.clienteCpf] || []).push(v));
  const max = Number(process.env.ROTINA_MAX) || 1e3;
  let n = 0;
  for (const [cpf, vs] of Object.entries(porCpf)) {
    if (n >= max) break;
    const ok = vs.every((v) => {
      const ps = v.parcelas || [], pagas = ps.filter((p) => p.pago);
      const atrasoMax = Math.max(0, ...pagas.map((p) => p.pagoEm ? dias4(p.venc, String(p.pagoEm).slice(0, 10)) : 0));
      const aberto = ps.some((p) => !p.pago && p.venc < hoje()), faltam = ps.length - pagas.length;
      return !aberto && atrasoMax <= 3 && !(v.acordos || []).length && (v.status === "QUITADA" || ps.length >= 2 && faltam <= 1);
    });
    if (!ok) continue;
    const ult = vs.sort((a, b) => b.criadoEm - a.criadoEm)[0];
    const renda = ult.cliente?.renda || 0;
    const quitados = vs.filter((v) => v.status === "QUITADA").length, mult = Number(cfg.preAprovadoMult) || (quitados ? 2.5 : 1.8);
    const valor = Math.round(Math.min(renda * mult, Number(cfg.preAprovadoMax) || 6e3) / 50) * 50;
    if (!(valor > 0)) continue;
    const ate = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10), atual = (await db.collection("clientes").doc(cpf).get()).data()?.preAprovado;
    if (atual && atual.valor === valor && atual.ate >= hoje()) continue;
    const cond = condRecompra(cfg);
    await db.collection("clientes").doc(cpf).set({ preAprovado: { valor, ate, em: Date.now(), vendaId: ult.id, loja: ult.lojaNome || "", ...cond } }, { merge: true });
    if (ult.aparelhoToken && ult.status === "ATIVA") await db.collection("aparelhos").doc(ult.aparelhoToken).set({ preAprovado: { valor, ate, em: Date.now(), loja: ult.lojaNome || "", ...cond } }, { merge: true });
    n++;
  }
  return n;
}
async function lembretes(cfg, vendas) {
  if (!Array.isArray(cfg.regua) || cfg.regua.length) return regua(cfg, vendas);
  const canal = cfg.brevoCanal || "nenhum";
  if (!brevoLigado() || canal === "nenhum" || cfg.brevoLembretes !== "sim") return { lembretes: "desligado" };
  const antes = Number(cfg.lembreteDiasAntes ?? 2), atrasos = String(cfg.lembreteDiasAtraso || "1,3,7").split(",").map(Number).filter((x) => x > 0);
  const max = Number(process.env.ROTINA_MAX) || 1e3;
  let enviados = 0, falhas = 0, restantes = 0;
  for (const v of vendas) {
    if (v.pixAutomatico?.status === "ATIVO") continue;
    const abertas = (v.parcelas || []).filter((p2) => !p2.pago).sort((a, b) => a.venc.localeCompare(b.venc));
    if (!abertas.length) continue;
    const p = abertas[0], d = dias4(hoje(), p.venc);
    let tipo = null, chave = "";
    if (d === antes || d === 0) {
      tipo = "lembrete";
      chave = `${p.n}:L${d}`;
    } else if (d < 0 && atrasos.includes(-d)) {
      tipo = "atraso";
      chave = `${p.n}:A${-d}`;
    }
    if (!tipo || v.avisosBrevo?.[chave]) continue;
    const dd = dadosAviso(v, cfg, tipo);
    if (!dd.tel) continue;
    if (enviados + falhas >= max) {
      restantes++;
      continue;
    }
    const r = await avisarCliente(dd.tel, canal, dd);
    const ok = r.whatsapp === "ok" || r.sms === "ok";
    ok ? enviados++ : falhas++;
    await db.collection("vendas").doc(v.id).set({ avisosBrevo: { ...v.avisosBrevo || {}, [chave]: { em: Date.now(), ...r } } }, { merge: true });
  }
  return { lembretes: enviados, falhas, ficaramParaDepois: restantes };
}
async function cobrancaWa(cfg, vendas) {
  const st = (await db.collection("plataforma").doc("waWebStatus").get()).data() || {};
  if (st.cobranca === false || cfg.cobrancaWa === "nao") return { cobrancaWa: "desligada" };
  if (st.status !== "conectado" || !(st.vivoEm > Date.now() - 10 * 6e4) || parseFloat(st.versao || "0") < 1.2) return { cobrancaWa: "programa do WhatsApp 1.2 desligado" };
  const hBR = new Date(Date.now() - 3 * 36e5).getUTCHours();
  if (hBR < 8 || hBR >= 20) return { cobrancaWa: "fora do hor\xE1rio" };
  const diasW = String(cfg.cobrancaWaDias || "-3,0,1,3,7").split(",").map((x) => +String(x).trim()).filter((x) => Number.isFinite(x));
  const porRodada = Math.max(5, Math.min(200, Number(process.env.ROTINA_MAX) || 40));
  const promessas = {};
  try {
    (await db.collection("crmPromessas").where("status", "==", "PENDENTE").get()).docs.forEach((d) => {
      const p = d.data();
      if (p.vendaId && p.data) promessas[p.vendaId] = p.data;
    });
  } catch (e) {
  }
  let enviados = 0, restantes = 0;
  const agora = Date.now();
  for (const v of vendas) {
    if (v.pixAutomatico?.status === "ATIVO" || promessas[v.id] && promessas[v.id] >= hoje()) continue;
    const abertas = (v.parcelas || []).filter((p2) => !p2.pago).sort((a, b) => a.venc.localeCompare(b.venc));
    if (!abertas.length) continue;
    const p = abertas.find((x) => x.venc < hoje()) || abertas[0], d = dias4(p.venc, hoje());
    if (!diasW.includes(d)) continue;
    const chave = `${p.n}:W${d}`;
    if (v.avisosBrevo?.[chave]) continue;
    const dd = dadosAviso(v, cfg, d > 0 ? "atraso" : "lembrete"), tel = String(dd.tel || "").replace(/\D/g, "");
    if (tel.length < 10) continue;
    if (enviados >= porRodada) {
      restantes++;
      continue;
    }
    const n552 = tel.startsWith("55") ? tel : "55" + tel, P = dd.params, loja = cfg.empresa || "NexumCell";
    const texto = d > 0 ? `*${loja}*: Ol\xE1, ${P.NOME}! Sua parcela est\xE1 em atraso h\xE1 ${d} dia(s). Valor hoje: *${P.VALOR}*.

Responda *1* para receber o link do PIX, *4* para renegociar ou *5* se o celular travou.` : `*${loja}*: Ol\xE1, ${P.NOME}! Sua parcela de *${P.VALOR}* vence ${d === 0 ? "*hoje*" : `em ${-d} dia(s) (${P.VENCIMENTO})`}.${d < 0 ? " Pagando antes voc\xEA ganha desconto." : ""}

Responda *1* para receber o link do PIX, *3* para ver como pagar ou *0* para o menu.`;
    const cref = db.collection("waConversas").doc(n552), c = (await cref.get()).data() || {};
    await db.collection("waSaida").add({ numero: n552, texto, status: "PENDENTE", em: agora + enviados, naoAntes: agora + enviados * 2e4, por: "Cobran\xE7a autom\xE1tica", campanha: "cobranca" });
    const emAtend = c.fila && !c.fim;
    await cref.set({
      numero: n552,
      nome: c.nome || v.clienteNome || "",
      cpf: c.cpf || v.clienteCpf || "",
      cliente: true,
      ultimaMsg: texto.slice(0, 200),
      ultimaDe: "equipe",
      atualizadoEm: agora,
      ...emAtend ? {} : { aguardandoMenu: true, fila: null, fim: false, naoLido: false },
      ...c.criadoEm ? {} : { criadoEm: agora }
    }, { merge: true });
    await cref.collection("msgs").add({ de: "robo", t: texto, em: agora, por: "Cobran\xE7a autom\xE1tica" });
    await db.collection("vendas").doc(v.id).set({ avisosBrevo: { ...v.avisosBrevo || {}, [chave]: { em: agora, whatsapp: "ok" } } }, { merge: true });
    enviados++;
  }
  return { cobrancaWa: enviados, ficaramParaDepois: restantes };
}
async function roboVoz(cfg, vendas) {
  if (cfg.roboVoz !== "sim" || !await asaasLigadoSrv()) return { roboVoz: "desligado" };
  const limite2 = Number(cfg.roboVozDias) || 15, max = Math.max(1, Math.round((Number(process.env.ROTINA_MAX) || 1e3) / 4));
  let ligados = 0, desligados = 0, erros = 0;
  for (const v of vendas) {
    if (ligados + desligados + erros >= max) break;
    const cust = v.asaas?.customer;
    if (!cust) continue;
    const atraso = Math.max(0, ...(v.parcelas || []).filter((p) => !p.pago).map((p) => dias4(p.venc, hoje())));
    const querLigado = atraso >= limite2;
    if (querLigado === !!v.roboVoz?.ligado) continue;
    try {
      const nots = (await asaas(`/customers/${cust}/notifications`)).data || [];
      for (const n of nots.filter((x) => x.event === "PAYMENT_OVERDUE"))
        await asaas("/notifications/" + n.id, { method: "PUT", body: JSON.stringify({ enabled: true, phoneCallEnabledForCustomer: querLigado }) });
      await db.collection("vendas").doc(v.id).set({ roboVoz: { ligado: querLigado, em: Date.now(), atraso } }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: querLigado ? "Rob\xF4 de voz ligado (Asaas)" : "Rob\xF4 de voz desligado (regularizou)", alvo: v.id, det: `${atraso} dia(s) de atraso`, por: "Rotina autom\xE1tica" });
      querLigado ? ligados++ : desligados++;
    } catch (e) {
      erros++;
      console.error("robo", v.id, e.message);
    }
  }
  return { roboVozLigados: ligados, roboVozDesligados: desligados, erros };
}
async function resumoDoDia(cfg) {
  const h = hoje(), todas = (await db.collection("vendas").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const ini = (/* @__PURE__ */ new Date(h + "T00:00:00-03:00")).getTime();
  const novas = todas.filter((v) => (v.criadoEm || 0) >= ini && !["REPROVADA", "CANCELADA", "RASCUNHO"].includes(v.status));
  const ativadas = novas.filter((v) => ["ATIVA", "QUITADA"].includes(v.status));
  let recebido = 0, nParc = 0, atrasoValor = 0;
  const atrasados = /* @__PURE__ */ new Set();
  todas.forEach((v) => (v.parcelas || []).forEach((p) => {
    if (p.pago && p.pagoEm === h) {
      recebido += +(p.valorPago ?? p.valor);
      nParc++;
    }
    if (!p.pago && v.status === "ATIVA" && p.venc < h) {
      atrasoValor += p.valor;
      atrasados.add(v.id);
    }
  }));
  const entradas = ativadas.reduce((s, v) => s + (+v.entradaPaga?.valor || 0), 0);
  const analise = todas.filter((v) => v.status === "ANALISE").length;
  const amanha = todas.filter((v) => v.status === "ATIVA" && (v.parcelas || []).some((p) => !p.pago && p.venc === new Date(Date.now() + 21 * 36e5).toISOString().slice(0, 10)));
  const semSinalDias = Math.max(1, Number(cfg.alertaSemSinalDias) || 5);
  let semSinal = [];
  try {
    const apsDocs = (await db.collection("aparelhos").where("status", "==", "ATIVO").get()).docs;
    const aps = apsDocs.map((d) => d.data());
    semSinal = aps.filter((a) => !a.quitado && a.checkin?.em && Date.now() - a.checkin.em > semSinalDias * 864e5);
    for (const d of apsDocs) {
      const a = d.data(), ck = a.checkin || {};
      if (a.quitado || !ck.desligadoEm || (a.alertaReset || 0) > ck.desligadoEm || ck.desligadoEm < (ck.em || 0) - 6e4 || Date.now() - ck.desligadoEm < 864e5) continue;
      await db.collection("chamados").add({
        criadoEm: Date.now(),
        status: "ABERTO",
        setor: "SUPORTE",
        lojaId: a.lojaId || "",
        cliente: a.clienteNome || "",
        imei: a.imei || "",
        assunto: `Poss\xEDvel formata\xE7\xE3o (hard reset) \u2014 n\xBA ${a.vendaNumero || ""}`,
        descricao: `O aparelho de ${a.clienteNome || "cliente"} foi desligado em ${new Date(ck.desligadoEm - 3 * 36e5).toISOString().slice(0, 16).replace("T", " ")} e n\xE3o voltou a dar sinal. Pode ter sido formatado pelos bot\xF5es. Ligue para o cliente; se o FRP estiver configurado, o aparelho fica preso pedindo a conta Google da loja.`,
        abertoPor: "sistema",
        abertoPorNome: "Sistema (autom\xE1tico)",
        respostas: []
      }).catch(() => {
      });
      await d.ref.set({ alertaReset: Date.now() }, { merge: true }).catch(() => {
      });
    }
  } catch (e) {
    console.warn("semSinal", e.message);
  }
  const porLoja = {};
  ativadas.forEach((v) => {
    porLoja[v.lojaNome || "Loja"] = (porLoja[v.lojaNome || "Loja"] || 0) + 1;
  });
  const linhas = [
    `Vendas hoje: ${ativadas.length} ativada(s)${novas.length > ativadas.length ? ` + ${novas.length - ativadas.length} em andamento` : ""}${Object.keys(porLoja).length ? " (" + Object.entries(porLoja).map(([l, n]) => `${l}: ${n}`).join(", ") + ")" : ""}`,
    `Entradas recebidas: ${brl7(entradas)}`,
    `Parcelas recebidas: ${nParc} \xB7 ${brl7(recebido)}`,
    `Em atraso: ${atrasados.size} contrato(s) \xB7 ${brl7(atrasoValor)}`,
    `Vencem amanh\xE3: ${amanha.length} contrato(s)`,
    analise ? `Propostas esperando an\xE1lise: ${analise}` : "",
    semSinal.length ? `Aparelhos sem sinal h\xE1 mais de ${semSinalDias} dias: ${semSinal.length} (${semSinal.slice(0, 5).map((a) => "n\xBA " + a.vendaNumero).join(", ")}${semSinal.length > 5 ? "\u2026" : ""})` : ""
  ].filter(Boolean);
  const texto = linhas.join("\n"), titulo = `Resumo de ${dataBR2(h)} \u2014 ${cfg.empresa || "NexumCell"}`;
  const r = { texto, enviado: {} };
  await db.collection("notificacoes").doc("resumo-" + h).set({
    tipo: "RESUMO",
    para: "DONO",
    titulo,
    texto,
    em: Date.now(),
    dia: h,
    lida: false,
    numeros: { vendas: ativadas.length, entradas: r2(entradas), recebido: r2(recebido), parcelas: nParc, atrasados: atrasados.size, atrasoValor: r2(atrasoValor), analise, semSinal: semSinal.length }
  });
  if (brevoLigado() && cfg.resumoEmail !== "nao") {
    const para = [process.env.DONO_EMAIL, ...String(cfg.resumoEmailsExtras || "").split(/[,;\s]+/)].filter((x) => /@/.test(x || ""));
    try {
      await enviarEmail({ para, assunto: titulo, html: moldura(titulo, texto + "\n\nAbra o Painel do Dono para ver os detalhes."), texto });
      r.enviado.email = "ok";
    } catch (e) {
      r.enviado.email = e.message;
    }
  }
  if (brevoLigado() && cfg.donoTelefone && ["whatsapp", "sms"].includes(cfg.resumoCanal)) {
    try {
      if (cfg.resumoCanal === "whatsapp" && MODELOS.resumo()) await enviarWhatsapp(cfg.donoTelefone, { templateId: MODELOS.resumo(), params: { TEXTO: linhas.slice(0, 4).join(" | ") } });
      else await enviarSms(cfg.donoTelefone, (titulo + ": " + linhas.slice(0, 4).join("; ")).normalize("NFD").replace(/[̀-ͯ]/g, ""));
      r.enviado.celular = "ok";
    } catch (e) {
      r.enviado.celular = e.message;
    }
  }
  return r;
}
async function limitesDinamicos() {
  const h = hoje();
  const lojas = (await db.collection("lojas").get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => l.limiteAuto);
  if (!lojas.length) return 0;
  let n = 0;
  for (const l of lojas) {
    const vs = (await db.collection("vendas").where("lojaId", "==", l.id).get()).docs.map((d) => d.data());
    let aberto = 0, venc = 0, vencAb = 0;
    vs.filter((v) => ["ATIVA", "INSTALANDO"].includes(v.status)).forEach((v) => (v.parcelas || []).forEach((p) => {
      const val = Number(p.valor) || 0;
      if (!p.pago) aberto += val;
      if (p.venc < h) {
        venc += val;
        if (!p.pago) vencAb += val;
      }
    }));
    const inad = venc ? vencAb / venc * 100 : 0;
    const fator = inad < 5 ? 1.5 : inad < 8 ? 1.25 : inad < 12 ? 1 : inad < 20 ? 0.8 : 0.6;
    const carteira = Math.max(1e3, Math.round(aberto * fator / 500) * 500);
    const tetoInad = inad < 10 ? 12 : 10;
    if (Number(l.limiteCarteira) === carteira && Number(l.limiteInad) === tetoInad) continue;
    await db.collection("lojas").doc(l.id).set({ limiteCarteira: carteira, limiteInad: tetoInad, limiteAutoEm: Date.now() }, { merge: true });
    await db.collection("logs").add({ em: Date.now(), acao: "Limite din\xE2mico da loja", alvo: l.id, det: `${l.nome || l.id}: carteira R$ ${carteira} \xB7 inad ${tetoInad}% (atual ${inad.toFixed(1)}%)`, por: "Sistema" });
    n++;
  }
  return n;
}
async function statsIndicacao(cfg) {
  const bonus = Number(cfg.bonusIndicacao) || 0;
  if (!bonus) return 0;
  const vs = (await db.collection("vendas").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const num = (c) => Number(String(c || "").replace(/\D/g, ""));
  const porInd = {};
  vs.forEach((v) => {
    const cod = v.cliente && v.cliente.indicacao;
    if (!cod) return;
    const ni = num(cod);
    if (!ni) return;
    const r = porInd[ni] || (porInd[ni] = { conv: 0, pend: 0 });
    if (["ATIVA", "QUITADA", "RETOMADA"].includes(v.status)) r.conv++;
    else if (!["REPROVADA", "CANCELADA", "RASCUNHO"].includes(v.status)) r.pend++;
  });
  let n = 0;
  for (const ni of Object.keys(porInd)) {
    const r = porInd[ni];
    const ind = vs.find((v) => Number(v.numero) === Number(ni) && v.aparelhoToken && ["ATIVA", "QUITADA"].includes(v.status));
    if (!ind) continue;
    await db.collection("aparelhos").doc(ind.aparelhoToken).set({ indicacaoInfo: { indicados: r.conv, pendentes: r.pend, ganho: r.conv * bonus, em: Date.now() } }, { merge: true });
    n++;
  }
  return n;
}
async function recusadasRotina(dias6 = 30) {
  const limite2 = Date.now() - dias6 * 864e5;
  let vendas = 0, pre = 0;
  for (const d of (await db.collection("vendas").where("status", "==", "REPROVADA").get()).docs) {
    const v = d.data(), quando = Number(v.reprovadoEm || v.atualizadoEm || v.criadoEm) || 0;
    if (quando && quando < limite2) {
      await d.ref.delete();
      vendas++;
    }
  }
  for (const d of (await db.collection("preanalises").where("status", "==", "RECUSADA").get()).docs) {
    if ((Number(d.data().criadoEm) || 0) < limite2) {
      await d.ref.delete();
      pre++;
    }
  }
  if (vendas || pre) await db.collection("logs").add({ em: Date.now(), por: "Sistema", acao: "Limpeza autom\xE1tica de recusadas", alvo: "vendas", det: `${vendas} venda(s) recusada(s) e ${pre} pr\xE9-an\xE1lise(s) recusada(s) com mais de ${dias6} dias foram apagadas` }).catch(() => {
  });
  return { vendas, pre };
}
async function rotinas(qual) {
  const cfg = await config();
  if (qual === "hora") {
    const r = {};
    try {
      r.envio = await envioRotina();
    } catch (e) {
      console.error("melhorenvio", e.message);
    }
    try {
      r.saude = await saudeRotina("hora");
    } catch (e) {
      console.error("saude", e.message);
    }
    try {
      Object.assign(r, await lembretePesquisa(), await avisoPrioridade(), await autoEncerrar(), await incidentesRotina());
    } catch (e) {
      console.error("crm-rotinas", e.message);
    }
    try {
      r.equipe = await autoAprovarEquipe();
    } catch (e) {
      console.error("equipe", e.message);
    }
    try {
      r.fila = await filaRotina();
    } catch (e) {
      console.error("fila", e.message);
    }
    try {
      r.ia = await iaAutonomaRotina();
    } catch (e) {
      console.error("ia", e.message);
    }
    try {
      r.emp = await emprestimoRotina();
    } catch (e) {
      console.error("emprestimo", e.message);
    }
    try {
      r.crmIa = await crmIaAutomatica();
    } catch (e) {
      console.error("crmIa", e.message);
    }
    try {
      r.agendadas = await agendadasRotina();
    } catch (e) {
      console.error("agendadas", e.message);
    }
    if ((/* @__PURE__ */ new Date()).getUTCMinutes() < 15) {
      try {
        Object.assign(r, await metasRotina());
      } catch (e) {
        console.error("metas", e.message);
      }
    }
    try {
      const c = await copiaContinuar(cfg);
      if (c.copia) r.copia = c.copia;
    } catch (e) {
      console.error("copia", e.message);
    }
    return r;
  }
  let ios = {};
  try {
    ios = await iosRotina(db);
  } catch (e) {
    console.error("ios", e.message);
  }
  if (qual === "noite") {
    const r = await resumoDoDia(cfg);
    try {
      Object.assign(r, await relatorioDiarioCrm(cfg));
    } catch (e) {
      console.error("reldiario", e.message);
    }
    try {
      Object.assign(r, await alertasComportamento(cfg));
    } catch (e) {
      console.error("comportamento", e.message);
    }
    try {
      r.saas = await saasRotina();
    } catch (e) {
      console.error("saas", e.message);
    }
    try {
      r.preAprovados = await preAprovados(cfg);
    } catch (e) {
      console.error("pre", e.message);
    }
    try {
      r.scores = await scoreRotina();
    } catch (e) {
      console.error("score", e.message);
    }
    try {
      r.saudeLojas = await saudeLojasRotina(cfg);
    } catch (e) {
      console.error("saude-lojas", e.message);
    }
    try {
      r.indicadoresClientes = await indicadoresClientesRotina();
    } catch (e) {
      console.error("indicadores-clientes", e.message);
    }
    try {
      r.reclamacoesPrazo = await rfPrazoRotina();
    } catch (e) {
      console.error("reclamacoes-prazo", e.message);
    }
    try {
      r.repasses = await repasseRotina(cfg);
    } catch (e) {
      console.error("repasse", e.message);
    }
    try {
      r.backup = await backupRotina(cfg);
    } catch (e) {
      console.error("backup", e.message);
    }
    try {
      r.lgpd = await lgpdRotina(cfg);
    } catch (e) {
      console.error("lgpd", e.message);
    }
    try {
      r.instalacoes = await instalacoesRotina();
    } catch (e) {
      console.error("instalacoes", e.message);
    }
    try {
      r.negativacao = await negativacaoRotina(cfg);
    } catch (e) {
      console.error("negativacao", e.message);
    }
    try {
      r.cashback = await cashbackRotina(cfg);
    } catch (e) {
      console.error("cashback", e.message);
    }
    try {
      r.limites = await limitesDinamicos();
    } catch (e) {
      console.error("limites", e.message);
    }
    try {
      r.indicacoes = await statsIndicacao(cfg);
    } catch (e) {
      console.error("indicacoes", e.message);
    }
    try {
      r.recusadas = await recusadasRotina();
    } catch (e) {
      console.error("recusadas", e.message);
    }
    return { ...r, ...ios };
  }
  const vendas = await vendasAtivas();
  try {
    await autoAprovarEquipe();
  } catch (e) {
    console.error("equipe", e.message);
  }
  try {
    await filaRotina(vendas);
  } catch (e) {
    console.error("fila", e.message);
  }
  try {
    await saudeRotina("manha");
  } catch (e) {
    console.error("saude", e.message);
  }
  try {
    const pr = await propostasRotina();
    if (pr.lembretes || pr.canceladas || pr.entradas) console.log("propostas", JSON.stringify(pr));
  } catch (e) {
    console.error("propostas", e.message);
  }
  let aniv = {};
  try {
    aniv = await aniversarioRotina(cfg);
  } catch (e) {
    console.error("aniversario", e.message);
  }
  try {
    Object.assign(aniv, await relatorioSemanal(cfg));
  } catch (e) {
    console.error("relsemanal", e.message);
  }
  try {
    Object.assign(aniv, await relatorioTrava(cfg));
  } catch (e) {
    console.error("reltrava", e.message);
  }
  try {
    Object.assign(aniv, await relatorioCrm(cfg));
  } catch (e) {
    console.error("relcrm", e.message);
  }
  try {
    Object.assign(aniv, await relatorioMensal(cfg));
  } catch (e) {
    console.error("relmes", e.message);
  }
  try {
    Object.assign(aniv, await posVendaRotina(cfg));
  } catch (e) {
    console.error("posvenda", e.message);
  }
  let cw = {};
  try {
    cw = await cobrancaWa(cfg, vendas);
  } catch (e) {
    console.error("cobrancaWa", e.message);
  }
  return { ...await lembretes(cfg, vendas), ...await roboVoz(cfg, vendas), ...aniv, ...ios, ...cw };
}

// api/avisos.js
async function handler20(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {}, E = process.env;
    if (b.acao === "relSemanal") {
      await exigirEquipe(req, ["DONO"]);
      return res.status(200).json(await relatorioSemanal(await config(), true));
    }
    if (b.acao === "status") {
      await exigirEquipe(req);
      const ac = await asaasConf();
      return res.status(200).json({
        brevo: brevoLigado(),
        email: !!(E.BREVO_API_KEY && E.BREVO_REMETENTE),
        sms: !!E.BREVO_API_KEY,
        whatsapp: !!(E.BREVO_API_KEY && E.BREVO_WHATSAPP_NUMERO),
        modelos: Object.fromEntries(Object.keys(MODELOS).map((k) => [k, !!MODELOS[k]()])),
        asaas: !!ac.chave,
        asaasSandbox: ac.ambiente === "sandbox",
        asaasOrigem: ac.origem,
        asaasWebhook: !!ac.webhookToken,
        notaFiscal: !!E.FOCUS_NFE_TOKEN,
        zapsign: !!E.ZAPSIGN_TOKEN,
        ia: !!E.GROQ_API_KEY,
        plataforma: globalThis.navigator?.userAgent === "Cloudflare-Workers" ? "Cloudflare" : "Vercel"
      });
    }
    if (b.acao === "testarAsaas") {
      await exigirEquipe(req, ["DONO"]);
      const ac = await asaasConf();
      if (!ac.chave) return res.status(200).json({ ok: false, erro: "nenhuma chave do Asaas configurada" });
      try {
        const c = await asaas("/myAccount/commercialInfo");
        return res.status(200).json({ ok: true, ambiente: ac.ambiente, conta: c.name || c.companyName || c.email || "" });
      } catch (e) {
        return res.status(200).json({ ok: false, ambiente: ac.ambiente, erro: e.message });
      }
    }
    if (b.acao === "email") {
      const quem = await exigirEquipe(req, ["DONO", "FINANCEIRO", "GERENTE", "SUPORTE"]);
      const para = String(b.para || "").trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(para)) throw Object.assign(new Error("e-mail inv\xE1lido"), { status: 400 });
      const anexos = b.anexo?.base64 ? [{ name: String(b.anexo.nome || "arquivo.csv").slice(0, 80), content: String(b.anexo.base64) }] : void 0;
      await enviarEmail({ para, assunto: b.assunto || "NexumCell", titulo: b.titulo || b.assunto, texto: String(b.texto || "").slice(0, 2e4), anexos });
      await db.collection("logs").add({ em: Date.now(), acao: "E-mail enviado (Brevo)", alvo: para, det: String(b.assunto || "").slice(0, 120), por: quem.nome });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "cliente") {
      const quem = await exigirEquipe(req);
      const s = await db.collection("vendas").doc(String(b.vendaId)).get();
      if (!s.exists) throw Object.assign(new Error("venda n\xE3o encontrada"), { status: 404 });
      const v = s.data(), cfg = await config();
      if (quem.role === "VENDEDOR" && v.vendedorUid !== quem.uid) throw Object.assign(new Error("sem permiss\xE3o"), { status: 403 });
      const d = dadosAviso(v, cfg, b.tipo === "atraso" ? "atraso" : "lembrete");
      if (b.tipo === "livre") d.texto = String(b.texto || "").slice(0, 600);
      if (!d.tel) throw new Error("cliente sem telefone");
      const canal = b.canal || cfg.brevoCanal || "whatsapp_ou_sms";
      const r = b.tipo === "livre" ? { sms: await enviarSms(d.tel, d.texto).then(() => "ok", (e) => e.message) } : await avisarCliente(d.tel, canal, d);
      await db.collection("logs").add({ em: Date.now(), acao: "Mensagem ao cliente (Brevo)", alvo: b.vendaId, det: JSON.stringify(r).slice(0, 200), por: quem.nome });
      return res.status(200).json(r);
    }
    if (b.acao === "teste") {
      await exigirEquipe(req, ["DONO"]);
      const r = {};
      try {
        await enviarEmail({ para: E.DONO_EMAIL, assunto: "Teste do Brevo \u2014 NexumCell", texto: "Se voc\xEA recebeu este e-mail, o Brevo est\xE1 ligado no servidor da NexumCell.\n\nData: " + hoje() });
        r.email = "ok";
      } catch (e) {
        r.email = e.message;
      }
      if (b.telefone) {
        try {
          await enviarSms(b.telefone, "NexumCell: teste de SMS pelo Brevo. Tudo certo!");
          r.sms = "ok";
        } catch (e) {
          r.sms = e.message;
        }
        if (MODELOS.lembrete()) {
          try {
            await enviarWhatsapp(b.telefone, { templateId: MODELOS.lembrete(), params: { NOME: "Teste", VALOR: "R$ 1,00", VENCIMENTO: hoje().split("-").reverse().join("/"), LINK: "nexumcell" } });
            r.whatsapp = "ok";
          } catch (e) {
            r.whatsapp = e.message;
          }
        } else r.whatsapp = "modelo de lembrete n\xE3o configurado";
      }
      return res.status(200).json(r);
    }
    if (b.acao === "rotina") {
      await exigirEquipe(req, ["DONO"]);
      return res.status(200).json(await rotinas(b.qual === "noite" ? "noite" : "manha"));
    }
    return res.status(400).json({ erro: "a\xE7\xE3o desconhecida" });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/nf.js
init_base();
var URL_ = () => (process.env.FOCUS_NFE_URL || "https://homologacao.focusnfe.com.br").replace(/\/$/, "");
async function focus(caminho, opts = {}) {
  if (!process.env.FOCUS_NFE_TOKEN) throw new Error("Nota fiscal n\xE3o configurada (falta FOCUS_NFE_TOKEN no servidor)");
  const r = await fetch(URL_() + caminho, { ...opts, headers: { Authorization: "Basic " + btoa(process.env.FOCUS_NFE_TOKEN + ":"), "Content-Type": "application/json" } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 422) throw new Error("Focus NFe " + r.status + ": " + (j.mensagem || JSON.stringify(j.erros || j)));
  return { status: r.status, ...j };
}
var FORMA = { PIX: "17", Dinheiro: "01", "Cart\xE3o de d\xE9bito": "04", "Cart\xE3o de cr\xE9dito": "03" };
function montarNfce(v, cfg) {
  const dig5 = (x) => String(x || "").replace(/\D/g, ""), ap = v.aparelho || {};
  const itens = [{ desc: `CELULAR ${ap.marca || ""} ${ap.modelo || ""} ${ap.capacidade || ""}`.replace(/\s+/g, " ").trim().toUpperCase(), valor: r2(v.valor - (v.acessoriosValor || 0)), cod: ap.catalogoId || "CEL", ncm: cfg.nfNcm || "85171300", extra: `IMEI ${ap.imei || ""}${ap.imei2 ? " / " + ap.imei2 : ""}` }];
  const acsNf = v.acessorios && v.acessorios.length ? v.acessorios : (v.comercial?.proposta?.acessorios || []).map((a) => ({ nome: a.nome, preco: a.preco, id: "ACS" }));
  acsNf.forEach((a) => itens.push({ desc: String(a.nome || "ACESSORIO").toUpperCase(), valor: r2(a.preco), cod: a.id || "ACS", ncm: cfg.nfNcmAcessorio || "85177900", extra: "" }));
  const total = r2(itens.reduce((s, i) => s + i.valor, 0)), freteNf = r2(v.comercial?.proposta?.frete?.valor || 0);
  const entradaDin = r2(Math.min(total, v.entradaPaga?.valor || v.entrada || 0));
  const usado = r2(v.usado?.valor || 0), aPrazo = r2(Math.max(0, total + freteNf - entradaDin - usado));
  const formas = [];
  if (entradaDin > 0) formas.push({ forma_pagamento: FORMA[v.entradaPaga?.forma] || "99", valor_pagamento: entradaDin.toFixed(2), ...["03", "04"].includes(FORMA[v.entradaPaga?.forma]) ? { tipo_integracao: "2" } : {} });
  if (usado > 0) formas.push({ forma_pagamento: "99", descricao_pagamento: "Aparelho usado na troca", valor_pagamento: usado.toFixed(2) });
  if (aPrazo > 0) formas.push({ forma_pagamento: "05", valor_pagamento: aPrazo.toFixed(2) });
  return {
    cnpj_emitente: dig5(cfg.cnpj),
    data_emissao: (/* @__PURE__ */ new Date()).toISOString(),
    natureza_operacao: "VENDA AO CONSUMIDOR",
    tipo_documento: "1",
    presenca_comprador: "1",
    finalidade_emissao: "1",
    consumidor_final: "1",
    modalidade_frete: "9",
    local_destino: "1",
    nome_destinatario: String(v.clienteNome || "").slice(0, 60),
    cpf_destinatario: dig5(v.clienteCpf),
    valor_produtos: total.toFixed(2),
    valor_desconto: "0.00",
    valor_total: (total + freteNf).toFixed(2),
    ...v.comercial?.proposta?.frete?.valor > 0 ? { valor_frete: Number(v.comercial.proposta.frete.valor).toFixed(2), modalidade_frete: "0" } : {},
    informacoes_adicionais_contribuinte: (`Contrato ${v.numero} \xB7 venda a prazo: entrada + ${v.nParcelas}x de R$ ${Number(v.valorParcela || 0).toFixed(2)}` + (v.comercial?.proposta?.seguro ? ` \xB7 ${v.comercial.proposta.seguro.nome}: R$ ${Number(v.comercial.proposta.seguro.preco).toFixed(2)} (contratado \xE0 parte, bilhete da seguradora)` : "")).slice(0, 500),
    items: itens.map((i, k) => ({
      numero_item: String(k + 1),
      codigo_produto: String(i.cod).slice(0, 60),
      descricao: i.desc.slice(0, 120),
      codigo_ncm: i.ncm,
      cfop: cfg.nfCfop || "5102",
      unidade_comercial: "UN",
      quantidade_comercial: "1.00",
      valor_unitario_comercial: i.valor.toFixed(2),
      valor_bruto: i.valor.toFixed(2),
      unidade_tributavel: "UN",
      quantidade_tributavel: "1.00",
      valor_unitario_tributavel: i.valor.toFixed(2),
      inclui_no_total: "1",
      icms_origem: cfg.nfOrigem || "0",
      icms_situacao_tributaria: cfg.nfCsosn || "102",
      pis_situacao_tributaria: cfg.nfPisCst || "07",
      cofins_situacao_tributaria: cfg.nfPisCst || "07",
      ...i.extra ? { informacoes_adicionais_item: i.extra } : {}
    })),
    formas_pagamento: formas
  };
}
var resumo2 = (j) => ({
  status: j.status,
  ref: j.ref,
  numero: j.numero || "",
  serie: j.serie || "",
  chave: j.chave_nfe || "",
  mensagem: j.mensagem_sefaz || j.mensagem || "",
  danfe: j.caminho_danfe ? j.caminho_danfe.startsWith("http") ? j.caminho_danfe : URL_() + j.caminho_danfe : "",
  xml: j.caminho_xml_nota_fiscal ? URL_() + j.caminho_xml_nota_fiscal : "",
  qrcode: j.qrcode_url || "",
  em: Date.now()
});
async function handler21(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {}, quem = await exigirEquipe(req, ["DONO", "FINANCEIRO", "GERENTE", "COMERCIAL"]);
    const ref = db.collection("vendas").doc(String(b.vendaId)), v = (await ref.get()).data();
    if (!v) throw Object.assign(new Error("venda n\xE3o encontrada"), { status: 404 });
    if (quem.role === "GERENTE") {
      const u = (await db.collection("users").doc(quem.uid).get()).data() || {};
      if (u.lojaId !== v.lojaId) throw Object.assign(new Error("sem permiss\xE3o"), { status: 403 });
    }
    const nref = "nxc-" + String(b.vendaId).replace(/[^A-Za-z0-9-]/g, "");
    if (b.acao === "emitir") {
      if (v.notaFiscal?.status === "autorizado") return res.status(200).json(v.notaFiscal);
      const cfg = await config();
      if (!String(cfg.cnpj || "").replace(/\D/g, "")) throw new Error("Preencha o CNPJ da empresa em Configura\xE7\xF5es");
      const j = await focus("/v2/nfce?ref=" + nref, { method: "POST", body: JSON.stringify(montarNfce(v, cfg)) });
      const nf = { ...resumo2(j), ref: nref, por: quem.nome };
      await ref.set({ notaFiscal: nf }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: "Nota fiscal (NFC-e)", alvo: b.vendaId, det: `${nf.status} ${nf.numero || ""} ${nf.mensagem || ""}`.slice(0, 200), por: quem.nome });
      return res.status(200).json(nf);
    }
    if (b.acao === "consultar") {
      const j = await focus("/v2/nfce/" + nref + "?completa=0");
      const nf = { ...v.notaFiscal || {}, ...resumo2(j), ref: nref };
      await ref.set({ notaFiscal: nf }, { merge: true });
      return res.status(200).json(nf);
    }
    if (b.acao === "cancelar") {
      if (quem.role === "GERENTE") throw Object.assign(new Error("s\xF3 o Dono ou o Financeiro cancelam nota"), { status: 403 });
      const just = String(b.motivo || "").trim();
      if (just.length < 15) throw new Error("Escreva o motivo do cancelamento (m\xEDnimo 15 letras)");
      const j = await focus("/v2/nfce/" + nref, { method: "DELETE", body: JSON.stringify({ justificativa: just.slice(0, 255) }) });
      const nf = { ...v.notaFiscal || {}, status: j.status || "cancelado", mensagem: j.mensagem_sefaz || "", canceladaEm: Date.now(), motivoCancelamento: just };
      await ref.set({ notaFiscal: nf }, { merge: true });
      return res.status(200).json(nf);
    }
    return res.status(400).json({ erro: "a\xE7\xE3o desconhecida" });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/assinatura.js
init_base();
init_brevo();
var ZURL = () => (process.env.ZAPSIGN_URL || "https://sandbox.api.zapsign.com.br/api/v1").replace(/\/$/, "");
async function zapsign(caminho, opts = {}) {
  if (!process.env.ZAPSIGN_TOKEN) throw new Error("ZapSign n\xE3o configurada (falta ZAPSIGN_TOKEN no servidor)");
  const r = await fetch(ZURL() + caminho, { ...opts, headers: { Authorization: "Bearer " + process.env.ZAPSIGN_TOKEN, "Content-Type": "application/json" } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("ZapSign " + r.status + ": " + (j.detail || j.message || JSON.stringify(j)));
  return j;
}
async function sha2562(txt8) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt8));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function htmlParaMarkdown(html) {
  return String(html || "").replace(/<h[1-3][^>]*>(.*?)<\/h[1-3]>/gis, "\n## $1\n").replace(/<h4[^>]*>(.*?)<\/h4>/gis, "\n### $1\n").replace(/<(b|strong)>(.*?)<\/\1>/gis, "**$2**").replace(/<li[^>]*>/gi, "\n- ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}
var ipDo = (req) => String(req.headers["cf-connecting-ip"] || req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0] || "").trim();
var b64 = (txt8) => {
  const u = new TextEncoder().encode(String(txt8));
  let s = "";
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
  return btoa(s);
};
var escC = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
async function enviarContratoEmail(vendaId, { forcar = false, por = "Sistema" } = {}) {
  if (!brevoLigado()) return { enviado: false, motivo: "e-mail n\xE3o configurado no servidor" };
  const ref = db.collection("vendas").doc(String(vendaId || "")), v = (await ref.get()).data();
  if (!v) return { enviado: false, motivo: "venda n\xE3o encontrada" };
  const para = String(v.cliente?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) return { enviado: false, motivo: "cliente sem e-mail cadastrado" };
  if (v.contratoEnviado?.em && !forcar) return { enviado: true, ja: true, para: v.contratoEnviado.para };
  if (!v.contratoTexto || !v.assinadoEm) return { enviado: false, motivo: "contrato ainda n\xE3o assinado" };
  const nome = String(v.clienteNome || v.cliente?.nome || "").split(" ")[0] || "cliente";
  const dig5 = v.assinaturaDigital || {}, carimbo = v.carimboAssinatura || {};
  const corpo = /<[a-z][\s\S]*>/i.test(v.contratoTexto) ? v.contratoTexto : `<pre style="white-space:pre-wrap;font-family:Arial,sans-serif">${escC(v.contratoTexto)}</pre>`;
  const doc = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Contrato NexumCell n\xBA ${escC(v.numero)}</title></head><body style="font-family:Arial,Helvetica,sans-serif;color:#1B2540;max-width:820px;margin:24px auto;padding:0 16px">${corpo}
<hr><p style="font-size:12px;color:#555">Assinado eletronicamente em ${escC(new Date(v.assinadoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }))}${dig5.codigo ? " \xB7 c\xF3digo de verifica\xE7\xE3o " + escC(dig5.codigo) : ""}${dig5.hash ? " \xB7 hash " + escC(dig5.hash) : ""}${carimbo.servidorData ? " \xB7 carimbo do servidor " + escC(carimbo.servidorData) : ""}.</p>
${v.assinatura && /^data:image\//.test(v.assinatura) ? `<p><img src="${v.assinatura}" alt="Assinatura" style="max-width:320px"></p>` : ""}</body></html>`;
  const html = `<!doctype html><html><body style="margin:0;background:#F2F4F8;font-family:Arial,Helvetica,sans-serif;color:#1B2540"><div style="max-width:560px;margin:0 auto;padding:24px 14px">
<div style="background:#0E1A3A;color:#F3D98B;border-radius:14px 14px 0 0;padding:18px 22px;font-size:19px;font-weight:bold">Seu contrato NexumCell</div>
<div style="background:#fff;border-radius:0 0 14px 14px;padding:22px;font-size:15px;line-height:1.5"><p style="margin:0 0 14px">Ol\xE1, ${escC(nome)}.</p>
<p style="margin:0 0 14px">Segue em anexo a c\xF3pia do contrato n\xBA ${escC(v.numero)} que voc\xEA assinou${v.lojaNome ? " na " + escC(v.lojaNome) : ""}. Guarde este e-mail: ele \xE9 a sua via do contrato.</p>
${dig5.codigo ? `<p style="margin:0 0 14px">C\xF3digo de verifica\xE7\xE3o da assinatura: <b>${escC(dig5.codigo)}</b></p>` : ""}
<p style="margin:0">Qualquer d\xFAvida, fale com a central NexumCell pelo app ou pelo WhatsApp.</p></div>
<p style="font-size:12px;color:#7A86A3;text-align:center;margin-top:14px">Mensagem autom\xE1tica do sistema NexumCell.</p></div></body></html>`;
  await enviarEmail({ para, assunto: `Seu contrato NexumCell n\xBA ${v.numero}`, html, texto: `Ol\xE1, ${nome}. Segue em anexo a c\xF3pia do contrato n\xBA ${v.numero} que voc\xEA assinou.`, anexos: [{ name: `contrato-nexumcell-${v.numero}.html`, content: b64(doc) }] });
  const agora = Date.now();
  await ref.set({ contratoEnviado: { em: agora, para, por } }, { merge: true });
  await db.collection("logs").add({ em: agora, acao: "Contrato enviado por e-mail ao cliente", alvo: vendaId, det: para, por });
  return { enviado: true, para };
}
async function handler22(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {};
    if (b.acao === "carimbo") {
      const ref = db.collection("assinaturas").doc(String(b.tk || "")), s = await ref.get();
      if (!s.exists) return res.status(404).json({ erro: "link n\xE3o encontrado" });
      const a = s.data();
      if (a.status !== "ASSINADO") return res.status(400).json({ erro: "ainda n\xE3o assinado" });
      if (a.carimbo) return res.status(200).json(a.carimbo);
      if (Date.now() - (a.assinadoEm || 0) > 15 * 6e4) return res.status(400).json({ erro: "assinatura antiga: carimbo s\xF3 na hora da assinatura" });
      const hashConteudo = await sha2562([a.contrato, a.assinatura, a.assinadoEm, a.vendaId].join("|"));
      const carimbo = {
        servidorEm: Date.now(),
        servidorData: (/* @__PURE__ */ new Date()).toISOString(),
        ip: ipDo(req),
        pais: String(req.headers["cf-ipcountry"] || ""),
        navegador: String(req.headers["user-agent"] || "").slice(0, 250),
        hashConteudo,
        codigo: hashConteudo.slice(0, 10).toUpperCase()
      };
      await ref.set({ carimbo }, { merge: true });
      if (a.vendaId) await db.collection("vendas").doc(a.vendaId).set({ carimboAssinatura: carimbo }, { merge: true });
      if (a.vendaId) await enviarContratoEmail(a.vendaId).catch((e) => console.warn("contrato por e-mail", e.message));
      return res.status(200).json(carimbo);
    }
    if (b.acao === "enviarContrato") {
      const quem = await exigirEquipe(req, ["DONO", "GERENTE", "VENDEDOR", "FINANCEIRO", "SUPORTE", "COMERCIAL"]);
      return res.status(200).json(await enviarContratoEmail(b.vendaId, { forcar: !!b.reenviar && ["DONO", "FINANCEIRO", "SUPORTE"].includes(quem.role), por: quem.nome || quem.role }));
    }
    if (b.acao === "zapsign") {
      const quem = await exigirEquipe(req);
      const vref = db.collection("vendas").doc(String(b.vendaId)), v = (await vref.get()).data();
      if (!v) throw Object.assign(new Error("venda n\xE3o encontrada"), { status: 404 });
      if (v.zapsign?.status === "pendente" && v.zapsign.signUrl) return res.status(200).json(v.zapsign);
      const tel = String((v.cliente?.telefones || [])[0] || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
      const doc = await zapsign("/docs/", { method: "POST", body: JSON.stringify({
        name: `Contrato ${v.numero} \u2014 ${v.clienteNome}`.slice(0, 255),
        markdown_text: htmlParaMarkdown(b.contratoHtml || v.contratoTexto || ""),
        lang: "pt-br",
        external_id: String(b.vendaId),
        disable_signer_emails: true,
        brand_primary_color: "#0E1A3A",
        signers: [{
          name: v.clienteNome,
          email: v.cliente?.email || "",
          phone_country: "55",
          phone_number: tel,
          auth_mode: "assinaturaTela",
          require_selfie_photo: true,
          require_document_photo: true,
          lock_name: true,
          external_id: String(v.clienteCpf || ""),
          send_automatic_email: false,
          send_automatic_whatsapp: false
        }]
      }) });
      const sg = (doc.signers || [])[0] || {};
      const z = { docToken: doc.token, signerToken: sg.token || "", signUrl: sg.sign_url || "", status: "pendente", criadoEm: Date.now(), por: quem.nome };
      await vref.set({ zapsign: z, contratoTexto: b.contratoHtml || v.contratoTexto || "" }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: "Contrato enviado para assinatura ZapSign", alvo: b.vendaId, det: doc.token, por: quem.nome });
      return res.status(200).json(z);
    }
    if (b.acao === "zapsignArquivo") {
      await exigirEquipe(req);
      const v = (await db.collection("vendas").doc(String(b.vendaId)).get()).data();
      if (!v?.zapsign?.docToken) throw new Error("este contrato n\xE3o foi assinado pela ZapSign");
      const d = await zapsign("/docs/" + v.zapsign.docToken + "/");
      return res.status(200).json({ status: d.status, arquivo: d.signed_file || d.original_file || "" });
    }
    return res.status(400).json({ erro: "a\xE7\xE3o desconhecida" });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/zapsign-webhook.js
init_base();
async function handler23(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  if (process.env.ZAPSIGN_WEBHOOK_TOKEN && req.headers["x-nexum-token"] !== process.env.ZAPSIGN_WEBHOOK_TOKEN) return res.status(401).json({ erro: "token inv\xE1lido" });
  try {
    const b = req.body || {}, vendaId = String(b.external_id || "");
    if (!vendaId || !b.token) return res.status(200).json({ ok: true, ignorado: "sem refer\xEAncia" });
    const d = await zapsign("/docs/" + b.token + "/");
    if (String(d.external_id) !== vendaId) return res.status(200).json({ ok: true, ignorado: "documento n\xE3o confere" });
    const ref = db.collection("vendas").doc(vendaId), v = (await ref.get()).data();
    if (!v || v.zapsign?.docToken !== d.token) return res.status(200).json({ ok: true, ignorado: "venda n\xE3o confere" });
    const sg = (d.signers || [])[0] || {};
    if (d.status === "signed") {
      if (v.zapsign.status === "assinado") return res.status(200).json({ ok: true });
      const z = { ...v.zapsign, status: "assinado", assinadoEm: Date.parse(sg.signed_at || "") || Date.now(), ip: sg.ip || "", selfie: !!sg.selfie_photo_url, documento: !!sg.document_photo_url };
      const dados = { zapsign: z };
      if (v.status === "APROVADA")
        Object.assign(dados, {
          status: "AGUARDANDO_ENTRADA",
          assinadoEm: z.assinadoEm,
          aceiteBloqueio: true,
          aceiteLgpd: true,
          aceiteLocalizacao: true,
          assinaturaPendente: null,
          assinaturaDigital: { via: "ZAPSIGN", codigo: String(d.token).slice(0, 10).toUpperCase(), hash: d.token, por: "ZapSign", dispositivo: "ZapSign \xB7 selfie + documento" }
        });
      await ref.set(dados, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: "Contrato assinado (ZapSign)", alvo: vendaId, det: d.token, por: "ZapSign" });
    } else if (d.status === "refused" || sg.status === "refused" || d.status === "recusado") {
      await ref.set({ zapsign: { ...v.zapsign, status: "recusado", em: Date.now() } }, { merge: true });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ erro: e.message });
  }
}

// api/credenciamento.js
init_base();
init_brevo();
var dig2 = (s) => String(s || "").replace(/\D/g, "");
var txt2 = (s, n) => String(s ?? "").replace(/[<>]/g, "").trim().slice(0, n);
var erro12 = (msg, status = 400) => Object.assign(new Error(msg), { status });
var emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
function cnpjOk(c) {
  c = dig2(c);
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const calc = (n) => {
    const w = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((a, x, i) => a + x * +c[i], 0) % 11;
    return s < 2 ? 0 : 11 - s;
  };
  return calc(12) === +c[12] && calc(13) === +c[13];
}
function cpfOk3(c) {
  c = dig2(c);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i);
    if (s * 10 % 11 % 10 !== +c[t]) return false;
  }
  return true;
}
var MARCAS_LOJA = ["Samsung", "Motorola", "Xiaomi", "Redmi", "POCO", "Realme", "Tecno", "Honor", "Infinix", "Outras Android"];
var FOTOS_LOJA = ["fachada", "entrada", "interior", "atendimento", "mesas", "ambiente"];
var BANCO_TIPOS = ["CORRENTE", "PAGAMENTO", "POUPANCA"];
async function consultarCnpj(cnpj) {
  try {
    const r = await fetch("https://brasilapi.com.br/api/cnpj/v1/" + dig2(cnpj), { headers: { accept: "application/json" } });
    if (r.status === 404) return { encontrado: false };
    if (!r.ok) return null;
    const j = await r.json();
    return {
      encontrado: true,
      situacao: String(j.descricao_situacao_cadastral || "").toUpperCase(),
      razao: j.razao_social || "",
      fantasia: j.nome_fantasia || "",
      abertura: j.data_inicio_atividade || "",
      cep: dig2(j.cep),
      uf: j.uf || "",
      cidade: j.municipio || "",
      bairro: j.bairro || "",
      rua: [j.descricao_tipo_de_logradouro, j.logradouro].filter(Boolean).join(" "),
      numero: j.numero || "",
      complemento: j.complemento || "",
      atividade: j.cnae_fiscal_descricao || "",
      em: Date.now()
    };
  } catch (e) {
    return null;
  }
}
function enderecoLimpo(a, ond) {
  const e = { cep: dig2(a.cep).slice(0, 8), uf: txt2(a.uf, 2).toUpperCase(), cidade: txt2(a.cidade, 60), bairro: txt2(a.bairro, 80), rua: txt2(a.rua, 120), numero: txt2(a.numero, 12), complemento: txt2(a.complemento, 60) };
  if (e.cep.length !== 8) throw erro12(`${ond}: CEP com 8 n\xFAmeros.`);
  if (e.uf.length !== 2 || e.cidade.length < 2 || e.bairro.length < 2 || e.rua.length < 3 || !e.numero) throw erro12(`${ond}: preencha o endere\xE7o completo (rua, n\xFAmero, bairro, cidade e UF).`);
  return e;
}
var endTexto = (e) => [e.rua && `${e.rua}, ${e.numero}`, e.complemento, e.bairro].filter(Boolean).join(" \xB7 ");
function pessoaLimpa(g, ond, comCargo) {
  const o = { nome: txt2(g.nome, 120), cpf: dig2(g.cpf), email: txt2(g.email, 120).toLowerCase(), telefone: dig2(g.telefone), ...comCargo ? { cargo: txt2(g.cargo, 60) || "Gerente" } : {} };
  if (o.nome.split(" ").filter(Boolean).length < 2) throw erro12(`${ond}: nome completo.`);
  if (!cpfOk3(o.cpf)) throw erro12(`${ond}: CPF inv\xE1lido.`);
  if (!emailOk(o.email)) throw erro12(`${ond}: e-mail inv\xE1lido.`);
  if (o.telefone.length < 10 || o.telefone.length > 11) throw erro12(`${ond}: telefone com DDD.`);
  return o;
}
var PLANOS_PADRAO = [
  { id: "START", nome: "Start", porLoja: 199, destaque: false, itens: ["Credi\xE1rio com trava do aparelho", "An\xE1lise de cr\xE9dito pela NexumCell", "Cobran\xE7a autom\xE1tica por PIX", "At\xE9 3 vendedores por loja"] },
  { id: "PRO", nome: "Pro", porLoja: 349, destaque: true, itens: ["Tudo do Start", "Vendedores ilimitados", "Comiss\xF5es com comprovante", "Painel da TV e metas", "Suporte priorit\xE1rio no chat"] },
  { id: "REDE", nome: "Rede", porLoja: 299, minimoLojas: 3, destaque: false, itens: ["Tudo do Pro", "A partir de 3 lojas", "Relat\xF3rios da rede", "Gerente de conta"] }
];
async function planos() {
  const c = await config().catch(() => ({}));
  const l = Array.isArray(c.planosLojas) && c.planosLojas.length ? c.planosLojas : PLANOS_PADRAO;
  return { planos: l, adesao: Number(c.saasAdesao) || 0, diasTeste: Number(c.saasDiasTeste ?? 7) || 0, empresa: c.empresa || "NexumCell" };
}
function lojaLimpa(l, i, filial) {
  const n = i + 1, ond = filial || i > 0 ? `Filial ${filial ? "" : i}`.trim() : "Matriz";
  const end = l.rua || l.bairro ? enderecoLimpo(l, ond) : null;
  const loja = {
    tipo: filial || i > 0 ? "FILIAL" : "MATRIZ",
    nome: txt2(l.nome, 80),
    cnpj: dig2(l.cnpj),
    telefone: dig2(l.telefone),
    ...end ? { ...end, endereco: endTexto(end) } : { cep: dig2(l.cep).slice(0, 8), endereco: txt2(l.endereco, 200), cidade: txt2(l.cidade, 60), uf: txt2(l.uf, 2).toUpperCase() },
    gerente: pessoaLimpa(l.gerente || {}, `${ond} \u2014 gerente`, true),
    status: "PENDENTE"
  };
  if (loja.nome.length < 2 || loja.cidade.length < 2) throw erro12(`${ond}: informe o nome de identifica\xE7\xE3o da loja e a cidade.`);
  if (loja.cnpj && !cnpjOk(loja.cnpj)) throw erro12(`${ond}: CNPJ da loja inv\xE1lido.`);
  if (loja.telefone.length < 10 || loja.telefone.length > 11) throw erro12(`${ond}: telefone com DDD.`);
  if (!l.geo || !isFinite(+l.geo.lat) || !isFinite(+l.geo.lng)) throw erro12(`${ond}: marque a localiza\xE7\xE3o da loja (GPS ou link do mapa). Ela \xE9 usada para aprovar os notebooks da loja.`);
  if (l.geo) {
    const lat = +l.geo.lat, lng = +l.geo.lng;
    if (!(lat >= -34 && lat <= 6 && lng >= -74 && lng <= -32)) throw erro12(`${ond}: a localiza\xE7\xE3o (GPS) n\xE3o est\xE1 no Brasil. Marque de novo.`);
    loja.geo = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, via: l.geo.via === "GPS" ? "GPS" : "MAPA", precisao: Math.round(+l.geo.precisao || 0) };
  }
  if (Array.isArray(l.marcas)) {
    loja.marcas = [...new Set(l.marcas.map(String))].filter((m) => MARCAS_LOJA.includes(m));
    if (!loja.marcas.length) throw erro12(`${ond}: marque as marcas de celular que a loja vende.`);
  }
  if (l.vendedoresAgora === true) {
    const vs = (Array.isArray(l.vendedores) ? l.vendedores : []).slice(0, 30);
    if (!vs.length) throw erro12(`${ond}: adicione os vendedores ou marque \u201CN\xE3o\u201D em cadastrar vendedores agora.`);
    loja.vendedores = vs.map((v, j) => ({ ...pessoaLimpa(v, `${ond} \u2014 vendedor ${j + 1}`), status: "PENDENTE" }));
  }
  return loja;
}
function bancoLimpo(b, empresa) {
  const o = {
    banco: txt2(b.banco, 80),
    agencia: dig2(b.agencia).slice(0, 6),
    conta: txt2(b.conta, 20).replace(/[^0-9Xx-]/g, ""),
    tipoConta: BANCO_TIPOS.includes(b.tipoConta) ? b.tipoConta : "CORRENTE",
    titular: empresa.razao,
    titularCnpj: empresa.cnpj,
    pixTipo: "CNPJ",
    pixChave: dig2(b.pixChave)
  };
  if (o.banco.length < 2 || o.agencia.length < 3 || o.conta.replace(/\D/g, "").length < 3) throw erro12("Dados banc\xE1rios: banco, ag\xEAncia e conta.");
  if (dig2(b.titularCnpj || empresa.cnpj) !== empresa.cnpj) throw erro12("A conta precisa estar no CNPJ da empresa cadastrada.");
  if (o.pixChave !== empresa.cnpj) throw erro12("A chave PIX do repasse precisa ser o CNPJ da empresa (" + empresa.cnpj + "). Chaves de CPF, e-mail, telefone ou de terceiros n\xE3o s\xE3o aceitas.");
  return { ...o, validado: false };
}
async function gravarFotos(solId, lojas, fotosIn, exigir) {
  for (const [i, l] of lojas.entries()) {
    const f = (fotosIn || [])[i] || {}, cont = {};
    for (const t of FOTOS_LOJA) {
      const lista4 = (Array.isArray(f[t]) ? f[t] : []).slice(0, 3).filter((x) => typeof x === "string" && /^data:image\/(jpeg|webp|png);base64,/.test(x));
      for (const x of lista4) if (x.length > 7e5) throw erro12(`${l.nome}: uma foto ficou grande demais. Envie de novo.`);
      if (exigir && !lista4.length) throw erro12(`${l.nome}: falta a foto \u201C${t}\u201D.`);
      cont[t] = lista4.length;
      for (const [j, x] of lista4.entries()) await db.collection("lojaFotos").doc(`${solId}_${i}_${t}_${j}`).set({ solicitacaoId: solId, loja: i, tipo: t, n: j, foto: x, criadoEm: Date.now() });
    }
    l.fotos = cont;
  }
}
async function avisarDono(assunto, texto) {
  if (!brevoLigado() || !process.env.DONO_EMAIL) return;
  try {
    await enviarEmail({ para: process.env.DONO_EMAIL, assunto, titulo: assunto, texto });
  } catch (e) {
    console.error("aviso dono", e.message);
  }
}
async function handler24(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {};
    if (b.acao === "planos") return res.status(200).json(await planos());
    if (b.acao === "cnpj") {
      if (!cnpjOk(b.cnpj)) throw erro12("CNPJ inv\xE1lido.");
      const r = await consultarCnpj(b.cnpj);
      if (!r) return res.status(200).json({ indisponivel: true });
      return res.status(200).json(r);
    }
    if (b.acao === "enviar") {
      const e = b.empresa || {
        razao: b.razao,
        fantasia: b.fantasia,
        cnpj: b.cnpj,
        telefone: b.telefone,
        cidade: b.cidade,
        uf: b.uf,
        endereco: b.endereco,
        cep: b.cep,
        respNome: b.respNome,
        respCpf: b.respCpf,
        respEmail: b.respEmail,
        respTelefone: b.respTelefone
      };
      const lojasIn = Array.isArray(b.lojas) && b.lojas.length ? b.lojas : [{
        nome: e.fantasia,
        telefone: e.telefone,
        cep: e.cep,
        endereco: e.endereco,
        cidade: e.cidade,
        uf: e.uf,
        gerente: { nome: e.respNome, cpf: e.respCpf, email: e.respEmail, telefone: e.respTelefone }
      }];
      const cnpj = dig2(e.cnpj), email = txt2(e.respEmail, 120).toLowerCase();
      if (!cnpjOk(cnpj)) throw erro12("CNPJ da empresa inv\xE1lido.");
      if (!cpfOk3(e.respCpf)) throw erro12("CPF do respons\xE1vel inv\xE1lido.");
      if (!emailOk(email)) throw erro12("E-mail do respons\xE1vel inv\xE1lido.");
      const end = e.rua || e.bairro ? enderecoLimpo(e, "Endere\xE7o da empresa") : null;
      const empresa = {
        cnpj,
        razao: txt2(e.razao, 140),
        fantasia: txt2(e.fantasia, 80),
        telefone: dig2(e.telefone),
        emailCorp: txt2(e.emailCorp, 120).toLowerCase(),
        ...end ? { ...end, endereco: endTexto(end) } : { cidade: txt2(e.cidade, 60), uf: txt2(e.uf, 2).toUpperCase() },
        respNome: txt2(e.respNome, 120),
        respCpf: dig2(e.respCpf),
        respEmail: email,
        respTelefone: dig2(e.respTelefone)
      };
      if (empresa.emailCorp && !emailOk(empresa.emailCorp)) throw erro12("E-mail corporativo inv\xE1lido.");
      {
        const s0 = await db.collection("solicitacoesLoja").doc("cnpj_" + cnpj).get();
        if (s0.exists && ["PENDENTE", "EM_ANALISE", "APROVADA"].includes(s0.data().status)) throw erro12(s0.data().status === "APROVADA" ? "Esta empresa j\xE1 \xE9 parceira. Para abrir uma filial, use \u201CAdicionar filial\u201D." : "J\xE1 recebemos o cadastro desta empresa. Acompanhe pelo site em \u201CAcompanhar meu cadastro\u201D.", 409);
      }
      const receita = await consultarCnpj(cnpj);
      if (receita && receita.encontrado === false) throw erro12("CNPJ n\xE3o encontrado na Receita Federal.");
      if (receita?.situacao && receita.situacao !== "ATIVA") throw erro12(`O CNPJ est\xE1 ${receita.situacao.toLowerCase()} na Receita Federal. S\xF3 aceitamos empresas com CNPJ ativo.`);
      if (empresa.razao.length < 3 || empresa.fantasia.length < 2 || empresa.respNome.split(" ").length < 2) throw erro12("Preencha raz\xE3o social, nome fantasia e o nome completo do respons\xE1vel.");
      if (lojasIn.length > 30) throw erro12("No m\xE1ximo 30 lojas por cadastro. Fale com a NexumCell para redes maiores.");
      const lojas = lojasIn.map((l, i) => lojaLimpa(l, i, false));
      const emails = lojas.map((l) => l.gerente.email);
      if (new Set(emails).size !== emails.length) throw erro12("Cada loja precisa de um gerente com e-mail diferente.");
      {
        const todos = [...emails, ...lojas.flatMap((l) => (l.vendedores || []).map((v) => v.email))];
        if (new Set(todos).size !== todos.length) throw erro12("Gerentes e vendedores precisam de e-mails diferentes (cada e-mail vira um login).");
      }
      const novo = !!b.banco;
      const banco = novo ? bancoLimpo(b.banco, empresa) : null;
      if (novo && b.lgpd !== true) throw erro12("Aceite o tratamento de dados (LGPD) para continuar.");
      if (b.aceite !== true) throw erro12("Aceite os termos para continuar.");
      const P = await planos(), plano = P.planos.find((p) => p.id === b.plano) || P.planos[0];
      if (plano.minimoLojas && lojas.length < plano.minimoLojas) throw erro12(`O plano ${plano.nome} \xE9 a partir de ${plano.minimoLojas} lojas.`);
      const ref = db.collection("solicitacoesLoja").doc("cnpj_" + cnpj), s = await ref.get();
      if (s.exists && ["PENDENTE", "EM_ANALISE", "APROVADA"].includes(s.data().status)) throw erro12(s.data().status === "APROVADA" ? "Esta empresa j\xE1 \xE9 parceira. Para abrir uma filial, use \u201CAdicionar filial\u201D." : "J\xE1 recebemos o cadastro desta empresa. Acompanhe pelo site em \u201CAcompanhar meu cadastro\u201D.", 409);
      const dados = {
        tipo: "EMPRESA",
        ...empresa,
        fantasia: empresa.fantasia,
        plano: plano.id,
        planoNome: plano.nome,
        porLoja: Number(plano.porLoja) || 0,
        mensalidade: Math.round((Number(plano.porLoja) || 0) * lojas.length * 100) / 100,
        lojas,
        obs: txt2(b.obs, 500),
        aceite: true,
        status: "PENDENTE",
        criadoEm: Date.now(),
        dia: hoje(),
        via: b.via === "site" ? "site" : "link",
        ...banco ? { banco } : {},
        receita: receita || { indisponivel: true, em: Date.now() },
        ...novo ? { lgpdEm: Date.now(), ip: req.headers["cf-connecting-ip"] || "" } : {},
        historico: [{ em: Date.now(), status: "PENDENTE", por: "Site", obs: "Cadastro enviado" }]
      };
      if (novo) await gravarFotos(ref.id, lojas, b.fotos, true);
      await ref.set(dados);
      await avisarDono(
        "Nova empresa pedindo cadastro \u2014 " + empresa.fantasia,
        `${empresa.fantasia} (${empresa.razao}) \xB7 CNPJ ${cnpj}
Plano ${plano.nome} \xB7 ${lojas.length} loja(s)
${lojas.map((l) => `\u2022 ${l.nome} (${l.cidade}) \u2014 gerente ${l.gerente.nome}`).join("\n")}

Aprove no Painel do Dono \u2192 Lojas parceiras.`
      );
      return res.status(200).json({ id: ref.id, status: "PENDENTE", mensalidade: dados.mensalidade });
    }
    if (b.acao === "ver" || b.acao === "filial") {
      const cnpj = dig2(b.cnpj), email = txt2(b.email, 120).toLowerCase();
      const s = await db.collection("solicitacoesLoja").doc("cnpj_" + cnpj).get();
      if (!s.exists || s.data().respEmail !== email) throw erro12("N\xE3o encontramos cadastro com esse CNPJ e e-mail do respons\xE1vel.", 404);
      const x = s.data();
      if (b.acao === "ver") {
        const fil = (await db.collection("solicitacoesLoja").where("cnpj", "==", cnpj).get()).docs.map((d) => d.data()).filter((f) => f.tipo === "FILIAL");
        const unidades = [...x.lojas || [], ...fil.flatMap((f) => (f.lojas || []).map((l) => ({ ...l, status: l.status === "PENDENTE" && f.status !== "PENDENTE" ? f.status : l.status })))].map((l) => ({ nome: l.nome, cidade: l.cidade, gerente: l.gerente?.nome || "", status: l.status || x.status }));
        return res.status(200).json({ fantasia: x.fantasia, status: x.status, plano: x.planoNome || "", resposta: x.resposta || "", criadoEm: x.criadoEm, unidades, historico: (x.historico || []).map((h) => ({ em: h.em, status: h.status, obs: h.obs || "" })) });
      }
      if (x.status !== "APROVADA") throw erro12("A empresa ainda n\xE3o foi aprovada. Depois da aprova\xE7\xE3o voc\xEA pode adicionar filiais.");
      const loja = lojaLimpa(b.loja || {}, 0, true);
      if (!loja.cnpj) throw erro12("Informe o CNPJ da filial.");
      if (loja.cnpj.slice(0, 8) !== cnpj.slice(0, 8)) throw erro12("O CNPJ da filial precisa ser da mesma empresa (mesma raiz do CNPJ da matriz).");
      const id = "f_" + cnpj + "_" + Date.now();
      if (b.fotos) await gravarFotos(id, [loja], [b.fotos], true);
      await db.collection("solicitacoesLoja").doc(id).set({
        tipo: "FILIAL",
        cnpj,
        empresaId: x.empresaId || "e_" + cnpj,
        fantasia: x.fantasia,
        razao: x.razao,
        respNome: x.respNome,
        respEmail: x.respEmail,
        plano: x.plano,
        porLoja: x.porLoja || 0,
        lojas: [loja],
        status: "PENDENTE",
        criadoEm: Date.now(),
        dia: hoje(),
        via: "site",
        historico: [{ em: Date.now(), status: "PENDENTE", por: "Site", obs: "Nova filial" }]
      });
      await avisarDono("Nova filial para aprovar \u2014 " + x.fantasia, `${x.fantasia}: ${loja.nome} (${loja.cidade}) \u2014 gerente ${loja.gerente.nome} (${loja.gerente.email}).

Aprove no Painel do Dono \u2192 Lojas parceiras.`);
      return res.status(200).json({ id, status: "PENDENTE" });
    }
    return res.status(400).json({ erro: "a\xE7\xE3o desconhecida" });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel enviar agora. Tente de novo." });
  }
}

// api/push.js
init_base();
async function handler25(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE", "GERENTE"]);
    const ids = [...new Set((req.body?.ids || []).map(String).filter((x) => /^[A-Za-z0-9_-]{8,64}$/.test(x)))].slice(0, 15);
    let enviados = 0;
    for (const id of ids) if (await pushAparelho(id)) enviados++;
    return res.status(200).json({ ok: true, enviados, total: ids.length });
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// worker/index.js
init_saas();

// api/remota.js
init_base();
var dig3 = (s) => String(s || "").replace(/\D/g, "");
var txt3 = (s, n) => String(s ?? "").replace(/[<>]/g, "").trim().slice(0, n);
var erro13 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var img = (x) => {
  x = String(x || "");
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(x)) return "";
  if (x.length > 32e4) throw erro13("Foto grande demais. Tente de novo.");
  return x;
};
function cpfOk4(c) {
  c = dig3(c);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i);
    if (s * 10 % 11 % 10 !== +c[t]) return false;
  }
  return true;
}
async function acharVenda(token) {
  if (!/^[A-Za-z0-9]{20,40}$/.test(String(token || ""))) throw erro13("Link inv\xE1lido.", 404);
  const q = (await db.collection("vendas").where("remota.token", "==", token).get()).docs;
  if (!q.length) throw erro13("Link inv\xE1lido ou j\xE1 usado.", 404);
  const d = q[0], v = d.data();
  if (Date.now() - (v.remota?.criadoEm || 0) > 7 * 864e5) throw erro13("Este link venceu. Pe\xE7a um novo ao vendedor.", 410);
  return { id: d.id, v };
}
async function handler26(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {};
    const { id, v } = await acharVenda(b.token);
    if (b.acao === "ver") return res.status(200).json({ numero: v.numero, nome: v.clienteNome || "", loja: v.lojaNome || "", vendedor: v.vendedorNome || "", status: v.status, enviado: v.status !== "REMOTA", ...["APROVADA", "AGUARDANDO_ENTRADA", "INSTALANDO", "ATIVA"].includes(v.status) ? { aprovado: { limite: v.analise?.contraproposta?.limite || v.analise?.limite || null, entradaPct: v.analise?.contraproposta?.entradaPct || null } } : {}, ...v.status === "REPROVADA" ? { reprovado: true } : {} });
    if (b.acao === "enviar") {
      if (v.status !== "REMOTA") throw erro13("Esta proposta j\xE1 foi enviada. Aguarde o contato da loja.", 409);
      const d = b.dados || {}, cpf = dig3(d.cpf);
      if (!cpfOk4(cpf)) throw erro13("CPF inv\xE1lido.");
      if (txt3(d.nome, 120).split(" ").length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(d.nasc || "")) throw erro13("Informe o nome completo e a data de nascimento.");
      if (txt3(d.mae, 120).split(" ").length < 2) throw erro13("Informe o nome completo da m\xE3e.");
      const tel = dig3(d.telefone);
      if (tel.length < 10) throw erro13("WhatsApp com DDD.");
      if (!(+d.renda > 0)) throw erro13("Informe a renda mensal.");
      for (const k of ["cpf_" + cpf, "tel_" + tel]) {
        const ln = await db.collection("listanegra").doc(k).get();
        if (ln.exists) throw erro13("N\xE3o foi poss\xEDvel seguir com a proposta. Procure a loja.", 403);
      }
      if (b.aceite !== true) throw erro13("Aceite os termos para continuar.");
      const frente = img(b.frente), verso = img(b.verso), selfie = img(b.selfie), mosaico = img(b.mosaico), mov = b.vidaMov == null ? null : Number(b.vidaMov);
      const vida = mov == null ? { ok: null, metodo: "ARQUIVO", via: "REMOTA" } : { ok: mov > 4, metodo: "MOVIMENTO", d: Math.round(mov), via: "REMOTA" };
      if (!frente || !selfie) throw erro13("Envie a foto da frente do documento e a selfie.");
      const agora = Date.now(), tel2 = dig3(d.telefone2), refNome = txt3(d.ref1Nome, 80);
      if (tel2 && tel2 === tel) throw erro13("O telefone da refer\xEAncia precisa ser de outra pessoa.");
      const fone = (t) => t.length === 11 ? `(${t.slice(0, 2)}) ${t.slice(2, 7)}-${t.slice(7)}` : `(${t.slice(0, 2)}) ${t.slice(2, 6)}-${t.slice(6)}`;
      const cliente = {
        ...v.cliente || {},
        cpf,
        nome: txt3(d.nome, 120),
        nasc: d.nasc,
        rg: txt3(d.rg, 30),
        orgao: txt3(d.orgao, 20),
        mae: txt3(d.mae, 120),
        docTipo: txt3(d.docTipo, 5) || "RG",
        tel: fone(tel),
        telefones: [tel, ...tel2.length >= 10 && !refNome ? [tel2] : []],
        ...tel2.length >= 10 && refNome ? { referencias: [{ tel: tel2, nome: refNome, parentesco: txt3(d.ref1Par, 40) }], refNome, refTel: fone(tel2) } : {},
        nacionalidade: txt3(d.nacionalidade, 40),
        email: txt3(d.email, 120).toLowerCase(),
        cep: dig3(d.cep).slice(0, 8),
        endereco: txt3(d.endereco, 160),
        bairro: txt3(d.bairro, 80),
        cidade: txt3(d.cidade, 60),
        uf: txt3(d.uf, 2).toUpperCase(),
        renda: +d.renda,
        profissao: txt3(d.profissao, 80),
        lgpdAceiteEm: agora,
        remoto: true
      };
      for (const t of cliente.telefones) {
        const o = (await db.collection("clientes").where("telefones", "array-contains", t).get()).docs.filter((x) => x.id !== cpf);
        if (o.length) throw erro13("Este telefone j\xE1 est\xE1 cadastrado para outra pessoa. Use o seu n\xFAmero.");
      }
      await db.collection("docs").doc(id).set({ vendaId: id, cpf, docTipo: cliente.docTipo, docDigital: d.docDigital === true, frente, verso, selfie, ...mosaico ? { vidaQuadros: mosaico } : {}, criadoEm: agora, vendedorUid: v.vendedorUid, via: "remota" });
      await db.collection("clientes").doc(cpf).set({ ...cliente, atualizadoEm: agora }, { merge: true });
      await db.collection("vendas").doc(id).set({
        status: "ANALISE",
        clienteCpf: cpf,
        clienteNome: cliente.nome,
        cliente,
        verificacao: { remota: true, docTipo: cliente.docTipo, docDigital: d.docDigital === true, iaLeitura: false, documentoOriginal: true, editados: [], face: null, vida, obs: "Enviado pelo cliente a dist\xE2ncia: confira documento e selfie com aten\xE7\xE3o." },
        confirmacaoDados: { status: "PENDENTE", prazo: agora + 3 * 864e5 },
        remota: { ...v.remota, enviadoEm: agora, ip: req.headers["cf-connecting-ip"] || "" }
      }, { merge: true });
      await db.collection("logs").add({ em: Date.now(), acao: "Cliente enviou a proposta a dist\xE2ncia", alvo: id, det: `n\xBA ${v.numero} \xB7 ${cliente.nome}`, por: "Cliente" });
      try {
        await avaliarVenda(id);
      } catch (e) {
        console.warn("motor", e.message);
      }
      return res.status(200).json({ ok: true, numero: v.numero });
    }
    return res.status(400).json({ erro: "a\xE7\xE3o desconhecida" });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel enviar agora. Tente de novo." });
  }
}

// api/cliente-app.js
init_base();
var addDias2 = (iso, n) => {
  const d = /* @__PURE__ */ new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
var erro14 = (m, s = 400) => Object.assign(new Error(m), { status: s });
async function promessa(token, data) {
  const cfg = await config();
  if (cfg.promessaApp === "nao") throw erro14("A promessa de pagamento pelo celular n\xE3o est\xE1 dispon\xEDvel. Fale com a loja.");
  const max = Math.min(10, Math.max(1, Number(cfg.promessaMaxDias) || 5)), h = hoje();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data || "")) || data <= h || data > addDias2(h, max)) throw erro14(`Escolha uma data entre amanh\xE3 e ${max} dia(s) a partir de hoje.`);
  const aref = db.collection("aparelhos").doc(String(token)), as = await aref.get();
  if (!as.exists) throw erro14("Contrato n\xE3o encontrado", 404);
  const ap = as.data();
  if (ap.quitado || ap.status !== "ATIVO") throw erro14("Este contrato n\xE3o est\xE1 ativo.");
  if (ap.promessaApp?.em) throw erro14("Voc\xEA j\xE1 usou a promessa de pagamento neste contrato. Pague pelo PIX ou fale com a loja.", 409);
  if (ap.roubo && !ap.roubo.liberadoEm) throw erro14("Aparelho com roubo/perda comunicado. Fale com a loja.");
  const vref = db.collection("vendas").doc(ap.vendaId), v = (await vref.get()).data();
  if (!v || v.status !== "ATIVA") throw erro14("Este contrato n\xE3o est\xE1 ativo.");
  const atr = (v.parcelas || []).filter((p) => !p.pago && p.venc < h);
  if (!atr.length) throw erro14("Voc\xEA n\xE3o tem parcelas em atraso.");
  const valor = r2(atr.reduce((s, p) => s + encargos(p, ap), 0));
  const ate = Date.parse(data + "T23:59:59-03:00"), em = Date.now();
  await aref.set({ liberadoAte: Math.max(ate, Number(ap.liberadoAte) || 0), promessaApp: { data, valor, em, ate } }, { merge: true });
  const cref = db.collection("cobrancas").doc(ap.vendaId), c = (await cref.get()).data() || {};
  const promessas = (c.promessas || []).map((p) => p.status === "ABERTA" ? { ...p, status: "SUBSTITUIDA", fimEm: em } : p);
  promessas.push({ data, valor, em, por: "Cliente (pelo celular)", status: "ABERTA", origem: "APP" });
  await cref.set({
    vendaId: ap.vendaId,
    numero: v.numero,
    clienteNome: v.clienteNome,
    lojaId: v.lojaId,
    promessas,
    atualizadoEm: em,
    contatos: [...c.contatos || [], { em, canal: "App do cliente", resultado: "Prometeu pagar", obs: `Prometeu pagar ${valor.toFixed(2)} at\xE9 ${data} pelo celular`, por: "Cliente", promessa: data }]
  }, { merge: true });
  await db.collection("logs").add({ em, acao: "Promessa de pagamento pelo celular", alvo: ap.vendaId, det: `at\xE9 ${data} \xB7 R$ ${valor}`, por: "Cliente" });
  await pushAparelho(String(token)).catch(() => {
  });
  return { ok: true, data, valor, liberadoAte: ate };
}
var erroBot = (m, s = 400) => Object.assign(new Error(m), { status: s });
var addDiasBot = (iso, n) => {
  const d = /* @__PURE__ */ new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
var etapaTotalBot = (ap) => ap.etapaTotalDias != null ? Math.max(1, Number(ap.etapaTotalDias) || 7) : (Number(ap.toleranciaDias) || 0) + 1;
async function contratoBot(token) {
  const aref = db.collection("aparelhos").doc(String(token)), as = await aref.get();
  if (!as.exists) throw erroBot("Contrato n\xE3o encontrado", 404);
  const ap = as.data();
  if (ap.quitado || ap.status !== "ATIVO") throw erroBot("Este contrato n\xE3o est\xE1 ativo.");
  if (ap.roubo && !ap.roubo.liberadoEm) throw erroBot("Este aparelho tem comunica\xE7\xE3o de roubo ou perda. S\xF3 a loja pode liberar.", 409);
  if (ap.modo === "TRAVAR") throw erroBot("O bloqueio deste aparelho foi pedido pela loja. S\xF3 a equipe pode liberar.", 409);
  const v = (await db.collection("vendas").doc(ap.vendaId).get()).data();
  if (!v || v.status !== "ATIVA") throw erroBot("Este contrato n\xE3o est\xE1 ativo.");
  return { aref, ap, v };
}
function historicoBot(v, h) {
  const ps = v.parcelas || [], pagas = ps.filter((p) => p.pago);
  const emDia = pagas.filter((p) => !p.pagoEm || String(p.pagoEm).slice(0, 10) <= p.venc).length;
  const atr = ps.filter((p) => !p.pago && p.venc < h).sort((a, b) => a.venc < b.venc ? -1 : 1);
  const maior = atr.length ? Math.round((Date.parse(h + "T12:00:00Z") - Date.parse(atr[0].venc + "T12:00:00Z")) / 864e5) : 0;
  return { pagas: pagas.length, emDia, pctEmDia: pagas.length ? emDia / pagas.length : null, atr, maior };
}
async function registrarBot(ap, v, txt8, em) {
  try {
    const cref = db.collection("cobrancas").doc(ap.vendaId), c = (await cref.get()).data() || {};
    await cref.set({
      vendaId: ap.vendaId,
      numero: v.numero,
      clienteNome: v.clienteNome,
      lojaId: v.lojaId,
      atualizadoEm: em,
      contatos: [...c.contatos || [], { em, canal: "Assistente do app", resultado: "Pedido do cliente", obs: txt8, por: "Cliente" }]
    }, { merge: true });
    await db.collection("logs").add({ em, acao: "Assistente do app", alvo: ap.vendaId, det: txt8, por: "Cliente" });
  } catch (e) {
    console.warn("registrarBot", e.message);
  }
}
async function rouboBot(token, tipo, relato, bo) {
  const aref = db.collection("aparelhos").doc(String(token)), as = await aref.get();
  if (!as.exists) throw erroBot("Contrato n\xE3o encontrado", 404);
  const ap = as.data(), agora = Date.now();
  const T = ["Roubo", "Furto", "Perda"].includes(tipo) ? tipo : "Roubo";
  const v = ap.vendaId ? (await db.collection("vendas").doc(ap.vendaId).get()).data() : null;
  const cpf = String(v?.clienteCpf || ap.clienteCpf || "").replace(/\D/g, "");
  const tokens = /* @__PURE__ */ new Set([String(token)]);
  if (cpf) {
    const vs = await db.collection("vendas").where("clienteCpf", "==", cpf).get().catch(() => null);
    vs?.forEach((d) => {
      const x = d.data();
      if (x.aparelhoToken && ["ATIVA", "INSTALANDO"].includes(x.status)) tokens.add(String(x.aparelhoToken));
    });
  }
  const bloqueados = [];
  for (const tk of tokens) {
    const r = db.collection("aparelhos").doc(tk), d = (await r.get()).data();
    if (!d || d.quitado) continue;
    if (d.roubo && !d.roubo.liberadoEm) {
      if (bo) await r.set({ roubo: { ...d.roubo, bo: String(bo).slice(0, 60) } }, { merge: true });
      bloqueados.push(tk);
      continue;
    }
    await r.set({ roubo: { tipo: T, data: hoje(), relato: String(relato || "").slice(0, 300), bo: String(bo || "").slice(0, 60), em: agora, via: "APP", localizar: false } }, { merge: true });
    bloqueados.push(tk);
    await pushAparelho(tk).catch(() => {
    });
  }
  if (v) await registrarBot(ap, v, `Comunicou ${T.toLowerCase()} pelo chat do app. A assistente bloqueou ${bloqueados.length} aparelho(s).${bo ? " BO: " + bo : ""}`, agora);
  try {
    await db.collection("chamados").add({ em: agora, assunto: `${T} comunicado pelo app`, setor: "Suporte", cliente: v?.clienteNome || "", imei: ap.imei || "", desc: `Cliente comunicou ${T.toLowerCase()} pela assistente do app. Aparelhos bloqueados: ${bloqueados.length}.${relato ? " Relato: " + relato : ""}${bo ? " BO: " + bo : ""}`, status: "ABERTO", por: "Assistente do app", vendaId: ap.vendaId || "" });
  } catch (e) {
  }
  return { ok: true, bloqueados: bloqueados.length, tipo: T };
}
async function recompraBot(token) {
  const as = await db.collection("aparelhos").doc(String(token)).get();
  if (!as.exists) throw erroBot("Contrato n\xE3o encontrado", 404);
  const ap = as.data(), pre = ap.preAprovado, agora = Date.now();
  if (!pre || !(pre.valor > 0) || String(pre.ate || "") < hoje()) throw erroBot("Voc\xEA ainda n\xE3o tem cr\xE9dito pr\xE9-aprovado. Continue pagando em dia!");
  const v = ap.vendaId ? (await db.collection("vendas").doc(ap.vendaId).get()).data() || {} : {};
  const cpf = String(v.clienteCpf || ap.clienteCpf || "").replace(/\D/g, "");
  await db.collection("recompras").doc(cpf || String(token)).set({
    status: "INTERESSE",
    via: "APP",
    em: agora,
    cpf,
    vendaId: ap.vendaId || "",
    numero: v.numero || 0,
    clienteNome: v.clienteNome || ap.clienteNome || "",
    tel: (v.cliente?.telefones || [])[0] || "",
    lojaId: v.lojaId || "",
    lojaNome: v.lojaNome || ap.lojaNome || "",
    valor: pre.valor,
    entradaPct: pre.entradaPct ?? null,
    descontoPct: pre.descontoPct ?? null
  }, { merge: true });
  if (v.clienteNome) await registrarBot(ap, v, `Pediu um celular novo pelo app (cr\xE9dito pr\xE9-aprovado de R$ ${pre.valor}).`, agora).catch(() => {
  });
  return { ok: true };
}
async function prazoBot(token) {
  const cfg = await config();
  if (cfg.prazoBot === "nao") throw erroBot("O prazo extra pelo app n\xE3o est\xE1 dispon\xEDvel. Fale com a loja.");
  const horas = Math.min(72, Math.max(12, Number(cfg.prazoBotHoras) || 48));
  const { aref, ap, v } = await contratoBot(token), h = hoje();
  const p = (v.parcelas || []).filter((x) => !x.pago && x.venc <= addDiasBot(h, 3)).sort((a, b) => a.venc < b.venc ? -1 : 1)[0];
  if (!p) throw erroBot("Voc\xEA n\xE3o tem parcela vencida nem vencendo nos pr\xF3ximos 3 dias. O prazo extra pode ser pedido perto do vencimento.");
  const usados = ap.prazosBot || {};
  if (usados[p.n]) throw erroBot(`Voc\xEA j\xE1 usou o prazo extra da parcela ${p.n}. Ele vale 1 vez por parcela.`, 409);
  const bloqueio = Date.parse(addDiasBot(p.venc, etapaTotalBot(ap)) + "T00:00:00-03:00"), agora = Date.now();
  const ate = Math.max(agora, bloqueio) + horas * 36e5;
  await aref.set({ liberadoAte: Math.max(ate, Number(ap.liberadoAte) || 0), prazosBot: { ...usados, [p.n]: { em: agora, ate } } }, { merge: true });
  await registrarBot(ap, v, `Pediu ${horas} h a mais para pagar a parcela ${p.n} (vence ${p.venc})`, agora);
  await pushAparelho(String(token)).catch(() => {
  });
  return { ok: true, parcela: p.n, venc: p.venc, liberadoAte: ate, horas };
}
async function liberarBot(token, pedido) {
  const cfg = await config(), { aref, ap, v } = await contratoBot(token), h = hoje(), agora = Date.now();
  const H = historicoBot(v, h);
  if (!H.atr.length) throw erroBot("N\xE3o encontrei parcela em atraso. Se o aparelho continua bloqueado, toque em Verificar na tela de bloqueio.");
  if ((Number(ap.liberadoAte) || 0) > agora) return { ok: true, jaLiberado: true, liberadoAte: ap.liberadoAte };
  const n = H.atr[0].n, usados = ap.liberacoesBot || {}, maxDias = Number(cfg.botLiberarMaxDias) || 15;
  const bomPagador = H.pctEmDia == null ? H.maior <= 7 : H.pctEmDia >= 0.5;
  if (cfg.botLiberar !== "nao" && !usados[n] && H.maior <= maxDias && bomPagador) {
    const ate = agora + 24 * 36e5;
    await aref.set({ liberadoAte: ate, liberacoesBot: { ...usados, [n]: { em: agora, ate } } }, { merge: true });
    await registrarBot(ap, v, `Liberado 24 h pela assistente (parcela ${n} em atraso h\xE1 ${H.maior} dia(s))`, agora);
    await pushAparelho(String(token)).catch(() => {
    });
    return { ok: true, liberadoAte: ate, horas: 24 };
  }
  const sugestao = H.pctEmDia != null && H.pctEmDia >= 0.8 && H.atr.length === 1 ? 48 : 24;
  const motivoBot = usados[n] ? `j\xE1 usou a libera\xE7\xE3o autom\xE1tica da parcela ${n}` : H.maior > maxDias ? `atraso de ${H.maior} dias (a assistente libera at\xE9 ${maxDias})` : "mais da metade das parcelas pagas com atraso";
  const ref = db.collection("liberacoes").doc("lib_" + String(token).slice(0, 16) + "_" + n), ja = (await ref.get()).data();
  if (ja?.status === "PENDENTE") return { ok: false, pendente: true, sugestao: ja.sugestaoHoras };
  await ref.set({
    token: String(token),
    vendaId: ap.vendaId,
    numero: v.numero,
    clienteNome: v.clienteNome || "",
    lojaId: v.lojaId || "",
    lojaNome: v.lojaNome || "",
    parcela: n,
    diasAtraso: H.maior,
    parcelasAtraso: H.atr.length,
    pagas: H.pagas,
    pagasEmDia: H.emDia,
    sugestaoHoras: sugestao,
    motivoBot,
    pedidoCliente: String(pedido || "").slice(0, 300),
    status: "PENDENTE",
    em: agora
  });
  await registrarBot(ap, v, `Pediu libera\xE7\xE3o pelo app; a assistente n\xE3o liberou (${motivoBot}). Pedido enviado ao suporte.`, agora);
  return { ok: false, pendente: true, sugestao };
}
async function biometria(token) {
  const as = await db.collection("aparelhos").doc(String(token)).get();
  if (!as.exists) throw erro14("Contrato n\xE3o encontrado", 404);
  const ap = as.data();
  if (!ap.vendaId) return { ok: true, selfie: "" };
  const [d, v] = await Promise.all([db.collection("docs").doc(ap.vendaId).get(), db.collection("vendas").doc(ap.vendaId).get()]);
  const doc = d.data() || {}, venda = v.data() || {};
  return {
    ok: true,
    selfie: String(doc.selfie || "").startsWith("data:image") || /^https:/.test(doc.selfie || "") ? doc.selfie : "",
    apagada: !!doc.apagadoEm,
    em: doc.criadoEm || venda.criadoEm || 0,
    confianca: venda.biometria?.confianca ?? venda.face?.confianca ?? null,
    loja: venda.lojaNome || "",
    numero: venda.numero || ""
  };
}
// proteção contra golpe: o cliente cola um PIX copia e cola ou a linha do boleto e o servidor diz se é mesmo uma cobrança dos contratos dele
var limpaPix = (s) => String(s || "").replace(/\s/g, "");
function emvCampos(s) {
  const o = {};
  let i = 0;
  while (i + 4 <= s.length) {
    const id = s.slice(i, i + 2), n = +s.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(id) || !(n >= 0) || i + 4 + n > s.length) break;
    o[id] = s.slice(i + 4, i + 4 + n);
    i += 4 + n;
  }
  return o;
}
function boletoBarrasDe(d) {
  if (d.length === 44) return d;
  if (d.length === 47) return d.slice(0, 4) + d.slice(32, 33) + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
  if (d.length === 48) return d.slice(0, 11) + d.slice(12, 23) + d.slice(24, 35) + d.slice(36, 47);
  return "";
}
function lerCobranca(txt) {
  const s = String(txt || "").replace(/\s+/g, " ").trim().slice(0, 600);
  if (/^000201/.test(s.replace(/\s/g, ""))) {
    const bruto = String(txt || "").replace(/[\r\n\t]/g, "").trim(), c = emvCampos(bruto);
    return { tipo: "pix", chave: limpaPix(bruto), recebedor: (c["59"] || "").trim(), cidade: (c["60"] || "").trim(), valor: c["54"] ? Number(c["54"]) : null };
  }
  const d = s.replace(/\D/g, "");
  if ([44, 47, 48].includes(d.length)) {
    const b = boletoBarrasDe(d), conv = d[0] === "8";
    const valor = b ? Number((conv ? b.slice(4, 15) : b.slice(9, 19)) || 0) / 100 : null;
    return { tipo: "boleto", chave: b || d, valor: valor || null, recebedor: "" };
  }
  return { tipo: "desconhecido" };
}
async function conferirCobranca(token, codigo) {
  const as = await db.collection("aparelhos").doc(String(token)).get();
  if (!as.exists) throw erro14("Contrato n\xE3o encontrado", 404);
  const ap = as.data(), dia = hoje(), lido = lerCobranca(codigo);
  if (lido.tipo === "desconhecido") return { ok: true, tipo: "desconhecido" };
  const lim = db.collection("conferirCobranca").doc(String(token).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120));
  const l = (await lim.get()).data() || {}, usos = l.dia === dia ? Number(l.n) || 0 : 0;
  if (usos >= 30) throw erro14("Voc\xEA j\xE1 conferiu muitas cobran\xE7as hoje. Tente amanh\xE3 ou fale com o suporte pelo app.", 429);
  await lim.set({ dia, n: usos + 1, em: Date.now() }, { merge: true });
  const cpf = String(ap.clienteCpf || "").replace(/\D/g, "");
  let vendas = [];
  if (cpf.length === 11) vendas = (await db.collection("vendas").where("clienteCpf", "==", cpf).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  if (ap.vendaId && !vendas.some((v) => v.id === ap.vendaId)) {
    const v = (await db.collection("vendas").doc(ap.vendaId).get()).data();
    if (v) vendas.push({ id: ap.vendaId, ...v });
  }
  const achou = (v, p) => ({ ok: true, confere: true, tipo: lido.tipo, contrato: v.numero || "", parcela: p.n, total: (v.parcelas || []).length, valor: p.valor, venc: p.venc, recebedor: lido.recebedor || "" });
  const bate = (p) => lido.tipo === "pix" ? !!p.pixCopia && limpaPix(p.pixCopia) === lido.chave : [p.boletoLinha, p.boletoBarras].some((x) => x && boletoBarrasDe(String(x).replace(/\D/g, "")) === lido.chave);
  for (const v of vendas) for (const p of v.parcelas || []) if (!p.pago && bate(p)) return achou(v, p);
  // PIX gerado na hora pelo app (não fica gravado): procura nas cobranças em aberto do Asaas deste CPF
  if (cpf.length === 11 && await asaasLigadoSrv().catch(() => false)) {
    try {
      const cli = (await asaas("/customers?cpfCnpj=" + cpf)).data?.[0];
      if (cli) {
        const abertas = [];
        for (const st of ["PENDING", "OVERDUE"]) abertas.push(...(await asaas(`/payments?customer=${cli.id}&status=${st}&limit=20`)).data || []);
        for (const c of abertas.slice(0, 10)) {
          const [vid, n] = String(c.externalReference || "").split(":");
          const v = vendas.find((x) => x.id === vid);
          if (!v || !n) continue;
          let igual = false;
          if (lido.tipo === "pix") igual = limpaPix((await asaas(`/payments/${c.id}/pixQrCode`).catch(() => ({}))).payload) === lido.chave;
          else {
            const f = await asaas(`/payments/${c.id}/identificationField`).catch(() => ({}));
            igual = [f.identificationField, f.barCode].some((x) => x && boletoBarrasDe(String(x).replace(/\D/g, "")) === lido.chave);
          }
          if (igual) return achou(v, (v.parcelas || []).find((p) => p.n === +n) || { n: +n, valor: c.value, venc: c.dueDate });
        }
      }
    } catch (e) {
      console.warn("conferir asaas", e.message);
    }
  }
  const esperado = (() => {
    for (const v of vendas) for (const p of v.parcelas || []) if (p.pixCopia) return (emvCampos(String(p.pixCopia).replace(/[\r\n\t]/g, "").trim())["59"] || "").trim();
    return ap.recebedor || "";
  })();
  const det = `${lido.tipo === "pix" ? "PIX" : "boleto"}${lido.recebedor ? " para " + lido.recebedor : ""}${lido.valor ? " de R$ " + Number(lido.valor).toFixed(2).replace(".", ",") : ""}`;
  await db.collection("logs").add({ em: Date.now(), acao: "Cliente conferiu uma cobran\xE7a que n\xE3o \xE9 dos contratos dele", alvo: ap.vendaId || String(token).slice(0, 12), det: det.slice(0, 300), por: "App do cliente" }).catch(() => {
  });
  if (l.avisoDia !== dia) {
    await lim.set({ avisoDia: dia }, { merge: true });
    await db.collection("notificacoes").add({ para: "DONO", tipo: "GOLPE", em: Date.now(), lida: false, titulo: `Poss\xEDvel golpe: ${ap.clienteNome || "cliente"} recebeu uma cobran\xE7a que n\xE3o \xE9 nossa`, texto: `O cliente do contrato n\xBA ${ap.vendaNumero || ap.vendaId || ""} conferiu no app um ${det} que n\xE3o \xE9 de nenhum contrato dele. Vale ligar para orientar.`, vendaId: ap.vendaId || "" }).catch(() => {
    });
  }
  return { ok: true, confere: false, tipo: lido.tipo, recebedor: lido.recebedor || "", valor: lido.valor, esperado };
}
async function handler27(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {};
    if (!b.token || String(b.token).length < 16) throw erro14("pedido inv\xE1lido");
    if (b.acao === "promessa") return res.status(200).json(await promessa(b.token, b.data));
    if (b.acao === "conferir") return res.status(200).json(await conferirCobranca(b.token, b.codigo));
    if (b.acao === "prazo") return res.status(200).json(await prazoBot(b.token));
    if (b.acao === "liberar") return res.status(200).json(await liberarBot(b.token, b.pedido));
    if (b.acao === "recompra") return res.status(200).json(await recompraBot(b.token));
    if (b.acao === "biometria") return res.status(200).json(await biometria(b.token));
    if (b.acao === "roubo") return res.status(200).json(await rouboBot(b.token, b.tipo, b.relato, b.bo));
    throw erro14("a\xE7\xE3o desconhecida");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel agora. Tente de novo." });
  }
}

// api/ios.js
init_base();
init_ios();
var erro15 = (m, s = 400) => Object.assign(new Error(m), { status: s });
async function handler28(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const eu = await exigirEquipe(req);
    const b = req.body || {};
    if (b.acao === "status") return res.status(200).json({ ligado: mdmLigado() });
    if (b.acao === "buscar") {
      const d = await acharPorSerie(b.serial);
      if (!d) throw erro15("Este n\xFAmero de s\xE9rie n\xE3o est\xE1 no MDM. Confira se o iPhone foi adicionado ao Apple Business Manager e atribu\xEDdo ao servidor MDM.", 404);
      return res.status(200).json({ id: d.id, nome: d.name || "", modelo: d.model_name || d.product_name || "", status: d.status || "", supervisionado: d.is_supervised === true });
    }
    if (b.acao === "vincular" || b.acao === "sincronizar") {
      const tk = String(b.token || "");
      const ref = db.collection("aparelhos").doc(tk), s = await ref.get();
      if (!s.exists) throw erro15("Contrato do aparelho n\xE3o encontrado.", 404);
      const a = s.data();
      if (!a.ios) throw erro15("Este contrato n\xE3o \xE9 de iPhone.");
      if (eu.role !== "DONO" && eu.role !== "FINANCEIRO" && eu.role !== "SUPORTE" && a.lojaId !== eu.lojaId) throw erro15("Este aparelho \xE9 de outra loja.", 403);
      if (b.acao === "sincronizar") return res.status(200).json(await sincronizarIos(db, tk, a));
      const d = await acharPorSerie(b.serial);
      if (!d) throw erro15("Este n\xFAmero de s\xE9rie n\xE3o est\xE1 no MDM. O iPhone precisa estar no Apple Business Manager da empresa e atribu\xEDdo ao servidor MDM.", 404);
      if (d.is_supervised !== true) throw erro15("O iPhone n\xE3o est\xE1 supervisionado. Sem supervis\xE3o o cliente pode remover a trava: n\xE3o entregue. Restaure o iPhone e fa\xE7a a configura\xE7\xE3o pelo Apple Business Manager.");
      if (String(d.status || "").toLowerCase() !== "enrolled") throw erro15("O iPhone ainda n\xE3o se inscreveu no MDM. Termine a configura\xE7\xE3o inicial no aparelho (tela \u201CGerenciamento remoto\u201D \u2192 Inscrever) com internet e tente de novo.");
      const outro = (await db.collection("aparelhos").where("mdmId", "==", d.id).get()).docs.find((x) => x.id !== tk && !x.data().quitado && x.data().status !== "CANCELADO");
      if (outro) throw erro15("Este iPhone j\xE1 est\xE1 vinculado a outro contrato ativo (n\xBA " + (outro.data().vendaNumero || "") + ").", 409);
      const serial = String(d.serial_number || b.serial).toUpperCase();
      if (d.imei && a.imei && String(d.imei).replace(/\D/g, "") !== String(a.imei)) throw erro15(`O IMEI deste iPhone (${d.imei}) n\xE3o \xE9 o do contrato (${a.imei}). Confira se pegou o aparelho certo.`, 409);
      const agora = Date.now();
      await ref.set({ mdmId: d.id, serial, mdm: { vinculadoEm: agora, vinculadoPor: eu.nome, modelo: d.model_name || "", perdido: false }, checkin: { em: agora, imei: a.imei, deviceOwner: true, modo: "mdm", modelo: d.model_name || "iPhone" } }, { merge: true });
      const vref = db.collection("vendas").doc(a.vendaId), v = (await vref.get()).data() || {};
      if (v.status === "INSTALANDO") {
        await vref.set({ status: "ATIVA", instaladoEm: agora, instalacao: { ...v.instalacao || {}, falha: null, concluidaEm: agora, via: "MDM", serial } }, { merge: true });
        if (v.aparelho?.estoqueId) await db.collection("estoque").doc(v.aparelho.estoqueId).set({ status: "VENDIDO", vendaId: a.vendaId, vendidoEm: agora }, { merge: true });
      }
      await db.collection("logs").add({ em: agora, acao: "iPhone vinculado ao MDM (trava ativa)", alvo: a.vendaId, det: `n\xBA ${a.vendaNumero || ""} \xB7 s\xE9rie ${serial}`, por: eu.nome });
      const r = await sincronizarIos(db, tk, { ...a, mdmId: d.id, mdm: { perdido: false } });
      return res.status(200).json({ ok: true, serial, modelo: d.model_name || "", trava: r, concluida: v.status === "INSTALANDO" });
    }
    throw erro15("a\xE7\xE3o desconhecida");
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel falar com o MDM agora. Tente de novo." });
  }
}

// api/remover-codigo.js
init_base();
var SEG = () => String(process.env.MESTRE_REMOCAO || "");
var LINK = () => String(process.env.LINK_SECRET || process.env.MESTRE_REMOCAO || "");
var diaSP = (d = /* @__PURE__ */ new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
async function hmac(secret, msg) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}
async function codigoDoDia(dia = diaSP()) {
  const h = await hmac(SEG(), `REMOVER-USB|${dia}`);
  let v = 0;
  for (let i = 0; i < 5; i++) v = v * 256 + h[i];
  return String(v % 1e10).padStart(10, "0");
}
var b64url2 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function assinarLink(expMs) {
  const exp = String(expMs);
  const mac = await hmac(LINK(), "LINK|" + exp);
  return b64url2(new TextEncoder().encode(exp)) + "." + b64url2(mac);
}
async function conferirLink(tok2) {
  const [a, b] = String(tok2 || "").split(".");
  if (!a || !b) return false;
  let exp;
  try {
    exp = new TextDecoder().decode(Uint8Array.from(atob(a.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
  } catch (e) {
    return false;
  }
  if (!/^\d+$/.test(exp) || Date.now() > Number(exp)) return false;
  const mac = await hmac(LINK(), "LINK|" + exp);
  return b64url2(mac) === b;
}
function pagina(cod, erro23) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NexumCell \u2014 Remover a trava</title>
<style>body{margin:0;font-family:system-ui,Arial,sans-serif;background:#0B1E35;color:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px}
.card{background:#071424;border:1px solid #1b3350;border-radius:14px;padding:24px;max-width:460px;width:100%}
h1{font-size:18px;margin:0 0 6px}.cod{font-size:42px;letter-spacing:6px;font-weight:800;color:#C9A84C;text-align:center;margin:18px 0}
ol{line-height:1.7;font-size:15px;padding-left:18px;margin:8px 0}.muted{color:#9FB0C3;font-size:13px}.err{color:#E07A5F}</style></head>
<body><div class="card">${erro23 ? `<h1>Remover a trava</h1><p class="err">${erro23}</p>` : `<h1>NexumCell \u2014 Remover a trava</h1>
<p class="muted">No aparelho, na tela do app NexumCell, toque em \u201CProblema? Inserir c\xF3digo de remo\xE7\xE3o da loja\u201D e digite o c\xF3digo:</p>
<div class="cod">${cod}</div>
<ol><li>Toque em <b>Remover</b> no aparelho.</li><li>A trava sai e o app se desinstala.</li><li>Depois, reinstale a trava (QR ou cabo USB) para refazer a venda.</li></ol>
<p class="muted">C\xF3digo v\xE1lido s\xF3 hoje. D\xFAvidas: fale com o Dono/Suporte Nexum.</p>`}</div></body></html>`;
}
async function handler29(req, res) {
  if (cors(req, res)) return;
  if (!SEG()) return res.status(500).json({ erro: "MESTRE_REMOCAO n\xE3o configurado no servidor." });
  if (req.method === "GET") {
    res.setHeader("content-type", "text/html; charset=utf-8");
    if (!await conferirLink(req.query.t)) return res.status(410).send(pagina(null, "Link expirado ou inv\xE1lido. Pe\xE7a um novo ao Dono/Suporte."));
    return res.status(200).send(pagina(await codigoDoDia(), null));
  }
  if (req.method !== "POST") return res.status(405).end();
  await exigirEquipe(req, ["DONO", "SUPORTE"]);
  const acao = (req.body || {}).acao || "codigo";
  if (acao === "link") {
    const exp = Date.now() + 3 * 3600 * 1e3;
    return res.status(200).json({ token: await assinarLink(exp), expira: exp });
  }
  return res.status(200).json({ codigo: await codigoDoDia(), dia: diaSP() });
}

// api/lead.js
init_base();
init_brevo();
var txt4 = (s, n) => String(s ?? "").replace(/[<>]/g, "").trim().slice(0, n || 120);
var dig4 = (s) => String(s || "").replace(/\D/g, "");
var sha4 = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
var SOBRE = `Voc\xEA \xE9 o consultor virtual do site de vendas da NexumCell para LOJISTAS (lojas de celular) que querem vender celular parcelado no credi\xE1rio.
Fatos que voc\xEA pode usar:
- A NexumCell d\xE1 \xE0 loja os sistemas (portal do vendedor, do gerente e do dono, app do cliente) e a trava do aparelho, que limita fun\xE7\xF5es do celular em caso de atraso e libera quando o cliente paga.
- A an\xE1lise de cr\xE9dito \xE9 pr\xF3pria, sem consulta ao SPC/Serasa, ent\xE3o a loja vende para quem os bancos recusam.
- O cliente paga as parcelas por Pix ou boleto pelo app; a cobran\xE7a tem r\xE9gua de avisos e a equipe NexumCell acompanha os atrasos.
- O cadastro da loja \xE9 feito no pr\xF3prio site (matriz e filiais) e a loja recebe treinamento em v\xEDdeo para vendedores e gerentes.
- Pre\xE7os: h\xE1 mensalidade por loja e licen\xE7a por venda. NUNCA diga valores: pe\xE7a para a pessoa ver a se\xE7\xE3o "Planos" do site ou falar com um consultor.
Regras: responda em portugu\xEAs do Brasil (ou em espanhol se a pessoa escrever em espanhol), no m\xE1ximo 3 frases, sem emojis. N\xE3o prometa aprova\xE7\xE3o, lucro, prazos ou condi\xE7\xF5es que n\xE3o est\xE3o acima. Se n\xE3o souber, diga que um consultor responde. Quando a pessoa mostrar interesse (quer cadastrar, quer pre\xE7o, quer conversar, quer demonstra\xE7\xE3o), convide a deixar nome da loja, cidade e WhatsApp e marque pedirContato=true.
Responda em JSON: {"resposta":"...","pedirContato":true|false}`;
async function handler30(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "M\xE9todo n\xE3o permitido" });
  try {
    const b = req.body || {};
    if (b.acao === "chat") {
      const ip = String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || "x").split(",")[0].trim(), hora = (/* @__PURE__ */ new Date()).toISOString().slice(0, 13);
      const ref = db.collection("siteChat").doc(await sha4(ip + hora)), c = (await ref.get()).data() || {};
      if ((c.n || 0) >= 25) return res.status(429).json({ erro: "Muitas mensagens. Deixe seu WhatsApp que um consultor responde." });
      await ref.set({ n: (c.n || 0) + 1, em: Date.now() }, { merge: true });
      const ms = (Array.isArray(b.mensagens) ? b.mensagens : []).slice(-10).map((m) => ({ role: m.de === "nexum" ? "assistant" : "user", content: txt4(m.t, 600) })).filter((m) => m.content);
      if (!ms.length || ms[ms.length - 1].role !== "user") return res.status(400).json({ erro: "Escreva a sua pergunta" });
      let extra = "";
      try {
        extra = String((await db.collection("config").doc("crm").get()).data()?.iaSite || "").slice(0, 2e3);
      } catch (e) {
      }
      const t = await groq([{ role: "system", content: SOBRE + (extra ? "\n\nInforma\xE7\xF5es do dono:\n" + extra : "") }, ...ms], { temperatura: 0.3, max: 300, json: true });
      let j = {};
      try {
        j = JSON.parse(t);
      } catch (e) {
        j = { resposta: t, pedirContato: false };
      }
      return res.json({ resposta: txt4(j.resposta, 800) || "Um consultor da NexumCell pode te ajudar. Deixe seu WhatsApp.", pedirContato: !!j.pedirContato });
    }
    const whatsapp = dig4(b.whatsapp), u = b.utm || {};
    const demo = b.demo && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(b.demo.quando || "")) ? { quando: String(b.demo.quando), confirmado: false } : null;
    const lead = {
      nome: txt4(b.nome, 80),
      loja: txt4(b.loja, 80),
      cidade: txt4(b.cidade, 80),
      whatsapp,
      mensagem: txt4(b.mensagem, 1500),
      origem: txt4(b.origem, 40) || "site",
      status: "NOVO",
      criadoEm: Date.now(),
      ...demo ? { demo } : {},
      ...u.source || u.campaign ? { utm: { source: txt4(u.source, 60), medium: txt4(u.medium, 60), campaign: txt4(u.campaign, 80), pagina: txt4(u.pagina, 120) } } : {},
      historico: [{ em: Date.now(), status: "NOVO", obs: demo ? `Pediu demonstra\xE7\xE3o para ${demo.quando.replace("T", " \xE0s ").split("-").reverse().join("/")}` : "Veio pelo site de vendas" }]
    };
    if (!whatsapp && !lead.loja && !lead.nome) return res.status(400).json({ erro: "Informe ao menos o WhatsApp ou o nome da loja." });
    const id = "lead_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
    await db.collection("leads").doc(id).set({ id, ...lead });
    if (demo && brevoLigado() && process.env.DONO_EMAIL) {
      const [d, h] = demo.quando.split("T");
      await enviarEmail({ para: process.env.DONO_EMAIL, assunto: `Demonstra\xE7\xE3o agendada: ${lead.loja || lead.nome} (${d.split("-").reverse().join("/")} \xE0s ${h})`, titulo: "Nova demonstra\xE7\xE3o pelo site", texto: `${lead.nome || ""} \xB7 ${lead.loja || ""} \xB7 ${lead.cidade || ""}
WhatsApp: ${whatsapp}
Quando: ${d.split("-").reverse().join("/")} \xE0s ${h}

O lead est\xE1 no CRM, no funil comercial. Confirme o hor\xE1rio pelo WhatsApp.` }).catch(() => {
      });
    }
    return res.status(200).json({ ok: true, id });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/ouvidoria.js
init_base();
init_brevo();
var PRAZO_UTEIS = 10;
var soD4 = (s) => String(s || "").replace(/\D/g, "");
var txt5 = (s, n) => String(s || "").replace(/[<>]/g, "").trim().slice(0, n);
var erro16 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var TIPOS2 = ["RECLAMACAO", "DENUNCIA", "SUGESTAO", "ELOGIO", "LGPD"];
// dez/2026: o prazo pula sábados, domingos e feriados nacionais (fixos e os que dependem da Páscoa)
var FERIADOS_FIXOS = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
function pascoaUTC(a) {
  const b = a % 19, c = Math.floor(a / 100), d = a % 100, e = Math.floor(c / 4), f = c % 4, g = Math.floor((c + 8) / 25), h = Math.floor((c - g + 1) / 3);
  const i = (19 * b + c - e - h + 15) % 30, k = Math.floor(d / 4), l = d % 4, m = (32 + 2 * f + 2 * k - i - l) % 7, n = Math.floor((b + 11 * i + 22 * m) / 451);
  const mes = Math.floor((i + m - 7 * n + 114) / 31), dia = (i + m - 7 * n + 114) % 31 + 1;
  return Date.UTC(a, mes - 1, dia);
}
function feriadoNacional(iso) {
  if (FERIADOS_FIXOS.includes(String(iso).slice(5, 10))) return true;
  const p = pascoaUTC(+String(iso).slice(0, 4)), t = Date.parse(String(iso).slice(0, 10) + "T00:00:00Z");
  return [-48, -47, -2, 60].some((k) => p + k * 864e5 === t);
}
function maisUteis(d, n) {
  const br = new Date(new Date(d).getTime() - 3 * 36e5);
  let t = Date.UTC(br.getUTCFullYear(), br.getUTCMonth(), br.getUTCDate());
  while (n > 0) {
    t += 864e5;
    const x = new Date(t), iso = x.toISOString().slice(0, 10);
    if (x.getUTCDay() !== 0 && x.getUTCDay() !== 6 && !feriadoNacional(iso)) n--;
  }
  return new Date(t).toISOString().slice(0, 10);
}
function cpfOk5(c) {
  c = soD4(c);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (let t = 9; t < 11; t++) {
    let s = 0;
    for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i);
    if (s * 10 % 11 % 10 !== +c[t]) return false;
  }
  return true;
}
// dez/2026: anexos (print, comprovante) guardados na coleção ouvidoriaAnexos, que só o servidor lê e grava
var OUV_ANEXO_MAX = 9e5, OUV_ANEXOS_POR_ENVIO = 3;
var ouvLink = (protocolo) => URL_CLIENTE + "ouvidoria.html?p=" + encodeURIComponent(protocolo);
var ouvDataBr = (iso) => String(iso || "").slice(0, 10).split("-").reverse().join("/");
async function ouvSalvarAnexos(protocolo, lista, por) {
  const l = Array.isArray(lista) ? lista : [];
  if (l.length > OUV_ANEXOS_POR_ENVIO) throw erro16(`Mande at\xE9 ${OUV_ANEXOS_POR_ENVIO} arquivos por vez.`);
  const ok = l.map((a) => {
    const data = String(a?.data || ""), m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/.exec(data);
    if (!m) throw erro16("Arquivo inv\xE1lido. Mande foto (JPG ou PNG) ou PDF.");
    if (data.length > OUV_ANEXO_MAX) throw erro16("Arquivo grande demais. Cada arquivo pode ter at\xE9 600 KB.");
    return { nome: txt5(a.nome, 80).replace(/[\\/:*?"|]/g, "_") || (m[1] === "application/pdf" ? "arquivo.pdf" : "foto.jpg"), tipo: m[1], data };
  });
  const out = [];
  for (const a of ok) {
    const id = protocolo + "-" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    const tam = Math.round((a.data.length - a.data.indexOf(",") - 1) * 3 / 4);
    await db.collection("ouvidoriaAnexos").doc(id).set({ protocolo, nome: a.nome, tipo: a.tipo, tam, data: a.data, por, em: Date.now() });
    out.push({ id, nome: a.nome, tipo: a.tipo, tam });
  }
  return out;
}
async function ouvDoCliente(b) {
  const ref = db.collection("ouvidoria").doc(txt5(b.protocolo, 20).toUpperCase()), p = (await ref.get()).data();
  if (!p || String(p.cpf || "").slice(-4) !== soD4(b.cpfFim) || soD4(b.cpfFim).length !== 4) throw erro16("Protocolo n\xE3o encontrado. Confira o n\xFAmero e os 4 \xFAltimos d\xEDgitos do CPF.", 404);
  return { ref, p };
}
function ouvRespostas(p) {
  if (Array.isArray(p.respostas) && p.respostas.length) return p.respostas.map((r) => ({ em: r.em, texto: r.texto }));
  return p.resposta ? [{ em: p.respondidoEm || p.em, texto: p.resposta }] : [];
}
async function handler31(req, res) {
  if (cors(req, res)) return;
  try {
    const b = req.body || {};
    if (b.acao === "abrir") {
      const cpf = soD4(b.cpf), nome = txt5(b.nome, 100), relato = txt5(b.relato, 4e3), tipo = TIPOS2.includes(b.tipo) ? b.tipo : "RECLAMACAO";
      if (nome.length < 3) throw erro16("Informe o seu nome.");
      if (!cpfOk5(cpf)) throw erro16("CPF inv\xE1lido.");
      if (relato.length < 15) throw erro16("Conte o que aconteceu (pelo menos 15 letras).");
      if (soD4(b.telefone).length < 10 && !/@/.test(b.email || "")) throw erro16("Informe um WhatsApp ou e-mail para a resposta.");
      const ini = Date.now() - 864e5, doDia = (await db.collection("ouvidoria").where("cpf", "==", cpf).get()).docs.filter((d) => (d.data().em || 0) >= ini).length;
      if (doDia >= 3) throw erro16("Voc\xEA j\xE1 abriu protocolos hoje. Aguarde a resposta.", 429);
      const protocolo = "OUV" + (/* @__PURE__ */ new Date()).toISOString().slice(2, 10).replace(/-/g, "") + String(Math.floor(Math.random() * 1e5)).padStart(5, "0");
      const anexos = await ouvSalvarAnexos(protocolo, b.anexos, "Cliente");
      const doc = { protocolo, cpf, nome, telefone: soD4(b.telefone).slice(0, 13), email: txt5(b.email, 120), tipo, assunto: txt5(b.assunto, 120), relato, anexos, status: "ABERTO", em: Date.now(), prazo: maisUteis(/* @__PURE__ */ new Date(), PRAZO_UTEIS), historico: [{ em: Date.now(), por: "Cliente", obs: "Protocolo aberto" }], ip: req.headers["cf-connecting-ip"] || "" };
      await db.collection("ouvidoria").doc(protocolo).set(doc);
      try {
        if (brevoLigado() && process.env.DONO_EMAIL) await enviarEmail({ para: process.env.DONO_EMAIL, assunto: `Ouvidoria ${protocolo}: ${tipo.toLowerCase()} de ${nome}`, titulo: "Novo protocolo na ouvidoria", texto: `${nome} (CPF final ${cpf.slice(-3)})
Tipo: ${tipo}
Assunto: ${doc.assunto}

${relato}
${anexos.length ? `
Arquivos: ${anexos.map((a) => a.nome).join(", ")} (veja no CRM)
` : ""}
Prazo de resposta: ${ouvDataBr(doc.prazo)}` });
      } catch (e) {
      }
      // e-mail de confirmação para o cliente, com o número do protocolo e o prazo
      let emailConfirmacao = false;
      if (/@/.test(doc.email) && brevoLigado()) {
        try {
          await enviarEmail({ para: doc.email, assunto: `Ouvidoria NexumCell \xB7 protocolo ${protocolo} recebido`, titulo: "Recebemos o seu protocolo", texto: `Ol\xE1, ${nome.split(" ")[0]}!

Recebemos o seu registro na Ouvidoria NexumCell.

Protocolo: ${protocolo}
Assunto: ${doc.assunto || "—"}
Resposta at\xE9: ${ouvDataBr(doc.prazo)} (10 dias \xFAteis)

Guarde este n\xFAmero. Para acompanhar, mandar mais informa\xE7\xF5es ou arquivos, abra:
${ouvLink(protocolo)}
e informe os 4 \xFAltimos d\xEDgitos do seu CPF.

Ouvidoria NexumCell`, responderPara: process.env.EMAIL_OUVIDORIA || void 0 });
          emailConfirmacao = true;
          await db.collection("ouvidoria").doc(protocolo).set({ confirmacaoPorEmail: true }, { merge: true });
        } catch (e) {
          console.error("ouvidoria confirma\xE7\xE3o", e.message);
        }
      }
      return res.json({ protocolo, prazo: doc.prazo, emailConfirmacao });
    }
    if (b.acao === "consultar") {
      const { p } = await ouvDoCliente(b);
      return res.json({ protocolo: p.protocolo, status: p.status, prazo: p.prazo, tipo: p.tipo, assunto: p.assunto, em: p.em, resposta: p.resposta || "", respondidoEm: p.respondidoEm || null, relato: p.relato || "", anexos: (p.anexos || []).map((a) => ({ nome: a.nome })), respostas: ouvRespostas(p), complementos: (p.complementos || []).map((c) => ({ em: c.em, texto: c.texto, anexos: (c.anexos || []).map((a) => ({ nome: a.nome })) })), avaliacao: p.avaliacao ? { nota: p.avaliacao.nota, comentario: p.avaliacao.comentario || "", em: p.avaliacao.em } : null, podeComplementar: p.status !== "ENCERRADO" && (p.complementos || []).length < 10, podeAvaliar: !p.avaliacao && !!(p.resposta || (p.respostas || []).length) });
    }
    // dez/2026: o cliente manda mais informações ou arquivos no mesmo protocolo
    if (b.acao === "complementar") {
      const { ref, p } = await ouvDoCliente(b);
      if (p.status === "ENCERRADO") throw erro16("Este protocolo foi encerrado. Se o problema continuar, abra um novo protocolo.");
      if ((p.complementos || []).length >= 10) throw erro16("Este protocolo j\xE1 recebeu muitos complementos. Aguarde a resposta da Ouvidoria.", 429);
      const texto = txt5(b.texto, 2e3);
      if (texto.length < 5 && !(Array.isArray(b.anexos) && b.anexos.length)) throw erro16("Escreva o que quer acrescentar ou escolha um arquivo.");
      const anexos = await ouvSalvarAnexos(p.protocolo, b.anexos, "Cliente"), agora = Date.now();
      const status = p.status === "RESPONDIDO" ? "EM_ANALISE" : p.status;
      await ref.set({ status, complementoEm: agora, complementos: [...p.complementos || [], { em: agora, texto, anexos }], historico: [...p.historico || [], { em: agora, por: "Cliente", obs: "COMPLEMENTO" + (texto ? ": " + texto.slice(0, 200) : "") + (anexos.length ? ` (${anexos.length} arquivo(s))` : "") }] }, { merge: true });
      try {
        if (brevoLigado() && process.env.DONO_EMAIL) await enviarEmail({ para: process.env.DONO_EMAIL, assunto: `Ouvidoria ${p.protocolo}: o cliente mandou mais informa\xE7\xF5es`, titulo: "Complemento na ouvidoria", texto: `${p.nome} acrescentou ao protocolo ${p.protocolo}:

${texto || "(s\xF3 arquivos)"}
${anexos.length ? `
Arquivos: ${anexos.map((a) => a.nome).join(", ")} (veja no CRM)
` : ""}
Prazo de resposta: ${ouvDataBr(p.prazo)}` });
      } catch (e) {
      }
      return res.json({ ok: true, status });
    }
    // dez/2026: pesquisa de satisfação depois da resposta (1 a 5)
    if (b.acao === "avaliar") {
      const { ref, p } = await ouvDoCliente(b);
      if (!(p.resposta || (p.respostas || []).length)) throw erro16("Voc\xEA poder\xE1 avaliar depois que a Ouvidoria responder.");
      if (p.avaliacao) throw erro16("Este protocolo j\xE1 foi avaliado. Obrigado!");
      const nota = Math.round(+b.nota);
      if (!(nota >= 1 && nota <= 5)) throw erro16("Escolha uma nota de 1 a 5.");
      const comentario = txt5(b.comentario, 500), agora = Date.now();
      await ref.set({ avaliacao: { nota, comentario, em: agora }, historico: [...p.historico || [], { em: agora, por: "Cliente", obs: `AVALIACAO: ${nota} de 5` + (comentario ? " \xB7 " + comentario.slice(0, 200) : "") }] }, { merge: true });
      return res.json({ ok: true });
    }
    // dez/2026: o SOLUTION abriu o protocolo no CRM (marca "Em análise" e tira o aviso de mensagem nova)
    if (b.acao === "visto") {
      const eu = await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE"]);
      const ref = db.collection("ouvidoria").doc(txt5(b.protocolo, 20)), p = (await ref.get()).data();
      if (!p) throw erro16("Protocolo n\xE3o encontrado", 404);
      const agora = Date.now(), muda = p.status === "ABERTO";
      await ref.set({ vistoEm: agora, ...muda ? { status: "EM_ANALISE", historico: [...p.historico || [], { em: agora, por: eu.nome, obs: "EM_ANALISE" }] } : {} }, { merge: true });
      return res.json({ ok: true, status: muda ? "EM_ANALISE" : p.status });
    }
    // dez/2026: o SOLUTION abre um arquivo que o cliente mandou
    if (b.acao === "anexo") {
      await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE"]);
      const prot = txt5(b.protocolo, 20), id = txt5(b.id, 80);
      if (!prot || !id.startsWith(prot + "-")) throw erro16("Arquivo n\xE3o encontrado", 404);
      const a = (await db.collection("ouvidoriaAnexos").doc(id).get()).data();
      if (!a || a.protocolo !== prot) throw erro16("Arquivo n\xE3o encontrado", 404);
      return res.json({ nome: a.nome, tipo: a.tipo, data: a.data });
    }
    if (b.acao === "responder") {
      const eu = await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE"]);
      const ref = db.collection("ouvidoria").doc(txt5(b.protocolo, 20)), p = (await ref.get()).data();
      if (!p) throw erro16("Protocolo n\xE3o encontrado", 404);
      const status = ["EM_ANALISE", "RESPONDIDO", "ENCERRADO"].includes(b.status) ? b.status : "RESPONDIDO", resposta = txt5(b.resposta, 4e3);
      let porEmail = false;
      if (resposta && b.email !== false && /@/.test(p.email || "") && brevoLigado()) {
        try {
          await enviarEmail({ para: p.email, assunto: `Ouvidoria NexumCell \xB7 protocolo ${p.protocolo}`, titulo: "Resposta da Ouvidoria", texto: `Ol\xE1, ${String(p.nome || "").split(" ")[0]}!

${resposta}

Protocolo: ${p.protocolo}
Situa\xE7\xE3o: ${status === "ENCERRADO" ? "encerrado" : status === "EM_ANALISE" ? "em an\xE1lise" : "respondido"}

Para ver o protocolo, mandar mais informa\xE7\xF5es ou avaliar esta resposta de 1 a 5, abra:
${ouvLink(p.protocolo)}
e informe os 4 \xFAltimos d\xEDgitos do seu CPF.

Ouvidoria NexumCell`, responderPara: process.env.EMAIL_OUVIDORIA || void 0 });
          porEmail = true;
        } catch (e) {
          console.error("ouvidoria e-mail", e.message);
        }
      }
      const agora = Date.now();
      await ref.set({ status, ...resposta ? { resposta, respondidoEm: agora, respondidoPor: eu.nome, respostaPorEmail: porEmail, respostas: [...p.respostas || [], { em: agora, por: eu.nome, texto: resposta, porEmail }] } : {}, vistoEm: agora, historico: [...p.historico || [], { em: agora, por: eu.nome, obs: status + (resposta ? ": " + resposta.slice(0, 200) : "") + (porEmail ? " (enviado por e-mail)" : "") }] }, { merge: true });
      return res.json({ ok: true, porEmail });
    }
    throw erro16("a\xE7\xE3o inv\xE1lida");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/email-atendimento.js
init_base();
init_brevo();
var txt6 = (s, n) => String(s ?? "").replace(/\r/g, "").trim().slice(0, n);
var erro17 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var baseAssunto = (a) => String(a || "").replace(/^\s*((re|res|fw|fwd|enc|rv)\s*:\s*)+/i, "").trim().toLowerCase().slice(0, 160);
var MAX_MSGS = 120;
function enderecos(x) {
  return (Array.isArray(x) ? x : x ? [x] : []).map((e) => typeof e === "string" ? { Address: e } : e || {}).map((e) => ({ email: String(e.Address || e.address || e.email || "").trim().toLowerCase(), nome: txt6(e.Name || e.name, 100) })).filter((e) => /@/.test(e.email));
}
async function receber(it) {
  const de = enderecos(it.From || it.from)[0];
  if (!de) return null;
  const para = enderecos(it.To || it.to).map((e) => e.email);
  const assunto = txt6(it.Subject || it.subject || "(sem assunto)", 200);
  const corpo = txt6(it.ExtractedMarkdownMessage || it.RawTextBody || it.text || String(it.RawHtmlBody || "").replace(/<[^>]+>/g, " "), 8e3);
  const ouv = process.env.EMAIL_OUVIDORIA ? para.includes(String(process.env.EMAIL_OUVIDORIA).toLowerCase()) : para.some((e) => /ouvidoria/.test(e)) || /ouvidoria/i.test(assunto);
  const agora = Date.now(), msg = { de: "cliente", t: corpo || "(e-mail sem texto)", em: agora, anexos: (it.Attachments || []).map((a) => txt6(a.Name || a.name, 120)).filter(Boolean).slice(0, 10), messageId: txt6(it.MessageId, 200) };
  const abertos = (await db.collection("emails").where("de", "==", de.email).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => c.assuntoBase === baseAssunto(assunto) && c.status !== "ENCERRADO").sort((a, b) => b.atualizadoEm - a.atualizadoEm);
  if (abertos[0]) {
    const c = abertos[0];
    await db.collection("emails").doc(c.id).set({ msgs: [...c.msgs || [], msg].slice(-MAX_MSGS), status: "ABERTO", naoLido: true, atualizadoEm: agora }, { merge: true });
    return c.id;
  }
  const protocolo = (ouv ? "OUV" : "SAC") + new Date(agora - 3 * 36e5).toISOString().slice(2, 10).replace(/-/g, "") + String(Math.floor(Math.random() * 1e5)).padStart(5, "0");
  await db.collection("emails").doc(protocolo).set({
    protocolo,
    canal: "email",
    tipo: ouv ? "OUVIDORIA" : "SAC",
    de: de.email,
    nome: de.nome || de.email.split("@")[0],
    para,
    assunto,
    assuntoBase: baseAssunto(assunto),
    status: "ABERTO",
    naoLido: true,
    criadoEm: agora,
    atualizadoEm: agora,
    msgs: [msg]
  });
  return protocolo;
}
async function handler32(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {};
    if (b.acao === "responder") {
      const eu = await exigirEquipe(req, ["DONO", "SUPORTE", "FINANCEIRO"]);
      if (!brevoLigado()) throw erro17("O envio de e-mail (Brevo) n\xE3o est\xE1 ligado no servidor.", 503);
      const ref = db.collection("emails").doc(txt6(b.id, 40)), c = (await ref.get()).data();
      if (!c) throw erro17("Conversa n\xE3o encontrada.", 404);
      const texto = txt6(b.texto, 6e3);
      if (texto.length < 2) throw erro17("Escreva a resposta.");
      const status = ["ABERTO", "RESPONDIDO", "ENCERRADO"].includes(b.status) ? b.status : "RESPONDIDO";
      const setor = c.tipo === "OUVIDORIA" ? "Ouvidoria NexumCell" : "Atendimento NexumCell (SAC)";
      await enviarEmail({
        para: c.de,
        assunto: /^re:/i.test(c.assunto) ? c.assunto : "Re: " + c.assunto,
        titulo: setor,
        texto: `${texto}

${setor}
Protocolo: ${c.protocolo}`,
        responderPara: (c.tipo === "OUVIDORIA" ? process.env.EMAIL_OUVIDORIA : process.env.EMAIL_SAC) || void 0
      });
      const agora = Date.now();
      await ref.set({ msgs: [...c.msgs || [], { de: "equipe", por: eu.nome, t: texto, em: agora }].slice(-MAX_MSGS), status, naoLido: false, resp: { uid: eu.uid, nome: eu.nome }, atualizadoEm: agora, respondidoEm: agora }, { merge: true });
      return res.json({ ok: true });
    }
    const tok2 = String(process.env.EMAIL_ENTRADA_TOKEN || "");
    if (!tok2) throw erro17("Configure EMAIL_ENTRADA_TOKEN no servidor para receber os e-mails.", 503);
    if (String(req.query?.t || "") !== tok2) throw erro17("n\xE3o autorizado", 401);
    const itens = Array.isArray(b.items) ? b.items : [b];
    const ids = [];
    for (const it of itens.slice(0, 20)) {
      const id = await receber(it).catch((e) => {
        console.error("email-entrada", e.message);
        return null;
      });
      if (id) ids.push(id);
    }
    return res.json({ ok: true, recebidos: ids.length });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel concluir agora." });
  }
}

// api/avisar-dono.js
init_base();
init_brevo();
async function handler33(req, res) {
  if (cors(req, res)) return;
  try {
    const eu = await exigirEquipe(req, ["SUPORTE", "FINANCEIRO", "COMERCIAL"]);
    const ref = db.collection("chatDono").doc(eu.uid), c = (await ref.get()).data() || {};
    if ((c.avisadoEm || 0) > Date.now() - 15 * 6e4 || !brevoLigado() || !process.env.DONO_EMAIL) return res.json({ ok: true, enviado: false });
    await ref.set({ avisadoEm: Date.now() }, { merge: true });
    await enviarEmail({
      para: process.env.DONO_EMAIL,
      assunto: `Mensagem de ${eu.nome} (${eu.role.toLowerCase()})`,
      titulo: "Nova mensagem da equipe",
      texto: `${eu.nome} mandou uma mensagem para voc\xEA:

"${String(req.body?.texto || "").slice(0, 300)}"

Responda no Painel do Dono, no bot\xE3o de conversa no canto da tela.`
    });
    return res.json({ ok: true, enviado: true });
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/datacon-metas.js
init_base();
var soD5 = (s) => String(s || "").replace(/\D/g, "");
var limpa = (s, n = 60) => String(s || "").replace(/[^\w\s.\-À-ÿ·]/g, "").trim().slice(0, n);
var idSeguro = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
var n2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
var erro18 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var escopoDatacon = (empresaCodigo, lojaCodigo) => `dc${idSeguro(empresaCodigo)}_${idSeguro(lojaCodigo)}`;
async function hmacHex2(segredo, texto) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function iguaisSeguro(a, b) {
  a = String(a || "");
  b = String(b || "");
  let dif = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) dif |= b.charCodeAt(i) ^ a.charCodeAt(i % (a.length || 1));
  return !dif;
}
// Fase 5: assinatura v2 = HMAC de "v2.ts.id.destino.corpo". O identificador unico faz a mesma mensagem ser aceita uma vez so,
// e o destino dentro do texto assinado impede reaproveitar uma mensagem de uma rota em outra.
// A assinatura antiga (v1) continua aceita enquanto a variavel INTEGRACAO_SO_V2 nao for "1".
async function conferirAssinatura(req, destino = "") {
  const segredo = process.env.DATACON_SEGREDO || "";
  if (segredo.length < 32) throw erro18("Integra\xE7\xE3o DATACON n\xE3o configurada neste servidor (vari\xE1vel DATACON_SEGREDO).", 503);
  const ts = String(req.headers["x-datacon-ts"] || ""), ass = String(req.headers["x-datacon-assinatura"] || "");
  if (!/^\d{13}$/.test(ts) || Math.abs(Date.now() - Number(ts)) > 5 * 6e4) throw erro18("Assinatura vencida.", 401);
  const corpoTxt = req.rawBody ?? JSON.stringify(req.body || {});
  const v2 = String(req.headers["x-datacon-assinatura-v2"] || "");
  if (v2) {
    const id = String(req.headers["x-datacon-id"] || ""), dest = String(req.headers["x-datacon-destino"] || "");
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) throw erro18("Identificador da mensagem inv\xE1lido.", 401);
    if (destino && dest !== destino) throw erro18("Mensagem assinada para outro destino.", 401);
    if (!iguaisSeguro(v2, await hmacHex2(segredo, `v2.${ts}.${id}.${dest}.${corpoTxt}`))) throw erro18("Assinatura inv\xE1lida.", 401);
    req.integracao = { versao: 2, id, destino: dest };
    const marca = db.collection("integracaoIds").doc(id);
    const repetida = await db.runTransaction(async (tx) => {
      if ((await tx.get(marca)).exists) return true;
      tx.set(marca, { rota: dest, em: Date.now(), expiraEm: new Date(Date.now() + 2 * 864e5) });
      return false;
    });
    if (repetida) req.integracao.repetida = true;
    return;
  }
  if (process.env.INTEGRACAO_SO_V2 === "1") throw erro18("Este servidor s\xF3 aceita a assinatura nova (vers\xE3o 2).", 401);
  if (!iguaisSeguro(ass, await hmacHex2(segredo, `${ts}.${corpoTxt}`))) throw erro18("Assinatura inv\xE1lida.", 401);
  req.integracao = { versao: 1 };
}
// 13/12: realizado de uma loja vindo do DATACON por produto (ap aparelhos, seg seguros, cap capas, pel películas, acs outros acessórios, tot tudo),
// em unidades (Qtd) e em R$ (Rs). Os campos antigos continuam, para os planos que ainda usam as fontes sis_.
function mmAutoDeProdutos(x) {
  const g = (k) => Number(x && x[k]) || 0, o = {};
  for (const p of ["ap", "seg", "cap", "pel", "acs", "tot"]) { o[p + "Qtd"] = Math.max(0, Math.round(g(p + "Qtd") * 100) / 100); o[p + "Rs"] = n2(g(p + "Rs")); }
  return { aparelhos: Math.round(o.apQtd), faturamento: o.apRs, capas: Math.round(o.capQtd), peliculas: Math.round(o.pelQtd), acessorios: n2(o.capRs + o.pelRs + o.acsRs + o.segRs), fatTotal: o.totRs, ...o };
}
var mmTemVenda = (x) => !!x && (Number(x.totQtd) > 0 || Number(x.totRs) > 0);
async function handler34(req, res) {
  res.setHeader("access-control-allow-origin", "*");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    if (req.method !== "POST") throw erro18("Use POST.", 405);
    await conferirAssinatura(req, "datacon-metas");
    if (req.integracao?.repetida) return res.json({ ok: true, repetido: true });
    const b = req.body || {};
    if (b.acao === "ping") return res.json({ ok: true, servidor: "NexumCell \xB7 Minhas Metas" });
    // 13/12: o Minhas Metas passou para o DATACON. O DATACON pede uma vez o que já estava aqui desta empresa (só leitura; nada é apagado).
    if (b.acao === "exportar") {
      const cod = idSeguro(b.empresaCodigo);
      if (!cod) throw erro18("C\xF3digo da empresa n\xE3o informado.");
      const pre = `dc${cod}_`, faixa = (c) => db.collection(c).where("escopo", ">=", pre).where("escopo", "<", pre + "\uF8FF").get();
      const lista = (s) => s.docs.map((d) => { const { expiraEm, ...x } = d.data() || {}; return { id: d.id, ...x }; }).filter((x) => String(x.escopo || "").startsWith(pre));
      const mesHoje = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 7), [ano, mm] = mesHoje.split("-").map(Number), mesAnt = new Date(Date.UTC(ano, mm - 2, 1)).toISOString().slice(0, 7);
      const [esc, pl, ps, cp, fc, dr] = await Promise.all(["metasEscopos", "metasPlano", "metasPessoas", "metasCampanhas", "metasFechamento", "metasDiario"].map(faixa));
      return res.json({ ok: true, escopos: lista(esc), planos: lista(pl), pessoas: lista(ps), campanhas: lista(cp), fechamentos: lista(fc), diario: lista(dr).filter((f) => f.mes === mesHoje || f.mes === mesAnt) });
    }
    const mes = String(b.mes || ""), cod = idSeguro(b.empresaCodigo), empresaNome = limpa(b.empresaNome, 80) || "Empresa DATACON";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw erro18("M\xEAs inv\xE1lido.");
    if (!cod) throw erro18("C\xF3digo da empresa n\xE3o informado.");
    // Fase 4: envios fora de ordem (um envio mais velho chegando depois de um mais novo) não sobrescrevem dados novos
    const gerado = Number(b.enviadoEm) || Number(req.headers["x-datacon-ts"]) || Date.now();
    const marca = db.collection("metasEnvios").doc(`${cod}_${mes}`);
    const velho = await db.runTransaction(async (tx) => {
      const ult = Number(((await tx.get(marca)).data() || {}).ultimo) || 0;
      if (ult > gerado) return true;
      tx.set(marca, { ultimo: gerado, em: Date.now() }, { merge: true });
      return false;
    });
    if (velho) return res.json({ ok: true, ignorado: true, gravados: 0, escopos: 0 });
    const lojas = (Array.isArray(b.lojas) ? b.lojas : []).slice(0, 200).map((l) => ({ id: String(l.id || ""), codigo: idSeguro(l.codigo || l.id), nome: limpa(l.nome, 60) || "Loja" })).filter((l) => l.id && l.codigo);
    if (!lojas.length) return res.json({ ok: true, gravados: 0, escopos: 0 });
    const porId = Object.fromEntries(lojas.map((l) => [l.id, l]));
    const agora = Date.now(), auto = {}, autoAnt = {}, pessoasPorEscopo = {}, lote = db.batch();
    for (const l of lojas) {
      const esc = escopoDatacon(cod, l.codigo);
      auto[esc] = {};
      autoAnt[esc] = {};
      pessoasPorEscopo[esc] = [];
      lote.set(db.collection("metasEscopos").doc(esc), { escopo: esc, origem: "DATACON", empresa: String(b.empresa || ""), empresaCodigo: cod, empresaNome, lojaId: l.id, lojaCodigo: l.codigo, lojaNome: l.nome, nome: `${empresaNome} \xB7 ${l.nome}`, atualizadoEm: agora }, { merge: true });
    }
    let gravados = 0;
    const todosEscopos = lojas.map((l) => escopoDatacon(cod, l.codigo)), logins = {}, semLojaNomes = [];
    const donos = (Array.isArray(b.donos) ? b.donos : []).slice(0, 50).map((d) => ({ ...d, papel: "ADMIN" }));
    for (const p of [...donos, ...(Array.isArray(b.pessoas) ? b.pessoas : []).slice(0, 2e3)]) {
      const cpf = soD5(p.cpf), dcUid = String(p.uid || "").replace(/[^\w-]/g, "").slice(0, 100);
      const cargo = p.papel === "ADMIN" ? "DONO" : p.papel === "GERENTE" ? "GERENTE" : "VENDEDOR";
      // 13/12: com as vendas loja a loja (porLoja), quem vendeu numa loja que não é a dele também entra nela, com o que vendeu ali
      const porLoja = p.porLoja && typeof p.porLoja === "object" ? p.porLoja : null;
      // 13/12: o gerente é gerente só das lojas do cadastro dele no DATACON; a meta dele é a soma dos vendedores dessas lojas.
      // Gerente sem loja no cadastro não vira gerente de todas: conta como vendedor só onde vendeu e fica na lista semLoja
      const lojasDele = (Array.isArray(p.lojas) ? p.lojas.map(String) : []).filter((id) => porId[id]);
      const semLoja = cargo === "GERENTE" && !lojasDele.length;
      if (semLoja) semLojaNomes.push(limpa(p.nome, 80) || "Gerente");
      const proprias = new Set(semLoja ? [] : Array.isArray(p.lojas) && p.lojas.length ? p.lojas : lojas.map((l) => l.id));
      const ids = [...new Set([...proprias, ...(porLoja && cargo !== "DONO" ? Object.keys(porLoja).filter((id) => mmTemVenda(porLoja[id])) : [])])].filter((id) => porId[id]);
      // o dono (ADMIN no DATACON) configura as metas de todas as lojas e n\xE3o entra na equipe medida
      const escs = cargo === "DONO" ? todosEscopos : ids.map((id) => escopoDatacon(cod, porId[id].codigo));
      // só ganha o login quem o Admin Master liberou no DATACON (aprovado); quem não foi liberado continua contando na equipe
      if (dcUid && (escs.length || semLoja) && p.aprovado !== false) logins[dcUid] = { papel: semLoja ? "VENDEDOR" : cargo, escopos: escs, semLoja, nome: limpa(p.nome, 80), cpf: cpf.length === 11 ? cpf : "", matricula: limpa(p.matricula, 12) };
      if (cargo === "DONO" || cpf.length !== 11) continue;
      const conv = p.vendasQtd !== void 0 || p.perdidas !== void 0;
      ids.forEach((id, i) => {
        const esc = escopoDatacon(cod, porId[id].codigo);
        // numa loja que não é a dele, o gerente conta só as próprias vendas (como vendedor), sem somar a equipe de lá
        pessoasPorEscopo[esc].push({ cpf, nome: limpa(p.nome, 80), cargo: proprias.has(id) ? cargo : "VENDEDOR", dcUid });
        // a conversão (orçamentos) não é por loja: vai na primeira loja da pessoa
        const cv = conv ? { vendas: i === 0 ? Math.max(0, Math.round(Number(p.vendasQtd) || 0)) : 0, perdidas: i === 0 ? Math.max(0, Math.round(Number(p.perdidas) || 0)) : 0 } : {};
        if (porLoja) {
          auto[esc][cpf] = { ...mmAutoDeProdutos(porLoja[id]), ...cv, em: agora };
          if (p.anteriorPorLoja && typeof p.anteriorPorLoja === "object") autoAnt[esc][cpf] = mmAutoDeProdutos(p.anteriorPorLoja[id]);
        } else auto[esc][cpf] = i === 0 ? {
          aparelhos: Math.round(Number(p.aparelhos) || 0),
          faturamento: n2(p.aparelhosValor),
          capas: Math.round(Number(p.capas) || 0),
          peliculas: Math.round(Number(p.peliculas) || 0),
          acessorios: n2(p.acessoriosValor),
          fatTotal: n2(p.faturamento),
          ...cv,
          em: agora
        } : { aparelhos: 0, faturamento: 0, capas: 0, peliculas: 0, acessorios: 0, fatTotal: 0, ...cv, em: agora };
      });
      gravados++;
    }
    // quem pode entrar no Minhas Metas com o login do DATACON
    // uma leitura só para saber quem já entrou (metasAcesso desta empresa), e tudo gravado num lote
    const jaEntrou = new Set(b.empresa ? (await db.collection("metasAcesso").where("empresa", "==", String(b.empresa)).get()).docs.map((d) => d.id) : []);
    for (const [dcUid, l] of Object.entries(logins)) {
      lote.set(db.collection("metasDcLogin").doc(dcUid), { ...l, empresa: String(b.empresa || ""), empresaCodigo: cod, empresaNome, ativo: true, atualizadoEm: agora });
      if (jaEntrou.has("dc_" + dcUid)) lote.set(db.collection("metasAcesso").doc("dc_" + dcUid), { papel: l.papel, gestor: l.papel !== "VENDEDOR", escopos: l.escopos, escopo: l.escopos[0] || "", semLoja: l.semLoja === true, nome: l.nome, cpf: l.cpf, pessoaId: l.cpf && l.escopos[0] ? `${l.escopos[0]}_${l.cpf}` : "", ativo: true }, { merge: true });
    }
    await lote.commit();
    // envio completo: quem saiu do DATACON perde o acesso e sai da equipe
    if (b.completo === true) {
      for (const d of (await db.collection("metasDcLogin").where("empresaCodigo", "==", cod).get()).docs) {
        if (logins[d.id] || d.data().ativo === false) continue;
        await d.ref.set({ ativo: false, atualizadoEm: agora }, { merge: true });
        const ac = db.collection("metasAcesso").doc("dc_" + d.id);
        if ((await ac.get()).exists) await ac.set({ ativo: false, escopos: [], escopo: "" }, { merge: true });
      }
    }
    for (const [esc, ps] of Object.entries(pessoasPorEscopo)) {
      const naLista = new Set(ps.map((p) => p.cpf));
      // 12/12 (2): uma leitura da equipe da loja e as gravações em lote (o plano grátis do Cloudflare aceita 50 chamadas por execução)
      const atuais = new Map((await db.collection("metasPessoas").where("escopo", "==", esc).get()).docs.map((d) => [d.id, d.data()]));
      const ops = [];
      for (const p of ps) {
        const id = `${esc}_${p.cpf}`, ant = atuais.get(id), ref = db.collection("metasPessoas").doc(id);
        if (!ant) {
          const novo = { escopo: esc, cpf: p.cpf, nome: p.nome, cargo: p.cargo, ativo: true, origem: "DATACON", ...p.dcUid ? { dcUid: p.dcUid } : {}, criadoEm: agora, atualizadoEm: agora };
          ops.push([ref, novo]);
          atuais.set(id, novo);
        } else if (ant.origem === "DATACON") {
          ops.push([ref, { nome: p.nome, cargo: p.cargo, ativo: true, ...p.dcUid ? { dcUid: p.dcUid } : {}, atualizadoEm: agora }, { merge: true }]);
          if (ant.uid) ops.push([db.collection("metasAcesso").doc(ant.uid), { gestor: p.cargo === "GERENTE", origem: "DATACON" }, { merge: true }]);
        }
      }
      if (b.completo === true) {
        for (const [id, x] of atuais) if (x.origem === "DATACON" && x.ativo !== false && !naLista.has(x.cpf)) ops.push([db.collection("metasPessoas").doc(id), { ativo: false, atualizadoEm: agora }, { merge: true }]);
      }
      // o mês anterior (mesmo período) só vem no envio completo; no envio da hora da baixa fica o último recebido
      ops.push([db.collection("metasPlano").doc(`${esc}_${mes}`), { escopo: esc, mes, auto: auto[esc], ...Object.keys(autoAnt[esc]).length ? { autoAnt: autoAnt[esc] } : {}, origem: "DATACON", autoEm: agora }, { merge: true }]);
      for (let i = 0; i < ops.length; i += 400) {
        const lt = db.batch();
        for (const [r, v, o] of ops.slice(i, i + 400)) o ? lt.set(r, v, o) : lt.set(r, v);
        await lt.commit();
      }
      // Fase 12: foto do dia das vendas, base das campanhas e do aviso de dias sem venda
      try {
        await mmFoto(esc, mes, auto[esc], agora);
      } catch (e) {
        console.error("metas-foto", e.message);
      }
    }
    return res.json({ ok: true, gravados, escopos: lojas.length, gerentesSemLoja: semLojaNomes.slice(0, 20) });
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// worker/index.js
init_nexum_pay();

// api/datacon-suporte.js
init_base();
var erro19 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var txt7 = (s, n) => String(s ?? "").trim().slice(0, n);
var idDc = (id) => {
  const s = String(id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60);
  if (!s) throw erro19("Chamado sem id.");
  return "dc_" + s;
};
var PAPEL = { ADMIN: "Administrador", GERENTE: "Gerente", VENDEDOR: "Vendedor", CAIXA: "Caixa", SUPORTE: "Suporte interno" };
var daDatacon = (m, nome) => ({
  de: m.de === "user" ? "user" : m.de === "bot" ? "bot" : "atendente",
  t: txt7(m.t, 4e3),
  em: Number(m.em) || Date.now(),
  por: m.de === "user" ? m.por || nome : m.de === "bot" ? "Assistente DATACON" : `${txt7(m.por, 60) || "Equipe"} (DATACON)`,
  dc: true
});
async function abrir(b) {
  const c = b.chamado || {}, ref = db.collection("atendimentos").doc(idDc(c.id)), agora = Date.now();
  const nome = txt7(c.nome, 80) || "Usu\xE1rio DATACON";
  const vindas = (Array.isArray(b.msgs) ? b.msgs : []).filter((m) => m && m.de !== "interno" && m.t).slice(-200).map((m) => daDatacon(m, nome));
  const dados = {
    origem: "DATACON",
    dataconId: String(c.id),
    nome,
    abertoPorNome: nome,
    abertoPor: "datacon:" + String(c.id),
    perfil: `DATACON \xB7 ${PAPEL[c.papel] || txt7(c.papel, 30) || "Usu\xE1rio"}`,
    lojaNome: [txt7(c.empresa, 60), txt7(c.loja, 60)].filter(Boolean).join(" \xB7 "),
    categoria: txt7(c.categoria, 60) || "Suporte DATACON",
    assunto: txt7(c.assunto, 200),
    protocolo: txt7(c.protocolo, 30),
    status: "HUMANO",
    naoLidoSuporte: true,
    naoLidoUser: false,
    atualizadoEm: agora,
    autoAckEm: agora
    // o DATACON já avisou o usuário; sem a mensagem automática "da NexumCell"
  };
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) {
      tx.set(ref, { ...dados, msgs: vindas, criadoEm: agora });
      return;
    }
    const ant = (s.data().msgs || []).map((m) => ({ ...m, dc: true })), ult = Math.max(0, ...ant.filter((m) => m.de === "user").map((m) => +m.em || 0));
    tx.set(ref, { ...dados, msgs: [...ant, ...vindas.filter((m) => m.de === "user" && m.em > ult)].slice(-300), reabertoEm: agora, encerradoAuto: false }, { merge: true });
  });
  return { ok: true, id: ref.id };
}
async function acrescentar(b, msg, extra = {}) {
  const ref = db.collection("atendimentos").doc(idDc(b.id));
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw erro19("Chamado n\xE3o est\xE1 no CRM.", 404);
    const a = s.data();
    tx.set(ref, { ...msg ? { msgs: [...a.msgs || [], msg].slice(-300) } : {}, atualizadoEm: Date.now(), ...extra(a) }, { merge: true });
  });
  return { ok: true };
}
async function avaliar(b) {
  const id = idDc(b.id), ref = db.collection("atendimentos").doc(id), s = await ref.get();
  if (!s.exists) throw erro19("Chamado n\xE3o est\xE1 no CRM.", 404);
  const a = s.data(), nota2 = Math.round(+b.nota);
  if (!(nota2 >= 1 && nota2 <= 5)) throw erro19("Nota inv\xE1lida.");
  const atr = (await db.collection("crmAtrib").doc("portal_" + id).get()).data() || {};
  const nomeAt = atr.nome || [...a.msgs || []].reverse().find((m) => m.de === "atendente" && !m.auto && !m.dc && m.por)?.por || a.concluidoPor || "";
  const pesquisa = { nota: nota2, resolvido: b.resolvido === null || b.resolvido === void 0 ? null : !!b.resolvido, comentario: txt7(b.comentario, 500), em: Date.now(), atendente: nomeAt, atendenteUid: atr.uid || "" };
  await ref.set({ pesquisa, atualizadoEm: Date.now() }, { merge: true });
  await db.collection("crmAvaliacoes").doc("portal_" + id).set({ key: "portal:" + id, nota: nota2, resolvido: pesquisa.resolvido, comentario: pesquisa.comentario, uid: pesquisa.atendenteUid, nome: nomeAt, fila: atr.fila || "suporte", canal: "portal", origem: "DATACON", em: Date.now() }, { merge: true });
  return { ok: true };
}
async function novidades(b) {
  const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 200);
  const snaps = ids.length ? await Promise.all(ids.map((i) => db.collection("atendimentos").doc(idDc(i)).get())) : [];
  return {
    ok: true,
    chamados: snaps.filter((s) => s.exists).map((s) => {
      const a = s.data();
      return { id: a.dataconId, status: a.status, msgs: (a.msgs || []).map((m) => ({ de: m.de, t: m.t || (m.doc?.titulo || m.arquivo?.nome || ""), em: m.em, por: m.por || "", ...m.dc ? { dc: true } : {}, ...m.tipo ? { tipo: m.tipo } : {} })) };
    })
  };
}
async function handler35(req, res) {
  res.setHeader("access-control-allow-origin", "*");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    if (req.method !== "POST") throw erro19("Use POST.", 405);
    await conferirAssinatura(req, "datacon-suporte");
    if (req.integracao?.repetida) return res.json({ ok: true, repetido: true });
    const b = req.body || {};
    switch (b.acao) {
      case "ping":
        return res.json({ ok: true, servidor: "NexumCell \xB7 CRM" });
      case "abrir":
        return res.json(await abrir(b));
      case "mensagem":
        return res.json(await acrescentar(
          b,
          { de: "user", t: txt7(b.texto, 4e3), em: Number(b.em) || Date.now(), por: txt7(b.por, 80), dc: true },
          (a) => ({ naoLidoSuporte: true, ...a.status === "CONCLUIDO" ? { status: "HUMANO", reabertoEm: Date.now(), encerradoAuto: false } : {} })
        ));
      case "equipe":
        return res.json(await acrescentar(b, { de: "atendente", t: txt7(b.texto, 4e3), em: Date.now(), por: `${txt7(b.por, 60) || "Equipe"} (DATACON)`, dc: true }, () => ({})));
      case "concluir":
        return res.json(await acrescentar(b, null, (a) => a.status === "CONCLUIDO" ? {} : { status: "CONCLUIDO", concluidoEm: Date.now(), concluidoPor: `${txt7(b.por, 60) || "DATACON"} (DATACON)` }));
      case "avaliar":
        return res.json(await avaliar(b));
      case "novidades":
        return res.json(await novidades(b));
      default:
        throw erro19("A\xE7\xE3o desconhecida.");
    }
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/atendimento.js
init_base();
init_crm_rotinas();
init_erros();
var ONLINE_MS = 3 * 6e4;
var TMA_PAD = 5;
var erro20 = (m, s = 400) => Object.assign(new Error(m), { status: s });
var DIAS2 = ["domingo", "segunda-feira", "ter\xE7a-feira", "quarta-feira", "quinta-feira", "sexta-feira", "s\xE1bado"];
function horario(cfg, agora = Date.now()) {
  const ini = +(cfg.atendHoraIni ?? 8), fim = +(cfg.atendHoraFim ?? 20), dom = cfg.atendDomingo === "sim";
  const br = new Date(agora - 3 * 36e5), h = br.getUTCHours() + br.getUTCMinutes() / 60, dia = br.getUTCDay();
  const abreNoDia = (d) => d !== 0 || dom;
  const aberto = abreNoDia(dia) && h >= ini && h < fim;
  let proximo = "";
  if (!aberto) {
    if (abreNoDia(dia) && h < ini) proximo = `hoje \xE0s ${ini}h`;
    else {
      let k = 1;
      while (!abreNoDia((dia + k) % 7) && k < 7) k++;
      proximo = k === 1 ? `amanh\xE3 \xE0s ${ini}h` : `${DIAS2[(dia + k) % 7]} \xE0s ${ini}h`;
    }
  }
  return { ini, fim, aberto, proximo, domingo: dom };
}
function onlineDe(pres, fila2, agora = Date.now()) {
  return Object.entries(pres || {}).filter(([, p]) => p && agora - (+p.em || 0) < ONLINE_MS && !/^(off|pausa)/.test(String(p.status || "")) && (p.fila === fila2 || p.fila === "dono")).map(([uid, p]) => ({ uid, nome: p.nome || "", fila: p.fila }));
}
var esperando = (a) => a.status === "HUMANO" && !(a.msgs || []).some((m) => m.de === "atendente" && !m.auto && (+m.em || 0) >= (+a.encaminhadoEm || 0));
async function meu(req, id) {
  const eu = await exigirEquipe(req, ["VENDEDOR", "GERENTE", "DONO"]);
  const ref = db.collection("atendimentos").doc(String(id || "")), s = await ref.get();
  if (!s.exists) throw erro20("Atendimento n\xE3o encontrado", 404);
  const a = s.data();
  if (a.abertoPor !== eu.uid && eu.role !== "DONO") throw erro20("Este atendimento n\xE3o \xE9 seu", 403);
  return { eu, ref, a };
}
async function fila(req, id) {
  const { a } = await meu(req, id);
  const [cfg, crm, pres, atr, lista4] = await Promise.all([
    config(),
    db.collection("config").doc("crm").get().then((s) => s.data() || {}),
    db.collection("plataforma").doc("presencaCrm").get().then((s) => s.data() || {}),
    db.collection("crmAtrib").doc("portal_" + id).get().then((s) => s.data() || {}),
    db.collection("atendimentos").where("status", "==", "HUMANO").get().then((q) => q.docs.map((d) => ({ id: d.id, ...d.data() })))
  ]);
  const escala = Object.fromEntries((crm.escalaV2 || []).map((e) => [e.uid, e])), hr = horario(cfg), filaNome = atr.fila || "suporte", on = onlineDe(pres, filaNome).filter((o) => noTurno(escala[o.uid])), tma = Math.max(1, Math.min(60, +crm.tmaMin || TMA_PAD));
  const espera = lista4.filter(esperando).sort((x, y) => (+x.encaminhadoEm || +x.atualizadoEm || 0) - (+y.encaminhadoEm || +y.atualizadoEm || 0));
  const pos = espera.findIndex((x) => x.id === id);
  const atendido = a.status !== "HUMANO" || !esperando(a);
  const aFrente = pos < 0 ? 0 : pos;
  const estimativaMin = atendido ? 0 : aFrente === 0 ? on.length ? 1 : tma : Math.ceil(aFrente / Math.max(1, on.length)) * tma;
  const resp = atr.uid ? { nome: String(atr.nome || "").split(" ")[0], online: on.some((o) => o.uid === atr.uid) } : null;
  return { atendido, posicao: pos < 0 ? null : pos + 1, aFrente, online: on.length, tma, estimativaMin, aberto: hr.aberto, proximo: hr.proximo, horario: `${hr.ini}h \xE0s ${hr.fim}h${hr.domingo ? "" : ", de segunda a s\xE1bado"}`, responsavel: resp, em: Date.now() };
}
async function avaliar2(req, b) {
  const { eu, ref, a } = await meu(req, b.id);
  const nota2 = Math.round(+b.nota);
  if (!(nota2 >= 1 && nota2 <= 5)) throw erro20("Escolha uma nota de 1 a 5");
  if (a.status !== "CONCLUIDO") throw erro20("A avalia\xE7\xE3o abre quando o atendimento for conclu\xEDdo");
  if (a.pesquisa) throw erro20("Este atendimento j\xE1 foi avaliado", 409);
  const atr = (await db.collection("crmAtrib").doc("portal_" + b.id).get()).data() || {};
  let uid = atr.uid || "", nome = atr.nome || "";
  if (!uid) {
    const ult = [...a.msgs || []].reverse().find((m) => m.de === "atendente" && !m.auto && m.por);
    nome = ult?.por || a.concluidoPor || "";
    if (nome) {
      const q = await db.collection("users").where("nome", "==", nome).limit(1).get();
      uid = q.docs[0]?.id || "";
    }
  }
  const pesquisa = { nota: nota2, resolvido: b.resolvido === void 0 ? null : !!b.resolvido, comentario: String(b.comentario || "").trim().slice(0, 500), em: Date.now(), atendente: nome, atendenteUid: uid };
  await ref.set({ pesquisa, atualizadoEm: Date.now() }, { merge: true });
  await db.collection("crmAvaliacoes").doc("portal_" + b.id).set({
    key: "portal:" + b.id,
    nota: nota2,
    resolvido: pesquisa.resolvido,
    comentario: pesquisa.comentario,
    uid,
    nome,
    fila: atr.fila || "suporte",
    canal: "portal",
    protocolo: a.protocolo || "",
    avaliador: eu.nome || a.nome || "",
    avaliadorRole: eu.role,
    lojaNome: a.lojaNome || "",
    via: "chat",
    em: Date.now()
  });
  return { ok: true };
}
async function limite(uid) {
  const h = (/* @__PURE__ */ new Date()).toISOString().slice(0, 13), ref = db.collection("atendIaUso").doc(uid), d = (await ref.get()).data() || {};
  const n = d.h === h ? (+d.n || 0) + 1 : 1;
  if (n > 40) throw erro20("Muitas perguntas seguidas. Espere alguns minutos ou chame um atendente.", 429);
  await ref.set({ h, n }, { merge: true });
}
var PROMPT = (a, eu, extra) => `Voc\xEA \xE9 a assistente virtual de suporte da NexumCell e conversa com um ${eu.role === "GERENTE" ? "gerente" : "vendedor"} de loja parceira (${a.lojaNome || "loja parceira"}), n\xE3o com o cliente final. A NexumCell vende celular parcelado com trava do aparelho, faz an\xE1lise de cr\xE9dito pr\xF3pria e oferece empr\xE9stimo.
Responda em portugu\xEAs do Brasil, com educa\xE7\xE3o, frases curtas e passos numerados quando for "como fa\xE7o". V\xE1 direto ao ponto: primeiro a solu\xE7\xE3o, depois os detalhes. No m\xE1ximo 8 linhas. N\xE3o use emojis. Nunca invente valores, prazos, regras ou telas: se n\xE3o souber, diga que vai chamar um atendente.
Como o sistema funciona: Nova venda tem 8 passos (documento, biometria, contato, an\xE1lise, aparelho, contrato, entrada e trava). A trava \xE9 instalada pelo QR code na tela de boas-vindas do celular restaurado de f\xE1brica (tocar 6 vezes), ou pelo computador com cabo USB quando aparece "app bloqueado para proteger o dispositivo". O cliente paga as parcelas pelo Pix no app NexumCell (aba Parcelas) e o aparelho libera sozinho minutos depois. Liberar ou remover a trava manualmente, mudar dado de contrato, estorno, cancelamento e acordo s\xE3o feitos s\xF3 pela equipe NexumCell. Vendas s\xF3 no notebook autorizado da loja, dentro da loja. Cada CPF pode ter um aparelho financiado em aberto. Uma licen\xE7a a cada 12 parcelas.
C\xF3digos de erro do sistema (quando a pessoa citar um n\xFAmero, explique o que \xE9 e o passo a passo para resolver, direto na conversa; n\xE3o mande links de ajuda):
${errosTexto()}
${extra.orientacoes ? "Orienta\xE7\xF5es do dono:\n" + extra.orientacoes + "\n" : ""}${a.contrato ? `Contrato em pauta: n\xBA ${a.contrato.numero} \xB7 cliente ${a.contrato.cliente || ""}.
` : ""}Seu trabalho \xE9 RESOLVER. Se a pessoa s\xF3 pedir um atendente sem dizer o problema, N\xC3O chame: pergunte em uma frase o que aconteceu e diga que voc\xEA resolve na hora. Se ela descrever o problema, d\xEA a solu\xE7\xE3o completa mesmo que tenha pedido atendente. Marque "atendente": true SOMENTE quando: (1) for algo que s\xF3 a equipe faz (liberar ou bloquear aparelho, mudar contrato, conferir comprovante de pagamento, estorno, cancelamento, acordo); (2) for reclama\xE7\xE3o; (3) a pessoa j\xE1 tentou a sua solu\xE7\xE3o e disse que n\xE3o resolveu; ou (4) insistir no atendente depois que voc\xEA perguntou o problema. Nesses casos escreva em "resposta" uma frase curta avisando que vai chamar um atendente. Para trava pelo cabo USB, explique os 5 passos (restaurar sem conta Google; tocar 7 vezes em N\xFAmero da vers\xE3o; ligar Depura\xE7\xE3o USB; na venda, passo Trava, baixar o instalador, ligar o cabo e tocar em Permitir; esperar PRONTO) e diga que o guia com imagens est\xE1 em ${AJUDA_URL}#trava-usb.
Responda s\xF3 em JSON: {"resposta":"texto pronto para mostrar","atendente":true|false,"resumo":"uma linha descrevendo o problema para a equipe"}.`;
async function ia(req, b) {
  const { eu, a } = await meu(req, b.id);
  if (a.status === "CONCLUIDO") throw erro20("Atendimento conclu\xEDdo");
  await limite(eu.uid);
  const msgs = (a.msgs || []).filter((m) => (m.t || m.arquivo) && ["user", "bot", "atendente"].includes(m.de)).slice(-14);
  const ultM = [...msgs].reverse().find((m) => m.de === "user"), foto = await lerFotoTela(ultM);
  const ult = (ultM?.t || "") + (foto ? " " + foto.texto : "");
  const cods = [.../* @__PURE__ */ new Set([...codigosNoTexto(ult), ...(foto?.codigos || []).map(String).filter((c) => ERROS[c])])];
  const crm = (await db.collection("config").doc("crm").get()).data() || {};
  const hist = msgs.map((m) => ({ role: m.de === "user" ? "user" : "assistant", content: String(m.t || (m.arquivo ? "[foto]" : "")).slice(0, 1500) + (m === ultM && foto ? `
[Foto da tela enviada. O que mostra: ${foto.tela}. Texto na tela: ${foto.texto || "(nenhum)"}${foto.marca ? ". Aparelho: " + foto.marca + " " + (foto.modelo || "") : ""}${cods.length ? ". C\xF3digos do cat\xE1logo: " + cods.map((c) => c + " = " + ERROS[c].t).join("; ") : ""}]` : "") }));
  let j = {};
  try {
    const ex = await exemplosBons(), art = await artigosTexto().catch(() => "");
    const t = await groq([{ role: "system", content: PROMPT(a, eu, { orientacoes: String(crm.iaOrientacoes || "").slice(0, 2500) }) + '\n\nC\xD3DIGO 999: \xE9 o c\xF3digo gen\xE9rico (o sistema n\xE3o reconheceu a mensagem). Nunca diga s\xF3 que \xE9 "erro inesperado". Se a mensagem do usu\xE1rio tiver [Detalhe do sistema: ... mensagem "..." ...], diagnostique pela mensagem original e pela tela citada e d\xEA os passos para resolver. Se n\xE3o tiver, pe\xE7a um print da tela e o que a pessoa estava fazendo.' + (art ? "\n\n" + art : "") + (ex ? "\n\n" + ex : "") }, ...hist], { temperatura: 0.2, max: 600, json: true });
    j = JSON.parse(t);
  } catch (e) {
    if (cods.length) return { texto: cods.map(resolucaoTexto).join("\n\n"), atendente: false, codigos: cods, fonte: "catalogo" };
    throw erro20(e.message || "A IA n\xE3o respondeu", e.status || 502);
  }
  return { texto: String(j.resposta || "").trim(), atendente: !!j.atendente, resumo: String(j.resumo || "").slice(0, 200), codigos: cods, fonte: "ia", ...foto ? { foto: { tela: foto.tela, texto: String(foto.texto || "").slice(0, 300) } } : {} };
}
async function lerFotoTela(m) {
  if (!m?.arquivo?.id || !/^image\//.test(m.arquivo.tipo || "")) return null;
  try {
    const d = (await db.collection("crmArquivos").doc(String(m.arquivo.id)).get()).data();
    if (!d?.data || !/^data:image\//.test(d.data)) return null;
    const t = await groq(
      [
        { role: "system", content: "Voc\xEA l\xEA fotos de tela de celular Android e do sistema NexumCell (portal da loja, app NexumCell Trava, leitor de QR da configura\xE7\xE3o do Android). Transcreva exatamente; n\xE3o invente." },
        { role: "user", content: [{ type: "text", text: 'Responda em JSON: {"tela":"o que a tela mostra em 1 frase (ex.: erro no app NexumCell Trava; tela de boas-vindas do Android; leitor de QR; tela da venda no portal)","texto":"todo o texto vis\xEDvel, principalmente mensagens de erro","codigos":["n\xFAmeros de erro de 3 ou 4 d\xEDgitos que aparecem"],"marca":"","modelo":""}' }, { type: "image_url", image_url: { url: d.data } }] }
      ],
      { temperatura: 0, max: 500, json: true, tipo: "visao", modelo: process.env.GROQ_MODELO_VISAO || "" }
    );
    const j = JSON.parse(t);
    return { tela: String(j.tela || "").slice(0, 200), texto: String(j.texto || "").slice(0, 1200), codigos: Array.isArray(j.codigos) ? j.codigos.slice(0, 5) : [], marca: String(j.marca || ""), modelo: String(j.modelo || "") };
  } catch (e) {
    console.error("foto da tela", e.message);
    return null;
  }
}
async function handler36(req, res) {
  if (cors(req, res)) return;
  try {
    const b = req.body || {};
    if (b.acao === "fila") return res.json(await fila(req, b.id));
    if (b.acao === "avaliar") return res.json(await avaliar2(req, b));
    if (b.acao === "ia") return res.json(await ia(req, b));
    if (b.acao === "resolucao") {
      const c = String(b.codigo || "");
      if (!ERROS[c]) throw erro20("C\xF3digo n\xE3o encontrado", 404);
      return res.json({ texto: resolucaoTexto(c), ...ERROS[c] });
    }
    throw erro20("A\xE7\xE3o inv\xE1lida");
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/localizar.js
init_base();
var dias5 = (a, b) => Math.round((/* @__PURE__ */ new Date(b + "T12:00:00Z") - /* @__PURE__ */ new Date(a + "T12:00:00Z")) / 864e5);
var atrasoDe = (v, h = hoje()) => Math.max(0, ...(v.parcelas || []).filter((p) => !p.pago && p.venc && p.venc < h).map((p) => dias5(p.venc, h)));
var erro21 = (m, s = 400) => Object.assign(new Error(m), { status: s });
async function pedir(b, eu) {
  const vendaId = String(b.vendaId || ""), motivo = b.motivo === "roubo" ? "roubo" : "atraso", obs = String(b.obs || "").trim().slice(0, 300);
  if (!vendaId) throw erro21("Informe o contrato");
  const vs = await db.collection("vendas").doc(vendaId).get();
  if (!vs.exists) throw erro21("Contrato n\xE3o encontrado", 404);
  const v = vs.data(), tk = v.aparelhoToken;
  if (v.status !== "ATIVA") throw erro21("S\xF3 \xE9 poss\xEDvel localizar aparelho de contrato em aberto");
  if (!tk) throw erro21("Este contrato n\xE3o tem trava instalada");
  if (v.aceiteLocalizacao !== true) throw erro21("Este contrato n\xE3o tem a autoriza\xE7\xE3o de localiza\xE7\xE3o assinada pelo cliente (contratos assinados antes da cl\xE1usula). N\xE3o \xE9 poss\xEDvel localizar.");
  const as = await db.collection("aparelhos").doc(tk).get(), ap = as.exists ? as.data() : {};
  const cfg = await config(), min = +cfg.localizarDias || 30, at = atrasoDe(v);
  if (motivo === "atraso" && at < min) throw erro21(`O atraso \xE9 de ${at} dia(s). S\xF3 pode localizar com ${min} dias ou mais de atraso.`);
  if (motivo === "roubo" && !(ap.roubo && !ap.roubo.liberadoEm)) throw erro21("N\xE3o h\xE1 roubo, furto ou perda comunicado neste contrato");
  if (obs.length < 5) throw erro21("Escreva o motivo do pedido (para o registro)");
  const recentes = await db.collection("localizacoes").where("vendaId", "==", vendaId).get();
  if (recentes.docs.filter((d) => (d.data().em || 0) > Date.now() - 864e5).length >= 3) throw erro21("Limite de 3 pedidos por contrato em 24 horas");
  const ref = db.collection("localizacoes").doc(), em = Date.now();
  await ref.set({
    vendaId,
    token: tk,
    numero: v.numero || null,
    clienteNome: v.clienteNome || "",
    lojaNome: v.lojaNome || "",
    motivo,
    obs,
    atrasoDias: at,
    por: eu.nome,
    porUid: eu.uid,
    role: eu.role,
    em,
    status: "AGUARDANDO"
  });
  await db.collection("aparelhos").doc(tk).set({ localizarPedido: { id: ref.id, em, motivo } }, { merge: true });
  const push = await pushAparelho(tk).catch(() => false);
  await db.collection("logs").add({ em, uid: eu.uid, nome: eu.nome, role: eu.role, acao: "Pedido de localiza\xE7\xE3o do aparelho", alvo: vendaId, detalhe: `${motivo === "roubo" ? "Roubo" : "Atraso de " + at + " dias"}: ${obs}` });
  return { ok: true, id: ref.id, push };
}
async function resultado(b, eu) {
  const ref = db.collection("localizacoes").doc(String(b.id || "")), s = await ref.get();
  if (!s.exists) throw erro21("Pedido n\xE3o encontrado", 404);
  const p = s.data();
  if (p.status === "OK") return { status: "OK", local: p.local, recebidoEm: p.recebidoEm };
  const ap = (await db.collection("aparelhos").doc(p.token).get()).data() || {}, c = ap.checkin || {};
  if (c.localPedido === s.id && c.local?.lat != null) {
    const local = { lat: +c.local.lat, lng: +c.local.lng, precisao: Math.round(+c.local.precisao || 0), em: +c.local.em || +c.em || Date.now() };
    await ref.set({ status: "OK", local, recebidoEm: Date.now(), bateria: c.bateria ?? null }, { merge: true });
    return { status: "OK", local, recebidoEm: Date.now() };
  }
  if (c.localPedido === s.id) {
    await ref.set({ status: "SEM_SINAL", recebidoEm: Date.now() }, { merge: true });
    return { status: "SEM_SINAL" };
  }
  if (Date.now() - p.em > 24 * 36e5) {
    await ref.set({ status: "EXPIRADO" }, { merge: true });
    return { status: "EXPIRADO" };
  }
  return { status: "AGUARDANDO", ultimoContato: c.em || null };
}
async function handler37(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const eu = await exigirEquipe(req, ["DONO", "FINANCEIRO"]), b = req.body || {};
    if (b.acao === "pedir") return res.json(await pedir(b, eu));
    if (b.acao === "resultado") return res.json(await resultado(b, eu));
    return res.status(400).json({ erro: "a\xE7\xE3o inv\xE1lida" });
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/assistente-dono.js
init_base();
var SISTEMA = `Voc\xEA \xE9 o assistente financeiro da NexumCell, uma financeira que vende celulares parcelados com trava do aparelho, em v\xE1rias lojas.
Responda em portugu\xEAs do Brasil, direto e curto (no m\xE1ximo 8 linhas ou uma lista curta), para o dono do neg\xF3cio.
Use SOMENTE os n\xFAmeros do JSON "dados". Valores em reais no formato R$ 1.234,56. Nunca invente n\xFAmero, loja, vendedor ou cliente.
Se a resposta n\xE3o estiver nos dados, diga o que falta e em qual tela do sistema ver (Relat\xF3rios da carteira, Parcelas e cobran\xE7a, Fila de cobran\xE7a, Aparelhos e trava, Vendas).
Quando fizer sentido, termine com uma sugest\xE3o pr\xE1tica de a\xE7\xE3o em uma frase. N\xE3o use emojis nem tabelas grandes.`;
async function handler38(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
    const b = req.body || {}, pergunta = String(b.pergunta || "").trim().slice(0, 600);
    if (pergunta.length < 3) return res.status(400).json({ erro: "Escreva a pergunta" });
    const dados = JSON.stringify(b.dados || {}).slice(0, 6e4);
    const hist = (Array.isArray(b.historico) ? b.historico : []).slice(-6).map((m) => ({ role: m.de === "eu" ? "user" : "assistant", content: String(m.t || "").slice(0, 1500) }));
    const resposta = await groq([{ role: "system", content: SISTEMA + "\n\ndados = " + dados }, ...hist, { role: "user", content: pergunta }], { temperatura: 0.2, max: 700 });
    return res.json({ resposta: String(resposta || "").trim() });
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/venda-acoes.js
init_base();
var EQUIPE = ["DONO", "FINANCEIRO", "SUPORTE"];
var ANTES = ["ANALISE", "APROVADA", "AGUARDANDO_ENTRADA", "INSTALANDO"];
var erro22 = (m, s = 400, extra = {}) => Object.assign(new Error(m), { status: s, ...extra });
var soD6 = (s) => String(s || "").replace(/\D/g, "");
async function vendaDe(eu, vendaId, qualquerLoja = false) {
  const ref = db.collection("vendas").doc(String(vendaId || "")), s = await ref.get();
  if (!s.exists) throw erro22("Venda n\xE3o encontrada", 404);
  const v = s.data();
  const dela = qualquerLoja || EQUIPE.includes(eu.role) || eu.role === "GERENTE" && v.lojaId === eu.lojaId || eu.role === "VENDEDOR" && v.vendedorUid === eu.uid;
  if (!dela) throw erro22("Esta venda n\xE3o \xE9 da sua loja", 403);
  return { ref, v };
}
var log3 = (eu, acao, alvo, detalhe) => db.collection("logs").add({ em: Date.now(), uid: eu.uid, nome: eu.nome, role: eu.role, acao, alvo, detalhe }).catch(() => {
});
// CANC_APROV_14DEZ: nenhuma tela cancela venda direto. O SOLUTION pede, a NexumCell aprova e o suporte técnico cancela.
var CANC_MSG = "O cancelamento de venda \xE9 s\xF3 pelo SOLUTION: ele abre o pedido no suporte t\xE9cnico, a NexumCell confere o repasse \xE0 loja e aprova, e o suporte t\xE9cnico cancela.";
// CANC_NOVAVENDA_14DEZ: pela Nova venda, o vendedor ou o gerente cancela só a venda sem contrato assinado e sem dinheiro recebido.
function cancNovaVendaLivre(v) {
  return ANTES.includes(v.status) && !v.assinadoEm && !(+v.entradaPaga?.valor > 0) && !(+v.entradaCredito?.valor > 0) && !v.usado && !["PAGO", "PROCESSANDO"].includes(v.repasse?.status);
}
async function cancelar(b, eu, interno) {
  const aprovado = !!interno && interno.aprovadoNexumCell === true;
  interno = interno || {};
  if (!aprovado && !(b.via === "nova-venda" && ["VENDEDOR", "GERENTE"].includes(eu.role))) throw erro22(CANC_MSG, 409, { suporte: true, pedidoCancelamento: true });
  const { ref, v } = await vendaDe(eu, b.vendaId), motivo = String(b.motivo || "").trim().slice(0, 300);
  if (!aprovado && !cancNovaVendaLivre(v)) throw erro22("Esta venda j\xE1 tem contrato assinado ou dinheiro recebido. " + CANC_MSG, 409, { suporte: true, pedidoCancelamento: true });
  // 12/12 noite: o SOLUTION não cancela. Ele pede ao suporte técnico (com a matrícula do vendedor ou do gerente da venda) e o técnico cancela.
  if (eu.role === "SUPORTE" && !eu.tecnico) throw erro22("O SOLUTION n\xE3o cancela vendas. Pe\xE7a o cancelamento ao suporte t\xE9cnico (no CRM, bot\xE3o Cancelar venda do contrato), com a matr\xEDcula do vendedor ou do gerente da venda. O t\xE9cnico cancela e avisa o vendedor.", 409, { suporteTecnico: true });
  if (motivo.length < 3) throw erro22("Escreva o motivo do cancelamento");
  if (["CANCELADA", "QUITADA", "REPROVADA", "RETOMADA"].includes(v.status)) throw erro22(`A venda n\xBA ${v.numero} j\xE1 est\xE1 ${String(v.status).toLowerCase()}`);
  const entrada = +(v.entradaPaga?.valor || 0);
  // 12/12: entrada guardada de uma venda desfeita ou usado dado na troca: só a equipe cancela (cuida da devolução)
  const credito = +(v.entradaCredito?.valor || 0);
  if (!EQUIPE.includes(eu.role) && ANTES.includes(v.status) && !entrada && (credito > 0 || v.usado))
    throw erro22(credito > 0 ? "O cliente tem uma entrada guardada de antes: o suporte cancela e cuida da devolu\xE7\xE3o do valor." : "O cliente deu um usado na troca: o suporte cancela e cuida da devolu\xE7\xE3o do usado.", 409, { suporte: true });
  if (!EQUIPE.includes(eu.role) && (!ANTES.includes(v.status) || entrada > 0))
    throw erro22(v.status === "ATIVA" ? "Venda j\xE1 ativa (contrato assinado e trava instalada): o cancelamento \xE9 feito pelo suporte, que confere a devolu\xE7\xE3o do aparelho." : "J\xE1 tem entrada recebida: o suporte cancela e cuida da devolu\xE7\xE3o do valor.", 409, { suporte: true });
  const agora = Date.now(), batch = db.batch();
  const via = b.via === "nova-venda" ? "NOVA_VENDA" : b.via === "suporte-tecnico" ? "SUPORTE_TECNICO" : b.atendimentoId ? "CHAT" : "CRM";
  const repPago = v.repasse?.status === "PAGO" && !v.repasse?.devolvido, valorEst = repPago ? Math.round((+v.repasse.valor || Math.max(0, (+v.valor || 0) - (+v.entrada || 0))) * 100) / 100 : 0;
  batch.update(ref, { status: "CANCELADA", canceladoEm: agora, canceladoPor: eu.nome + (b.atendimentoId ? " (chat)" : ""), canceladoPorUid: eu.uid, canceladoVia: via, motivoCancelamento: motivo,
    ...interno.chamado ? { cancelamentoAprovado: { chamado: interno.chamado, aprovadoPor: interno.aprovadoPor || "", aprovadoEm: interno.aprovadoEm || 0 } } : {},
    ...repPago ? { estorno: { ...v.estorno || {}, status: "PENDENTE", valor: valorEst, em: agora, por: eu.nome } } : {},
    ...v.assinadoEm ? { contratoCancelado: { em: agora, por: eu.nome, motivo } } : {} });
  if (v.aparelhoToken) batch.set(db.collection("aparelhos").doc(v.aparelhoToken), { status: "CANCELADO" }, { merge: true });
  // 12/12: o contrato assinado desta venda fica marcado como cancelado
  const ct = v.aparelhoToken && v.assinadoEm ? await db.collection("contratos").doc(v.aparelhoToken).get().catch(() => null) : null;
  if (ct?.exists) batch.set(ct.ref, { cancelado: true, canceladoEm: agora, motivoCancelamento: motivo }, { merge: true });
  let estoque2 = null;
  const eid = v.aparelho?.estoqueId || v.aparelho?.imei;
  let e = eid ? await db.collection("estoque").doc(String(eid)).get() : null;
  if (!e?.exists) {
    const q = await db.collection("estoque").where("vendaId", "==", ref.id).limit(1).get();
    e = q.docs[0] || null;
  }
  if (e?.exists && e.data().status !== "DISPONIVEL" && (!e.data().vendaId || e.data().vendaId === ref.id)) {
    estoque2 = e.data().imei || e.id;
    batch.set(e.ref, { status: "DISPONIVEL", vendaId: "", vendidoEm: null, obs: `Voltou ao estoque: venda n\xBA ${v.numero} cancelada (${motivo})`, atualizadoEm: agora }, { merge: true });
  }
  await batch.commit();
  let apagadas = 0;
  if (v.asaas) {
    const parcelas = (v.parcelas || []).map((p) => ({ ...p }));
    for (const p of parcelas) if (!p.pago && p.asaasId) {
      try {
        await asaas("/payments/" + p.asaasId, { method: "DELETE" });
        apagadas++;
      } catch (er) {
      }
      delete p.asaasId;
      delete p.asaasLink;
        delete p.boletoLinha; delete p.boletoBarras; delete p.boletoNosso; delete p.pixCopia; delete p.boletoEm;
    }
    if (apagadas) await ref.update({ parcelas }).catch(() => {
    });
  }
  await log3(eu, "Venda cancelada" + (via === "NOVA_VENDA" ? " na Nova venda" : via === "SUPORTE_TECNICO" ? " pelo suporte t\xE9cnico" : b.atendimentoId ? " pelo chat" : " pelo CRM"), ref.id, `n\xBA ${v.numero} \xB7 ${motivo}${estoque2 ? ` \xB7 IMEI ${estoque2} voltou ao estoque` : ""}${entrada ? ` \xB7 entrada de R$ ${entrada.toFixed(2)} a devolver` : ""}`);
  if (repPago) await log3(eu, "Estorno de repasse gerado", ref.id, `n\xBA ${v.numero} \xB7 ${v.lojaNome || ""} \xB7 R$ ${valorEst.toFixed(2)}`);
  return { ok: true, numero: v.numero, estoque: estoque2, apagadas, entrada, contrato: !!v.assinadoEm, estorno: valorEst, lojaNome: v.lojaNome || "" };
}
async function cadastro(b, eu) {
  if (!EQUIPE.includes(eu.role)) throw erro22("S\xF3 o suporte, o financeiro ou o dono alteram o cadastro", 403);
  const cpf = soD6(b.cpf);
  if (cpf.length !== 11) throw erro22("CPF inv\xE1lido");
  const c = b.campos || {}, tel = soD6(c.telefone), tel2 = soD6(c.telefone2);
  if (tel && (tel.length < 10 || tel.length > 11)) throw erro22("Telefone inv\xE1lido: use DDD + n\xFAmero");
  if (c.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(c.email).trim())) throw erro22("E-mail inv\xE1lido");
  const end = {};
  ["cep", "endereco", "bairro", "cidade", "uf"].forEach((k) => {
    if (c[k] !== void 0 && String(c[k]).trim()) end[k] = k === "cep" ? soD6(c[k]) : k === "uf" ? String(c[k]).trim().toUpperCase().slice(0, 2) : String(c[k]).trim().slice(0, 160);
  });
  const telefones = [tel, tel2].filter(Boolean);
  const cli = { ...end, ...telefones.length ? { telefones } : {}, ...c.email ? { email: String(c.email).trim().toLowerCase() } : {}, atualizadoEm: Date.now(), atualizadoPor: eu.nome };
  if (Object.keys(cli).length <= 2) throw erro22("Nada para alterar");
  const antes = (await db.collection("clientes").doc(cpf).get()).data() || {};
  await db.collection("clientes").doc(cpf).set(cli, { merge: true });
  const vs = await db.collection("vendas").where("clienteCpf", "==", cpf).get(), batch = db.batch();
  let n = 0;
  vs.docs.forEach((d) => {
    const upd = {};
    Object.entries(cli).forEach(([k, val]) => {
      if (!["atualizadoEm", "atualizadoPor"].includes(k)) upd["cliente." + k] = val;
    });
    if (telefones.length) upd.clienteTel = telefones[0];
    batch.update(d.ref, upd);
    n++;
  });
  if (n) await batch.commit();
  const mudou = Object.keys(cli).filter((k) => !["atualizadoEm", "atualizadoPor"].includes(k)).map((k) => `${k}: ${JSON.stringify(antes[k] ?? "")} \u2192 ${JSON.stringify(cli[k])}`).join("; ");
  await log3(eu, "Cadastro do cliente alterado", cpf, mudou.slice(0, 900));
  return { ok: true, vendas: n };
}
async function liberar20(b, eu) {
  const { v } = await vendaDe(eu, b.vendaId, true);
  if (!v.aparelhoToken) throw erro22("Este contrato n\xE3o tem trava instalada");
  const ref = db.collection("aparelhos").doc(v.aparelhoToken), ap = (await ref.get()).data() || {}, agora = Date.now();
  if (ap.status === "QUITADO" || ap.quitado) throw erro22("Contrato quitado: o aparelho j\xE1 est\xE1 livre");
  if (ap.roubo && !ap.roubo.liberadoEm) throw erro22("Aparelho com roubo ou perda comunicado: s\xF3 o suporte libera", 409, { suporte: true });
  if (ap.modo === "TRAVAR") throw erro22("Bloqueado manualmente pela equipe: s\xF3 o suporte libera", 409, { suporte: true });
  const hj = new Date(agora - 3 * 36e5).toISOString().slice(0, 10), abertas = (ap.parcelas || v.parcelas || []).filter((p) => !p.pago).sort((x, y) => String(x.venc).localeCompare(String(y.venc)));
  const parc = abertas[0];
  if (!parc) throw erro22("N\xE3o h\xE1 parcela em aberto: o aparelho n\xE3o deveria estar travado. Fale com o suporte.", 409, { suporte: true });
  const usos = { ...ap.lib20Parcelas || {} }, ja = +usos[parc.n] || 0;
  if (ja >= 2) throw erro22(`A parcela ${parc.n} j\xE1 teve as 2 libera\xE7\xF5es de 20 minutos. Uma nova libera\xE7\xE3o \xE9 com o suporte.`, 409, { suporte: true });
  usos[parc.n] = ja + 1;
  const ate = Math.max(+ap.liberadoAte || 0, agora + 20 * 6e4);
  await ref.set({ liberadoAte: ate, lib20Em: agora, lib20Parcelas: usos, modoPor: eu.nome + " (chat, 20 min para pagar)", modoMotivo: `Libera\xE7\xE3o de 20 minutos para pagar a parcela ${parc.n} (${usos[parc.n]}\xAA de 2)` }, { merge: true });
  await log3(eu, "Libera\xE7\xE3o de 20 min para pagar (chat)", v.aparelhoToken, `n\xBA ${v.numero} \xB7 ${v.clienteNome || ""} \xB7 parcela ${parc.n}${parc.venc < hj ? " (atrasada)" : ""} \xB7 ${usos[parc.n]}\xAA de 2`);
  return { ok: true, ate, parcela: parc.n, usadas: usos[parc.n], restam: 2 - usos[parc.n] };
}
async function estoque(b, eu) {
  const termos = String(b.q || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).filter((x) => x.length >= 2).slice(0, 4);
  if (!termos.length) throw erro22("Diga o modelo, por exemplo: A16, Moto G15, Redmi 14C");
  const docs = (await db.collection("estoque").where("status", "==", "DISPONIVEL").get()).docs.map((d) => d.data());
  const norm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const achou = docs.filter((x) => {
    const t = norm(`${x.marca} ${x.modelo} ${x.capacidade} ${x.cor}`);
    return termos.every((k) => t.includes(k));
  });
  const lojas = {}, grupos = {};
  for (const x of achou) {
    const lid = x.lojaId || "";
    if (!(lid in lojas)) {
      const l = lid ? (await db.collection("lojas").doc(lid).get()).data() || {} : {};
      lojas[lid] = { nome: x.lojaNome || l.nome || "Loja", cidade: l.cidade || "", telefone: l.telefone || "" };
    }
    const k = `${lid}|${x.marca} ${x.modelo}|${x.capacidade || ""}`;
    (grupos[k] = grupos[k] || { lojaId: lid, ...lojas[lid], propria: lid === eu.lojaId, aparelho: `${x.marca || ""} ${x.modelo || ""}`.trim(), capacidade: x.capacidade || "", qtd: 0, cores: /* @__PURE__ */ new Set() }).qtd++;
    if (x.cor) grupos[k].cores.add(x.cor);
  }
  const itens = Object.values(grupos).map((g) => ({ ...g, cores: [...g.cores].slice(0, 4) })).sort((a, b2) => b2.propria - a.propria || b2.qtd - a.qtd).slice(0, 12);
  await log3(eu, "Consulta de estoque no chat", String(b.q).slice(0, 40), `${achou.length} aparelho(s)`);
  return { itens, total: achou.length };
}
async function buscar(b, eu) {
  const q = soD6(b.q);
  if (q.length !== 11 && !(q.length >= 1 && q.length <= 9)) throw erro22("Mande o CPF (11 d\xEDgitos) ou o n\xFAmero do contrato");
  const snap2 = q.length === 11 ? await db.collection("vendas").where("clienteCpf", "==", q).limit(15).get() : await db.collection("vendas").where("numero", "==", +q).limit(5).get();
  const lojas = {}, nomeLoja = async (id) => {
    if (!id) return "";
    if (!(id in lojas)) lojas[id] = ((await db.collection("lojas").doc(id).get()).data() || {}).nome || "";
    return lojas[id];
  };
  const vendas = [];
  for (const d of snap2.docs) {
    const v = d.data();
    if (v.status === "RASCUNHO") continue;
    const propria = EQUIPE.includes(eu.role) || v.lojaId === eu.lojaId;
    vendas.push({
      id: d.id,
      numero: v.numero,
      status: v.status,
      clienteNome: v.clienteNome || "",
      clienteCpf: v.clienteCpf || "",
      lojaId: v.lojaId || "",
      lojaNome: v.lojaNome || await nomeLoja(v.lojaId),
      propria,
      vendedorUid: propria ? v.vendedorUid || "" : "",
      aparelho: { marca: v.aparelho?.marca || "", modelo: v.aparelho?.modelo || "" },
      aparelhoToken: v.aparelhoToken || "",
      nParcelas: v.nParcelas || (v.parcelas || []).length,
      financiado: v.financiado || 0,
      parcelas: (v.parcelas || []).map((p) => ({ n: p.n, venc: p.venc, valor: p.valor, pago: !!p.pago, pagoEm: p.pagoEm || null, valorPago: p.valorPago ?? null, pagoParcial: p.pagoParcial || 0, asaasLink: p.pago ? null : p.asaasLink || null })),
      assinadoEm: v.assinadoEm || null,
      criadoEm: v.criadoEm || null,
      entradaPaga: v.entradaPaga?.valor ? { valor: v.entradaPaga.valor } : null,
      motivoReprovacao: v.status === "REPROVADA" ? v.motivoReprovacao || "" : "",
      analisadoEm: v.analisadoEm || null,
      aprovadoEm: v.aprovadoEm || null,
      reprovadoEm: v.reprovadoEm || null,
      limiteAprovado: v.limiteAprovado || v.limite || null,
      cliente: { telefones: ((v.cliente?.telefones || []).length ? v.cliente.telefones : [v.cliente?.tel || v.cliente?.telefone].filter(Boolean)).slice(0, 1) }
    });
  }
  vendas.sort((x, y) => (+y.criadoEm || 0) - (+x.criadoEm || 0));
  if (vendas.length) await log3(eu, "Busca de cliente no chat", q.length === 11 ? q.slice(0, 3) + ".***.***-" + q.slice(9) : "n\xBA " + q, `${vendas.length} contrato(s)${vendas.some((v) => !v.propria) ? " \xB7 inclui outra loja" : ""}`);
  return { vendas };
}
async function handler39(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const eu = await exigirEquipe(req, ["DONO", "FINANCEIRO", "SUPORTE", "GERENTE", "VENDEDOR"]), b = req.body || {};
    const f = { cancelar, cadastro, liberar20, buscar, estoque, imeiConferir, telefoneConferir }[b.acao];
    if (!f) return res.status(400).json({ erro: "a\xE7\xE3o inv\xE1lida" });
    return res.json(await f(b, eu));
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message, suporte: !!e.suporte });
  }
}

// api/religar.js
init_base();
var iguais = (a, b) => {
  a = String(a || "");
  b = String(b || "");
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
var ativo = (a) => a && !a.quitado && !a.removerRemoto && !["CANCELADO", "QUITADO", "FINALIZADO"].includes(String(a.status || "").toUpperCase());
async function handler40(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  const seg = String(process.env.KME_SEGREDO || "");
  if (seg.length < 24) return res.status(503).json({ erro: "KME_SEGREDO n\xE3o configurado no servidor." });
  const b = req.body || {};
  if (!iguais(b.k, seg)) return res.status(403).json({ erro: "N\xE3o autorizado." });
  const imeis = [...new Set((Array.isArray(b.imeis) ? b.imeis : []).map((x) => String(x).replace(/\D/g, "")).filter((x) => x.length === 15))].slice(0, 2);
  if (!imeis.length) return res.status(400).json({ erro: "IMEI n\xE3o informado." });
  const achados = [];
  for (const im of imeis) for (const campo of ["imei", "imei2"]) {
    const q = await db.collection("aparelhos").where(campo, "==", im).get();
    q.docs.forEach((d) => {
      if (!achados.some((x) => x.id === d.id)) achados.push({ id: d.id, ...d.data() });
    });
  }
  const ap = achados.filter(ativo).sort((x, y) => (y.criadoEm || 0) - (x.criadoEm || 0))[0];
  if (!ap) return res.status(404).json({ erro: "Nenhum contrato ativo para este aparelho." });
  const ch = await db.collection("chavesTrava").doc(ap.id).get().catch(() => null);
  const chave = ch?.exists ? String(ch.data().k || "") : "";
  const agora = Date.now();
  await db.collection("aparelhos").doc(ap.id).set({ resetDetectado: { em: agora, imeis } }, { merge: true });
  await db.collection("chamados").add({
    criadoEm: agora,
    status: "ABERTO",
    setor: "SUPORTE",
    lojaId: ap.lojaId || "",
    cliente: ap.clienteNome || "",
    imei: imeis[0],
    assunto: `Aparelho zerado (reset de f\xE1brica) \u2014 n\xBA ${ap.vendaNumero || ""}`,
    descricao: `O aparelho de ${ap.clienteNome || "cliente"} foi formatado e a trava voltou sozinha pelo Knox (IMEI ${imeis[0]}). Vale ligar para o cliente.`,
    abertoPor: "sistema",
    abertoPorNome: "Sistema (autom\xE1tico)",
    respostas: []
  }).catch(() => {
  });
  return res.status(200).json({ token: ap.id, chave });
}

// api/notebook-auto.js
init_base();
var rad = (x) => x * Math.PI / 180;
function distM(a, b) {
  const R = 6371e3, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}
async function conferir2(id, cfg) {
  const ref = db.collection("dispositivos").doc(id), d = (await ref.get()).data();
  if (!d) return { id, aprovado: false, motivo: "cadastro n\xE3o encontrado" };
  if (d.status !== "PENDENTE") return { id, aprovado: d.status === "APROVADO", motivo: "j\xE1 est\xE1 " + String(d.status || "").toLowerCase() };
  const loja = d.lojaId ? (await db.collection("lojas").doc(d.lojaId).get()).data() : null;
  if (!loja) return { id, aprovado: false, motivo: "notebook sem loja" };
  const lat = Number(loja.lat ?? loja.geo?.lat), lng = Number(loja.lng ?? loja.geo?.lng);
  if (!isFinite(lat) || !isFinite(lng) || !lat && !lng) return { id, aprovado: false, motivo: "a loja n\xE3o tem a localiza\xE7\xE3o cadastrada" };
  if (!isFinite(Number(d.lat)) || !isFinite(Number(d.lng))) return { id, aprovado: false, motivo: "o notebook n\xE3o mandou a localiza\xE7\xE3o" };
  const raio = Number(loja.raio) || 150, prec = Math.max(0, Number(d.precisao) || 0);
  if (prec > 100) return { id, aprovado: false, motivo: `localiza\xE7\xE3o imprecisa (${Math.round(prec)} m)` };
  const dist = distM({ lat, lng }, { lat: Number(d.lat), lng: Number(d.lng) });
  if (dist - prec > raio) return { id, aprovado: false, motivo: `notebook a ${dist} m da loja (raio de ${raio} m)` };
  const seg = { maxNotebooks: 3, revisaoDias: 35, ...cfg.seguranca || {} }, max = Number(loja.maxNotebooks) || Number(seg.maxNotebooks) || 3;
  const agora = Date.now();
  const aprov = (await db.collection("dispositivos").where("lojaId", "==", d.lojaId).get()).docs.map((x) => ({ id: x.id, ...x.data() })).filter((x) => x.status === "APROVADO" && !(x.validoAte && x.validoAte < agora));
  const nbs = new Set(aprov.map((x) => String(x.nb || String(x.id).replace("_" + x.uid, ""))));
  if (!nbs.has(String(d.nb)) && nbs.size >= max) return { id, aprovado: false, motivo: `a loja j\xE1 tem ${nbs.size} notebooks autorizados (limite ${max})` };
  await ref.set({
    status: "APROVADO",
    aprovadoPor: "Sistema (notebook dentro da loja)",
    aprovadoUid: "sistema",
    aprovadoEm: agora,
    motivo: null,
    distLoja: dist,
    autoAprovado: { em: agora, dist, raio, precisao: prec },
    validoAte: agora + (Number(seg.revisaoDias) || 35) * 864e5
  }, { merge: true });
  await db.collection("logs").add({ em: agora, acao: "Notebook aprovado automaticamente (dentro da loja)", alvo: d.nb || id, det: `${d.nome || ""} \xB7 ${d.apelido || ""} \xB7 ${loja.nome || ""} \xB7 ${dist} m`, por: "Sistema" });
  return { id, aprovado: true, dist, raio };
}
async function handler41(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {}, cfg = await config();
    if (b.todos) {
      await exigirEquipe(req, ["DONO", "SUPORTE"]);
      const pend = (await db.collection("dispositivos").where("status", "==", "PENDENTE").get()).docs.map((x) => x.id);
      const out = [];
      for (const id of pend.slice(0, 200)) out.push(await conferir2(id, cfg).catch((e) => ({ id, aprovado: false, motivo: e.message })));
      return res.status(200).json({ conferidos: out.length, aprovados: out.filter((x) => x.aprovado).length, itens: out });
    }
    const quem = await exigirEquipe(req, ["VENDEDOR", "GERENTE"]);
    const nb = String(b.nb || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 40);
    if (!nb) return res.status(400).json({ erro: "informe o notebook" });
    return res.status(200).json(await conferir2(nb + "_" + quem.uid, cfg));
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

// api/conciliar.js
init_base();
var TIPO = (ref) => /^estorno:/.test(ref) ? "Estorno de loja" : /^lic:/.test(ref) ? "Licen\xE7as" : /^emp:/.test(ref) ? "Empr\xE9stimo" : /^cartao:/.test(ref) ? "Venda no cart\xE3o" : /^saas:/.test(ref) ? "Mensalidade" : "Parcela";
async function handler42(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  try {
    await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
    if (!await asaasLigadoSrv()) throw Object.assign(new Error("Asaas n\xE3o configurado"), { status: 400 });
    const data = String(req.body?.data || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw Object.assign(new Error("data inv\xE1lida"), { status: 400 });
    const pags = [];
    for (let off = 0; off < 1e3; off += 100) {
      const r = await asaas(`/payments?paymentDate%5Bge%5D=${data}&paymentDate%5Ble%5D=${data}&limit=100&offset=${off}`);
      pags.push(...r.data || []);
      if (!r.hasMore) break;
    }
    const cache2 = {}, out = [];
    for (const p of pags.filter((x) => ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"].includes(x.status))) {
      const ref = String(p.externalReference || ""), tipo = TIPO(ref);
      let situacao = "OUTRO", venda = null, n = null;
      if (tipo === "Parcela") {
        const a = await parcelaDaCobranca(p).catch(() => null);
        if (a) {
          venda = a.vendaId;
          n = a.n;
          const v = cache2[a.vendaId] ||= (await db.collection("vendas").doc(a.vendaId).get()).data() || {};
          const pc = (v.parcelas || []).find((x) => x.n === a.n);
          situacao = pc?.pago ? "BAIXADA" : "SEM_BAIXA";
          out.push({ id: p.id, valor: p.value, liquido: p.netValue, forma: p.billingType, tipo, situacao, venda, n, numero: v.numero || "", cliente: v.clienteNome || "", descricao: p.description || "" });
          continue;
        }
        situacao = "SEM_REFERENCIA";
      }
      out.push({ id: p.id, valor: p.value, liquido: p.netValue, forma: p.billingType, tipo, situacao, venda, n, numero: "", cliente: "", descricao: p.description || "" });
    }
    return res.status(200).json({ ok: true, data, total: out.reduce((s, x) => s + (+x.valor || 0), 0), itens: out });
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
async function guiaFeedback(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  const b = req.body || {}, lim = (s, n) => String(s || "").replace(/[^\w\-áéíóúâêôãõç ]/gi, "").slice(0, n);
  const pagina2 = lim(b.pagina, 40), secao = lim(b.secao, 40);
  if (!pagina2) return res.status(400).json({ erro: "p\xE1gina" });
  const id = (pagina2 + "__" + (secao || "geral")).replace(/[^\w\-]/g, "_"), ref = db.collection("guiaFeedback").doc(id), d = (await ref.get()).data() || {};
  await ref.set({ pagina: pagina2, secao, sim: (d.sim || 0) + (b.util ? 1 : 0), nao: (d.nao || 0) + (b.util ? 0 : 1), em: Date.now() }, { merge: true });
  return res.status(200).json({ ok: true });
}

// api/suporte-tecnico.js
// ======================= SUPORTE TÉCNICO AVANÇADO (dez/2026) =======================
// Central de suporte técnico da NexumCell (app em nexumrh.github.io/dono/suporte-tecnico/).
// Só o SOLUTION (ou o Dono) abre chamados; técnicos N1/N2/N3 e o Dono respondem.
// Tudo o que muda um chamado passa por aqui: protocolo, SLA, distribuição, IA, ações técnicas e auditoria.
init_base();
init_brevo();
init_erros();
var stErro = (m, s = 400) => Object.assign(new Error(m), { status: s });
var stTxt = (s, n = 4e3) => String(s ?? "").trim().slice(0, n);
var stCol = (c) => db.collection(c);
var ST_URL_APP = () => (process.env.PORTAL_ORIGEM || "https://nexumrh.github.io") + "/dono/suporte-tecnico/";
var ST_ABERTOS = ["ABERTO", "EM_ATENDIMENTO", "AGUARDANDO_SOLICITANTE", "PAUSADO", "EM_ANALISE", "REABERTO"];
var ST_STATUS = ["ABERTO", "EM_ATENDIMENTO", "AGUARDANDO_SOLICITANTE", "PAUSADO", "REABERTO", "RESOLVIDO", "FECHADO"];
var ST_PRI = ["CRITICA", "ALTA", "MEDIA", "BAIXA"];
var ST_NIVEIS = ["N1", "N2", "N3"];
var ST_NIVEL_N = { N1: 1, N2: 2, N3: 3 };
var ST_PRI_NOME = { CRITICA: "Crítica", ALTA: "Alta", MEDIA: "Média", BAIXA: "Baixa" };
var ST_STATUS_NOME = { ABERTO: "Aberto", EM_ATENDIMENTO: "Em atendimento", EM_ANALISE: "Em atendimento", AGUARDANDO_SOLICITANTE: "Aguardando o solicitante", PAUSADO: "SLA pausado", REABERTO: "Reaberto", RESOLVIDO: "Resolvido", FECHADO: "Fechado" };
var ST_SENHA_PADRAO = "nx-12345";
// tempos em minutos (primeira resposta e resolução); nenhum passa de 72 h
var ST_SLA_PADRAO = { CRITICA: { resp: 30, resol: 480 }, ALTA: { resp: 120, resol: 1440 }, MEDIA: { resp: 240, resol: 2880 }, BAIXA: { resp: 480, resol: 4320 } };
var ST_CATEGORIAS = {
  "Acesso e login": { nivel: "N1", modulo: "Login e usuários", sub: ["Senha", "Matrícula", "Verificação em duas etapas", "Acesso bloqueado", "Treinamento obrigatório"] },
  "Vendas e contratos": { nivel: "N1", modulo: "Vendas", sub: ["Proposta", "Contrato", "Assinatura", "Entrada", "Protocolo da venda", "Reset de vendas", "Cancelamento de venda"] },
  "Análise de crédito": { nivel: "N2", modulo: "Motor de crédito", sub: ["Motor Nexum", "Pré-análise", "Documentos", "Análise on-line"] },
  "Trava do aparelho": { nivel: "N2", modulo: "Trava", sub: ["Instalação por QR", "Instalação por USB", "Trava não confirmou", "Liberação", "IMEI"] },
  "Pagamentos e cobrança": { nivel: "N2", modulo: "Financeiro", sub: ["Pix", "Boleto e carnê", "Baixa de parcela", "Asaas", "Repasse"] },
  "Integrações": { nivel: "N2", modulo: "Integrações", sub: ["E-mail (Brevo)", "WhatsApp", "Asaas", "DATACON", "Inteligência artificial"] },
  "Notebook e localização": { nivel: "N1", modulo: "Notebook autorizado", sub: ["Cadastro do notebook", "Localização da loja", "Revisão mensal"] },
  "Loja e cadastros": { nivel: "N1", modulo: "Lojas", sub: ["Cadastro da loja", "Vendedores", "Licenças", "Bloqueio da loja"] },
  "Erro do sistema": { nivel: "N2", modulo: "Portais", sub: ["Erro com código", "Tela travada ou branca", "Lentidão", "Dados incorretos"] },
  "Banco de dados e servidor": { nivel: "N3", modulo: "Servidor e banco de dados", sub: ["Permissão (erro 316)", "Servidor fora do ar", "Rotinas automáticas", "API"] },
  "Melhoria ou solicitação": { nivel: "N1", modulo: "Produto", sub: ["Sugestão", "Novo recurso", "Dúvida de uso"] }
};
var ST_GRUPO_ERRO = { acesso: "Acesso e login", venda: "Vendas e contratos", pagamento: "Pagamentos e cobrança", credito: "Análise de crédito", loja: "Loja e cadastros", trava: "Trava do aparelho" };
var ST_PERMS = ["responder", "nota", "status", "resetSenha", "linkSenha", "kbCriar", "escalar", "diagnostico", "bloquearUsuario", "incidentes", "resetMfa", "bloquearLoja", "bloquearCliente", "bloquearEquipe", "sessoes", "avisos", "resetVendas", "redistribuir", "kbAprovar", "relatoriosTodos", "monitor", "resetSolution"];
var ST_NIVEL_PERMS = {
  N1: ["responder", "nota", "status", "resetSenha", "linkSenha", "kbCriar", "monitor"],
  N2: ["responder", "nota", "status", "resetSenha", "linkSenha", "kbCriar", "monitor", "escalar", "diagnostico", "bloquearUsuario", "incidentes", "resetMfa"],
  N3: ["responder", "nota", "status", "resetSenha", "linkSenha", "kbCriar", "monitor", "escalar", "diagnostico", "bloquearUsuario", "incidentes", "resetMfa", "bloquearLoja", "bloquearCliente", "bloquearEquipe", "sessoes", "avisos", "resetVendas", "resetSolution"]
};
var ST_SUPERVISOR_PERMS = ["redistribuir", "kbAprovar", "relatoriosTodos", "escalar", "incidentes"];
var _stCfg = null;
async function stConfig(forcar = false) {
  if (!forcar && _stCfg && _stCfg.em > Date.now() - 6e4) return _stCfg.d;
  const d = (await stCol("config").doc("suporteTecnico").get()).data() || {};
  const sla = {};
  for (const p of ST_PRI) sla[p] = { resp: Math.max(5, Number(d.sla?.[p]?.resp) || ST_SLA_PADRAO[p].resp), resol: Math.max(30, Number(d.sla?.[p]?.resol) || ST_SLA_PADRAO[p].resol) };
  const cfg = {
    sla,
    prazoMaxHoras: Math.min(720, Math.max(1, Number(d.prazoMaxHoras) || 72)),
    horarioComercial: d.horarioComercial === true,
    horario: { inicio: /^\d\d:\d\d$/.test(d.horario?.inicio || "") ? d.horario.inicio : "08:00", fim: /^\d\d:\d\d$/.test(d.horario?.fim || "") ? d.horario.fim : "18:00", dias: Array.isArray(d.horario?.dias) && d.horario.dias.length ? d.horario.dias.map(Number) : [1, 2, 3, 4, 5, 6] },
    feriados: Array.isArray(d.feriados) ? d.feriados.filter((x) => /^\d{4}-\d\d-\d\d$/.test(x)) : [],
    distribuicaoAuto: d.distribuicaoAuto !== false,
    escalonamentoAuto: d.escalonamentoAuto !== false,
    alertaPct: Math.min(95, Math.max(50, Number(d.alertaPct) || 80)),
    fecharAposDias: Math.min(60, Math.max(1, Number(d.fecharAposDias) || 7)),
    capacidadePadrao: Math.max(1, Number(d.capacidadePadrao) || 15),
    emailsAlerta: String(d.emailsAlerta || ""),
    iaClassificar: d.iaClassificar !== false,
    monitorLigado: d.monitorLigado !== false,
    categorias: d.categorias && typeof d.categorias === "object" && Object.keys(d.categorias).length ? d.categorias : ST_CATEGORIAS
  };
  _stCfg = { em: Date.now(), d: cfg };
  return cfg;
}
// ---------- quem está chamando ----------
async function stQuem(req) {
  const idt = String(req.headers.authorization || "").replace("Bearer ", "");
  let u;
  try {
    u = await auth.verifyIdToken(idt);
  } catch (e) {
    throw stErro("Entre de novo no sistema.", 401);
  }
  const email = String(u.email || "").toLowerCase(), dono = !!email && email === String(process.env.DONO_EMAIL || "").toLowerCase();
  const me = (await stCol("users").doc(u.uid).get()).data() || {};
  const role = dono ? "DONO" : me.role || "";
  if (!dono && me.ativo !== true) throw stErro("Seu acesso está desativado. Fale com o Dono.", 403);
  if (["DONO", "TECNICO", "SUPORTE", "FINANCEIRO", "COMERCIAL"].includes(role) && process.env.MFA_DESLIGADO !== "1") {
    const m = (await stCol("mfa").doc(u.uid).get()).data() || {};
    if (!(m.sessoes || []).includes(Number(u.auth_time))) throw Object.assign(stErro("Confirme o código do Google Authenticator (verificação em duas etapas) e tente de novo.", 401), { mfa: true });
  }
  let eq = null;
  if (role === "TECNICO") {
    eq = (await stCol("suporteEquipe").doc(u.uid).get()).data() || null;
    if (!eq || eq.situacao !== "ATIVO") throw stErro("Seu cadastro na equipe técnica está inativo. Fale com o Dono.", 403);
  }
  return {
    uid: u.uid, role, email: email || String(me.email || "").toLowerCase(), nome: dono ? me.nome || "Dono" : me.nome || email, matricula: me.codigo || "", lojaId: me.lojaId || "", eq,
    perms: stPerms(role, eq), ip: String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || ""), ua: String(req.headers["user-agent"] || "").slice(0, 160)
  };
}
function stPerms(role, eq) {
  if (role === "DONO") return new Set([...ST_PERMS, "resetGeral", "equipe", "config", "abrir", "complementar"]);
  if (role === "TECNICO" && eq) {
    const s = new Set(ST_NIVEL_PERMS[eq.nivel] || ST_NIVEL_PERMS.N1);
    if (eq.supervisor) ST_SUPERVISOR_PERMS.forEach((p) => s.add(p));
    for (const [k, v] of Object.entries(eq.permissoes || {})) if (ST_PERMS.includes(k)) v === true ? s.add(k) : v === false && s.delete(k);
    s.add("abrir");
    return s;
  }
  if (role === "SUPORTE") return new Set(["abrir", "complementar"]);
  return new Set();
}
function stPode(q, p) {
  if (!q.perms.has(p)) throw stErro("Sem permissão para esta ação (" + p + "). Peça ao Dono ou ao supervisor.", 403);
}
async function stAudit(q, acao, alvo, det = "", extra = {}) {
  try {
    await stCol("suporteAuditoria").add({ em: Date.now(), uid: q.uid || "", nome: q.nome || "", role: q.role || "", acao, alvo: String(alvo || ""), det: stTxt(det, 2e3), ip: q.ip || "", ua: q.ua || "", ...extra });
  } catch (e) {
    console.warn("auditoria", e.message);
  }
}
var ST_SISTEMA = { uid: "sistema", nome: "Sistema (automático)", role: "SISTEMA", perms: new Set(ST_PERMS) };
var ST_IA_ATOR = { uid: "ia", nome: "IA do suporte técnico", role: "IA", perms: new Set() };
async function stNotificar(para, titulo, texto, extra = {}) {
  try {
    await stCol("suporteNotif").add({ para, titulo: stTxt(titulo, 140), texto: stTxt(texto, 600), em: Date.now(), lida: false, ...extra });
  } catch (e) {
  }
}
async function stEmail(para, assunto, texto, anexos = [], titulo = "") {
  if (!brevoLigado()) return { ok: false, motivo: "Brevo não configurado (BREVO_API_KEY)" };
  try {
    await enviarEmail({ para, assunto, titulo: titulo || assunto, texto, anexos: anexos.length ? anexos : void 0 });
    return { ok: true };
  } catch (e) {
    return { ok: false, motivo: e.message };
  }
}
// ---------- utilidades ----------
var stNorm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
var ST_VAZIAS = new Set("a o e de da do das dos em no na nos nas um uma para por com que nao se ao aos as os eu ele ela meu minha esta este isso esse essa ja mais muito foi ser tem ter".split(" "));
var stTokens = (s) => new Set(stNorm(s).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !ST_VAZIAS.has(w)));
function stSimilar(a, b) {
  const A = stTokens(a), B = stTokens(b);
  if (!A.size || !B.size) return 0;
  let i = 0;
  for (const w of A) if (B.has(w)) i++;
  return i / (A.size + B.size - i);
}
var stMascCpf = (c) => {
  const d = String(c || "").replace(/\D/g, "");
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : "";
};
var stHojeLocal = () => new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
function stJson(t) {
  try {
    return JSON.parse(String(t || "").replace(/^```(json)?|```$/g, "").trim());
  } catch (e) {
    const m = String(t || "").match(/\{[\s\S]*\}/);
    try {
      return m ? JSON.parse(m[0]) : null;
    } catch (e2) {
      return null;
    }
  }
}
async function stIA(mensagens, { json = false, max = 700 } = {}) {
  let chave = "";
  try {
    chave = await chaveIA();
  } catch (e) {
  }
  if (!chave) chave = process.env.GROQ_API_KEY || (await config()).iaChave || "";
  if (!chave) return null;
  try {
    const r = await groqChat(chave, mensagens, { temperatura: 0.2, max, json });
    return json ? stJson(r.texto) : String(r.texto || "").trim();
  } catch (e) {
    console.warn("ia suporte", e.message);
    return null;
  }
}
// minutos de SLA somados à data, contando só o horário comercial quando ligado (fuso de Brasília, UTC-3)
function stSomarMin(inicio, minutos, cfg) {
  if (!cfg.horarioComercial) return inicio + minutos * 6e4;
  const [hi, mi] = cfg.horario.inicio.split(":").map(Number), [hf, mf] = cfg.horario.fim.split(":").map(Number), fer = new Set(cfg.feriados);
  let t = inicio, resto = minutos;
  for (let g = 0; g < 800 && resto > 0; g++) {
    const loc = new Date(t - 3 * 36e5), ds = loc.toISOString().slice(0, 10), dow = loc.getUTCDay(), meia = Date.parse(ds + "T00:00:00Z") + 3 * 36e5;
    const abre = meia + (hi * 60 + mi) * 6e4, fecha = meia + (hf * 60 + mf) * 6e4, amanha = meia + 864e5 + (hi * 60 + mi) * 6e4;
    if (!cfg.horario.dias.includes(dow) || fer.has(ds) || t >= fecha) {
      t = amanha;
      continue;
    }
    if (t < abre) t = abre;
    const livre = (fecha - t) / 6e4;
    if (resto <= livre) return t + resto * 6e4;
    resto -= livre;
    t = amanha;
  }
  return t;
}
function stPrazos(inicio, prioridade, cfg) {
  const s = cfg.sla[prioridade] || cfg.sla.MEDIA, maxMin = cfg.prazoMaxHoras * 60;
  const resp = stSomarMin(inicio, Math.min(s.resp, maxMin), cfg), resol = Math.min(stSomarMin(inicio, Math.min(s.resol, maxMin), cfg), inicio + cfg.prazoMaxHoras * 36e5 * (cfg.horarioComercial ? 3 : 1));
  return { primeiraRespostaAte: resp, resolucaoAte: resol, inicio, prioridade, respMin: s.resp, resolMin: s.resol };
}
// ---------- classificação (regras + IA) ----------
function stClassificarRegras(texto, cfg, tipo) {
  const t = stNorm(texto), r = { categoria: "", subcategoria: "", prioridade: "MEDIA", gravidade: 2, origem: "regras", causas: [] };
  const regras = [
    [/senha|esqueci|redefin|login|entrar|matricula|autenticador|codigo de acesso|duas etapas/, "Acesso e login"],
    [/bloquead|acesso restrito|desativad|suspens/, "Acesso e login"],
    [/trava|qr ?code|usb|device owner|imei|frp|liberar o aparelho|aparelho travado/, "Trava do aparelho"],
    [/pix|boleto|carne|parcela|baixa|asaas|pagamento|repasse|cobranc/, "Pagamentos e cobranca"],
    [/analise|motor|reprovad|aprovad|credito|pre-analise|preanalise|documento/, "Analise de credito"],
    [/venda|proposta|contrato|assinatura|entrada/, "Vendas e contratos"],
    [/notebook|localizacao|gps|fora da loja/, "Notebook e localizacao"],
    [/whatsapp|e-?mail|brevo|datacon|integra/, "Integracoes"],
    [/loja|licenc|vendedor novo|cadastro da loja/, "Loja e cadastros"],
    [/servidor|banco de dados|firestore|permission|316|api|fora do ar|cron/, "Banco de dados e servidor"],
    [/erro|travou|tela branca|nao carrega|lento|lentidao|bug/, "Erro do sistema"],
    [/sugest|melhoria|seria bom|novo recurso|duvida|como faco/, "Melhoria ou solicitacao"]
  ];
  const cats = Object.keys(cfg.categorias), achar = (n) => cats.find((c) => stNorm(c) === stNorm(n)) || "";
  for (const [rx, c] of regras) if (rx.test(t)) {
    r.categoria = achar(c);
    if (r.categoria) break;
  }
  const cods = codigosNoTexto(texto);
  if (cods.length) {
    const e = ERROS[cods[0]];
    if (e && ST_GRUPO_ERRO[e.g]) r.categoria = achar(ST_GRUPO_ERRO[e.g]) || r.categoria;
    r.codigos = cods;
    r.causas = cods.map((c) => `Código ${c}: ${ERROS[c].t}. ${ERROS[c].x}`);
  }
  if (tipo === "RESET" && !r.categoria) r.categoria = achar("Acesso e login");
  if (!r.categoria) r.categoria = achar("Erro do sistema") || cats[0];
  const subs = cfg.categorias[r.categoria]?.sub || [];
  r.subcategoria = subs.find((s) => stTokens(texto).has(stNorm(s).split(" ")[0])) || (tipo === "RESET" ? subs.find((s) => /senha/i.test(s)) || subs[0] : subs[0]) || "";
  if (/fora do ar|nenhuma venda|ninguem consegue|todas as lojas|todos os vendedores|parou tudo|sistema caiu|nao abre para ninguem/.test(t)) r.prioridade = "CRITICA", r.gravidade = 4;
  else if (/nao consigo vender|venda parada|cliente esperando|travou a venda|erro|nao consigo|bloque/.test(t)) r.prioridade = "ALTA", r.gravidade = 3;
  else if (/duvida|como faco|sugest|melhoria|quando possivel/.test(t)) r.prioridade = "BAIXA", r.gravidade = 1;
  if (tipo === "RESET") r.prioridade = r.prioridade === "CRITICA" ? "CRITICA" : "ALTA", r.gravidade = Math.max(3, r.gravidade);
  r.nivel = cfg.categorias[r.categoria]?.nivel || "N1";
  if (r.prioridade === "CRITICA" && r.nivel === "N1") r.nivel = "N2";
  r.modulo = cfg.categorias[r.categoria]?.modulo || "";
  return r;
}
async function stClassificarIA(dados, cfg) {
  const cats = Object.entries(cfg.categorias).map(([c, v]) => `${c} (nível ${v.nivel}; subcategorias: ${(v.sub || []).join(", ")})`).join("\n");
  const j = await stIA([
    { role: "system", content: `Você classifica chamados do suporte técnico da NexumCell (financeira de celulares com trava; portais do vendedor, gerente, dono, SOLUTION, financeiro; servidor no Cloudflare; banco Firestore). Use SOMENTE as categorias abaixo. Prioridade: CRITICA (sistema indisponível ou operação essencial parada), ALTA (função importante comprometida), MEDIA (problema com alternativa temporária), BAIXA (dúvida, pedido ou melhoria). Gravidade de 1 a 4. Nível: N1 (dúvidas, acesso, senha, configurações básicas), N2 (falhas de funcionalidade, integrações, erros de processamento, diagnóstico), N3 (bugs complexos, falhas críticas, servidor, API, banco de dados, programação). Nunca diga que o problema está resolvido. Responda SOMENTE em JSON: {"categoria":"","subcategoria":"","prioridade":"","gravidade":1,"nivel":"","modulo":"","resumo":"1 frase","causas":["até 3 causas prováveis"]}.
CATEGORIAS:
${cats}` },
    { role: "user", content: JSON.stringify(dados).slice(0, 5e3) }
  ], { json: true, max: 500 });
  if (!j || !cfg.categorias[j.categoria]) return null;
  return {
    categoria: j.categoria,
    subcategoria: (cfg.categorias[j.categoria].sub || []).includes(j.subcategoria) ? j.subcategoria : cfg.categorias[j.categoria].sub?.[0] || "",
    prioridade: ST_PRI.includes(j.prioridade) ? j.prioridade : "MEDIA",
    gravidade: Math.min(4, Math.max(1, Math.round(+j.gravidade) || 2)),
    nivel: ST_NIVEIS.includes(j.nivel) ? j.nivel : cfg.categorias[j.categoria].nivel || "N1",
    modulo: stTxt(j.modulo, 80) || cfg.categorias[j.categoria].modulo || "",
    resumo: stTxt(j.resumo, 300),
    causas: (Array.isArray(j.causas) ? j.causas : []).slice(0, 3).map((x) => stTxt(x, 200)),
    origem: "ia"
  };
}
// ---------- distribuição automática ----------
async function stEquipe() {
  return (await stCol("suporteEquipe").where("situacao", "==", "ATIVO").get()).docs.map((d) => ({ uid: d.id, ...d.data() }));
}
async function stCargas() {
  const ab = (await stCol("suporteTecnico").where("aberto", "==", true).get()).docs.map((d) => d.data()), m = {};
  for (const c of ab) if (c.tecnicoUid) m[c.tecnicoUid] = (m[c.tecnicoUid] || 0) + 1;
  return m;
}
async function stEscolherTecnico(ch, cfg, evitar = []) {
  const eq = (await stEquipe()).filter((e) => !evitar.includes(e.uid) && (ST_NIVEL_N[e.nivel] || 1) >= (ST_NIVEL_N[ch.nivel] || 1));
  if (!eq.length) return null;
  const carga = await stCargas(), agora = Date.now();
  const nota = (e) => {
    const online = e.disponivel === true && agora - (e.vistoEm || 0) < 15 * 6e4, cap = Number(e.capacidade) || cfg.capacidadePadrao, c = carga[e.uid] || 0;
    if (c >= cap) return 1e6 + c;
    return (online ? 0 : 500) + ((e.especialidades || []).includes(ch.categoria) ? 0 : 60) + ((ST_NIVEL_N[e.nivel] || 1) - (ST_NIVEL_N[ch.nivel] || 1)) * 40 + c * 25;
  };
  eq.sort((a, b) => nota(a) - nota(b));
  return eq[0];
}
// ---------- localizar pessoas, vendas e clientes ----------
async function stUsuarioPor({ uid, matricula, email }) {
  if (uid) {
    const u = (await stCol("users").doc(String(uid)).get()).data();
    return u ? { ...u, id: String(uid) } : null;
  }
  if (matricula) {
    const m = String(matricula).trim().toUpperCase(), l = (await stCol("logins").doc(m).get()).data();
    if (l?.uid) {
      const u = (await stCol("users").doc(l.uid).get()).data();
      if (u) return { ...u, id: l.uid };
    }
  }
  if (email) {
    const s = await stCol("users").where("email", "==", String(email).trim().toLowerCase()).limit(1).get();
    if (!s.empty) return { ...s.docs[0].data(), id: s.docs[0].id };
  }
  return null;
}
async function stVendaPorProtocolo(p) {
  const x = String(p || "").trim().toUpperCase(), m = x.match(/^V(\d{6})-(\d+)$/);
  if (!m) return null;
  const l = (await stCol("vendas").where("numero", "==", +m[2]).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  return l.find((v) => {
    const d = new Date((v.criadoEm || 0) - 3 * 36e5).toISOString();
    return d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10) === m[1];
  }) || l[0] || null;
}
async function stDadosCliente(cpf) {
  const d = String(cpf || "").replace(/\D/g, "");
  if (d.length !== 11) return null;
  const vs = (await stCol("vendas").where("clienteCpf", "==", d).get()).docs.map((x) => x.data());
  const v = vs.sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0))[0];
  return { cpf: d, cpfMasc: stMascCpf(d), nome: v?.clienteNome || v?.cliente?.nome || "", contratos: vs.length, ativos: vs.filter((x) => ["ATIVA", "INSTALANDO"].includes(x.status)).length };
}
// ---------- leitura do chamado ----------
async function stChamado(id) {
  const ref = stCol("suporteTecnico").doc(String(id || "")), s = await ref.get();
  if (!s.exists) throw stErro("Chamado não encontrado.", 404);
  return { ref, c: { id: ref.id, ...s.data() } };
}
async function stMensagem(id, msg) {
  await stCol("suporteTecnico").doc(id).collection("mensagens").add({ em: Date.now(), publica: true, anexos: [], ...msg });
}
async function stInterno(id, msg) {
  await stCol("suporteTecnico").doc(id).collection("interno").add({ em: Date.now(), anexos: [], ...msg });
}
function stAnexosOk(l) {
  return (Array.isArray(l) ? l : []).slice(0, 12).map((a) => ({ id: stTxt(a.id, 60).replace(/[^A-Za-z0-9_-]/g, ""), nome: stTxt(a.nome, 120), tipo: stTxt(a.tipo, 80), tam: Number(a.tam) || 0, partes: Number(a.partes) || 0 })).filter((a) => a.id);
}
var stLinkArquivo = (a) => (process.env.PORTAL_ORIGEM || "https://nexumrh.github.io") + "/dono/suporte-tecnico/arquivo.html?id=" + encodeURIComponent(a.id);
async function stAnexosEmail(anexos) {
  const out = [];
  let tot = 0;
  for (const a of anexos) {
    if (a.partes || !/^image\//.test(a.tipo) || a.tam > 9e5 || tot > 3e6) continue;
    const d = (await stCol("suporteArquivos").doc(a.id).get()).data();
    const b64 = String(d?.data || "").replace(/^data:[^,]*,/, "");
    if (b64) {
      out.push({ name: a.nome || a.id + ".jpg", content: b64 });
      tot += b64.length;
    }
  }
  return out;
}
// ---------- abrir ----------
async function stAbrir(q, b) {
  stPode(q, "abrir");
  const cfg = await stConfig(), agora = Date.now();
  const tipo = ["RESET", "PROBLEMA", "ACESSO", "SOLICITACAO"].includes(b.tipo) ? b.tipo : "PROBLEMA";
  const desc = stTxt(b.descricao, 4e3);
  let u = null, origem = "SOLUTION", at = null;
  if (b.atendimentoId) at = (await stCol("atendimentos").doc(String(b.atendimentoId)).get()).data() || null;
  if (at?.origem === "DATACON") origem = "DATACON";
  if (b.matricula || b.usuarioUid || b.usuarioEmail) u = await stUsuarioPor({ uid: b.usuarioUid, matricula: b.matricula, email: b.usuarioEmail });
  if (!u && origem !== "DATACON") throw stErro("Usuário não encontrado. Confira a matrícula (M e 7 números) com quem chamou.", 404);
  if (tipo !== "RESET" && desc.length < 5) throw stErro("Descreva o problema com as palavras do usuário.");
  let venda = null;
  if (b.vendaProtocolo) {
    venda = await stVendaPorProtocolo(b.vendaProtocolo);
    if (!venda) throw stErro("Não achei a venda com este protocolo (ex.: V261211-1234).", 404);
  }
  if (!venda && b.vendaId) {
    const vs = await stCol("vendas").doc(stTxt(b.vendaId, 80)).get();
    if (!vs.exists) throw stErro("Venda não encontrada.", 404);
    venda = { id: vs.id, ...vs.data() };
  }
  // 12/12 noite: pedido de cancelamento feito pelo SOLUTION. A matrícula informada autoriza: tem de ser do vendedor da venda ou do gerente da loja dela.
  let pedidoCanc = null;
  if (b.pedidoCancelamento) {
    if (!venda) throw stErro("Informe a venda que deve ser cancelada.");
    if (!u) throw stErro("Informe a matrícula do vendedor ou do gerente da venda.");
    const autoriza = u.id === venda.vendedorUid || (u.role === "GERENTE" && !!u.lojaId && u.lojaId === venda.lojaId);
    if (!autoriza) throw stErro("Esta matrícula não é do vendedor da venda nem do gerente da loja dela.", 403);
    if (["CANCELADA", "QUITADA", "REPROVADA", "RETOMADA"].includes(venda.status)) throw stErro(`A venda nº ${venda.numero} já está ${String(venda.status).toLowerCase()}.`, 409);
    const abertoCanc = (await stCol("suporteTecnico").where("vendaId", "==", venda.id).get()).docs.map((d) => d.data()).find((x) => x.aberto && x.pedidoCancelamento && x.pedidoCancelamento.status !== "FEITO");
    if (abertoCanc) throw stErro(`Já existe um pedido de cancelamento aberto para esta venda (protocolo ${abertoCanc.protocolo}).`, 409);
    const motivoC = stTxt(b.pedidoCancelamento.motivo, 300);
    if (motivoC.length < 3) throw stErro("Escreva o motivo do cancelamento.");
    pedidoCanc = { status: "AGUARDANDO_NEXUMCELL", motivo: motivoC, em: agora, pedidoPor: q.nome, pedidoPorUid: q.uid, autorizadoPorUid: u.id, autorizadoPorNome: u.nome || "", autorizadoPorMatricula: u.codigo || "", autorizadoPorRole: u.role || "",
      venda: { status: venda.status || "", entrada: +(venda.entradaPaga?.valor || 0), credito: +(venda.entradaCredito?.valor || 0), usado: !!venda.usado, assinado: !!venda.assinadoEm } };
  }
  const cliente = b.clienteCpf ? await stDadosCliente(b.clienteCpf) : null;
  if (b.clienteCpf && !cliente) throw stErro("CPF do cliente inválido.");
  const texto = [desc, b.categoria, b.subcategoria, tipo === "RESET" ? "reset de senha" : ""].join(" ");
  let cl = stClassificarRegras(texto, cfg, tipo);
  if (cfg.iaClassificar && desc.length >= 12) {
    const ia = await stClassificarIA({ tipo, descricao: desc, perfilUsuario: u?.role || at?.perfil || "", venda: venda ? { status: venda.status } : null, contexto: b.contexto || null }, cfg);
    if (ia) cl = { ...cl, ...ia, codigos: cl.codigos };
  }
  if (b.categoria && cfg.categorias[b.categoria]) {
    cl.categoria = b.categoria;
    cl.subcategoria = (cfg.categorias[b.categoria].sub || []).includes(b.subcategoria) ? b.subcategoria : cl.subcategoria;
    cl.nivel = ST_NIVEL_N[cl.nivel] > ST_NIVEL_N[cfg.categorias[b.categoria].nivel] ? cl.nivel : cfg.categorias[b.categoria].nivel;
  }
  if (ST_PRI.includes(b.prioridade)) cl.prioridade = b.prioridade, cl.prioridadeManual = true;
  if (ST_NIVEL_N[b.nivel]) cl.nivel = b.nivel;
  if (pedidoCanc) cl.categoria = "Vendas e contratos", cl.subcategoria = "Cancelamento de venda", cl.modulo = "Vendas";
  // duplicados: mesmo usuário com chamado aberto parecido, ou texto muito parecido
  const abertos = (await stCol("suporteTecnico").where("aberto", "==", true).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const dups = abertos.map((x) => ({ x, s: stSimilar(desc, x.descricao) + (u && x.usuarioUid === u.id ? 0.25 : 0) + (x.categoria === cl.categoria ? 0.1 : 0) })).filter((y) => y.s >= 0.45).sort((a, b2) => b2.s - a.s).slice(0, 5).map((y) => y.x.id);
  const protocolo = await stProtocolo();
  const sla = { ...stPrazos(agora, cl.prioridade, cfg), alertaResp: false, alertaResol: false, violacoes: [], pausadoMs: 0 };
  const doc = {
    protocolo, tipo, status: "ABERTO", aberto: true, v2: true, origem,
    matricula: u?.codigo || "", usuarioUid: u?.id || "", usuarioNome: u?.nome || at?.nome || "", usuarioEmail: String(u?.email || "").toLowerCase(), role: u?.role || "",
    lojaId: u?.lojaId || venda?.lojaId || "", lojaNome: venda?.lojaNome || (u?.lojaId ? (await stCol("lojas").doc(u.lojaId).get()).data()?.nome || "" : "") || at?.lojaNome || "",
    departamento: stTxt(b.departamento, 60) || (u?.role === "GERENTE" ? "Gerência da loja" : u?.role === "VENDEDOR" ? "Vendas da loja" : origem === "DATACON" ? "DATACON" : "NexumCell"),
    descricao: desc || (tipo === "RESET" ? "Pedido de reset de senha." : ""), categoria: cl.categoria, subcategoria: cl.subcategoria, prioridade: cl.prioridade, gravidade: cl.gravidade, nivel: cl.nivel, modulo: stTxt(b.modulo, 80) || cl.modulo || "",
    classificacao: { origem: cl.origem, resumo: cl.resumo || "", causas: cl.causas || [], codigos: cl.codigos || [], manual: !!cl.prioridadeManual },
    possiveisDuplicados: dups, sla,
    cliente: cliente ? { cpfMasc: cliente.cpfMasc, nome: cliente.nome, contratos: cliente.contratos, ativos: cliente.ativos } : null, clienteCpfHash: cliente ? await stHash(cliente.cpf) : "",
    vendaProtocolo: venda ? String(b.vendaProtocolo || "").toUpperCase() : "", vendaId: venda?.id || "", vendaNumero: venda?.numero || "", vendaStatus: venda?.status || "",
    atendimentoId: stTxt(b.atendimentoId, 80), contexto: b.contexto && typeof b.contexto === "object" ? { url: stTxt(b.contexto.url, 300), erro: stTxt(b.contexto.erro, 600), navegador: stTxt(b.contexto.navegador, 200), tela: stTxt(b.contexto.tela, 80) } : null,
    anexos: stAnexosOk(b.anexos), tecnicoUid: "", tecnicoNome: "",
    ...pedidoCanc ? { pedidoCancelamento: pedidoCanc } : {},
    criadoEm: agora, criadoPor: q.nome, criadoPorUid: q.uid, criadoPorRole: q.role, atualizadoEm: agora,
    lidoUsuario: false, naoLidoUsuario: false, naoLidoSolution: false, naoLidoTecnico: true, reaberturas: 0, msgsPublicas: 1
  };
  if (cfg.distribuicaoAuto) {
    const t = await stEscolherTecnico(doc, cfg);
    if (t) doc.tecnicoUid = t.uid, doc.tecnicoNome = t.nome || "", doc.atribuidoEm = agora, doc.atribuicao = "automatica";
  }
  await stCol("suporteTecnico").doc(protocolo).set(doc);
  await stMensagem(protocolo, { de: "SOLUTION", porNome: q.nome, porUid: q.uid, texto: doc.descricao, anexos: doc.anexos, tipo: "abertura" });
  await stAudit(q, "Abriu o chamado", protocolo, `${ST_PRI_NOME[doc.prioridade]} · ${doc.categoria} · ${doc.usuarioNome} (${doc.matricula || origem})`);
  if (pedidoCanc) {
    await stAudit(q, "Pediu o cancelamento de uma venda", protocolo, `venda nº ${doc.vendaNumero} · autorizado por ${pedidoCanc.autorizadoPorNome} (${pedidoCanc.autorizadoPorMatricula}) · ${pedidoCanc.motivo}`, { critica: true });
    await stCancAvisarDono(doc).catch((e) => console.warn("aviso cancelamento", e.message));
  }
  await stAudit(cl.origem === "ia" ? ST_IA_ATOR : ST_SISTEMA, cl.origem === "ia" ? "IA classificou o chamado" : "Classificação automática por regras", protocolo, `${doc.categoria} / ${doc.subcategoria} · prioridade ${ST_PRI_NOME[doc.prioridade]} · nível ${doc.nivel}${cl.resumo ? " · " + cl.resumo : ""}`);
  if (doc.tecnicoUid) {
    await stAudit(ST_SISTEMA, "Atribuído automaticamente", protocolo, `${doc.tecnicoNome} (${doc.nivel})`);
    await stNotificar(doc.tecnicoUid, `Novo chamado ${protocolo}`, `${ST_PRI_NOME[doc.prioridade]} · ${doc.categoria}: ${doc.descricao.slice(0, 200)}`, { chamadoId: protocolo, tipo: "NOVO" });
  } else await stNotificar("TECNICOS", `Novo chamado ${protocolo} na fila ${doc.nivel}`, `${ST_PRI_NOME[doc.prioridade]} · ${doc.categoria}: ${doc.descricao.slice(0, 200)}`, { chamadoId: protocolo, tipo: "NOVO", nivel: doc.nivel });
  await stNotificar("DONO", `Novo chamado técnico ${protocolo}`, `${ST_PRI_NOME[doc.prioridade]} · ${doc.categoria} · aberto por ${q.nome}`, { chamadoId: protocolo, tipo: "NOVO" });
  if (doc.prioridade === "CRITICA") await stAlertaEmail(`Chamado CRÍTICO ${protocolo}`, `${doc.categoria} / ${doc.subcategoria}\n\n${doc.descricao}\n\nAberto por ${q.nome}. Prazo de resolução: ${new Date(sla.resolucaoAte - 3 * 36e5).toISOString().slice(0, 16).replace("T", " ")} (Brasília).\n\nAbra a Central de Suporte Técnico: ${ST_URL_APP()}`, doc.tecnicoUid);
  if (doc.atendimentoId && at) {
    try {
      await stCol("atendimentos").doc(doc.atendimentoId).set({ msgs: [...at.msgs || [], { de: "atendente", em: agora, por: q.nome, t: `Encaminhei o seu pedido ao suporte técnico da NexumCell.\nProtocolo: ${protocolo}\nPrazo para a solução: até ${Math.round((sla.resolucaoAte - agora) / 36e5)} h.\nVocê recebe a resposta por e-mail e no sininho do seu portal.` }].slice(-300), naoLidoUser: true, atualizadoEm: agora, protocoloTecnico: protocolo }, { merge: true });
    } catch (e) {
    }
  }
  return { ok: true, protocolo, prioridade: doc.prioridade, nivel: doc.nivel, categoria: doc.categoria, tecnico: doc.tecnicoNome, prazoHoras: Math.round((sla.resolucaoAte - agora) / 36e5), possiveisDuplicados: dups };
}
// 12/12 noite: o técnico cancela a venda do pedido feito pelo SOLUTION e o vendedor (ou gerente) que autorizou recebe a resposta
async function stCancelarVendaTec(q, b) {
  stPode(q, "responder");
  if (!["DONO", "TECNICO"].includes(q.role)) throw stErro("Só a equipe técnica cancela a venda.", 403);
  const { c } = await stChamado(b.id), p = c.pedidoCancelamento;
  if (!p || !c.vendaId) throw stErro("Este chamado não tem pedido de cancelamento de venda.");
  if (p.status === "FEITO") throw stErro("A venda deste chamado já foi cancelada.", 409);
  if (p.status === "RECUSADO") throw stErro("A NexumCell não aprovou este cancelamento.", 409);
  if (p.status !== "APROVADO") throw stErro("Este cancelamento ainda espera a aprovação da NexumCell. Ela confere o repasse à loja e aprova; depois você cancela.", 409);
  if (!c.aberto && c.v2) throw stErro("Este chamado já foi encerrado. Reabra antes de cancelar.");
  const vAtual = (await stCol("vendas").doc(c.vendaId).get()).data() || {};
  if (vAtual.repasse?.status === "PROCESSANDO") throw stErro("O repasse desta venda está sendo enviado à loja agora. Espere terminar e tente de novo.", 409);
  const motivo = stTxt(b.motivo || p.motivo, 300);
  if (motivo.length < 3) throw stErro("Escreva o motivo do cancelamento.");
  const eu = { uid: q.uid, nome: `${q.nome} (suporte técnico)`, role: "SUPORTE", tecnico: true };
  const r = await cancelar({ vendaId: c.vendaId, via: "suporte-tecnico", motivo: `${motivo} · pedido ${c.protocolo}, autorizado por ${p.autorizadoPorNome} (${p.autorizadoPorMatricula}), aprovado pela NexumCell (${p.aprovacao?.por || ""})` }, eu, { aprovadoNexumCell: true, chamado: c.id, aprovadoPor: p.aprovacao?.por || "", aprovadoEm: p.aprovacao?.em || 0 });
  const agora = Date.now();
  await stCol("suporteTecnico").doc(c.id).set({ pedidoCancelamento: { ...p, status: "FEITO", feitoEm: agora, feitoPor: q.nome, feitoPorUid: q.uid, motivoFinal: motivo, resultado: { estoque: r.estoque || "", cobrancasApagadas: r.apagadas || 0, entrada: r.entrada || 0, contrato: !!r.contrato, estorno: r.estorno || 0 } }, vendaStatus: "CANCELADA", atualizadoEm: agora }, { merge: true });
  await stAudit(q, "Cancelou a venda do pedido", c.id, `venda nº ${r.numero} · ${motivo}${r.entrada ? ` · entrada de R$ ${r.entrada.toFixed(2)} a devolver` : ""}`, { critica: true });
  const brl2 = (x) => "R$ " + (+x).toFixed(2).replace(".", ",");
  const texto = [`A venda nº ${r.numero} foi cancelada pelo suporte técnico.`, `Motivo: ${motivo}`,
    r.contrato ? "O contrato assinado ficou marcado como cancelado." : "", r.estoque ? `O aparelho (IMEI ${r.estoque}) voltou ao estoque da loja.` : "",
    r.entrada ? `A entrada de ${brl2(r.entrada)} precisa ser devolvida ao cliente (fica registrado na venda).` : "",
    r.estorno ? `O repasse desta venda já tinha sido pago à loja: ${brl2(r.estorno)} voltam para a NexumCell (descontados do próximo repasse ou pagos pelo link que a NexumCell envia).` : "",
    `Protocolo: ${c.protocolo}`].filter(Boolean).join("\n");
  const env = await stResponder(q, { id: c.id, texto, email: true, sistema: true }, false);
  return { ok: true, numero: r.numero, estoque: r.estoque || "", entrada: r.entrada || 0, contrato: !!r.contrato, avisado: c.usuarioNome || "", emailOk: env.emailOk, emailMotivo: env.emailMotivo };
}
// ---------- CANC_APROV_14DEZ: aprovação da NexumCell, repasse à loja e estorno ----------
async function stCancAvisarDono(doc) {
  const titulo = `Cancelamento para aprovar: venda nº ${doc.vendaNumero}`, texto = `${doc.lojaNome || ""} · pedido ${doc.protocolo} · motivo: ${doc.pedidoCancelamento?.motivo || ""}. Confira o repasse à loja e aprove ou recuse.`;
  await stNotificar("DONO", titulo, texto, { chamadoId: doc.protocolo, tipo: "CANCELAMENTO_APROVAR" });
  await stCol("notificacoes").add({ para: "DONO", tipo: "CANCELAMENTO_APROVAR", em: Date.now(), lida: false, titulo, texto, chamadoId: doc.protocolo, vendaId: doc.vendaId || "" }).catch(() => {});
  if (process.env.DONO_EMAIL) await stEmail(String(process.env.DONO_EMAIL).toLowerCase(), `NexumCell · ${titulo}`, `${texto}\n\nAbra o Painel NexumCell, em Suporte técnico, ou a Central de Suporte Técnico: ${ST_URL_APP()}`).catch(() => null);
}
function stCancRepasse(v) {
  const rp = v.repasse || {}, est = v.estorno || {}, r2x = (x) => Math.round((+x || 0) * 100) / 100;
  const valorPrevisto = r2x(Math.max(0, (+v.valor || 0) - (+v.entrada || 0)));
  const pago = rp.status === "PAGO" && !rp.devolvido;
  return { numero: v.numero || "", status: v.status || "", valor: r2x(v.valor), entrada: r2x(v.entradaPaga?.valor || v.entrada || 0), lojaNome: v.lojaNome || "", clienteNome: v.clienteNome || "",
    repasse: { status: rp.status || "NAO_FEITO", pago, valor: r2x(rp.valor || (pago ? valorPrevisto : 0)), previsto: valorPrevisto, pagoEm: rp.pagoEm || "", forma: rp.forma || "", transferido: r2x(rp.transferido || 0), descontoEstorno: r2x(rp.descontoEstorno || 0), devolvido: !!rp.devolvido, processando: rp.status === "PROCESSANDO" },
    estorno: { status: est.status || (v.status === "CANCELADA" && pago ? "PENDENTE" : ""), valor: r2x(est.valor || (pago ? rp.valor || valorPrevisto : 0)), link: est.cobranca?.url || "", solicitadoEm: est.solicitado?.em || 0, solicitadoPor: est.solicitado?.por || "" } };
}
async function stCancInfo(q, b) {
  const { c } = await stChamado(b.id);
  if (!c.pedidoCancelamento || !c.vendaId) throw stErro("Este chamado não tem pedido de cancelamento de venda.");
  const v = (await stCol("vendas").doc(c.vendaId).get()).data();
  if (!v) throw stErro("Venda não encontrada.", 404);
  return { ok: true, pedido: c.pedidoCancelamento, venda: stCancRepasse(v) };
}
async function stCancDecidir(q, b) {
  if (q.role !== "DONO") throw stErro("Só a NexumCell aprova ou recusa o cancelamento.", 403);
  const { c } = await stChamado(b.id), p = c.pedidoCancelamento, aprovar = b.aprovar === true, motivo = stTxt(b.motivo, 300), agora = Date.now();
  if (!p || !c.vendaId) throw stErro("Este chamado não tem pedido de cancelamento de venda.");
  if (!["AGUARDANDO_NEXUMCELL", "PENDENTE"].includes(p.status)) throw stErro(p.status === "APROVADO" ? "Este cancelamento já foi aprovado." : p.status === "FEITO" ? "A venda já foi cancelada." : "Este pedido já foi recusado.", 409);
  if (motivo.length < 4) throw stErro(aprovar ? "Escreva o motivo da aprovação (fica na auditoria)." : "Escreva o motivo da recusa (vai para quem pediu).");
  const v = (await stCol("vendas").doc(c.vendaId).get()).data() || {}, info = stCancRepasse(v);
  if (["CANCELADA", "QUITADA", "REPROVADA", "RETOMADA"].includes(v.status)) throw stErro(`A venda nº ${v.numero} já está ${String(v.status).toLowerCase()}.`, 409);
  const brl2 = (x) => "R$ " + (+x).toFixed(2).replace(".", ",");
  const repTxt = info.repasse.pago ? `repasse de ${brl2(info.repasse.valor)} pago à loja em ${info.repasse.pagoEm || "?"} (vira estorno)` : info.repasse.processando ? "repasse sendo enviado" : "sem repasse pago à loja";
  const decisao = { em: agora, por: q.nome, porUid: q.uid, motivo, repasse: info.repasse };
  if (aprovar) {
    await stCol("suporteTecnico").doc(c.id).set({ pedidoCancelamento: { ...p, status: "APROVADO", aprovacao: decisao }, atualizadoEm: agora, naoLidoTecnico: true }, { merge: true });
    await stMensagem(c.id, { de: "SISTEMA", porNome: "NexumCell", texto: "A NexumCell aprovou o cancelamento. O suporte técnico vai cancelar a venda e avisar você.", tipo: "aprovacao" });
    await stAudit(q, "Aprovou o cancelamento da venda", c.id, `venda nº ${c.vendaNumero} · ${repTxt} · ${motivo}`, { critica: true });
    if (c.tecnicoUid) await stNotificar(c.tecnicoUid, `Cancelamento aprovado: venda nº ${c.vendaNumero}`, `A NexumCell aprovou. Pode cancelar pelo chamado ${c.protocolo}. ${repTxt}.`, { chamadoId: c.id, tipo: "CANCELAMENTO_APROVADO" });
    else await stNotificar("TECNICOS", `Cancelamento aprovado: venda nº ${c.vendaNumero}`, `A NexumCell aprovou. Pode cancelar pelo chamado ${c.protocolo}. ${repTxt}.`, { chamadoId: c.id, tipo: "CANCELAMENTO_APROVADO" });
    return { ok: true, status: "APROVADO" };
  }
  await stCol("suporteTecnico").doc(c.id).set({ pedidoCancelamento: { ...p, status: "RECUSADO", recusa: decisao }, atualizadoEm: agora }, { merge: true });
  await stAudit(q, "Recusou o cancelamento da venda", c.id, `venda nº ${c.vendaNumero} · ${repTxt} · ${motivo}`, { critica: true });
  if (c.tecnicoUid) await stNotificar(c.tecnicoUid, `Cancelamento recusado: venda nº ${c.vendaNumero}`, motivo, { chamadoId: c.id, tipo: "CANCELAMENTO_RECUSADO" });
  const env = await stResponder(q, { id: c.id, texto: `A NexumCell não aprovou o cancelamento da venda nº ${c.vendaNumero}.\nMotivo: ${motivo}\nA venda continua como está. Protocolo: ${c.protocolo}`, email: true, sistema: true }, true);
  return { ok: true, status: "RECUSADO", emailOk: env.emailOk };
}
async function stCancEstorno(q, b) {
  if (!["DONO", "TECNICO"].includes(q.role)) throw stErro("Só a NexumCell ou o suporte técnico geram o estorno.", 403);
  stPode(q, "responder");
  const { c } = await stChamado(b.id);
  if (!c.vendaId || c.pedidoCancelamento?.status !== "FEITO") throw stErro("O estorno é gerado depois que a venda for cancelada.");
  const motivoE = stTxt(b.motivo, 300);
  if (motivoE.length < 4) throw stErro("Escreva o motivo do estorno (fica na auditoria).");
  if (!await asaasLigadoSrv()) throw stErro("O Asaas não está configurado no servidor: o estorno fica pendente e é descontado do próximo repasse da loja.", 400);
  const r = await estornoLink(c.vendaId, q, true);
  await stAudit(q, "Gerou o estorno do repasse (cobrança à loja)", c.id, `venda nº ${c.vendaNumero} · ${c.lojaNome || ""} · R$ ${(+r.valor).toFixed(2)} · motivo: ${motivoE}`, { critica: true });
  await stInterno(c.id, { de: "TECNICO", porNome: q.nome, porUid: q.uid, texto: `Estorno do repasse gerado: cobrança de R$ ${(+r.valor).toFixed(2)} à loja ${c.lojaNome || ""}.`, tipo: "estorno" }).catch(() => {});
  return { ok: true, url: r.url, valor: r.valor };
}
async function stHash(t) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("st:" + t)))].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
async function stProtocolo() {
  const dia = stHojeLocal().replace(/-/g, ""), ref = stCol("suporteContadores").doc(dia);
  let n = 0;
  await db.runTransaction(async (t) => {
    const s = await t.get(ref);
    n = (s.exists ? Number(s.data().n) || 0 : 0) + 1;
    t.set(ref, { n, em: Date.now() });
  });
  return "TEC" + dia + String(n).padStart(4, "0");
}
async function stAlertaEmail(assunto, texto, tecUid = "") {
  const para = [process.env.DONO_EMAIL, ...String((await stConfig()).emailsAlerta || "").split(/[,;\s]+/)];
  if (tecUid) {
    const t = (await stCol("suporteEquipe").doc(tecUid).get()).data();
    if (t?.email) para.push(t.email);
  }
  const l = [...new Set(para.filter((x) => /@/.test(x || "")).map((x) => x.toLowerCase()))];
  if (l.length) await stEmail(l, `NexumCell · Suporte técnico · ${assunto}`, texto);
  await stPlantaoAvisar(assunto, texto).catch((e) => console.warn("plantao", e.message));
}
// ---------- respostas prontas, registro de publicações e plantão (12/12) ----------
var ST_RP_CAT = ["Acesso e senha", "Trava e aparelho", "Pagamento", "Venda e cadastro", "Sistema fora do ar", "Outros"];
var ST_RP_PADRAO = [
  ["Acesso e senha", "Acesso liberado", "Olá, {nome}. O seu acesso foi liberado. Saia do portal, entre de novo e confira se está tudo certo. Se ainda der erro, responda este chamado com um print da tela.\nProtocolo {protocolo}."],
  ["Acesso e senha", "Senha redefinida", "Olá, {nome}. A sua senha foi redefinida. No próximo acesso, entre com a senha temporária que chegou no seu e-mail e crie uma senha nova.\nProtocolo {protocolo}."],
  ["Trava e aparelho", "Instalar a trava de novo", "Olá, {nome}. Para instalar a trava de novo:\n1. Restaure o celular de fábrica, sem conta Google.\n2. Conecte no Wi-Fi.\n3. Na tela de boas-vindas, toque 6 vezes no espaço vazio para abrir o leitor de QR code.\n4. Leia o QR code da venda.\n5. Espere a tela verde: a venda conclui sozinha. Se o QR não funcionar, instale pelo cabo USB (não vale para Xiaomi, Redmi e POCO).\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "instalar-trava"],
  ["Trava e aparelho", "Aparelho liberado", "Olá, {nome}. O aparelho foi liberado. Peça ao cliente para deixar o celular conectado à internet por alguns minutos para receber a liberação.\nProtocolo {protocolo}."],
  ["Pagamento", "Pagamento confirmado", "Olá, {nome}. O pagamento foi confirmado e a parcela já aparece como paga. A liberação do aparelho acontece sozinha com o celular conectado à internet.\nProtocolo {protocolo}."],
  ["Pagamento", "Pedir o comprovante", "Olá, {nome}. Para conferir o pagamento, precisamos do comprovante (foto ou PDF) com a data, o valor e o nome de quem pagou. Responda este chamado com o arquivo.\nProtocolo {protocolo}."],
  ["Venda e cadastro", "Venda cancelada", "Olá, {nome}. A venda foi cancelada conforme o pedido. O contrato foi anulado e o aparelho voltou ao estoque da loja.\nProtocolo {protocolo}."],
  ["Venda e cadastro", "Cadastro corrigido", "Olá, {nome}. Os dados do cadastro foram corrigidos. Confira na venda e, se ainda houver algo errado, responda este chamado.\nProtocolo {protocolo}."],
  ["Venda e cadastro", "Pedir mais informações", "Olá, {nome}. Para seguir com o chamado, precisamos de: número da venda (ou protocolo), print da tela com o erro e o horário em que aconteceu.\nProtocolo {protocolo}."],
  ["Sistema fora do ar", "Instabilidade em análise", "Olá, {nome}. Estamos com uma instabilidade no sistema e a equipe técnica já está trabalhando nisso. Avisaremos por aqui assim que normalizar.\nProtocolo {protocolo}."],
  ["Sistema fora do ar", "Sistema normalizado", "Olá, {nome}. O sistema voltou a funcionar normalmente. Atualize a página (ou saia e entre de novo) e tente outra vez.\nProtocolo {protocolo}."],
  ["Outros", "Encaminhado à equipe especializada", "Olá, {nome}. Encaminhamos o seu chamado para a equipe especializada. Você recebe a resposta por e-mail e no sininho do portal.\nProtocolo {protocolo}."],
  ["Outros", "Chamado resolvido", "Olá, {nome}. O seu chamado foi resolvido. Se o problema voltar, responda por aqui.\nProtocolo {protocolo}."],
  ["Trava e aparelho", "Cliente: celular bloqueado", "Olá, {nome}. O celular do cliente bloqueia quando tem parcela em atraso. Para liberar:\n1. Na própria tela de bloqueio, o cliente toca em Pagar agora com Pix e paga pelo app do banco.\n2. Com a internet ligada, o celular libera sozinho alguns minutos depois que o pagamento cai.\n3. Se ele já pagou, peça para tocar em Já paguei: verificar agora.\n4. Sem internet, a loja pode passar o código de liberação que aparece na tela.\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "celular-bloqueado"],
  ["Pagamento", "Cliente: pagar a parcela pelo Pix", "Olá, {nome}. O cliente paga a parcela sozinho pelo app NexumCell:\n1. Abrir o app e conferir a próxima parcela na tela inicial.\n2. Tocar em Pagar com Pix: o código sai com o valor do dia.\n3. Tocar em Copiar código e colar no app do banco.\n4. Se pagou e não liberou, tocar em Já paguei: verificar agora, com a internet ligada.\nTambém dá para pagar pela área do cliente: https://nexumrh.github.io/cliente/\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "pagar-pix"],
  ["Pagamento", "Cliente: entrar na área do cliente", "Olá, {nome}. O cliente entra na área do cliente em https://nexumrh.github.io/cliente/ com:\n1. O CPF do titular do contrato.\n2. A data de nascimento do documento.\n3. Os 4 últimos números do celular informado na compra.\nLá ele vê as parcelas, paga pelo Pix com o valor do dia e baixa o contrato.\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "portal-cliente"],
  ["Venda e cadastro", "Passo a passo da venda", "Olá, {nome}. A venda tem 8 passos, nesta ordem:\n1. Documento: frente e verso, sem reflexo.\n2. Biometria: se a câmera do notebook não ajudar, o cliente faz pelo QR no celular.\n3. Contato e renda: dois telefones do próprio cliente.\n4. Análise: aguarde o resultado na tela.\n5. Aparelho: leia o IMEI com o botão Ler ou disque *#06#.\n6. Contrato: o cliente lê, aceita e assina.\n7. Entrada: registre a forma de pagamento.\n8. Trava: só entregue o aparelho com a tela verde.\nGuia completo com as telas: https://nexumrh.github.io/guia/\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "nova-venda"],
  ["Venda e cadastro", "Aparelho fora do estoque (IMEI)", "Olá, {nome}. O IMEI informado não está no estoque da loja. Para resolver:\n1. Confira o IMEI na caixa e discando *#06# no aparelho.\n2. Gerente: abra Estoque no portal do gerente e cadastre o aparelho com o IMEI certo.\n3. Volte na venda e informe o IMEI de novo.\nPortal do gerente: https://nexumrh.github.io/gerente/\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "imei"],
  ["Venda e cadastro", "Cadastrar o notebook da loja", "Olá, {nome}. As vendas só saem de um notebook aprovado. Para cadastrar:\n1. Dentro da loja, abra Meu notebook no menu do portal.\n2. Permita a localização quando o navegador pedir.\n3. Aguarde a aprovação: a situação aparece na própria tela.\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "notebook"],
  ["Venda e cadastro", "Venda fora da loja (localização)", "Olá, {nome}. O código 403 aparece quando a localização do notebook não bate com a da loja. Para resolver:\n1. Faça a venda dentro da loja, no notebook aprovado.\n2. Clique no cadeado ao lado do endereço do portal, em Localização escolha Permitir.\n3. Recarregue a página e tente de novo.\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "localizacao"],
  ["Venda e cadastro", "Loja sem licenças", "Olá, {nome}. A loja ficou sem licenças para a venda (1 licença a cada 12 parcelas). A proposta fica salva, não precisa refazer:\n1. O gerente abre Licenças no portal do gerente.\n2. Compra a quantidade que precisa.\n3. Assim que o pagamento cai, a venda libera e continua de onde parou.\nPortal do gerente: https://nexumrh.github.io/gerente/\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "licencas"],
  ["Acesso e senha", "Concluir o treinamento obrigatório", "Olá, {nome}. As vendas ficam bloqueadas até concluir os módulos obrigatórios do treinamento:\n1. Abra Treinamento no menu do portal.\n2. Toque em Assistir em cada módulo marcado como obrigatório.\n3. Faça a prova no final de cada um.\nAs vendas liberam assim que você terminar.\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "treinamento"],
  ["Acesso e senha", "Portal travado: limpar e recarregar", "Olá, {nome}. Para o portal voltar ao normal:\n1. No computador, aperte Ctrl + Shift + R com o portal aberto (no Mac, Cmd + Shift + R).\n2. No celular, feche a aba ou o app e abra de novo.\n3. Se continuar, saia do portal e entre de novo com o seu ID e a sua senha.\n4. Se ainda der erro, responda este chamado com um print da tela e o código do erro.\nMandei junto uma imagem com todos os passos e um vídeo curto mostrando cada tela.\nProtocolo {protocolo}.", "recarregar"]
];
// 12/12: kits de solução (imagem com os passos e vídeo curto), feitos a partir das telas reais do guia. Os arquivos ficam em dono/suporte-tecnico/midia/.
var ST_KITS = [{"id": "instalar-trava", "titulo": "Instalar a trava no aparelho", "quem": "vendedor e gerente", "passos": ["Abra o passo da trava", "Prepare o aparelho", "Leia o QR da venda", "Espere a tela verde", "Se o QR não funcionar"], "arquivos": ["instalar-trava-passos.jpg", "instalar-trava-video.mp4"]}, {"id": "nova-venda", "titulo": "Fazer uma venda do começo ao fim", "quem": "vendedor e gerente", "passos": ["Documento", "Biometria", "Contato e renda", "Aparelho e IMEI", "Contrato e assinatura", "Entrada"], "arquivos": ["nova-venda-passos.jpg", "nova-venda-video.mp4"]}, {"id": "imei", "titulo": "Aparelho fora do estoque ou IMEI recusado", "quem": "vendedor e gerente", "passos": ["Confira o IMEI", "Gerente: abra o Estoque", "Cadastre o aparelho", "Volte para a venda"], "arquivos": ["imei-passos.jpg", "imei-video.mp4"]}, {"id": "notebook", "titulo": "Cadastrar o notebook da loja", "quem": "vendedor e gerente", "passos": ["Abra Meu notebook", "Veja a situação", "Espere a aprovação"], "arquivos": ["notebook-passos.jpg", "notebook-video.mp4"]}, {"id": "treinamento", "titulo": "Concluir o treinamento obrigatório", "quem": "vendedor e gerente", "passos": ["Abra Treinamento", "Assista e faça a prova", "Vendas liberadas"], "arquivos": ["treinamento-passos.jpg", "treinamento-video.mp4"]}, {"id": "pagar-pix", "titulo": "Cliente: pagar a parcela pelo Pix", "quem": "cliente", "passos": ["Abra o app NexumCell", "Pagar com Pix", "Copie o código", "Já pagou e não liberou?"], "arquivos": ["pagar-pix-passos.jpg", "pagar-pix-video.mp4"]}, {"id": "celular-bloqueado", "titulo": "Cliente: celular bloqueado", "quem": "cliente", "passos": ["Motivo do bloqueio", "Pague pela própria tela", "Falar com a NexumCell", "Sem internet"], "arquivos": ["celular-bloqueado-passos.jpg", "celular-bloqueado-video.mp4"]}, {"id": "portal-cliente", "titulo": "Cliente: entrar na área do cliente", "quem": "cliente", "passos": ["CPF", "Data de nascimento", "Final do celular", "Pagar ou ver o contrato"], "arquivos": ["portal-cliente-passos.jpg", "portal-cliente-video.mp4"]}, {"id": "licencas", "titulo": "Loja sem licenças para vender", "quem": "gerente", "passos": ["Abra Licenças", "Compre mais licenças", "Venda liberada"], "arquivos": ["licencas-passos.jpg", "licencas-video.mp4"]}, {"id": "recarregar", "titulo": "Portal travado ou com erro: limpar e recarregar", "quem": "todos os portais", "passos": ["Recarregue sem cache", "Feche e abra de novo", "Entre de novo"], "arquivos": ["recarregar-passos.jpg", "recarregar-video.mp4"]}, {"id": "localizacao", "titulo": "Venda fora da loja: liberar a localização", "quem": "vendedor e gerente", "passos": ["Libere a localização", "Venda dentro da loja"], "arquivos": ["localizacao-passos.jpg", "localizacao-video.mp4"]}];
var stKit = (id) => {
  const k = ST_KITS.find((x) => x.id === id);
  return k ? { id: k.id, titulo: k.titulo, arquivos: k.arquivos } : null;
};
async function stRpListar() {
  const salvas = (await stCol("suporteRespostas").get()).docs.map((d) => ({ id: d.id, ...d.data() })), tit = new Set(salvas.map((r) => stNorm(r.titulo)));
  const l = [...salvas, ...ST_RP_PADRAO.filter(([, t]) => !tit.has(stNorm(t))).map(([categoria, titulo, texto, kit], i) => ({ id: "padrao-" + (i + 1), categoria, titulo, texto, padrao: true, ...kit && stKit(kit) ? { midia: stKit(kit) } : {} }))];
  return { ok: true, kits: ST_KITS.map((k) => ({ id: k.id, titulo: k.titulo, quem: k.quem, passos: k.passos, arquivos: k.arquivos })), respostas: l.sort((a, b) => String(a.categoria).localeCompare(String(b.categoria)) || String(a.titulo).localeCompare(String(b.titulo))) };
}
async function stRpSalvar(q, b) {
  if (q.role !== "DONO") stPode(q, "kbAprovar");
  const titulo = stTxt(b.titulo, 80), texto = stTxt(b.texto, 3e3), categoria = ST_RP_CAT.includes(b.categoria) ? b.categoria : "Outros";
  if (titulo.length < 3 || texto.length < 10) throw stErro("Informe o título e o texto da resposta (pelo menos 10 letras).");
  const agora = Date.now(), id = b.id ? stTxt(b.id, 40) : "";
  if (id && !(await stCol("suporteRespostas").doc(id).get()).exists) throw stErro("Resposta não encontrada.", 404);
  if (!id && (await stCol("suporteRespostas").get()).docs.length >= 200) throw stErro("Limite de 200 respostas prontas. Apague as que não usa mais.");
  const ref = id ? stCol("suporteRespostas").doc(id) : stCol("suporteRespostas").doc();
  await ref.set({ titulo, texto, categoria, atualizadoEm: agora, porUid: q.uid, porNome: q.nome, ...id ? {} : { criadoEm: agora } }, { merge: true });
  await stAudit(q, id ? "Alterou resposta pronta" : "Criou resposta pronta", ref.id, titulo);
  return { ok: true, id: ref.id };
}
async function stRpApagar(q, b) {
  if (q.role !== "DONO") stPode(q, "kbAprovar");
  const ref = stCol("suporteRespostas").doc(stTxt(b.id, 40)), r = (await ref.get()).data();
  if (!r) throw stErro("Resposta não encontrada.", 404);
  await ref.delete();
  await stAudit(q, "Apagou resposta pronta", ref.id, r.titulo);
  return { ok: true };
}
var ST_PUB_SIST = ["Servidor NexumCell", "Regras do Firestore", "Portal do Dono", "Portal do Gerente", "Portal do Vendedor", "Portal do Suporte", "Portal do Financeiro", "Portal Comercial", "App do cliente", "CRM", "Suporte técnico", "Trava (app)", "Outro"];
async function stPubListar() {
  const l = (await stCol("suportePublicacoes").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  return { ok: true, publicacoes: l.sort((a, b) => (b.publicadoEm || 0) - (a.publicadoEm || 0)).slice(0, 150), sistemas: ST_PUB_SIST };
}
async function stPubSalvar(q, b) {
  if (q.role !== "DONO") stPode(q, "incidentes");
  const sistema = ST_PUB_SIST.includes(b.sistema) ? b.sistema : "", versao = stTxt(b.versao, 40), resumo = stTxt(b.resumo, 2e3), comoVoltar = stTxt(b.comoVoltar, 1e3);
  const risco = ["BAIXO", "MEDIO", "ALTO"].includes(b.risco) ? b.risco : "BAIXO";
  if (!sistema) throw stErro("Escolha o sistema publicado.");
  if (resumo.length < 10) throw stErro("Escreva o que mudou (pelo menos 10 letras).");
  if (risco !== "BAIXO" && comoVoltar.length < 10) throw stErro("Para risco médio ou alto, escreva como voltar à versão anterior.");
  const agora = Date.now(), quando = Number(b.publicadoEm) || agora;
  if (quando > agora + 6e4 || quando < agora - 90 * 864e5) throw stErro("A data da publicação deve ser de hoje para trás, até 90 dias.");
  const id = b.id ? stTxt(b.id, 40) : "";
  const ref = id ? stCol("suportePublicacoes").doc(id) : stCol("suportePublicacoes").doc();
  if (id && !(await ref.get()).exists) throw stErro("Publicação não encontrada.", 404);
  const incidenteId = stTxt(b.incidenteId, 40);
  await ref.set({ sistema, versao, resumo, comoVoltar, risco, publicadoEm: quando, incidenteId, atualizadoEm: agora, porUid: q.uid, porNome: q.nome, ...id ? {} : { criadoEm: agora } }, { merge: true });
  await stAudit(q, id ? "Alterou registro de publicação" : "Registrou publicação", ref.id, `${sistema}${versao ? " " + versao : ""} · risco ${risco.toLowerCase()}`);
  if (risco === "ALTO" && !id) await stNotificar("TECNICOS", `Publicação de risco alto: ${sistema}`, resumo.slice(0, 200), { tipo: "PUBLICACAO" }).catch(() => {
  });
  return { ok: true, id: ref.id };
}
// plantão: quem recebe os alertas urgentes fora do e-mail (WhatsApp da fila de saída do sistema)
async function stPlantaoLer() {
  const d = (await stCol("suportePlantao").doc("escala").get()).data() || {};
  return Array.isArray(d.escala) ? d.escala : [];
}
function stPlantaoAgora(escala, agora = Date.now()) {
  return escala.filter((e) => e && e.de <= agora && agora < e.ate);
}
async function stPlantaoSalvar(q, b) {
  if (q.role !== "DONO") stPode(q, "redistribuir");
  const lista = Array.isArray(b.escala) ? b.escala.slice(0, 60) : [], agora = Date.now(), out = [];
  for (const e of lista) {
    const uid = stTxt(e.uid, 60), de = Number(e.de) || 0, ate = Number(e.ate) || 0, tel = String(e.telefone || "").replace(/\D/g, "");
    const t = (await stCol("suporteEquipe").doc(uid).get()).data();
    if (!t || t.situacao !== "ATIVO") throw stErro("Só técnicos ativos podem entrar no plantão.");
    if (!(ate > de) || ate - de > 7 * 864e5) throw stErro(`Plantão de ${t.nome}: o fim deve ser depois do início, com no máximo 7 dias.`);
    if (ate < agora - 864e5) continue;
    if (tel.length < 10 || tel.length > 13) throw stErro(`Informe o WhatsApp de trabalho de ${t.nome} com DDD.`);
    out.push({ uid, nome: t.nome || "", de, ate, telefone: tel });
  }
  out.sort((a, b2) => a.de - b2.de);
  await stCol("suportePlantao").doc("escala").set({ escala: out, atualizadoEm: agora, por: q.nome });
  await stAudit(q, "Alterou a escala de plantão", "suportePlantao/escala", out.map((e) => `${e.nome} ${new Date(e.de - 3 * 36e5).toISOString().slice(0, 16).replace("T", " ")} a ${new Date(e.ate - 3 * 36e5).toISOString().slice(0, 16).replace("T", " ")}`).join("; ").slice(0, 1500));
  return { ok: true, escala: out };
}
async function stPlantaoAvisar(assunto, texto) {
  const agora = Date.now(), quem = stPlantaoAgora(await stPlantaoLer(), agora);
  if (!quem.length) return { enviados: 0, motivo: "sem plantão agora" };
  let enviados = 0;
  for (const p of quem) {
    const chave = (p.uid + "_" + assunto).replace(/[^\w]/g, "_").slice(0, 140), ref = stCol("suportePlantaoAvisos").doc(chave), ult = (await ref.get()).data();
    if (ult && ult.em > agora - 30 * 6e4) continue;
    await ref.set({ em: agora, uid: p.uid, assunto: stTxt(assunto, 200) });
    const ok = await whats(p.telefone, `NexumCell · Plantão do suporte técnico\n\n${assunto}\n\n${String(texto || "").slice(0, 600)}\n\nAbra a Central de Suporte Técnico para atender.`, "Plantão do suporte técnico").catch(() => false);
    if (ok) enviados++;
  }
  return { enviados };
}
// ---------- mudanças no chamado ----------
async function stMudar(q, id, campos, acao, det, interno = "") {
  const agora = Date.now();
  await stCol("suporteTecnico").doc(id).set({ ...campos, atualizadoEm: agora }, { merge: true });
  await stAudit(q, acao, id, det);
  if (interno) await stInterno(id, { porNome: q.nome, porUid: q.uid, texto: interno, sistema: true });
}
function stSlaAtual(c) {
  return { primeiraRespostaAte: 0, resolucaoAte: 0, violacoes: [], pausadoMs: 0, ...c.sla || {} };
}
async function stAssumir(q, b) {
  stPode(q, "responder");
  const { c } = await stChamado(b.id);
  if (!c.aberto && c.v2) throw stErro("Este chamado já foi encerrado.");
  await stMudar(q, c.id, { tecnicoUid: q.uid, tecnicoNome: q.nome, atribuidoEm: Date.now(), atribuicao: "assumiu", status: c.status === "ABERTO" ? "EM_ATENDIMENTO" : c.status }, "Assumiu o chamado", `${q.nome}${c.tecnicoNome && c.tecnicoUid !== q.uid ? " (antes: " + c.tecnicoNome + ")" : ""}`);
  return { ok: true };
}
async function stAtribuir(q, b) {
  stPode(q, "redistribuir");
  const { c } = await stChamado(b.id), t = (await stCol("suporteEquipe").doc(String(b.uid || "")).get()).data();
  if (!t || t.situacao !== "ATIVO") throw stErro("Técnico não encontrado ou inativo.");
  await stMudar(q, c.id, { tecnicoUid: b.uid, tecnicoNome: t.nome || "", atribuidoEm: Date.now(), atribuicao: "supervisor", naoLidoTecnico: true }, "Redistribuiu o chamado", `${c.tecnicoNome || "sem responsável"} → ${t.nome}${b.motivo ? " · " + stTxt(b.motivo, 300) : ""}`);
  await stNotificar(b.uid, `Chamado ${c.protocolo} atribuído a você`, `${ST_PRI_NOME[c.prioridade] || ""} · ${c.categoria || ""} · por ${q.nome}`, { chamadoId: c.id, tipo: "ATRIBUIDO" });
  return { ok: true };
}
async function stTransferir(q, b) {
  stPode(q, "escalar");
  const { c } = await stChamado(b.id), nivel = String(b.nivel || "");
  if (!ST_NIVEL_N[nivel]) throw stErro("Escolha o nível N1, N2 ou N3.");
  if (nivel === c.nivel) throw stErro("O chamado já está neste nível.");
  const cfg = await stConfig(), novo = { ...c, nivel };
  let t = null;
  if (b.uid) t = { uid: b.uid, ...(await stCol("suporteEquipe").doc(String(b.uid)).get()).data() };
  else if (cfg.distribuicaoAuto) t = await stEscolherTecnico(novo, cfg);
  const motivo = stTxt(b.motivo, 500);
  await stMudar(q, c.id, { nivel, tecnicoUid: t?.uid || "", tecnicoNome: t?.nome || "", atribuidoEm: Date.now(), atribuicao: t ? "transferencia" : "", status: c.status === "ABERTO" ? "ABERTO" : "EM_ATENDIMENTO", escalonamentos: [...c.escalonamentos || [], { de: c.nivel, para: nivel, em: Date.now(), por: q.nome, motivo, auto: false }].slice(-20), naoLidoTecnico: true },
    ST_NIVEL_N[nivel] > ST_NIVEL_N[c.nivel] ? "Escalou o chamado" : "Transferiu o chamado de nível", `${c.nivel} → ${nivel}${t ? " · " + t.nome : " · fila"}${motivo ? " · " + motivo : ""}`, `Transferido de ${c.nivel} para ${nivel} por ${q.nome}.${motivo ? "\nMotivo: " + motivo : ""}`);
  if (t?.uid) await stNotificar(t.uid, `Chamado ${c.protocolo} transferido para você (${nivel})`, motivo || c.descricao?.slice(0, 200) || "", { chamadoId: c.id, tipo: "TRANSFERIDO" });
  else await stNotificar("TECNICOS", `Chamado ${c.protocolo} na fila ${nivel}`, motivo || "", { chamadoId: c.id, tipo: "TRANSFERIDO", nivel });
  return { ok: true, tecnico: t?.nome || "" };
}
async function stMudarStatus(q, b) {
  stPode(q, "status");
  const { c } = await stChamado(b.id), st = String(b.status || "");
  if (!["EM_ATENDIMENTO", "AGUARDANDO_SOLICITANTE", "PAUSADO"].includes(st)) throw stErro("Use os botões de resolver, fechar ou reabrir para encerrar o chamado.");
  const sla = stSlaAtual(c), agora = Date.now(), motivo = stTxt(b.motivo, 400);
  if (st === "PAUSADO" || st === "AGUARDANDO_SOLICITANTE") {
    if (!motivo) throw stErro("Diga o motivo da pausa do SLA (fica na auditoria).");
    if (!sla.pausadoEm) sla.pausadoEm = agora, sla.pausaMotivo = motivo;
  } else if (sla.pausadoEm) {
    const dur = agora - sla.pausadoEm;
    sla.pausadoMs = (sla.pausadoMs || 0) + dur;
    sla.resolucaoAte += dur;
    if (!c.primeiraRespostaEm) sla.primeiraRespostaAte += dur;
    sla.pausas = [...sla.pausas || [], { de: sla.pausadoEm, ate: agora, motivo: sla.pausaMotivo || "" }].slice(-20);
    delete sla.pausadoEm;
    delete sla.pausaMotivo;
  }
  await stMudar(q, c.id, { status: st, sla }, "Mudou o status", `${ST_STATUS_NOME[c.status] || c.status} → ${ST_STATUS_NOME[st]}${motivo ? " · " + motivo : ""}`);
  return { ok: true };
}
async function stPrioridade(q, b) {
  stPode(q, "status");
  const { c } = await stChamado(b.id), p = String(b.prioridade || "");
  if (!ST_PRI.includes(p)) throw stErro("Prioridade inválida.");
  const motivo = stTxt(b.motivo, 300);
  if (!motivo) throw stErro("Diga o motivo da mudança de prioridade.");
  const cfg = await stConfig(), novo = stPrazos(c.criadoEm || Date.now(), p, cfg), sla = { ...stSlaAtual(c), primeiraRespostaAte: novo.primeiraRespostaAte + (c.primeiraRespostaEm ? 0 : stSlaAtual(c).pausadoMs || 0), resolucaoAte: novo.resolucaoAte + (stSlaAtual(c).pausadoMs || 0), prioridade: p, alertaResp: false, alertaResol: false };
  const grav = Math.min(4, Math.max(1, Math.round(+b.gravidade) || c.gravidade || 2));
  await stMudar(q, c.id, { prioridade: p, gravidade: grav, sla, classificacao: { ...c.classificacao || {}, manual: true } }, "Mudou a prioridade", `${ST_PRI_NOME[c.prioridade] || c.prioridade} → ${ST_PRI_NOME[p]} · gravidade ${grav} · ${motivo}`);
  return { ok: true };
}
// resposta pública: vai ao solicitante por e-mail e/ou no sininho do portal; pode resolver junto
async function stResponder(q, b, resolver = false) {
  stPode(q, "responder");
  const { c } = await stChamado(b.id), texto = stTxt(b.texto, 6e3), anexos = stAnexosOk(b.anexos), agora = Date.now();
  if (texto.length < 3) throw stErro("Escreva a resposta.");
  if (resolver && !c.aberto && c.v2) throw stErro("Este chamado já foi encerrado.");
  const canais = { email: b.email !== false, sistema: b.sistema !== false };
  if (!canais.email && !canais.sistema) throw stErro("Escolha e-mail, sistema ou os dois.");
  const solucao = resolver ? stTxt(b.solucao || texto, 6e3) : "";
  await stMensagem(c.id, { de: "TECNICO", porNome: q.nome, porUid: q.uid, texto, anexos, tipo: resolver ? "resolucao" : "resposta", canais });
  const sla = stSlaAtual(c);
  const campos = { naoLidoUsuario: canais.sistema, naoLidoSolution: true, naoLidoTecnico: false, ultimaRespostaEm: agora, msgsPublicas: (c.msgsPublicas || 0) + 1, tecnicoUid: c.tecnicoUid || q.uid, tecnicoNome: c.tecnicoNome || q.nome };
  if (!c.primeiraRespostaEm) {
    campos.primeiraRespostaEm = agora;
    campos.primeiraRespostaPor = q.nome;
    if (agora > sla.primeiraRespostaAte && !sla.violacoes.some((v) => v.tipo === "PRIMEIRA_RESPOSTA")) sla.violacoes = [...sla.violacoes, { tipo: "PRIMEIRA_RESPOSTA", em: agora, atrasoMin: Math.round((agora - sla.primeiraRespostaAte) / 6e4) }];
  }
  if (resolver) {
    if (sla.pausadoEm) {
      sla.pausadoMs = (sla.pausadoMs || 0) + (agora - sla.pausadoEm);
      delete sla.pausadoEm;
    }
    const noPrazo = agora <= sla.resolucaoAte;
    if (!noPrazo && !sla.violacoes.some((v) => v.tipo === "RESOLUCAO")) sla.violacoes = [...sla.violacoes, { tipo: "RESOLUCAO", em: agora, atrasoMin: Math.round((agora - sla.resolucaoAte) / 6e4) }];
    Object.assign(campos, { status: "RESOLVIDO", aberto: false, resolucao: solucao, resolvidoEm: agora, resolvidoPor: q.nome, resolvidoPorUid: q.uid, slaCumprido: noPrazo && !sla.violacoes.some((v) => v.tipo === "PRIMEIRA_RESPOSTA"), lidoUsuario: !canais.sistema ? true : false, envio: { email: canais.email, caixa: canais.sistema, emailOk: false }, anexosSolucao: anexos, causaRaiz: stTxt(b.causaRaiz, 1e3) });
  } else if (["ABERTO", "REABERTO"].includes(c.status)) campos.status = "EM_ATENDIMENTO";
  campos.sla = sla;
  let emailOk = false, emailMotivo = "";
  if (canais.email && c.usuarioEmail) {
    const links = anexos.map((a) => `- ${a.nome || "arquivo"}: ${stLinkArquivo(a)}`).join("\n");
    const r = await stEmail(c.usuarioEmail, `Suporte técnico NexumCell · protocolo ${c.protocolo}${resolver ? " · resolvido" : ""}`, `Olá, ${String(c.usuarioNome || "").split(" ")[0] || ""}!\n\n${texto}${links ? "\n\nImagens, vídeos e arquivos da solução:\n" + links : ""}\n\nProtocolo: ${c.protocolo}${c.matricula ? "\nMatrícula: " + c.matricula : ""}\n\n${resolver ? "Esta resposta também está no sininho e na Caixa do suporte técnico do seu portal. Lá você pode avaliar o atendimento de 1 a 5. Se o problema continuar, marque que não resolveu na avaliação." : "Acompanhe no sininho do seu portal."}\nPara um problema novo, fale com o SOLUTION pelo Atendimento.`, await stAnexosEmail(anexos), resolver ? "Chamado técnico resolvido" : "Resposta do suporte técnico");
    emailOk = r.ok;
    emailMotivo = r.motivo || "";
  } else if (canais.email) emailMotivo = "o usuário não tem e-mail no cadastro";
  if (resolver) campos.envio.emailOk = emailOk;
  campos.ultimoEnvio = { email: canais.email, emailOk, emailMotivo, sistema: canais.sistema, em: agora };
  await stCol("suporteTecnico").doc(c.id).set({ ...campos, atualizadoEm: agora }, { merge: true });
  await stAudit(q, resolver ? "Resolveu o chamado" : "Respondeu ao solicitante", c.id, `${canais.email ? emailOk ? "e-mail enviado" : "e-mail não saiu (" + emailMotivo + ")" : ""}${canais.email && canais.sistema ? " · " : ""}${canais.sistema ? "sininho do portal" : ""}${anexos.length ? " · " + anexos.length + " anexo(s)" : ""}`);
  if (c.criadoPorUid && c.criadoPorUid !== q.uid) await stNotificar(c.criadoPorUid, `${resolver ? "Resolvido" : "Resposta"}: chamado ${c.protocolo}`, texto.slice(0, 300), { chamadoId: c.id, tipo: resolver ? "RESOLVIDO" : "RESPOSTA" });
  if (c.atendimentoId && (resolver || canais.sistema)) {
    try {
      const ar = stCol("atendimentos").doc(c.atendimentoId), a = (await ar.get()).data();
      if (a) await ar.set({ msgs: [...a.msgs || [], { de: "atendente", em: agora, por: "Suporte técnico NexumCell", t: `${resolver ? "Chamado técnico resolvido" : "Resposta do suporte técnico"} (protocolo ${c.protocolo}):\n${texto}${anexos.length ? "\n\nArquivos: " + anexos.map((x) => stLinkArquivo(x)).join(" ") : ""}` }].slice(-300), naoLidoUser: true, atualizadoEm: agora }, { merge: true });
    } catch (e) {
    }
  }
  if (resolver && b.kb) {
    try {
      await stKbDoChamado({ ...q }, { id: c.id, solucao, silencioso: true });
    } catch (e) {
    }
  }
  return { ok: true, emailOk, emailMotivo };
}
async function stNota(q, b) {
  stPode(q, "nota");
  const { c } = await stChamado(b.id), texto = stTxt(b.texto, 6e3);
  if (texto.length < 2) throw stErro("Escreva a nota.");
  await stInterno(c.id, { porNome: q.nome, porUid: q.uid, texto, anexos: stAnexosOk(b.anexos) });
  await stAudit(q, "Nota interna", c.id, texto.slice(0, 200));
  if (c.tecnicoUid && c.tecnicoUid !== q.uid) await stNotificar(c.tecnicoUid, `Nota interna no chamado ${c.protocolo}`, `${q.nome}: ${texto.slice(0, 200)}`, { chamadoId: c.id, tipo: "NOTA" });
  return { ok: true };
}
async function stComplementar(q, b) {
  stPode(q, "complementar");
  const { c } = await stChamado(b.id), texto = stTxt(b.texto, 4e3);
  if (texto.length < 3) throw stErro("Escreva a informação para o técnico.");
  await stMensagem(c.id, { de: "SOLUTION", porNome: q.nome, porUid: q.uid, texto, anexos: stAnexosOk(b.anexos), tipo: "complemento" });
  const reabre = !c.aberto && c.v2 && b.reabrir === true;
  await stCol("suporteTecnico").doc(c.id).set({ naoLidoTecnico: true, naoLidoSolution: false, atualizadoEm: Date.now(), msgsPublicas: (c.msgsPublicas || 0) + 1, ...c.status === "AGUARDANDO_SOLICITANTE" ? { status: "EM_ATENDIMENTO" } : {} }, { merge: true });
  await stAudit(q, "SOLUTION complementou o chamado", c.id, texto.slice(0, 200));
  if (reabre) await stReabrir(q, { id: c.id, motivo: texto }, true);
  else await stNotificar(c.tecnicoUid || "TECNICOS", `Complemento no chamado ${c.protocolo}`, `${q.nome}: ${texto.slice(0, 200)}`, { chamadoId: c.id, tipo: "COMPLEMENTO", nivel: c.nivel });
  return { ok: true };
}
async function stReabrir(q, b, interno = false) {
  if (!interno && !["DONO", "TECNICO", "SUPORTE"].includes(q.role)) throw stErro("Sem permissão.", 403);
  const { c } = await stChamado(b.id);
  if (c.aberto) throw stErro("O chamado já está aberto.");
  const cfg = await stConfig(), agora = Date.now(), motivo = stTxt(b.motivo, 1e3) || "Reaberto";
  const sla = { ...stPrazos(agora, c.prioridade || "MEDIA", cfg), violacoes: stSlaAtual(c).violacoes, pausadoMs: 0, alertaResp: true, alertaResol: false };
  sla.primeiraRespostaAte = c.primeiraRespostaAte || agora;
  await stCol("suporteTecnico").doc(c.id).set({ status: "REABERTO", aberto: true, reaberturas: (c.reaberturas || 0) + 1, reabertoEm: agora, reabertoPor: q.nome, sla, naoLidoTecnico: true, atualizadoEm: agora }, { merge: true });
  await stMensagem(c.id, { de: q.role === "USUARIO" ? "USUARIO" : q.role === "SUPORTE" ? "SOLUTION" : "SISTEMA", porNome: q.nome, porUid: q.uid, texto: `Chamado reaberto: ${motivo}`, tipo: "reabertura" });
  await stAudit(q, "Reabriu o chamado", c.id, motivo);
  await stNotificar(c.tecnicoUid || "TECNICOS", `Chamado ${c.protocolo} reaberto`, motivo.slice(0, 250), { chamadoId: c.id, tipo: "REABERTO", nivel: c.nivel });
  return { ok: true };
}
async function stFechar(q, b) {
  stPode(q, "status");
  const { c } = await stChamado(b.id);
  if (c.status !== "RESOLVIDO") throw stErro("Só dá para fechar um chamado resolvido.");
  await stMudar(q, c.id, { status: "FECHADO", aberto: false, fechadoEm: Date.now(), fechadoPor: q.nome }, "Fechou o chamado", stTxt(b.motivo, 300));
  return { ok: true };
}
// avaliação do usuário (vendedor/gerente) depois da solução: nota 1 a 5; "não resolveu" reabre
async function stAvaliar(req, b) {
  const idt = String(req.headers.authorization || "").replace("Bearer ", "");
  let u;
  try {
    u = await auth.verifyIdToken(idt);
  } catch (e) {
    throw stErro("Entre de novo.", 401);
  }
  const { c } = await stChamado(b.id);
  if (c.usuarioUid !== u.uid) throw stErro("Só quem foi atendido avalia este chamado.", 403);
  if (!["RESOLVIDO", "FECHADO"].includes(c.status)) throw stErro("O chamado ainda não foi resolvido.");
  if (c.avaliacao?.em) throw stErro("Este atendimento já foi avaliado.");
  const nota = Math.round(+b.nota);
  if (!(nota >= 1 && nota <= 5)) throw stErro("Escolha uma nota de 1 a 5.");
  const resolvido = b.resolvido !== false, comentario = stTxt(b.comentario, 600), agora = Date.now();
  const me = (await stCol("users").doc(u.uid).get()).data() || {};
  const ator = { uid: u.uid, nome: me.nome || "Usuário", role: "USUARIO", ip: String(req.headers["cf-connecting-ip"] || ""), ua: String(req.headers["user-agent"] || "").slice(0, 160) };
  await stCol("suporteTecnico").doc(c.id).set({ avaliacao: { nota, comentario, resolvido, em: agora, tecnicoUid: c.resolvidoPorUid || c.tecnicoUid || "", tecnicoNome: c.resolvidoPor || c.tecnicoNome || "" }, lidoUsuario: true, naoLidoUsuario: false, atualizadoEm: agora }, { merge: true });
  await stAudit(ator, "Avaliou o atendimento", c.id, `nota ${nota}${resolvido ? "" : " · disse que NÃO resolveu"}${comentario ? " · " + comentario.slice(0, 200) : ""}`);
  if (c.tecnicoUid) await stNotificar(c.tecnicoUid, `Avaliação ${nota}/5 no chamado ${c.protocolo}`, comentario || (resolvido ? "Resolvido" : "O usuário disse que não resolveu"), { chamadoId: c.id, tipo: "AVALIACAO" });
  if (!resolvido) {
    const cAtual = (await stCol("suporteTecnico").doc(c.id).get()).data();
    if (!cAtual.aberto) await stReabrir(ator, { id: c.id, motivo: "O usuário informou na avaliação que o problema continua." + (comentario ? " " + comentario : "") }, true);
  }
  return { ok: true };
}
// ---------- IA ----------
async function stKbBuscar(texto, n = 4) {
  const l = (await stCol("suporteKB").where("status", "==", "APROVADO").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  return l.map((a) => ({ a, s: stSimilar(texto, `${a.titulo} ${a.tags?.join(" ") || ""} ${String(a.conteudo || "").slice(0, 800)}`) })).filter((x) => x.s > 0.04).sort((x, y) => y.s - x.s).slice(0, n).map((x) => ({ id: x.a.id, titulo: x.a.titulo, tipo: x.a.tipo, trecho: String(x.a.conteudo || "").slice(0, 900), s: Math.round(x.s * 100) }));
}
async function stParecidos(c, n = 5) {
  const desde = Date.now() - 180 * 864e5;
  const l = (await stCol("suporteTecnico").where("criadoEm", ">=", desde).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.id !== c.id);
  return l.map((x) => ({ x, s: stSimilar(`${c.descricao} ${c.categoria} ${c.subcategoria}`, `${x.descricao} ${x.categoria} ${x.subcategoria}`) + (x.categoria === c.categoria ? 0.08 : 0) })).filter((y) => y.s >= 0.18).sort((a, b) => b.s - a.s).slice(0, n).map(({ x, s }) => ({ id: x.id, protocolo: x.protocolo, status: x.status, categoria: x.categoria, descricao: String(x.descricao || "").slice(0, 300), resolucao: String(x.resolucao || "").slice(0, 600), s: Math.round(s * 100), em: x.criadoEm }));
}
async function stHistoricoTexto(id) {
  const [ms, ins] = await Promise.all([stCol("suporteTecnico").doc(id).collection("mensagens").get(), stCol("suporteTecnico").doc(id).collection("interno").get()]);
  return [...ms.docs.map((d) => ({ ...d.data(), pub: true })), ...ins.docs.map((d) => ({ ...d.data(), pub: false }))].sort((a, b) => (a.em || 0) - (b.em || 0)).map((m) => `[${new Date((m.em || 0) - 3 * 36e5).toISOString().slice(5, 16).replace("T", " ")}] ${m.pub ? "PÚBLICA" : "INTERNA"} ${m.de || ""} ${m.porNome || ""}: ${String(m.texto || "").slice(0, 700)}`).join("\n");
}
var ST_PORTAIS_IA = "vendedor https://nexumrh.github.io/vendedor/, gerente https://nexumrh.github.io/gerente/, cliente https://nexumrh.github.io/cliente/, guia com as telas https://nexumrh.github.io/guia/, treinamento https://nexumrh.github.io/dono/treino/";
async function stIAAcao(q, b) {
  stPode(q, "responder");
  const { c } = await stChamado(b.id), tipo = String(b.tipo || "");
  const ctx = { protocolo: c.protocolo, status: c.status, prioridade: c.prioridade, nivel: c.nivel, categoria: c.categoria, subcategoria: c.subcategoria, modulo: c.modulo, descricao: c.descricao, perfil: c.role, loja: c.lojaNome, venda: c.vendaProtocolo ? { protocolo: c.vendaProtocolo, status: c.vendaStatus } : null, codigosErro: (c.classificacao?.codigos || []).map((k) => resolucaoTexto(k)) };
  const base = `Você é a IA do suporte técnico da NexumCell. Regras: escreva em português do Brasil; use só os dados recebidos e a base de conhecimento; nunca afirme que o problema foi resolvido nem invente ações que ninguém fez; se faltar informação, diga o que precisa ser verificado. Escreva em texto simples, sem markdown: nada de asteriscos, cerquilhas, crases, linhas de ==== ou ----. Nunca invente menus, botões ou caminhos do sistema; se não souber onde fica, diga que vai confirmar com a equipe. Cancelamento de venda: o vendedor ou o gerente cancela sozinho uma venda que ainda está em aberto (não ativa e sem entrada recebida) na tela Nova venda, no botão Cancelar venda do cartão ID DA VENDA. Nos outros casos (venda ativa, entrada já paga, usado na troca) o atendente SOLUTION não cancela: ele abre um pedido de cancelamento ao suporte técnico, com a matrícula do vendedor ou do gerente da venda, e o técnico cancela e avisa o vendedor. Não existe menu Vendas > Cancelamento.`;
  let out = null;
  if (tipo === "resumo") {
    const h = await stHistoricoTexto(c.id);
    out = await stIA([{ role: "system", content: base + " Resuma o histórico em até 6 tópicos curtos: problema, o que já foi feito, situação atual e próximo passo." }, { role: "user", content: JSON.stringify(ctx) + "\nHISTÓRICO:\n" + h.slice(-9e3) }], { max: 600 });
  } else if (tipo === "resposta") {
    const [kb, par, h] = await Promise.all([stKbBuscar(`${c.descricao} ${c.categoria} ${c.subcategoria}`), stParecidos(c, 3), stHistoricoTexto(c.id)]);
    out = await stIA([{ role: "system", content: base + " Escreva uma sugestão de resposta ao usuário (vendedor ou gerente de loja), educada e completa: comece com uma frase dizendo o que está acontecendo, depois o passo a passo numerado, com o nome exato da tela e do botão quando eles estiverem na base de conhecimento, e no fim o que fazer se não resolver. Quando um passo acontece em um portal, inclua o endereço dele desta lista: " + ST_PORTAIS_IA + ". Não prometa o que não foi feito. O técnico vai revisar antes de enviar. Termine sem assinatura. Depois do texto, na última linha, escreva KIT: seguido do id do kit de imagens e vídeo que mostra esse passo a passo, ou KIT: nenhum se nenhum servir. Kits: " + ST_KITS.map((k) => `${k.id} (${k.titulo})`).join("; ") + "." }, { role: "user", content: JSON.stringify(ctx) + "\nBASE DE CONHECIMENTO:\n" + JSON.stringify(kb) + "\nCHAMADOS PARECIDOS JÁ RESOLVIDOS:\n" + JSON.stringify(par.filter((p) => p.resolucao)) + "\nHISTÓRICO:\n" + h.slice(-5e3) }], { max: 700 });
  } else if (tipo === "procedimento") {
    const kb = await stKbBuscar(`${c.descricao} ${c.categoria} ${c.subcategoria}`);
    out = await stIA([{ role: "system", content: base + " Sugira ao técnico um procedimento de resolução em passos numerados, citando o artigo da base quando usar um. Diga também se recomenda escalar (N2/N3) e por quê." }, { role: "user", content: JSON.stringify(ctx) + "\nBASE DE CONHECIMENTO:\n" + JSON.stringify(kb) }], { max: 700 });
  } else if (tipo === "classificar") {
    const cfg = await stConfig();
    const j = await stClassificarIA({ tipo: c.tipo, descricao: c.descricao, perfilUsuario: c.role }, cfg);
    if (!j) throw stErro("A IA não está disponível agora (confira a chave do Groq em Configurações do Dono).", 503);
    await stAudit(ST_IA_ATOR, "IA sugeriu classificação", c.id, `${j.categoria} / ${j.subcategoria} · ${ST_PRI_NOME[j.prioridade]} · ${j.nivel} (pedido por ${q.nome})`);
    return { ok: true, sugestao: j, ia: true };
  } else throw stErro("Tipo de ajuda da IA desconhecido.");
  if (!out) throw stErro("A IA não está disponível agora (confira a chave do Groq em Configurações do Dono).", 503);
  let midia = null;
  const mk = String(out).match(/\n?[ \t]*KIT:[ \t]*([A-Za-z-]+)[ .]*\s*$/);
  if (mk) {
    out = String(out).slice(0, mk.index).trimEnd();
    if (tipo === "resposta") midia = stKit(mk[1].toLowerCase());
  }
  await stAudit(ST_IA_ATOR, "IA gerou " + ({ resumo: "resumo do histórico", resposta: "sugestão de resposta", procedimento: "sugestão de procedimento" })[tipo], c.id, `pedido por ${q.nome}`);
  return { ok: true, texto: out, ia: true, ...midia ? { midia } : {} };
}
// ---------- diagnóstico inteligente (só leitura; nada é alterado sem um técnico) ----------
async function stDiagnosticar(q, b) {
  stPode(q, "diagnostico");
  const { c } = await stChamado(b.id), agora = Date.now(), achados = [], modulos = new Set(c.modulo ? [c.modulo] : []);
  let impacto = c.prioridade === "CRITICA" ? "alto" : c.prioridade === "ALTA" ? "médio" : "baixo";
  if (c.usuarioUid) {
    const u = (await stCol("users").doc(c.usuarioUid).get()).data() || {};
    if (u.ativo !== true) achados.push({ t: "Acesso do usuário desativado", d: `${u.bloqueadoPeloDono ? "Bloqueado pelo Dono" : u.bloqueadoPeloSuporte ? "Bloqueado pelo suporte" : "Desativado"}${u.motivoBloqueio ? ": " + u.motivoBloqueio : ""}`, g: "alta", modulo: "Login e usuários" });
    if (u.lojaBloqueada) achados.push({ t: "Loja do usuário bloqueada", d: "Gerente e vendedores da loja ficam sem acesso até o desbloqueio.", g: "alta", modulo: "Lojas" });
    if (u.senhaTemporaria) achados.push({ t: "Senha temporária ainda não trocada", d: "No próximo acesso o portal pede a senha nova.", g: "baixa", modulo: "Login e usuários" });
    const tr = u.treinamento || {};
    if (["VENDEDOR", "GERENTE"].includes(u.role) && tr && tr.concluido === false) achados.push({ t: "Treinamento obrigatório pendente (código 315)", d: "As vendas ficam bloqueadas até concluir.", g: "media", modulo: "Treinamento" });
    if (u.lojaId) {
      const l = (await stCol("lojas").doc(u.lojaId).get()).data() || {};
      if (l.bloqueada) achados.push({ t: "Loja bloqueada no cadastro", d: `${l.bloqueioTipo || ""} ${l.motivoBloqueio || ""}`.trim() || "Sem motivo registrado", g: "alta", modulo: "Lojas" });
    }
    const m = (await stCol("mfa").doc(c.usuarioUid).get()).data();
    if (m && ["SUPORTE", "FINANCEIRO", "COMERCIAL", "TECNICO"].includes(u.role) && !(m.sessoes || []).length) achados.push({ t: "Sem sessão aprovada na verificação em duas etapas", d: m.totp?.ativo ? "Google Authenticator ativo: a pessoa precisa digitar o código." : "Ainda sem Google Authenticator: confirma por código no e-mail.", g: "media", modulo: "Login e usuários" });
    const desde = agora - 7 * 864e5;
    const errs = (await stCol("errosSistema").where("uid", "==", c.usuarioUid).get()).docs.map((d) => d.data()).filter((e) => (e.em || 0) >= desde).sort((a, b2) => (b2.em || 0) - (a.em || 0));
    if (errs.length) {
      const grupos = {};
      for (const e of errs) grupos[e.msg] = (grupos[e.msg] || 0) + 1;
      achados.push({ t: `${errs.length} erro(s) registrados no portal do usuário nos últimos 7 dias`, d: Object.entries(grupos).sort((a, b2) => b2[1] - a[1]).slice(0, 5).map(([k, n]) => `${n}x ${k}`).join(" | "), g: errs.length >= 5 ? "alta" : "media", modulo: "Portais" });
      if (Object.keys(grupos).some((k) => /permission|insufficient|316/i.test(k))) achados.push({ t: "Erro de permissão do banco (316)", d: "Regras do Firestore recusaram a gravação. Confira se as regras publicadas são as mais novas.", g: "alta", modulo: "Servidor e banco de dados" });
    }
  }
  if (c.vendaId) {
    const v = (await stCol("vendas").doc(c.vendaId).get()).data();
    if (v) {
      modulos.add("Vendas");
      achados.push({ t: `Venda ${c.vendaProtocolo} está ${v.status}`, d: [v.analise?.motivo, v.erroTrava, v.trava?.erro].filter(Boolean).join(" · ") || "Sem erro registrado na venda.", g: ["REPROVADA", "ANALISE", "INSTALANDO"].includes(v.status) ? "media" : "baixa", modulo: "Vendas" });
    }
  }
  for (const k of c.classificacao?.codigos || []) achados.push({ t: `Código ${k}: ${ERROS[k]?.t || ""}`, d: resolucaoTexto(k), g: "media", modulo: c.modulo || "Portais" });
  const mon = (await stCol("plataforma").doc("monitor").get()).data();
  const falhas = Object.values(mon?.checks || {}).filter((x) => x.status === "FALHA");
  if (falhas.length) {
    impacto = "alto";
    falhas.forEach((f) => achados.push({ t: `Monitoramento: ${f.nome} com falha`, d: `${f.detalhe || ""} (verificado ${new Date((f.em || 0) - 3 * 36e5).toISOString().slice(11, 16)})`, g: "alta", modulo: f.modulo || "Servidor e banco de dados" }));
  }
  achados.forEach((a) => a.modulo && modulos.add(a.modulo));
  achados.forEach((a) => Object.assign(a, stSolucaoAchado(a)));
  const [par, kb] = await Promise.all([stParecidos(c, 5), stKbBuscar(`${c.descricao} ${c.categoria} ${c.subcategoria}`)]);
  const recomendacoes = [];
  if (achados.some((a) => /desativado|bloquead/i.test(a.t))) recomendacoes.push("Confirmar com o Dono ou o gerente se o bloqueio é devido antes de desbloquear.");
  if (achados.some((a) => /permissão do banco/i.test(a.t))) recomendacoes.push("Escalar para N3: publicar as regras do Firestore mais novas.");
  if (par.some((p) => p.resolucao)) recomendacoes.push("Ver a solução dos chamados parecidos já resolvidos.");
  if (kb.length) recomendacoes.push(`Seguir o artigo "${kb[0].titulo}" da base de conhecimento.`);
  if (!achados.length) recomendacoes.push("Nada de errado foi encontrado nos dados autorizados: pedir ao SOLUTION um print da tela e o passo a passo do usuário.");
  let parecer = null;
  parecer = await stIA([{ role: "system", content: "Você é a IA de diagnóstico técnico da NexumCell. Com base SOMENTE nos achados, chamados parecidos e artigos, escreva em português até 5 frases: causa mais provável, impacto e próximo passo. Não diga que está resolvido. Não sugira executar ação crítica sem autorização humana." }, { role: "user", content: JSON.stringify({ chamado: { descricao: c.descricao, categoria: c.categoria, prioridade: c.prioridade }, achados, parecidos: par, artigos: kb.map((a) => a.titulo) }).slice(0, 8e3) }], { max: 400 });
  const diag = { chamadoId: c.id, em: agora, por: q.nome, porUid: q.uid, achados: achados.slice(0, 20), modulos: [...modulos], impacto, parecidos: par, artigos: kb.map(({ id, titulo, s }) => ({ id, titulo, s })), recomendacoes, parecerIA: parecer || "", causas: c.classificacao?.causas || [] };
  const ref = await stCol("suporteDiagnosticos").add(diag);
  await stCol("suporteTecnico").doc(c.id).set({ ultimoDiagnostico: { id: ref.id, em: agora, impacto, achados: achados.length } }, { merge: true });
  await stAudit(q, "Rodou o diagnóstico", c.id, `${achados.length} achado(s) · impacto ${impacto}${parecer ? " · com parecer da IA" : ""}`);
  return { ok: true, diagnostico: { id: ref.id, ...diag } };
}
// ---------- ações técnicas ----------
async function stIdentity(caminho, corpo) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projeto()}/${caminho}`, { method: "POST", headers: { Authorization: "Bearer " + await tokenAcesso(), "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw stErro("Firebase Auth: " + (j.error?.message || r.status), 502);
  return j;
}
var ST_EQUIPE_ROLES = ["SUPORTE", "FINANCEIRO", "COMERCIAL", "TECNICO"];
async function stAlvoUsuario(b) {
  const u = await stUsuarioPor({ uid: b.uid, matricula: b.matricula, email: b.email });
  if (!u) throw stErro("Usuário não encontrado (confira a matrícula ou o e-mail).", 404);
  if (String(u.email || "").toLowerCase() === String(process.env.DONO_EMAIL || "").toLowerCase() || u.role === "DONO") throw stErro("O acesso do Dono não pode ser alterado por aqui.", 403);
  return u;
}
async function stEncerrarSessoes(uid) {
  await stIdentity("accounts:update", { localId: uid, validSince: String(Math.floor(Date.now() / 1e3)) });
  await stCol("mfa").doc(uid).set({ sessoes: [], em: {} }, { merge: true });
}
// 12/12 noite: gravações em lotes (uma chamada ao banco a cada 400 gravações ou ~3 MB), para caber no plano grátis (50 chamadas por vez)
async function stCommitLotes(ops) {
  let lote = db.batch(), n = 0, tam = 0, commits = 0;
  for (const o of ops) {
    const t = o.d ? JSON.stringify(o.d).length : 120;
    if (n && (n >= 400 || tam + t > 3e6)) {
      await lote.commit();
      commits++;
      lote = db.batch();
      n = 0;
      tam = 0;
    }
    if (o.op === "delete") lote.delete(o.ref);
    else lote.set(o.ref, o.d, o.merge ? { merge: true } : {});
    n++;
    tam += t;
  }
  if (n) {
    await lote.commit();
    commits++;
  }
  return commits;
}
var stPartes = (l, n) => {
  const r = [];
  for (let i = 0; i < l.length; i += n) r.push(l.slice(i, i + n));
  return r;
};
var ST_VENDA_FIM = ["CANCELADA", "QUITADA", "REPROVADA", "RETOMADA"];
function stProtocoloVenda(v) {
  const d = new Date((+v.criadoEm || 0) - 3 * 36e5).toISOString();
  return `V${d.slice(2, 4)}${d.slice(5, 7)}${d.slice(8, 10)}-${v.numero}`;
}
// reset de vendas recusadas e em análise: guarda cópia em vendasResetadas, devolve o IMEI ao estoque, cancela o token do aparelho e apaga a venda
async function stResetarVendas(q, { lojaId = "", motivo = "", max = 300 } = {}) {
  const lista = [...(await stCol("vendas").where("status", "==", "REPROVADA").get()).docs, ...(await stCol("vendas").where("status", "==", "ANALISE").get()).docs].filter((d) => !lojaId || d.data().lojaId === lojaId);
  const sel = lista.slice(0, max), agora = Date.now(), ops = [], est = [];
  for (const p of stPartes(sel.map((d) => d.id), 30)) est.push(...(await stCol("estoque").where("vendaId", "in", p).get()).docs);
  const estDe = new Map(est.map((e) => [e.data().vendaId, e]));
  let imeis = 0;
  for (const d of sel) {
    const v = d.data();
    ops.push({ ref: stCol("vendasResetadas").doc(d.id), d: { ...v, vendaId: d.id, resetadoEm: agora, resetadoPor: q.nome, resetadoPorUid: q.uid, motivoReset: motivo } });
    const e = estDe.get(d.id);
    if (e && e.data().status !== "DISPONIVEL") {
      imeis++;
      ops.push({ ref: e.ref, d: { status: "DISPONIVEL", vendaId: "", vendidoEm: null, obs: `Voltou ao estoque: venda nº ${v.numero} apagada no reset do suporte técnico (${motivo})`, atualizadoEm: agora }, merge: true });
    }
    if (v.aparelhoToken) ops.push({ ref: stCol("aparelhos").doc(String(v.aparelhoToken)), d: { status: "CANCELADO", canceladoEm: agora, motivoCancelamento: "Reset de vendas recusadas e em análise" }, merge: true });
  }
  for (const d of sel) ops.push({ op: "delete", ref: d.ref });
  if (ops.length) await stCommitLotes(ops);
  return { n: sel.length, imeis, restantes: lista.length - sel.length };
}
// encerra as sessões da equipe em partes de 25 (cada pessoa é uma chamada ao login do Google); quem faz o reset fica de fora
async function stSessoesEquipeLote(offset = 0, pular = "", n = 25) {
  const eq = (await stCol("users").where("role", "in", ST_EQUIPE_ROLES).get()).docs.map((d) => d.id).filter((id) => id !== pular).sort();
  const parte = eq.slice(offset, offset + n), validSince = String(Math.floor(Date.now() / 1e3));
  let falhas = 0;
  await Promise.all(parte.map((uid) => stIdentity("accounts:update", { localId: uid, validSince }).catch(() => {
    falhas++;
  })));
  if (parte.length) await stCommitLotes(parte.map((uid) => ({ ref: stCol("mfa").doc(uid), d: { sessoes: [], em: {} }, merge: true })));
  const feitos = offset + parte.length;
  return { total: eq.length, feitos, falhas, proximo: feitos < eq.length ? feitos : null };
}
async function stAtendimentoPor(x) {
  const p = stTxt(x, 60).replace(/^#/, "").replace(/\//g, "");
  if (!p) throw stErro("Digite o protocolo do atendimento.");
  let d = null;
  if (/^\d+$/.test(p)) d = (await stCol("atendimentos").where("protocolo", "==", +p).limit(1).get()).docs[0] || (await stCol("atendimentos").where("protocolo", "==", p).limit(1).get()).docs[0] || null;
  if (!d) {
    const g = await stCol("atendimentos").doc(p).get();
    if (g.exists) d = g;
  }
  if (!d) throw stErro("Atendimento não encontrado. Confira o protocolo.", 404);
  return d;
}
// estado do SOLUTION para a tela de resets: quem está na presença e quantos atendimentos esperam
async function stSolutionEstado(q) {
  stPode(q, "resetSolution");
  const [ats, pres] = await Promise.all([stCol("atendimentos").where("status", "==", "HUMANO").get(), stCol("plataforma").doc("presencaCrm").get()]);
  const p = pres.data() || {}, agora = Date.now();
  const esperando = ats.docs.filter((d) => {
    const a = d.data();
    return !(a.msgs || []).some((m) => m.de === "atendente" && !m.auto && (+m.em || 0) >= (+a.encaminhadoEm || 0));
  }).length;
  const pessoas = Object.entries(p).filter(([, x]) => x && typeof x === "object").map(([uid, x]) => ({ uid, nome: x.nome || uid, fila: x.fila || "", status: String(x.status || ""), em: +x.em || 0, online: agora - (+x.em || 0) < ONLINE_MS && !/^(off|pausa)/.test(String(x.status || "")) })).sort((a, b) => b.em - a.em);
  return { ok: true, naFila: ats.size, esperando, pessoas };
}
// vendas de um vendedor (ou da loja de um gerente) para o técnico ver e cancelar
async function stVendasUsuario(q, b) {
  stPode(q, "responder");
  let uid = stTxt(b.uid, 60);
  if (!uid && b.chamadoId) uid = (await stChamado(b.chamadoId)).c.usuarioUid || "";
  const u = uid ? await stUsuarioPor({ uid }) : await stUsuarioPor({ matricula: b.matricula, email: b.email });
  if (!u) throw stErro("Usuário não encontrado (confira a matrícula ou o e-mail).", 404);
  if (!["VENDEDOR", "GERENTE"].includes(u.role)) throw stErro("Esta pessoa não é vendedor nem gerente, então não tem vendas.");
  if (u.role === "GERENTE" && !u.lojaId) throw stErro("O gerente não tem loja no cadastro.");
  const docs = (await stCol("vendas").where(u.role === "GERENTE" ? "lojaId" : "vendedorUid", "==", u.role === "GERENTE" ? u.lojaId : u.id).get()).docs;
  const so = b.filtro === "abertas" ? (v) => !ST_VENDA_FIM.includes(v.status) : () => true;
  const vs = docs.map((d) => ({ id: d.id, ...d.data() })).filter(so).sort((a, c) => (+c.criadoEm || 0) - (+a.criadoEm || 0)).slice(0, 40);
  const aps = new Map();
  for (const p of stPartes([...new Set(vs.map((v) => v.aparelhoToken).filter(Boolean))].map((t) => stCol("aparelhos").doc(String(t))), 100))
    for (const s2 of await db.getAll(...p)) if (s2.exists) aps.set(s2.id, s2.data());
  const vendas = vs.map((v) => {
    const ap = v.aparelhoToken ? aps.get(String(v.aparelhoToken)) : null, comb = +(typeof v.entrada === "object" ? v.entrada?.valor : v.entrada) || 0;
    return {
      id: v.id, numero: v.numero, protocolo: stProtocoloVenda(v), status: v.status || "", criadoEm: +v.criadoEm || 0,
      cliente: String(v.clienteNome || "").split(" ").slice(0, 2).join(" "), cpf: v.clienteCpf ? stMascCpf(String(v.clienteCpf)) : "", vendedor: v.vendedorNome || "",
      modelo: v.aparelho?.modelo || v.modelo || "", imei: v.aparelho?.imei || "", valor: +v.valor || 0,
      entrada: { combinada: comb, paga: +(v.entradaPaga?.valor || 0) },
      contrato: v.assinadoEm ? v.contratoCancelado ? "cancelado" : "assinado" : "não assinado",
      trava: v.aparelhoToken ? ap ? String(ap.status || "sem status") : "sem registro" : "sem trava",
      podeCancelar: !ST_VENDA_FIM.includes(v.status)
    };
  });
  return { ok: true, usuario: { uid: u.id, nome: u.nome || "", role: u.role, matricula: u.codigo || "", lojaNome: u.lojaNome || "" }, total: docs.length, vendas };
}
// cancelamento feito pelo técnico a partir da lista de vendas (com ou sem chamado); o vendedor é avisado
async function stCancelarVendaDireta(q, b) {
  stPode(q, "responder");
  if (!["DONO", "TECNICO"].includes(q.role)) throw stErro("Só a equipe técnica cancela a venda.", 403);
  const motivo = stTxt(b.motivo, 300), chamadoId = stTxt(b.chamadoId, 40);
  if (motivo.length < 4) throw stErro("Escreva o motivo do cancelamento (fica na auditoria).");
  const vs = await stCol("vendas").doc(stTxt(b.vendaId, 80)).get();
  if (!vs.exists) throw stErro("Venda não encontrada.", 404);
  const v = vs.data(), eu = { uid: q.uid, nome: `${q.nome} (suporte técnico)`, role: "SUPORTE", tecnico: true };
  const ped = (await stCol("suporteTecnico").where("vendaId", "==", vs.id).get()).docs.map((d) => ({ id: d.id, ...d.data() })).find((x) => x.pedidoCancelamento?.status === "APROVADO");
  if (!ped) throw stErro(`A venda nº ${v.numero || ""} não tem cancelamento aprovado pela NexumCell. O SOLUTION abre o pedido, a NexumCell aprova e você cancela pelo chamado.`, 409);
  return stCancelarVendaTec(q, { id: ped.id, motivo });
  const r = await cancelar({ vendaId: vs.id, via: "suporte-tecnico", motivo: `${motivo} · cancelada pelo suporte técnico${chamadoId ? " no chamado " + chamadoId : ""}` }, eu);
  const brl2 = (x) => "R$ " + (+x).toFixed(2).replace(".", ",");
  const texto = [`A venda nº ${r.numero} foi cancelada pelo suporte técnico.`, `Motivo: ${motivo}`,
    r.contrato ? "O contrato assinado ficou marcado como cancelado." : "", r.estoque ? `O aparelho (IMEI ${r.estoque}) voltou ao estoque da loja.` : "",
    r.entrada ? `A entrada de ${brl2(r.entrada)} precisa ser devolvida ao cliente (fica registrado na venda).` : ""].filter(Boolean).join("\n");
  const avisos = [];
  if (chamadoId) {
    const env = await stResponder(q, { id: chamadoId, texto, email: true, sistema: true }, false).catch(() => null);
    if (env) avisos.push("no chamado");
  }
  if (v.vendedorUid) {
    await stCol("notificacoes").add({ em: Date.now(), para: v.vendedorUid, lojaId: v.lojaId || "", tipo: "VENDA_CANCELADA", lida: false, titulo: `Venda nº ${r.numero} cancelada pelo suporte técnico`, texto: texto.slice(0, 600), vendaId: vs.id }).then(() => avisos.push("no sininho do vendedor")).catch(() => {
    });
    if (!chamadoId) {
      const vend = (await stCol("users").doc(String(v.vendedorUid)).get()).data();
      if (vend?.email) {
        const e = await stEmail(String(vend.email).toLowerCase(), `Venda nº ${r.numero} cancelada · NexumCell`, `Olá, ${String(vend.nome || "").split(" ")[0]}!\n\n${texto}\n\nEquipe técnica NexumCell`).catch(() => null);
        if (e?.ok) avisos.push("por e-mail");
      }
    }
  }
  await stAudit(q, "Cancelou a venda", chamadoId || vs.id, `venda nº ${r.numero} · ${motivo}${r.entrada ? ` · entrada de R$ ${r.entrada.toFixed(2)} a devolver` : ""}`, { critica: true });
  return { ok: true, numero: r.numero, estoque: r.estoque || "", entrada: r.entrada || 0, contrato: !!r.contrato, avisos };
}
// diagnóstico: o que o técnico faz e a mensagem pronta para o solicitante, para cada achado
var ST_SOLUCOES = [
  [/acesso do usu[aá]rio desativado/i, "Confirme com o Dono ou com o gerente se o bloqueio é devido. Se não for, use Desbloquear no cartão Solicitante.", "O seu acesso ao portal estava desativado. Já estamos conferindo com a responsável e avisamos aqui assim que for liberado.", "desbloquearUsuario"],
  [/loja.*bloqueada/i, "Confira com o Dono o motivo do bloqueio da loja. Só desbloqueie com a autorização dele, em Ações técnicas, Lojas.", "A sua loja está bloqueada no sistema, por isso o acesso não abre. Já pedimos a confirmação ao Dono e avisamos aqui assim que a loja for liberada.", "desbloquearLoja"],
  [/senha tempor[aá]ria/i, "Peça para a pessoa entrar com a senha provisória e criar a senha nova. Se ela perdeu a senha provisória, faça um novo reset de senha.", "Entre no portal com a sua matrícula e a senha provisória que enviamos. Na primeira entrada o sistema pede uma senha nova: crie uma senha só sua e guarde em lugar seguro.", "resetSenha"],
  [/treinamento obrigat[oó]rio/i, "As vendas ficam bloqueadas até o treinamento terminar. Oriente a pessoa a concluir o treinamento no portal.", "As suas vendas estão bloqueadas porque o treinamento obrigatório ainda não foi concluído (código 315). Abra o Treinamento no portal, assista às aulas até o fim e faça a prova. Assim que terminar, as vendas liberam sozinhas.", ""],
  [/sem sess[aã]o aprovada/i, "A pessoa precisa confirmar a verificação em duas etapas. Se trocou de celular ou apagou o app, use Redefinir autenticador.", "Para entrar, confirme o código da verificação em duas etapas. Se você trocou de celular ou apagou o Google Authenticator, avise aqui que redefinimos: no próximo acesso o sistema manda um código para o seu e-mail e você cadastra o app de novo.", "resetMfa"],
  [/permiss[aã]o do banco/i, "Escalar para N3: conferir se as regras do Firestore publicadas são as mais novas e publicar de novo.", "Encontramos um erro de permissão no sistema (código 316) e a equipe técnica já está corrigindo. Enquanto isso, saia do portal e entre de novo. Avisamos aqui assim que estiver resolvido.", ""],
  [/erro\(s\) registrados no portal/i, "Veja os erros mais repetidos acima. Peça um print da tela e oriente a pessoa a fechar e abrir o portal de novo.", "Vimos erros no seu portal nos últimos dias. Faça assim: 1) feche todas as abas do portal; 2) abra de novo pelo link de sempre; 3) entre com a sua matrícula e senha. Se o erro voltar, mande aqui um print da tela com a mensagem.", ""],
  [/^Venda .* REPROVADA/i, "A venda foi recusada na análise de crédito. O suporte técnico não muda a decisão da análise; se for engano de cadastro, encaminhe ao Financeiro.", "A venda foi recusada na análise de crédito, e o suporte técnico não altera essa decisão. Se algum dado do cliente estava errado, responda aqui com o dado certo que encaminhamos à equipe de crédito.", ""],
  [/^Venda .* ANALISE/i, "A venda está na fila da análise de crédito. Se estiver parada há muito tempo, avise a equipe de crédito (Financeiro).", "A venda está na análise de crédito. Assim que a análise terminar, o resultado aparece no portal e no sininho.", ""],
  [/^Venda .* INSTALANDO/i, "A trava ainda não terminou de instalar. Veja o erro da trava acima e oriente a refazer a instalação com o aparelho conectado à internet.", "A instalação da trava ainda não terminou. Deixe o aparelho ligado e conectado ao Wi-Fi e siga de novo o passo a passo da instalação mostrado na venda. Se aparecer erro, mande aqui um print da tela.", ""],
  [/^Monitoramento:/i, "Há falha no monitoramento. Veja a tela Monitoramento; se for do servidor, escale para N3 ou abra um incidente.", "Identificamos uma instabilidade no sistema e a equipe técnica já está trabalhando nisso. Avisamos aqui assim que normalizar.", ""],
  [/^C[oó]digo \d+/i, "", "", ""]
];
function stSolucaoAchado(a) {
  for (const [re, sol, msg, acao] of ST_SOLUCOES) if (re.test(String(a.t || ""))) return { sol: sol || String(a.d || ""), msg: msg || String(a.d || ""), acao };
  return { sol: "Confira estes dados com o solicitante e peça um print da tela, se precisar.", msg: "", acao: "" };
}
async function stAcao(q, b) {
  const acao = String(b.acao2 || b.tipoAcao || ""), agora = Date.now(), motivo = stTxt(b.motivo, 500), chamadoId = stTxt(b.chamadoId, 40);
  let det = "", alvo = "", resp = { ok: true };
  const precisaMotivo = () => {
    if (motivo.length < 4) throw stErro("Escreva o motivo (fica registrado na auditoria).");
  };
  if (acao === "resetSenha") {
    stPode(q, "resetSenha");
    const u = await stAlvoUsuario(b);
    if (ST_EQUIPE_ROLES.includes(u.role)) stPode(q, "bloquearEquipe");
    const stSenhaNova = senhaProvisoriaSrv();
    await stIdentity("accounts:update", { localId: u.id, password: stSenhaNova });
    resp.senhaTemporaria = stSenhaNova;
    await stCol("users").doc(u.id).set({ senhaTemporaria: true, senhaResetEm: agora, senhaResetPor: q.nome + " (suporte técnico)" }, { merge: true });
    alvo = u.id;
    det = `${u.nome} (${u.codigo || u.email}) · senha provisória nova gerada`;
    resp.mensagemPronta = `Fizemos o reset da sua senha. Entre no portal com a sua matrícula ${u.codigo || ""} e a senha provisória ${stSenhaNova}. No primeiro acesso o sistema pede uma senha nova.`;
  } else if (acao === "linkSenha") {
    stPode(q, "linkSenha");
    const u = await stAlvoUsuario(b), email = String(u.email || "").toLowerCase();
    if (!email) throw stErro("Este usuário não tem e-mail no cadastro.");
    if (ST_EQUIPE_ROLES.includes(u.role)) stPode(q, "bloquearEquipe");
    let via = "";
    if (brevoLigado()) {
      const j = await stIdentity("accounts:sendOobCode", { requestType: "PASSWORD_RESET", email, returnOobLink: true });
      const r = await stEmail(email, "Redefinição de senha · NexumCell", `Olá, ${String(u.nome || "").split(" ")[0]}!\n\nO suporte técnico da NexumCell enviou este link para você criar uma senha nova:\n\n${j.oobLink}\n\nO link vale por 1 hora e só pode ser usado uma vez. Se você não pediu, ignore este e-mail e avise o SOLUTION.${chamadoId ? "\n\nProtocolo: " + chamadoId : ""}`);
      if (!r.ok) throw stErro("O e-mail não saiu: " + r.motivo, 502);
      via = "e-mail da NexumCell (Brevo)";
    } else {
      await stIdentity("accounts:sendOobCode", { requestType: "PASSWORD_RESET", email });
      via = "e-mail padrão do Firebase";
    }
    alvo = u.id;
    det = `${u.nome} · link enviado para ${email.replace(/^(.{2})[^@]*/, "$1***")} pelo ${via}`;
  } else if (acao === "bloquearUsuario" || acao === "desbloquearUsuario") {
    const u = await stAlvoUsuario(b), bloquear = acao === "bloquearUsuario";
    stPode(q, ST_EQUIPE_ROLES.includes(u.role) ? "bloquearEquipe" : "bloquearUsuario");
    precisaMotivo();
    const campos = bloquear ? { ativo: false, bloqueadoPeloSuporte: true, motivoBloqueio: motivo, bloqueadoEm: agora, bloqueadoPor: q.nome + " (suporte técnico)" } : { ativo: true, bloqueadoPeloSuporte: false, bloqueadoPeloDono: false, motivoBloqueio: "", desbloqueadoEm: agora, desbloqueadoPor: q.nome + " (suporte técnico)" };
    if (!bloquear && u.bloqueadoPeloDono && q.role !== "DONO") throw stErro("Este acesso foi bloqueado pelo Dono: só o Dono desbloqueia.", 403);
    await stCol("users").doc(u.id).set(campos, { merge: true });
    if (u.role === "TECNICO") await stCol("suporteEquipe").doc(u.id).set({ situacao: bloquear ? "INATIVO" : "ATIVO", disponivel: false }, { merge: true });
    if (bloquear) await stEncerrarSessoes(u.id).catch(() => {
    });
    alvo = u.id;
    det = `${u.nome} (${u.role}${u.codigo ? " · " + u.codigo : ""}) · ${motivo}`;
  } else if (acao === "bloquearLoja" || acao === "desbloquearLoja") {
    stPode(q, "bloquearLoja");
    precisaMotivo();
    const id = stTxt(b.lojaId, 80), lr = stCol("lojas").doc(id), l = (await lr.get()).data();
    if (!l) throw stErro("Loja não encontrada.", 404);
    const bloquear = acao === "bloquearLoja";
    await lr.set(bloquear ? { bloqueada: true, bloqueioTipo: "SUPORTE", motivoBloqueio: motivo, bloqueadaEm: agora, bloqueadaPor: q.nome + " (suporte técnico)" } : { bloqueada: false, bloqueioTipo: "", motivoBloqueio: "", desbloqueadaEm: agora, desbloqueadaPor: q.nome + " (suporte técnico)" }, { merge: true });
    const us = (await stCol("users").where("lojaId", "==", id).get()).docs;
    for (const d of us) await d.ref.set({ lojaBloqueada: bloquear, lojaNome: l.nome || "" }, { merge: true });
    alvo = id;
    det = `${l.nome || id} · ${us.length} acesso(s) da loja ${bloquear ? "bloqueados" : "liberados"} · ${motivo}`;
  } else if (acao === "bloquearCliente" || acao === "desbloquearCliente") {
    stPode(q, "bloquearCliente");
    precisaMotivo();
    const cpf = String(b.cpf || "").replace(/\D/g, "");
    if (cpf.length !== 11) throw stErro("CPF inválido.");
    const bloquear = acao === "bloquearCliente";
    await stCol("listanegra").doc("cpf_" + cpf).set({ ativo: bloquear, tipo: "cpf", valor: cpf, motivo, origem: "Suporte técnico", em: agora, por: q.nome }, { merge: true });
    await stCol("clientes").doc(cpf).set({ bloqueioSuporte: { ativo: bloquear, motivo, em: agora, por: q.nome } }, { merge: true });
    alvo = stMascCpf(cpf);
    det = `Cliente ${stMascCpf(cpf)} ${bloquear ? "bloqueado (novas vendas e autoatendimento do app)" : "desbloqueado"} · ${motivo}`;
  } else if (acao === "encerrarSessoes") {
    stPode(q, "sessoes");
    const u = await stAlvoUsuario(b);
    if (ST_EQUIPE_ROLES.includes(u.role)) stPode(q, "bloquearEquipe");
    await stEncerrarSessoes(u.id);
    alvo = u.id;
    det = `${u.nome} · todas as sessões encerradas (entra de novo com senha e verificação)`;
  } else if (acao === "resetMfa") {
    stPode(q, "resetMfa");
    const u = await stAlvoUsuario(b);
    if (u.role === "TECNICO" || u.role === "SUPORTE") stPode(q, "bloquearEquipe");
    await stCol("mfa").doc(u.id).set({ totp: null, totpPendente: null, sessoes: [], em: {}, resetadoEm: agora, resetadoPor: q.nome + " (suporte técnico)" }, { merge: true });
    alvo = u.id;
    det = `${u.nome} · Google Authenticator redefinido (cadastra de novo no próximo acesso)`;
  } else if (acao === "resetVendas") {
    stPode(q, "resetVendas");
    precisaMotivo();
    const r = await stResetarVendas(q, { lojaId: stTxt(b.lojaId, 80), motivo });
    alvo = b.lojaId || "todas as lojas";
    det = `${r.n} venda(s) recusadas ou em análise apagadas (cópia guardada)${r.imeis ? ` · ${r.imeis} IMEI(s) voltaram ao estoque` : ""}${r.restantes ? ` · faltam ${r.restantes}: rode de novo` : ""} · ${motivo}`;
    Object.assign(resp, { apagadas: r.n, imeis: r.imeis, restantes: r.restantes });
  } else if (acao === "resetGeral") {
    if (q.role !== "DONO") throw stErro("Só o Dono faz o reset geral do sistema.", 403);
    if (String(b.confirmacao || "") !== "RESETAR") throw stErro('Digite RESETAR para confirmar.');
    precisaMotivo();
    const partes = [];
    if (b.cache !== false) {
      await stCol("config").doc("sistema").set({ forcarAtualizacaoEm: agora, forcarAtualizacaoPor: q.nome }, { merge: true });
      partes.push("todos os portais limpam o cache e recarregam");
    }
    if (b.vendasPendentes) {
      const r = await stResetarVendas(q, { motivo });
      partes.push(`${r.n} venda(s) recusadas ou em análise apagadas (cópia guardada)${r.imeis ? `, ${r.imeis} IMEI(s) de volta ao estoque` : ""}${r.restantes ? `, faltam ${r.restantes}` : ""}`);
    }
    if (b.sessoesEquipe) {
      const r = await stSessoesEquipeLote(0, q.uid);
      partes.push(`sessões da equipe: ${r.feitos} de ${r.total} encerradas${r.falhas ? ` (${r.falhas} com falha)` : ""}`);
      if (r.proximo !== null) resp.continuar = { acao2: "encerrarSessoesEquipe", offset: r.proximo, total: r.total };
    }
    alvo = "sistema";
    det = partes.join(" · ") + " · " + motivo;
  } else if (acao === "encerrarSessoesEquipe") {
    if (q.role !== "DONO") throw stErro("Só o Dono encerra as sessões de toda a equipe.", 403);
    precisaMotivo();
    const r = await stSessoesEquipeLote(Math.max(0, Math.floor(+b.offset || 0)), q.uid);
    alvo = "equipe";
    det = `sessões da equipe: ${r.feitos} de ${r.total} encerradas${r.falhas ? ` (${r.falhas} com falha)` : ""} · ${motivo}`;
    if (r.proximo !== null) resp.continuar = { acao2: "encerrarSessoesEquipe", offset: r.proximo, total: r.total };
  } else if (acao === "liberarImei") {
    stPode(q, "resetVendas");
    precisaMotivo();
    const imei = stTxt(b.imei, 40).replace(/\s/g, "");
    if (imei.length < 6) throw stErro("Digite o IMEI do aparelho.");
    let e = await stCol("estoque").doc(imei.replace(/\//g, "")).get();
    if (!e.exists) e = (await stCol("estoque").where("imei", "==", imei).limit(1).get()).docs[0] || null;
    if (!e?.exists) throw stErro("IMEI não encontrado no estoque.", 404);
    const x = e.data();
    if (x.status === "DISPONIVEL") throw stErro("Este IMEI já está disponível no estoque.", 409);
    if (x.vendaId) {
      const v = (await stCol("vendas").doc(String(x.vendaId)).get()).data();
      if (v && !["CANCELADA", "REPROVADA", "RETOMADA"].includes(v.status)) throw stErro(`O IMEI está na venda nº ${v.numero} (${String(v.status).toLowerCase()}). Se a venda deve sair, cancele a venda: o IMEI volta ao estoque sozinho.`, 409);
    } else if (x.status === "VENDIDO") throw stErro("O IMEI está como vendido e sem venda ligada. Confira com o gerente da loja antes de liberar.", 409);
    await e.ref.set({ status: "DISPONIVEL", vendaId: "", vendidoEm: null, obs: `Liberado pelo suporte técnico (${motivo})`, atualizadoEm: agora, liberadoPor: q.nome + " (suporte técnico)" }, { merge: true });
    alvo = imei;
    det = `IMEI ${imei} voltou ao estoque${x.vendaId ? " (estava preso a uma venda encerrada ou apagada)" : ""} · ${motivo}`;
  } else if (acao === "resetAtendimento") {
    stPode(q, "resetSolution");
    precisaMotivo();
    const at = await stAtendimentoPor(b.protocolo || b.atendimentoId), a = at.data() || {}, modo = b.modo === "encerrar" ? "encerrar" : "fila";
    if (modo === "encerrar" && a.status === "CONCLUIDO") throw stErro("Este atendimento já está concluído.", 409);
    const msg = modo === "fila" ? "O seu atendimento voltou para a fila e o próximo atendente disponível continua daqui. Não precisa abrir outro chat." : "Encerramos este atendimento pelo suporte técnico. Se ainda precisar de ajuda, é só abrir um novo chat.";
    const msgs = [...a.msgs || [], { de: "bot", t: msg, em: agora, auto: true }];
    const ops = [{ ref: at.ref, d: modo === "fila" ? { status: "HUMANO", naoLidoSuporte: true, naoLidoUser: true, encaminhadoEm: agora, atualizadoEm: agora, resetTecnicoEm: agora, msgs } : { status: "CONCLUIDO", concluidoEm: agora, concluidoPor: q.nome + " (suporte técnico)", naoLidoUser: true, atualizadoEm: agora, resetTecnicoEm: agora, msgs }, merge: true }];
    if (modo === "fila") ops.push({ ref: stCol("crmAtrib").doc("portal_" + at.id), d: { uid: "", nome: "", liberadoEm: agora, liberadoPor: q.nome + " (suporte técnico)" }, merge: true });
    await stCommitLotes(ops);
    alvo = "atendimento " + (a.protocolo || at.id);
    det = `Atendimento ${a.protocolo || at.id} ${modo === "fila" ? "voltou para a fila do SOLUTION, sem atendente preso" : "encerrado"} · ${motivo}`;
  } else if (acao === "resetFilaSolution") {
    stPode(q, "resetSolution");
    precisaMotivo();
    const [ats, pres] = await Promise.all([stCol("atendimentos").where("status", "==", "HUMANO").get(), stCol("plataforma").doc("presencaCrm").get()]);
    const p = pres.data() || {}, atrs = [], ops = [];
    for (const parte of stPartes(ats.docs.map((d) => stCol("crmAtrib").doc("portal_" + d.id)), 100)) atrs.push(...await db.getAll(...parte));
    for (const s2 of atrs) {
      const x = s2.data();
      if (!x?.uid || x.finalizadoEm) continue;
      if (!onlineDe(p, x.fila || "suporte").some((o) => o.uid === x.uid)) ops.push({ ref: s2.ref, d: { uid: "", nome: "", uidAnterior: x.uid, nomeAnterior: x.nome || "", liberadoEm: agora, liberadoPor: q.nome + " (suporte técnico)" }, merge: true });
    }
    if (ops.length) await stCommitLotes(ops);
    alvo = "fila do SOLUTION";
    det = `${ats.size} atendimento(s) na fila · ${ops.length} estavam presos a atendente fora do ar e voltaram para a distribuição · ${motivo}`;
    resp.liberados = ops.length;
  } else if (acao === "resetPresencaSolution") {
    stPode(q, "resetSolution");
    precisaMotivo();
    const ref = stCol("plataforma").doc("presencaCrm"), p = (await ref.get()).data() || {}, quem = stTxt(b.uid, 60);
    const alvos = Object.keys(p).filter((k) => p[k] && typeof p[k] === "object" && (!quem || k === quem));
    if (quem && !alvos.length) throw stErro("Esta pessoa não aparece na presença do SOLUTION.", 404);
    if (alvos.length) await ref.set(Object.fromEntries(alvos.map((k) => [k, { ...p[k], status: "off", em: 0, resetEm: agora, resetPor: q.nome }])), { merge: true });
    alvo = quem ? p[quem]?.nome || quem : "SOLUTION";
    det = `${quem ? (p[quem]?.nome || quem) + " saiu" : alvos.length + " pessoa(s) saíram"} da presença do SOLUTION (quem estiver usando volta sozinho em até 1 minuto) · ${motivo}`;
  } else throw stErro("Ação técnica desconhecida.");
  await stAudit(q, "Ação técnica: " + ({ resetSenha: "reset de senha", linkSenha: "link de redefinição de senha", bloquearUsuario: "bloqueou acesso", desbloquearUsuario: "desbloqueou acesso", bloquearLoja: "bloqueou loja", desbloquearLoja: "desbloqueou loja", bloquearCliente: "bloqueou cliente", desbloquearCliente: "desbloqueou cliente", encerrarSessoes: "encerrou sessões", resetMfa: "redefiniu o Google Authenticator", resetVendas: "reset de vendas", resetGeral: "RESET GERAL DO SISTEMA", encerrarSessoesEquipe: "encerrou sessões da equipe", liberarImei: "liberou IMEI", resetAtendimento: "reset de atendimento do SOLUTION", resetFilaSolution: "reset da fila do SOLUTION", resetPresencaSolution: "reset da presença do SOLUTION" })[acao], chamadoId || alvo, det, { alvoAcao: alvo, critica: ["bloquearLoja", "resetGeral", "resetVendas", "bloquearCliente", "encerrarSessoesEquipe", "resetFilaSolution", "resetPresencaSolution"].includes(acao) });
  if (!b.interno) await stCol("logs").add({ em: agora, uid: q.uid, nome: q.nome, acao: "Suporte técnico · " + acao, alvo, detalhe: det }).catch(() => {
  });
  if (chamadoId) await stInterno(chamadoId, { porNome: q.nome, porUid: q.uid, texto: `Ação técnica executada: ${det}`, sistema: true }).catch(() => {
  });
  return { ...resp, det };
}
// ---------- base de conhecimento ----------
var ST_KB_TIPOS = ["MANUAL", "TUTORIAL", "PROCEDIMENTO", "SOLUCAO", "FAQ", "API", "SEGURANCA", "CONFIGURACAO"];
async function stKbSalvar(q, b) {
  stPode(q, "kbCriar");
  const titulo = stTxt(b.titulo, 160), conteudo = stTxt(b.conteudo, 2e4), agora = Date.now();
  if (titulo.length < 4 || conteudo.length < 10) throw stErro("Escreva o título e o conteúdo do artigo.");
  const dados = { titulo, conteudo, tipo: ST_KB_TIPOS.includes(b.tipo) ? b.tipo : "SOLUCAO", categoria: stTxt(b.categoria, 80), tags: (Array.isArray(b.tags) ? b.tags : String(b.tags || "").split(",")).map((t) => stTxt(t, 30)).filter(Boolean).slice(0, 12), publicoSolution: b.publicoSolution === true, atualizadoEm: agora, atualizadoPor: q.nome };
  let id = stTxt(b.id, 60);
  if (id) {
    const ref = stCol("suporteKB").doc(id), a = (await ref.get()).data();
    if (!a) throw stErro("Artigo não encontrado.", 404);
    const versoes = [...a.versoes || [], { titulo: a.titulo, conteudo: String(a.conteudo || "").slice(0, 8e3), em: a.atualizadoEm || a.criadoEm, por: a.atualizadoPor || a.autor }].slice(-10);
    await ref.set({ ...dados, versoes, status: a.status === "APROVADO" && !q.perms.has("kbAprovar") ? "REVISAO" : a.status }, { merge: true });
    await stAudit(q, "Editou artigo da base", id, titulo);
  } else {
    const ref = await stCol("suporteKB").add({ ...dados, status: "RASCUNHO", autor: q.nome, autorUid: q.uid, criadoEm: agora, chamadoOrigem: stTxt(b.chamadoId, 40), visualizacoes: 0, versoes: [] });
    id = ref.id;
    await stAudit(q, "Criou artigo da base", id, titulo);
  }
  return { ok: true, id };
}
async function stKbStatus(q, b, status) {
  stPode(q, "kbAprovar");
  const ref = stCol("suporteKB").doc(stTxt(b.id, 60)), a = (await ref.get()).data();
  if (!a) throw stErro("Artigo não encontrado.", 404);
  await ref.set({ status, ...status === "APROVADO" ? { aprovadoEm: Date.now(), aprovadoPor: q.nome } : { arquivadoEm: Date.now(), arquivadoPor: q.nome } }, { merge: true });
  await stAudit(q, status === "APROVADO" ? "Aprovou artigo da base" : "Arquivou artigo da base", ref.id, a.titulo);
  return { ok: true };
}
async function stKbDoChamado(q, b) {
  stPode(q, "kbCriar");
  const { c } = await stChamado(b.id), solucao = stTxt(b.solucao || c.resolucao, 6e3);
  if (!solucao) throw stErro("O chamado ainda não tem solução registrada.");
  let titulo = `${c.subcategoria || c.categoria}: ${String(c.descricao || "").split(/[.\n]/)[0].slice(0, 90)}`, conteudo = `Problema:\n${c.descricao}\n\nSolução aplicada:\n${solucao}${c.causaRaiz ? "\n\nCausa raiz:\n" + c.causaRaiz : ""}\n\nChamado de origem: ${c.protocolo}`;
  const ia = await stIA([{ role: "system", content: 'Transforme o chamado resolvido em um artigo curto de base de conhecimento, em português, SEM dados pessoais (sem nomes, CPF, e-mails, matrículas). Use só o que está escrito. Responda em JSON {"titulo":"","conteudo":"Sintoma, causa e passo a passo numerado","tags":["até 5"]}.' }, { role: "user", content: JSON.stringify({ categoria: c.categoria, subcategoria: c.subcategoria, problema: c.descricao, solucao, causaRaiz: c.causaRaiz || "" }).slice(0, 6e3) }], { json: true, max: 900 });
  if (ia?.titulo && ia?.conteudo) titulo = stTxt(ia.titulo, 160), conteudo = stTxt(ia.conteudo, 2e4) + `\n\nChamado de origem: ${c.protocolo}`;
  const r = await stKbSalvar(q, { titulo, conteudo, tipo: "SOLUCAO", categoria: c.categoria, tags: ia?.tags || [c.subcategoria], chamadoId: c.id });
  if (ia) await stAudit(ST_IA_ATOR, "IA redigiu artigo a partir do chamado", r.id, `chamado ${c.protocolo} · aguarda aprovação`);
  await stCol("suporteTecnico").doc(c.id).set({ kbArtigo: r.id }, { merge: true });
  return { ok: true, id: r.id, ia: !!ia };
}
// ---------- incidentes e problemas recorrentes ----------
async function stIncidenteSalvar(q, b) {
  stPode(q, "incidentes");
  const agora = Date.now(), titulo = stTxt(b.titulo, 160);
  if (titulo.length < 4) throw stErro("Dê um título ao incidente.");
  const dados = { titulo, tipo: ["INCIDENTE", "PROBLEMA", "SOLICITACAO"].includes(b.tipo) ? b.tipo : "INCIDENTE", descricao: stTxt(b.descricao, 4e3), impacto: ["BAIXO", "MEDIO", "ALTO", "CRITICO"].includes(b.impacto) ? b.impacto : "MEDIO", causaRaiz: stTxt(b.causaRaiz, 4e3), modulo: stTxt(b.modulo, 80), atualizadoEm: agora, atualizadoPor: q.nome };
  let id = stTxt(b.id, 60);
  if (id) {
    await stCol("suporteIncidentes").doc(id).set(dados, { merge: true });
    await stAudit(q, "Atualizou incidente", id, titulo);
  } else {
    const ref = await stCol("suporteIncidentes").add({ ...dados, status: "ABERTO", chamados: [], criadoEm: agora, criadoPor: q.nome, origem: "MANUAL", recorrencias: 0 });
    id = ref.id;
    await stAudit(q, "Criou incidente", id, `${dados.tipo} · ${titulo}`);
  }
  for (const cid of (Array.isArray(b.chamados) ? b.chamados : []).slice(0, 100)) await stVincular(q, { incidenteId: id, chamadoId: cid }).catch(() => {
  });
  return { ok: true, id };
}
async function stVincular(q, b) {
  stPode(q, "incidentes");
  const iref = stCol("suporteIncidentes").doc(stTxt(b.incidenteId, 60)), inc = (await iref.get()).data();
  if (!inc) throw stErro("Incidente não encontrado.", 404);
  const { c } = await stChamado(b.chamadoId);
  const l = [...new Set([...inc.chamados || [], c.id])];
  await iref.set({ chamados: l, afetados: [...new Set([...inc.afetados || [], c.usuarioUid].filter(Boolean))].slice(0, 500), recorrencias: l.length, atualizadoEm: Date.now() }, { merge: true });
  await stMudar(q, c.id, { incidenteId: iref.id, incidenteTitulo: inc.titulo }, "Vinculou ao incidente", `${inc.titulo}`);
  return { ok: true };
}
async function stIncidenteResolver(q, b) {
  stPode(q, "incidentes");
  const iref = stCol("suporteIncidentes").doc(stTxt(b.id, 60)), inc = (await iref.get()).data();
  if (!inc) throw stErro("Incidente não encontrado.", 404);
  const solucao = stTxt(b.solucao, 4e3), msg = stTxt(b.mensagem, 4e3) || solucao;
  if (solucao.length < 5) throw stErro("Registre a solução definitiva.");
  await iref.set({ status: "RESOLVIDO", solucao, causaRaiz: stTxt(b.causaRaiz, 4e3) || inc.causaRaiz || "", resolvidoEm: Date.now(), resolvidoPor: q.nome, duracaoMin: Math.round((Date.now() - (inc.criadoEm || Date.now())) / 6e4) }, { merge: true });
  let n = 0;
  for (const cid of inc.chamados || []) {
    try {
      const { c } = await stChamado(cid);
      if (!c.aberto && c.v2) continue;
      if (b.resolverChamados) await stResponder(q, { id: cid, texto: msg, solucao, email: b.email !== false, sistema: true, causaRaiz: b.causaRaiz }, true);
      else await stResponder(q, { id: cid, texto: msg, email: b.email !== false, sistema: true }, false);
      n++;
    } catch (e) {
    }
  }
  await stAudit(q, "Resolveu o incidente", iref.id, `${inc.titulo} · ${n} chamado(s) avisados${b.resolverChamados ? " e resolvidos" : ""}`);
  return { ok: true, avisados: n };
}
// agrupa chamados abertos parecidos (sugestão de incidente)
async function stSugerirIncidentes(q) {
  stPode(q, "incidentes");
  const ab = (await stCol("suporteTecnico").where("aberto", "==", true).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => !c.incidenteId);
  const grupos = [], usados = new Set();
  for (const c of ab) {
    if (usados.has(c.id)) continue;
    const g = ab.filter((x) => !usados.has(x.id) && x.id !== c.id && x.categoria === c.categoria && (stSimilar(c.descricao, x.descricao) >= 0.25 || x.subcategoria === c.subcategoria && stSimilar(c.descricao, x.descricao) >= 0.12));
    if (g.length >= 2) {
      [c, ...g].forEach((x) => usados.add(x.id));
      grupos.push({ categoria: c.categoria, subcategoria: c.subcategoria, chamados: [c, ...g].map((x) => ({ id: x.id, protocolo: x.protocolo, descricao: String(x.descricao || "").slice(0, 160), lojaNome: x.lojaNome || "" })) });
    }
  }
  return { ok: true, grupos };
}
// ---------- equipe técnica ----------
async function stEquipeSalvar(q, b) {
  if (q.role !== "DONO") throw stErro("Só o Dono cadastra a equipe técnica.", 403);
  const agora = Date.now(), nome = stTxt(b.nome, 80), email = stTxt(b.email, 120).toLowerCase();
  const perfil = { nome, departamento: stTxt(b.departamento, 60) || "Suporte técnico", especialidades: (Array.isArray(b.especialidades) ? b.especialidades : []).map((x) => stTxt(x, 80)).filter(Boolean).slice(0, 12), nivel: ST_NIVEL_N[b.nivel] ? b.nivel : "N1", supervisor: b.supervisor === true, capacidade: Math.max(1, Math.min(200, Number(b.capacidade) || 15)), permissoes: Object.fromEntries(Object.entries(b.permissoes || {}).filter(([k, v]) => ST_PERMS.includes(k) && typeof v === "boolean")), atualizadoEm: agora };
  if (b.uid) {
    const ref = stCol("suporteEquipe").doc(String(b.uid));
    if (!(await ref.get()).exists) throw stErro("Técnico não encontrado.", 404);
    await ref.set(perfil, { merge: true });
    await stCol("users").doc(String(b.uid)).set({ nome, nivelSuporte: perfil.nivel }, { merge: true });
    await stAudit(q, "Alterou técnico da equipe", b.uid, `${nome} · ${perfil.nivel}${perfil.supervisor ? " · supervisor" : ""} · permissões ${JSON.stringify(perfil.permissoes)}`);
    return { ok: true, uid: b.uid };
  }
  if (nome.length < 3 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw stErro("Informe o nome e um e-mail válido do técnico.");
  if (!(await stCol("users").where("email", "==", email).limit(1).get()).empty) throw stErro("Este e-mail já tem acesso a outro portal da NexumCell. Use outro e-mail para o técnico.");
  let matricula = "";
  for (let i = 0; i < 30 && !matricula; i++) {
    const m = "M" + String(Math.floor(1e6 + Math.random() * 9e6)).slice(0, 7);
    if (!(await stCol("logins").doc(m).get()).exists) matricula = m;
  }
  const senha = String(Math.floor(1e7 + Math.random() * 9e7));
  const u = await auth.createUser({ email, password: senha, displayName: nome });
  await stCol("users").doc(u.uid).set({ nome, email, role: "TECNICO", codigo: matricula, ativo: true, senhaTemporaria: true, nivelSuporte: perfil.nivel, criadoEm: agora, criadoPor: q.nome });
  await stCol("logins").doc(matricula).set({ email, uid: u.uid });
  await stCol("suporteEquipe").doc(u.uid).set({ ...perfil, email, matricula, situacao: "ATIVO", disponivel: false, criadoEm: agora, criadoPor: q.nome });
  const r = await stEmail(email, "Seu acesso à Central de Suporte Técnico · NexumCell", `Olá, ${nome.split(" ")[0]}!\n\nSeu acesso à Central de Suporte Técnico da NexumCell foi criado.\n\nEndereço: ${ST_URL_APP()}\nE-mail: ${email}\nMatrícula: ${matricula}\nSenha temporária: ${senha}\n\nNo primeiro acesso você troca a senha e cadastra o Google Authenticator (verificação em duas etapas).`);
  await stAudit(q, "Cadastrou técnico", u.uid, `${nome} · ${matricula} · ${perfil.nivel}${r.ok ? " · acesso enviado por e-mail" : " · e-mail NÃO saiu: " + r.motivo}`);
  return { ok: true, uid: u.uid, matricula, emailOk: r.ok, ...r.ok ? {} : { senhaTemporaria: senha, aviso: "O e-mail não saiu. Passe a senha temporária ao técnico pessoalmente." } };
}
async function stEquipeSituacao(q, b) {
  if (q.role !== "DONO") throw stErro("Só o Dono ativa ou desativa técnicos.", 403);
  const uid = String(b.uid || ""), ativo = b.situacao === "ATIVO", ref = stCol("suporteEquipe").doc(uid), t = (await ref.get()).data();
  if (!t) throw stErro("Técnico não encontrado.", 404);
  await ref.set({ situacao: ativo ? "ATIVO" : "INATIVO", disponivel: false, atualizadoEm: Date.now() }, { merge: true });
  await stCol("users").doc(uid).set({ ativo }, { merge: true });
  if (!ativo) {
    await stEncerrarSessoes(uid).catch(() => {
    });
    const meus = (await stCol("suporteTecnico").where("tecnicoUid", "==", uid).get()).docs.filter((d) => d.data().aberto);
    for (const d of meus) await d.ref.set({ tecnicoUid: "", tecnicoNome: "", atribuicao: "", naoLidoTecnico: true }, { merge: true });
    if (meus.length) await stNotificar("TECNICOS", `${meus.length} chamado(s) voltaram para a fila`, `${t.nome} foi desativado(a).`, { tipo: "FILA" });
  }
  await stAudit(q, ativo ? "Ativou técnico" : "Desativou técnico", uid, t.nome);
  return { ok: true };
}
async function stConfigSalvar(q, b) {
  if (q.role !== "DONO") throw stErro("Só o Dono altera as configurações do suporte técnico.", 403);
  const d = b.config || {}, out = {};
  if (d.sla) {
    out.sla = {};
    for (const p of ST_PRI) out.sla[p] = { resp: Math.max(5, Math.min(4320, Math.round(+d.sla?.[p]?.resp) || ST_SLA_PADRAO[p].resp)), resol: Math.max(30, Math.min(43200, Math.round(+d.sla?.[p]?.resol) || ST_SLA_PADRAO[p].resol)) };
  }
  for (const k of ["horarioComercial", "distribuicaoAuto", "escalonamentoAuto", "iaClassificar", "monitorLigado"]) if (typeof d[k] === "boolean") out[k] = d[k];
  for (const k of ["prazoMaxHoras", "alertaPct", "fecharAposDias", "capacidadePadrao"]) if (d[k] !== void 0) out[k] = Number(d[k]) || 0;
  if (d.horario) out.horario = { inicio: stTxt(d.horario.inicio, 5), fim: stTxt(d.horario.fim, 5), dias: (d.horario.dias || []).map(Number).filter((x) => x >= 0 && x <= 6) };
  if (Array.isArray(d.feriados)) out.feriados = d.feriados.filter((x) => /^\d{4}-\d\d-\d\d$/.test(x)).slice(0, 60);
  if (d.emailsAlerta !== void 0) out.emailsAlerta = stTxt(d.emailsAlerta, 400);
  if (d.categorias && typeof d.categorias === "object") {
    const cat = {};
    for (const [k, v] of Object.entries(d.categorias).slice(0, 30)) if (stTxt(k, 60)) cat[stTxt(k, 60)] = { nivel: ST_NIVEL_N[v?.nivel] ? v.nivel : "N1", modulo: stTxt(v?.modulo, 60), sub: (v?.sub || []).map((s) => stTxt(s, 60)).filter(Boolean).slice(0, 15) };
    if (Object.keys(cat).length) out.categorias = cat;
  }
  await stCol("config").doc("suporteTecnico").set({ ...out, atualizadoEm: Date.now(), atualizadoPor: q.nome }, { merge: true });
  _stCfg = null;
  await stAudit(q, "Alterou as configurações do suporte técnico", "config", JSON.stringify(out).slice(0, 1500));
  return { ok: true };
}
// ---------- avisos para todos os sistemas ----------
var ST_SISTEMAS = ["vendedor", "gerente", "suporte", "financeiro", "comercial", "dono"];
var ST_ROLE_SIS = { VENDEDOR: "vendedor", GERENTE: "gerente", SUPORTE: "suporte", FINANCEIRO: "financeiro", COMERCIAL: "comercial" };
async function stAvisoPublicar(q, b) {
  stPode(q, "avisos");
  const titulo = stTxt(b.titulo, 140), texto = stTxt(b.texto, 4e3), agora = Date.now();
  if (titulo.length < 4 || texto.length < 5) throw stErro("Escreva o título e o texto do aviso.");
  const sistemas = (Array.isArray(b.sistemas) ? b.sistemas : []).filter((s) => ST_SISTEMAS.includes(s));
  if (!sistemas.length) throw stErro("Escolha pelo menos um sistema.");
  const ate = Number(b.ate) || agora + 7 * 864e5;
  const ref = await stCol("suporteAvisos").add({ titulo, texto, nivel: ["info", "aviso", "critico", "resolvido"].includes(b.nivel) ? b.nivel : "info", sistemas, ate, ativo: true, anexos: stAnexosOk(b.anexos), em: agora, por: q.nome, porUid: q.uid, incidenteId: stTxt(b.incidenteId, 60) });
  let emails = 0;
  if (b.email === true && brevoLigado()) {
    const roles = Object.entries(ST_ROLE_SIS).filter(([, s]) => sistemas.includes(s)).map(([r]) => r);
    const us = roles.length ? (await stCol("users").where("role", "in", roles).get()).docs.map((d) => d.data()).filter((u) => u.ativo === true && /@/.test(u.email || "")) : [];
    const lista = [...new Set(us.map((u) => String(u.email).toLowerCase()))].slice(0, 250);
    for (let i = 0; i < lista.length; i += 50) {
      // cópia oculta: um destinatário não vê o e-mail dos outros
      try {
        const corpo = `${texto}\n\nAviso do suporte técnico da NexumCell. Ele também aparece no sininho do seu portal.`;
        await brevo("/smtp/email", { sender: { email: env().BREVO_REMETENTE, name: env().BREVO_REMETENTE_NOME || "NexumCell" }, to: [{ email: env().BREVO_REMETENTE }], bcc: lista.slice(i, i + 50).map((e) => ({ email: e })), subject: `NexumCell · ${titulo}`.slice(0, 200), htmlContent: moldura(titulo, corpo), textContent: corpo });
        emails += Math.min(50, lista.length - i);
      } catch (e) {
        console.warn("aviso e-mail", e.message);
      }
    }
  }
  await stAudit(q, "Publicou aviso para os sistemas", ref.id, `${titulo} · ${sistemas.join(", ")}${b.email ? " · " + emails + " e-mail(s)" : ""}`);
  return { ok: true, id: ref.id, emails };
}
async function stAvisoEncerrar(q, b) {
  stPode(q, "avisos");
  const ref = stCol("suporteAvisos").doc(stTxt(b.id, 60)), a = (await ref.get()).data();
  if (!a) throw stErro("Aviso não encontrado.", 404);
  await ref.set({ ativo: false, encerradoEm: Date.now(), encerradoPor: q.nome }, { merge: true });
  await stAudit(q, "Encerrou aviso", ref.id, a.titulo);
  return { ok: true };
}
// ---------- monitoramento real (cada verificação registra hora, resultado e origem) ----------
async function stMedir(nome, modulo, fn) {
  const t0 = Date.now();
  try {
    const r = await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error("sem resposta em 10 s")), 1e4))]);
    const ms = Date.now() - t0;
    if (r && r.naoConfigurado) return { nome, modulo, status: "NAO_CONFIGURADO", ms: 0, detalhe: r.naoConfigurado, em: Date.now(), origem: "Servidor NexumCell (Cloudflare)" };
    return { nome, modulo, status: r?.status || (ms > 4e3 ? "LENTO" : "OK"), ms, detalhe: r?.detalhe || "", em: Date.now(), origem: "Servidor NexumCell (Cloudflare)", ...r?.valor !== void 0 ? { valor: r.valor } : {} };
  } catch (e) {
    return { nome, modulo, status: "FALHA", ms: Date.now() - t0, detalhe: String(e.message || e).slice(0, 240), em: Date.now(), origem: "Servidor NexumCell (Cloudflare)" };
  }
}
var ST_PORTAIS = { dono: "Portal do Dono", gerente: "Portal do Gerente", vendedor: "Portal do Vendedor", suporte: "SOLUTION", financeiro: "Portal Financeiro", "comercial-nexumcell": "Portal Comercial", cliente: "App do cliente (web)", "dono/crm": "CRM", "dono/suporte-tecnico": "Central de Suporte Técnico", metas: "App Minhas Metas" };
async function stMonitorar(origem = "rotina") {
  const cfg = await config(), agora = Date.now(), s = (await stCol("plataforma").doc("saude").get()).data() || {};
  const checks = await Promise.all([
    stMedir("Banco de dados (Firestore)", "Servidor e banco de dados", async () => {
      await stCol("config").doc("sistema").get();
      return {};
    }),
    stMedir("Autenticação (Firebase Auth)", "Login e usuários", async () => {
      const r = await fetch(`https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com`);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return {};
    }),
    stMedir("E-mails (Brevo)", "Integrações", async () => {
      if (!brevoLigado()) return { naoConfigurado: "Falta BREVO_API_KEY no servidor" };
      const r = await fetch("https://api.brevo.com/v3/account", { headers: { "api-key": process.env.BREVO_API_KEY, accept: "application/json" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return {};
    }),
    stMedir("Pagamentos (Asaas)", "Financeiro", async () => {
      if (!await asaasLigadoSrv()) return { naoConfigurado: "Chave do Asaas não configurada" };
      await asaas("/myAccount/status");
      return {};
    }),
    stMedir("Inteligência artificial (Groq)", "Integrações", async () => {
      let k = "";
      try {
        k = await chaveIA();
      } catch (e) {
      }
      if (!k) return { naoConfigurado: "Sem chave do Groq" };
      const r = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: "Bearer " + k } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return {};
    }),
    stMedir("Robô do WhatsApp (CRM)", "Integrações", async () => {
      const ws = (await stCol("plataforma").doc("waWebStatus").get()).data() || {};
      if (!ws.vivoEm) return { naoConfigurado: "O robô do WhatsApp ainda não deu sinal" };
      const min = Math.round((Date.now() - ws.vivoEm) / 6e4);
      if (min > 10) return { status: "FALHA", detalhe: `Sem sinal há ${min} min` };
      return { status: ws.status && ws.status !== "conectado" ? "FALHA" : "OK", detalhe: ws.status ? `Status: ${ws.status}` : "" };
    }),
    stMedir("Fila de mensagens do WhatsApp", "Integrações", async () => {
      const p = (await stCol("waSaida").where("status", "==", "PENDENTE").get()).docs.filter((d) => Date.now() - (d.data().em || 0) > 10 * 6e4).length;
      return { status: p >= 3 ? "FALHA" : p ? "LENTO" : "OK", detalhe: `${p} mensagem(ns) esperando há mais de 10 min`, valor: p };
    }),
    stMedir("Tarefas automáticas (cron)", "Servidor e banco de dados", async () => {
      const h = s.cronHora?.em || 0, m = s.cronManha?.em || 0;
      if (!h && !m) return { naoConfigurado: "Os Cron Triggers ainda não rodaram" };
      const minH = Math.round((Date.now() - h) / 6e4);
      return { status: h && minH > 90 ? "FALHA" : m && Date.now() - m > 26 * 36e5 ? "FALHA" : "OK", detalhe: `Rotina de hora há ${minH} min${m ? `; da manhã há ${Math.round((Date.now() - m) / 36e5)} h` : ""}` };
    }),
    stMedir("Baixas automáticas (webhook do Asaas)", "Financeiro", async () => {
      const w = s.webhook?.em || 0;
      if (!w) return { naoConfigurado: "Nenhum aviso do Asaas recebido ainda" };
      const h = Math.round((Date.now() - w) / 36e5);
      return { status: h > 48 ? "LENTO" : "OK", detalhe: `Último aviso há ${h} h` };
    }),
    stMedir("Erros nos portais (última hora)", "Portais", async () => {
      const desde = Date.now() - 36e5, l = (await stCol("errosSistema").where("em", ">=", desde).get()).docs.map((d) => d.data());
      const usuarios = new Set(l.map((e) => e.uid)).size;
      return { status: usuarios >= 5 ? "FALHA" : l.length >= 10 ? "LENTO" : "OK", detalhe: `${l.length} erro(s) de ${usuarios} usuário(s)`, valor: l.length };
    }),
    stMedir("Falhas de autenticação (última hora)", "Login e usuários", async () => {
      const desde = Date.now() - 36e5, l = (await stCol("logs").where("em", ">=", desde).get()).docs.map((d) => d.data()).filter((x) => /errad|vencid|bloquead/i.test(x.acao || ""));
      return { status: l.length >= 15 ? "FALHA" : l.length >= 5 ? "LENTO" : "OK", detalhe: `${l.length} tentativa(s) com código ou senha errada`, valor: l.length };
    }),
    stMedir("Erros HTTP do servidor (última hora)", "Servidor e banco de dados", async () => {
      const k = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 13).replace(/[-T]/g, ""), d = (await stCol("suporteHttp").doc(k).get()).data() || {};
      const tot = Object.entries(d).filter(([x]) => x !== "em").reduce((a, [, v]) => a + (Number(v) || 0), 0);
      return { status: tot >= 20 ? "FALHA" : tot >= 5 ? "LENTO" : "OK", detalhe: `${tot} resposta(s) 5xx nesta hora${tot ? ": " + Object.entries(d).filter(([x]) => x !== "em").map(([r, n]) => `${r} ${n}`).join(", ").slice(0, 160) : ""}`, valor: tot };
    }),
    // Fase 6: birôs de crédito e Datavalid. Sem credenciais aparecem como não configurados; com credenciais só o acesso é testado (sem consulta paga).
    stMedir("Bir\xF4s de cr\xE9dito (Serasa, SPC, Boa Vista)", "Integra\xE7\xF5es", async () => {
      await credCarregarPainel();
      const lig = Object.keys(BIROS).map(biroConf).filter((x) => x.ligado);
      if (!lig.length) return { naoConfigurado: "Nenhum bir\xF4 contratado: faltam as credenciais (Serasa Experian, SPC Brasil ou Boa Vista). A an\xE1lise continua pela nota interna." };
      for (const x of lig) if (x.auth === "oauth") await credToken("biro_" + x.id, x.urlToken, x.clientId, x.segredo, x.escopo);
      return { detalhe: lig.map((x) => `${x.nome}${x.homologado ? "" : " (em homologa\xE7\xE3o)"}`).join(", ") };
    }),
    stMedir("Biometria oficial (Datavalid do Serpro)", "Integra\xE7\xF5es", async () => {
      await credCarregarPainel();
      const x = datavalidConf();
      if (!x.ligado) return { naoConfigurado: x.desligado ? "Datavalid desligado nas Configura\xE7\xF5es do Dono." : "Datavalid n\xE3o contratado: faltam " + x.falta.join(", ") + ". A selfie continua conferida pela IA." };
      await credToken("datavalid", x.urlToken, x.chave, x.segredo, "");
      return { detalhe: x.homologado ? "acesso ok" : "acesso ok (em homologa\xE7\xE3o: o motor ainda n\xE3o usa)" };
    }),
    // Fase 5: painel de monitoramento com os quatro servidores (NexumCell, DATACON, NEXUM PAY e o Minhas Metas, que roda neste servidor)
    stMedir("Servidor DATACON", "Servidores", async () => {
      const u = String(process.env.DATACON_SAUDE_URL || "").trim();
      if (!u) return { naoConfigurado: "Falta a vari\xE1vel DATACON_SAUDE_URL (endere\xE7o do servidor DATACON terminado em /saude)" };
      const r = await fetch(u, { headers: { "user-agent": "NexumCell-Monitor" } }), j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok !== true) throw new Error("HTTP " + r.status);
      return { detalhe: j.funcoes ? `${j.funcoes} fun\xE7\xF5es no ar` : "" };
    }),
    stMedir("Servidor NEXUM PAY", "Servidores", async () => {
      const lig = globalThis.__ligacoes?.NEXUMPAY, base2 = String(process.env.NEXUM_PAY_URL || "https://nexumpay.invalid").replace(/\/+$/, "");
      if (!lig && !process.env.NEXUM_PAY_URL) return { naoConfigurado: 'Ligue o Nexum Pay a este servidor: Service Binding "NEXUMPAY" ou vari\xE1vel NEXUM_PAY_URL' };
      const r = lig && typeof lig.fetch === "function" ? await lig.fetch(base2 + "/saude") : await fetch(base2 + "/saude"), j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok !== true) throw new Error("HTTP " + r.status);
      return {};
    }),
    stMedir("Integra\xE7\xF5es recebidas (24 h)", "Servidores", async () => {
      const desde = Date.now() - 864e5, f = (await stCol("integracaoEventos").where("em", ">=", desde).get()).docs.map((d) => d.data());
      const st = (await stCol("plataforma").doc("integracoes").get()).data() || {}, ult = st.datacon_metas?.ultimoOk || 0;
      if (!ult && !f.length) return { naoConfigurado: "Nenhuma integra\xE7\xE3o recebida ainda (DATACON ou NEXUM PAY)" };
      const porRota = {};
      for (const e of f) porRota[e.rota] = (porRota[e.rota] || 0) + 1;
      const min = ult ? Math.round((Date.now() - ult) / 6e4) : null;
      return { status: f.length >= 10 ? "FALHA" : f.length ? "LENTO" : "OK", detalhe: `${f.length} falha(s) em 24 h${f.length ? " (" + Object.entries(porRota).map(([r, n]) => `${r} ${n}`).join(", ") + ")" : ""}${min !== null ? `; \xFAltimo envio do DATACON aceito h\xE1 ${min} min` : ""}`, valor: f.length };
    }),
    ...Object.entries(ST_PORTAIS).map(([p, nome]) => stMedir(nome, "Portais", async () => {
      const r = await fetch(`${process.env.PORTAL_ORIGEM || "https://nexumrh.github.io"}/${p}/`, { method: "GET", redirect: "follow", headers: { "user-agent": "NexumCell-Monitor" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return {};
    }))
  ]);
  const mapa = Object.fromEntries(checks.map((c) => [c.nome.replace(/[^A-Za-z0-9]/g, "_").slice(0, 60), c]));
  const ant = (await stCol("plataforma").doc("monitor").get()).data() || {};
  const falhas = checks.filter((c) => c.status === "FALHA");
  await stCol("suporteMonitor").add({ em: agora, origem, r: checks.map((c) => ({ n: c.nome, m: c.modulo, s: c.status, ms: c.ms, d: String(c.detalhe || "").slice(0, 120) })) });
  // falha que se repete na verificação seguinte vira incidente automático; volta ao normal = resolve
  for (const c of checks) {
    const k = c.nome.replace(/[^A-Za-z0-9]/g, "_").slice(0, 60), antes = ant.checks?.[k];
    if (!(c.status === "FALHA" && antes?.status === "FALHA") && !(c.status === "OK" && antes?.incidente)) {
      if (antes?.incidente && c.status !== "OK") mapa[k].incidente = true;
      continue;
    }
    const incRef = stCol("suporteIncidentes").doc("mon_" + k), inc = (await incRef.get()).data();
    if (inc && inc.status !== "RESOLVIDO" && c.status !== "OK") mapa[k].incidente = true;
    if (c.status === "FALHA" && antes?.status === "FALHA" && (!inc || inc.status === "RESOLVIDO")) {
      mapa[k].incidente = true;
      await incRef.set({ titulo: `${c.nome} com falha`, tipo: "INCIDENTE", descricao: `Detectado pelo monitoramento: ${c.detalhe}`, impacto: /Banco|Autentica|Portal do Vendedor|Portal do Gerente/.test(c.nome) ? "CRITICO" : "ALTO", modulo: c.modulo, status: "ABERTO", origem: "MONITOR", chamados: inc?.chamados || [], criadoEm: agora, criadoPor: "Monitoramento", recorrencias: (inc?.recorrencias || 0) + 1, historico: [...inc?.historico || [], { de: agora, detalhe: c.detalhe }].slice(-30) });
      await stAudit(ST_SISTEMA, "Monitoramento abriu incidente", incRef.id, `${c.nome}: ${c.detalhe}`);
      await stNotificar("TECNICOS", `Falha detectada: ${c.nome}`, c.detalhe, { tipo: "MONITOR", incidenteId: incRef.id });
      await stNotificar("DONO", `Falha detectada: ${c.nome}`, c.detalhe, { tipo: "MONITOR", incidenteId: incRef.id });
      await stAlertaEmail(`Falha detectada: ${c.nome}`, `${c.detalhe}\n\nVerificado pelo servidor em ${new Date(agora - 3 * 36e5).toISOString().slice(0, 16).replace("T", " ")} (Brasília). Veja em ${ST_URL_APP()} → Monitoramento.`);
    } else if (c.status === "OK" && inc && inc.status !== "RESOLVIDO" && inc.origem === "MONITOR") {
      const h = inc.historico || [];
      await incRef.set({ status: "RESOLVIDO", resolvidoEm: agora, resolvidoPor: "Monitoramento", solucao: inc.solucao || "Voltou ao normal na verificação automática.", duracaoMin: Math.round((agora - (inc.criadoEm || agora)) / 6e4), historico: h.map((x, i) => i === h.length - 1 ? { ...x, ate: agora } : x) }, { merge: true });
      await stAudit(ST_SISTEMA, "Monitoramento: voltou ao normal", incRef.id, c.nome);
      await stNotificar("TECNICOS", `Normalizou: ${c.nome}`, `Voltou depois de ${Math.round((agora - (inc.criadoEm || agora)) / 6e4)} min.`, { tipo: "MONITOR", incidenteId: incRef.id });
    }
  }
  await stCol("plataforma").doc("monitor").set({ checks: mapa, em: agora, origem, falhas: falhas.length, total: checks.length });
  return { ok: true, em: agora, falhas: falhas.length, checks };
}
// ---------- erros repetidos nos portais viram incidente antes que todos chamem o suporte ----------
async function stErrosRecorrentes() {
  const desde = Date.now() - 36e5, l = (await stCol("errosSistema").where("em", ">=", desde).get()).docs.map((d) => d.data());
  const g = {};
  for (const e of l) {
    const k = String(e.msg || "").replace(/\d{3,}/g, "#").slice(0, 120);
    (g[k] = g[k] || { msg: e.msg, usuarios: new Set(), n: 0, telas: new Set() }).n++;
    g[k].usuarios.add(e.uid);
    if (e.tela || e.aba) g[k].telas.add(e.tela || e.aba);
  }
  let n = 0;
  for (const [k, v] of Object.entries(g)) {
    if (v.usuarios.size < 3) continue;
    const id = "erro_" + (await stHash(k)).slice(0, 20), ref = stCol("suporteIncidentes").doc(id), inc = (await ref.get()).data();
    if (inc && inc.status !== "RESOLVIDO") {
      await ref.set({ recorrencias: (inc.recorrencias || 0) + 1, ultimaEm: Date.now(), afetadosQtd: Math.max(inc.afetadosQtd || 0, v.usuarios.size) }, { merge: true });
      continue;
    }
    await ref.set({ titulo: `Erro repetido nos portais: ${String(v.msg).slice(0, 90)}`, tipo: "PROBLEMA", descricao: `${v.n} ocorrência(s) de ${v.usuarios.size} usuário(s) na última hora${v.telas.size ? " · telas: " + [...v.telas].join(", ") : ""}. Mensagem: ${v.msg}`, impacto: v.usuarios.size >= 10 ? "CRITICO" : "ALTO", modulo: "Portais", status: "ABERTO", origem: "ERROS", chamados: inc?.chamados || [], criadoEm: Date.now(), criadoPor: "Monitoramento de erros", recorrencias: (inc?.recorrencias || 0) + 1, afetadosQtd: v.usuarios.size });
    await stAudit(ST_SISTEMA, "Erro repetido virou problema", id, `${v.usuarios.size} usuário(s): ${v.msg}`);
    await stNotificar("TECNICOS", "Erro repetido nos portais", `${v.usuarios.size} usuário(s) na última hora: ${String(v.msg).slice(0, 160)}`, { tipo: "MONITOR", incidenteId: id });
    n++;
  }
  return n;
}
// ---------- rotina (cron): SLA, alertas, escalonamento, fechamento, monitor ----------
async function stRotina(qual) {
  const cfg = await stConfig(true), agora = Date.now(), r = { alertas: 0, violacoes: 0, escalados: 0, fechados: 0, adotados: 0 };
  // chamados abertos pelo modelo antigo (rodada 5) ganham protocolo de SLA, classificação e técnico
  const antigos = (await stCol("suporteTecnico").where("status", "==", "ABERTO").get()).docs.filter((d) => !d.data().v2);
  for (const d of antigos.slice(0, 20)) {
    const c = d.data(), cl = stClassificarRegras(`${c.descricao || ""} ${c.tipo === "RESET" ? "reset de senha" : ""}`, cfg, c.tipo);
    const doc = { v2: true, aberto: true, categoria: cl.categoria, subcategoria: cl.subcategoria, prioridade: cl.prioridade, gravidade: cl.gravidade, nivel: cl.nivel, modulo: cl.modulo, classificacao: { origem: "regras", causas: cl.causas, codigos: cl.codigos || [] }, sla: { ...stPrazos(c.criadoEm || agora, cl.prioridade, cfg), violacoes: [], pausadoMs: 0 }, origem: c.atendimentoId ? "SOLUTION" : "SOLUTION", naoLidoTecnico: true, msgsPublicas: 1, criadoPorRole: "SUPORTE" };
    if (cfg.distribuicaoAuto) {
      const t = await stEscolherTecnico({ ...c, ...doc }, cfg);
      if (t) doc.tecnicoUid = t.uid, doc.tecnicoNome = t.nome || "", doc.atribuidoEm = agora, doc.atribuicao = "automatica";
    }
    await d.ref.set(doc, { merge: true });
    await stMensagem(d.id, { de: "SOLUTION", porNome: c.criadoPor || "SOLUTION", porUid: c.criadoPorUid || "", texto: c.descricao || "", tipo: "abertura" });
    await stAudit(ST_SISTEMA, "Chamado adotado pela central (protocolo, SLA e classificação)", d.id, `${cl.categoria} · ${ST_PRI_NOME[cl.prioridade]} · ${cl.nivel}${doc.tecnicoNome ? " · " + doc.tecnicoNome : ""}`);
    r.adotados++;
  }
  const abertos = (await stCol("suporteTecnico").where("aberto", "==", true).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  for (const c of abertos) {
    const sla = stSlaAtual(c);
    if (sla.pausadoEm || !sla.resolucaoAte) continue;
    const mud = {}, total = sla.resolucaoAte - (sla.inicio || c.criadoEm || agora), restante = sla.resolucaoAte - agora;
    if (!c.primeiraRespostaEm && !sla.alertaResp && agora > sla.primeiraRespostaAte - Math.max(5 * 6e4, (sla.primeiraRespostaAte - (sla.inicio || c.criadoEm)) * 0.2)) {
      sla.alertaResp = true;
      await stNotificar(c.tecnicoUid || "TECNICOS", `Primeira resposta vencendo: ${c.protocolo}`, `${ST_PRI_NOME[c.prioridade]} · ${c.categoria}. Responda o solicitante.`, { chamadoId: c.id, tipo: "SLA", nivel: c.nivel });
      r.alertas++;
    }
    if (!sla.alertaResol && restante > 0 && restante < total * (1 - cfg.alertaPct / 100)) {
      sla.alertaResol = true;
      await stNotificar(c.tecnicoUid || "TECNICOS", `SLA perto do vencimento: ${c.protocolo}`, `Faltam ${Math.max(1, Math.round(restante / 6e4))} min para o prazo de resolução.`, { chamadoId: c.id, tipo: "SLA", nivel: c.nivel });
      await stAudit(ST_SISTEMA, "Alerta de SLA perto do vencimento", c.id, `faltam ${Math.round(restante / 6e4)} min`);
      r.alertas++;
    }
    if (!c.primeiraRespostaEm && agora > sla.primeiraRespostaAte && !sla.violacoes.some((v) => v.tipo === "PRIMEIRA_RESPOSTA")) {
      sla.violacoes = [...sla.violacoes, { tipo: "PRIMEIRA_RESPOSTA", em: agora, atrasoMin: Math.round((agora - sla.primeiraRespostaAte) / 6e4) }];
      await stAudit(ST_SISTEMA, "Violação de SLA (primeira resposta)", c.id, `${ST_PRI_NOME[c.prioridade]} · ${c.tecnicoNome || "sem responsável"}`);
      r.violacoes++;
    }
    if (agora > sla.resolucaoAte && !sla.violacoes.some((v) => v.tipo === "RESOLUCAO")) {
      sla.violacoes = [...sla.violacoes, { tipo: "RESOLUCAO", em: agora, atrasoMin: Math.round((agora - sla.resolucaoAte) / 6e4) }];
      await stAudit(ST_SISTEMA, "Violação de SLA (prazo de resolução)", c.id, `${ST_PRI_NOME[c.prioridade]} · ${c.tecnicoNome || "sem responsável"}`);
      await stNotificar("DONO", `SLA vencido: ${c.protocolo}`, `${ST_PRI_NOME[c.prioridade]} · ${c.categoria} · ${c.tecnicoNome || "sem responsável"}`, { chamadoId: c.id, tipo: "SLA" });
      for (const e of (await stEquipe()).filter((x) => x.supervisor)) await stNotificar(e.uid, `SLA vencido: ${c.protocolo}`, `${ST_PRI_NOME[c.prioridade]} · ${c.tecnicoNome || "sem responsável"}`, { chamadoId: c.id, tipo: "SLA" });
      if (["CRITICA", "ALTA"].includes(c.prioridade)) await stAlertaEmail(`SLA vencido ${c.protocolo}`, `${c.categoria}: ${String(c.descricao || "").slice(0, 400)}\n\nResponsável: ${c.tecnicoNome || "ninguém"}\n${ST_URL_APP()}`);
      r.violacoes++;
    }
    // escalonamento automático: SLA vencido, ou primeira resposta vencida sem responsável
    const vencida = agora > sla.resolucaoAte || !c.primeiraRespostaEm && agora > sla.primeiraRespostaAte;
    if (cfg.escalonamentoAuto && vencida && c.nivel !== "N3" && !(c.escalonamentos || []).some((e) => e.auto && e.de === c.nivel)) {
      const para = c.nivel === "N1" ? "N2" : "N3", t = await stEscolherTecnico({ ...c, nivel: para }, cfg, c.tecnicoUid ? [c.tecnicoUid] : []);
      Object.assign(mud, { nivel: para, tecnicoUid: t?.uid || c.tecnicoUid || "", tecnicoNome: t?.nome || c.tecnicoNome || "", escalonamentos: [...c.escalonamentos || [], { de: c.nivel, para, em: agora, por: "Sistema", motivo: "SLA vencido", auto: true }].slice(-20), naoLidoTecnico: true });
      await stAudit(ST_SISTEMA, "Escalonamento automático", c.id, `${c.nivel} → ${para} por SLA vencido${t ? " · " + t.nome : ""}`);
      await stNotificar(t?.uid || "TECNICOS", `Chamado ${c.protocolo} escalado para ${para}`, "Escalonado automaticamente por SLA vencido.", { chamadoId: c.id, tipo: "ESCALADO", nivel: para });
      r.escalados++;
    }
    if (!c.tecnicoUid && !mud.tecnicoUid && cfg.distribuicaoAuto) {
      const t = await stEscolherTecnico(c, cfg);
      if (t) Object.assign(mud, { tecnicoUid: t.uid, tecnicoNome: t.nome || "", atribuidoEm: agora, atribuicao: "automatica" }), await stNotificar(t.uid, `Chamado ${c.protocolo} atribuído a você`, `${ST_PRI_NOME[c.prioridade]} · ${c.categoria}`, { chamadoId: c.id, tipo: "ATRIBUIDO" }), await stAudit(ST_SISTEMA, "Atribuído automaticamente", c.id, t.nome);
    }
    if (JSON.stringify(sla) !== JSON.stringify(stSlaAtual(c)) || Object.keys(mud).length) await stCol("suporteTecnico").doc(c.id).set({ ...mud, sla }, { merge: true });
  }
  // resolvidos sem reabertura viram "fechado" depois de X dias
  const resolvidos = (await stCol("suporteTecnico").where("status", "==", "RESOLVIDO").get()).docs.filter((d) => (d.data().resolvidoEm || 0) < agora - cfg.fecharAposDias * 864e5);
  for (const d of resolvidos.slice(0, 50)) {
    await d.ref.set({ status: "FECHADO", aberto: false, fechadoEm: agora, fechadoPor: "Sistema (automático)" }, { merge: true });
    await stAudit(ST_SISTEMA, "Fechado automaticamente", d.id, `${cfg.fecharAposDias} dia(s) depois da solução, sem reabertura`);
    r.fechados++;
  }
  const minuto = new Date().getUTCMinutes();
  if (cfg.monitorLigado && (qual !== "hora" || minuto < 15)) {
    try {
      const m = await stMonitorar("rotina " + qual);
      r.monitorFalhas = m.falhas;
    } catch (e) {
      console.error("monitor", e.message);
    }
    try {
      r.errosRecorrentes = await stErrosRecorrentes();
    } catch (e) {
    }
  }
  if (qual === "manha") {
    const limite = agora - 30 * 864e5;
    for (const c of ["suporteMonitor", "suporteNotif"]) {
      try {
        const velhos = (await stCol(c).where("em", "<", limite).limit(300).get()).docs;
        for (const d of velhos) await d.ref.delete();
      } catch (e) {
      }
    }
  }
  return r;
}
// erros 5xx por rota e hora (alimenta o monitoramento de erros HTTP)
async function stContarErroHttp(rota) {
  try {
    const k = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 13).replace(/[-T]/g, ""), ref = stCol("suporteHttp").doc(k), d = (await ref.get()).data() || {};
    const campo = String(rota || "raiz").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40);
    await ref.set({ [campo]: (Number(d[campo]) || 0) + 1, em: Date.now() }, { merge: true });
  } catch (e) {
  }
}
// cliente bloqueado pelo suporte técnico não usa o autoatendimento do app (promessa, prazo, liberação, recompra)
async function stClienteBloqueado(token) {
  try {
    const ap = (await stCol("aparelhos").doc(String(token || "")).get()).data();
    const cpf = String(ap?.clienteCpf || "").replace(/\D/g, "") || String((ap?.vendaId ? (await stCol("vendas").doc(ap.vendaId).get()).data()?.clienteCpf : "") || "").replace(/\D/g, "");
    if (!cpf) return false;
    return (await stCol("clientes").doc(cpf).get()).data()?.bloqueioSuporte?.ativo === true;
  } catch (e) {
    return false;
  }
}
// ---------- fase 9: N4, chamado aguardando um fornecedor externo ----------
// Quando o problema depende de um serviço de fora (pagamentos, e-mail, banco de dados, fabricante...),
// o técnico registra o acionamento: fornecedor, protocolo de lá e o que foi pedido. O SLA fica pausado
// enquanto espera e volta a contar quando o retorno do fornecedor é registrado. Tudo vai para a auditoria.
var ST_FORNECEDORES_PADRAO = ["Asaas (pagamentos)", "Brevo (e-mail)", "Google Firebase (banco e login)", "Cloudflare (servidor)", "Groq (IA)", "Robô do WhatsApp", "Fabricante do aparelho", "Operadora de telefonia", "Outro"];
function stFornecedoresLista(cfg) {
  const l = Array.isArray(cfg?.fornecedores) ? cfg.fornecedores.map((x) => stTxt(typeof x === "string" ? x : x?.nome, 80)).filter(Boolean) : [];
  return l.length ? [...new Set([...l, "Outro"])] : ST_FORNECEDORES_PADRAO;
}
function stSlaPausar(sla, motivo, agora) {
  if (!sla.pausadoEm) sla.pausadoEm = agora, sla.pausaMotivo = motivo;
  return sla;
}
function stSlaRetomar(sla, c, agora) {
  if (!sla.pausadoEm) return sla;
  const dur = agora - sla.pausadoEm;
  sla.pausadoMs = (sla.pausadoMs || 0) + dur;
  sla.resolucaoAte += dur;
  if (!c.primeiraRespostaEm) sla.primeiraRespostaAte += dur;
  sla.pausas = [...sla.pausas || [], { de: sla.pausadoEm, ate: agora, motivo: sla.pausaMotivo || "" }].slice(-20);
  delete sla.pausadoEm;
  delete sla.pausaMotivo;
  return sla;
}
async function stFornecedorAcionar(q, b) {
  stPode(q, "escalar");
  const { c } = await stChamado(b.id);
  if (c.aberto === false || !ST_ABERTOS.includes(c.status)) throw stErro("O chamado está encerrado. Reabra antes de acionar um fornecedor.");
  if (c.fornecedor && !c.fornecedor.retornoEm) throw stErro(`Já há um acionamento em aberto com ${c.fornecedor.nome}. Registre o retorno antes de acionar outro.`);
  const cfg = await stConfig(), lista = stFornecedoresLista(cfg);
  let nome = stTxt(b.fornecedor, 80);
  if (!lista.includes(nome)) throw stErro("Escolha o fornecedor da lista.");
  if (nome === "Outro") {
    nome = stTxt(b.outro, 80);
    if (nome.length < 2) throw stErro("Diga o nome do fornecedor.");
  }
  const pedido = stTxt(b.pedido, 2e3);
  if (pedido.length < 10) throw stErro("Descreva o que foi pedido ao fornecedor (pelo menos 10 letras).");
  const protocolo = stTxt(b.protocolo, 60), contato = stTxt(b.contato, 120), agora = Date.now();
  const forn = { nome, protocolo, contato, pedido, abertoEm: agora, porUid: q.uid || "", porNome: q.nome || "", nivelAntes: c.nivel || "N1", statusAntes: c.status };
  const sla = stSlaPausar(stSlaAtual(c), `Aguardando o fornecedor ${nome}`, agora);
  await stMudar(q, c.id, { fornecedor: forn, status: "PAUSADO", sla }, "Acionou o fornecedor (N4)", `${nome}${protocolo ? " · protocolo " + protocolo : ""} · ${pedido.slice(0, 300)}`,
    `Fornecedor acionado (N4): ${nome}${protocolo ? `\nProtocolo do fornecedor: ${protocolo}` : ""}${contato ? `\nContato: ${contato}` : ""}\nPedido: ${pedido}\nO SLA fica pausado até o retorno.`);
  return { ok: true, fornecedor: nome };
}
async function stFornecedorRetorno(q, b) {
  stPode(q, "status");
  const { c } = await stChamado(b.id), f = c.fornecedor;
  if (!f || f.retornoEm) throw stErro("Não há acionamento de fornecedor em aberto neste chamado.");
  const texto = stTxt(b.retorno, 2e3);
  if (texto.length < 5) throw stErro("Registre o que o fornecedor respondeu.");
  const agora = Date.now(), resolveu = b.resolveu === true;
  const fim = { ...f, retornoEm: agora, retorno: texto, resolveu, retornoPorNome: q.nome || "", esperaMin: Math.round((agora - (f.abertoEm || agora)) / 6e4) };
  const sla = stSlaRetomar(stSlaAtual(c), c, agora);
  const hist = [...(c.fornecedoresHist || []), fim].slice(-20);
  const status = c.status === "PAUSADO" ? "EM_ATENDIMENTO" : c.status;
  await stMudar(q, c.id, { fornecedor: fim, fornecedoresHist: hist, status, sla }, "Registrou o retorno do fornecedor (N4)", `${f.nome} · ${resolveu ? "resolveu" : "não resolveu"} · espera ${fim.esperaMin} min · ${texto.slice(0, 300)}`,
    `Retorno do fornecedor ${f.nome}${resolveu ? " (resolveu o problema)" : ""}:\n${texto}\nO SLA voltou a contar.`);
  return { ok: true, esperaMin: fim.esperaMin };
}

async function handlerSuporteTecnico(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "use POST" });
  try {
    const b = req.body || {}, acao = String(b.acao || "");
    if (acao === "avaliar") return res.json(await stAvaliar(req, b));
    const q = await stQuem(req);
    if (!["DONO", "TECNICO", "SUPORTE"].includes(q.role)) throw stErro("Sem acesso ao suporte técnico.", 403);
    const so = (...roles) => {
      if (!roles.includes(q.role)) throw stErro("Sem permissão.", 403);
    };
    switch (acao) {
      case "eu":
        return res.json({ ok: true, uid: q.uid, role: q.role, nome: q.nome, matricula: q.matricula, perms: [...q.perms], equipe: q.eq });
      case "abrir":
        return res.json(await stAbrir(q, b));
      case "complementar":
        return res.json(await stComplementar(q, b));
      case "reabrir":
        return res.json(await stReabrir(q, b));
    }
    so("DONO", "TECNICO");
    switch (acao) {
      case "acessou":
        await stAudit(q, "Abriu o chamado para ver", stTxt(b.id, 40), "");
        return res.json({ ok: true });
      case "assumir":
        return res.json(await stAssumir(q, b));
      case "atribuir":
        return res.json(await stAtribuir(q, b));
      case "transferir":
        return res.json(await stTransferir(q, b));
      case "status":
        return res.json(await stMudarStatus(q, b));
      case "prioridade":
        return res.json(await stPrioridade(q, b));
      case "responder":
        return res.json(await stResponder(q, b, false));
      case "resolver":
        return res.json(await stResponder(q, b, true));
      case "nota":
        return res.json(await stNota(q, b));
      case "fechar":
        return res.json(await stFechar(q, b));
      case "ia":
        return res.json(await stIAAcao(q, b));
      case "cancelarVenda":
        return res.json(await stCancelarVendaTec(q, b));
      case "cancelamentoInfo":
        return res.json(await stCancInfo(q, b));
      case "cancelamentoDecidir":
        return res.json(await stCancDecidir(q, b));
      case "cancelamentoEstorno":
        return res.json(await stCancEstorno(q, b));
      case "vendasUsuario":
        return res.json(await stVendasUsuario(q, b));
      case "cancelarVendaDireta":
        return res.json(await stCancelarVendaDireta(q, b));
      case "solutionEstado":
        return res.json(await stSolutionEstado(q));
      case "diagnosticar":
        return res.json(await stDiagnosticar(q, b));
      case "acaoTecnica":
        return res.json(await stAcao(q, b));
      case "respostas":
        return res.json(await stRpListar());
      case "respostaSalvar":
        return res.json(await stRpSalvar(q, b));
      case "respostaApagar":
        return res.json(await stRpApagar(q, b));
      case "publicacoes":
        return res.json(await stPubListar());
      case "pubSalvar":
        return res.json(await stPubSalvar(q, b));
      case "plantao": {
        const escala = await stPlantaoLer(), agora = Date.now(), podeEditar = q.role === "DONO" || q.perms.has("redistribuir");
        return res.json({ ok: true, escala: podeEditar ? escala : escala.map(({ telefone, ...e }) => e), agora: stPlantaoAgora(escala, agora).map((e) => e.uid), podeEditar });
      }
      case "plantaoSalvar":
        return res.json(await stPlantaoSalvar(q, b));
      case "fornecedores":
        return res.json({ ok: true, lista: stFornecedoresLista(await stConfig()) });
      case "fornecedorAcionar":
        return res.json(await stFornecedorAcionar(q, b));
      case "fornecedorRetorno":
        return res.json(await stFornecedorRetorno(q, b));
      case "kbSalvar":
        return res.json(await stKbSalvar(q, b));
      case "kbAprovar":
        return res.json(await stKbStatus(q, b, "APROVADO"));
      case "kbArquivar":
        return res.json(await stKbStatus(q, b, "ARQUIVADO"));
      case "kbDoChamado":
        return res.json(await stKbDoChamado(q, b));
      case "incidenteSalvar":
        return res.json(await stIncidenteSalvar(q, b));
      case "vincular":
        return res.json(await stVincular(q, b));
      case "incidenteResolver":
        return res.json(await stIncidenteResolver(q, b));
      case "sugerirIncidentes":
        return res.json(await stSugerirIncidentes(q));
      case "equipeSalvar":
        return res.json(await stEquipeSalvar(q, b));
      case "equipeSituacao":
        return res.json(await stEquipeSituacao(q, b));
      case "configSalvar":
        return res.json(await stConfigSalvar(q, b));
      case "avisoPublicar":
        return res.json(await stAvisoPublicar(q, b));
      case "avisoEncerrar":
        return res.json(await stAvisoEncerrar(q, b));
      case "monitorAgora":
        stPode(q, "monitor");
        await stAudit(q, "Rodou o monitoramento agora", "monitor", "");
        return res.json(await stMonitorar("manual · " + q.nome));
      case "iaRelatorio": {
        stPode(q, "relatoriosTodos");
        const t = await stIA([{ role: "system", content: "Você ajuda a escrever o relatório gerencial do suporte técnico da NexumCell. Com base SOMENTE nos números recebidos, escreva em português, em até 8 tópicos curtos: visão geral, SLA, gargalos, problemas recorrentes, satisfação e 3 recomendações. Não invente números." }, { role: "user", content: JSON.stringify(b.dados || {}).slice(0, 9e3) }], { max: 800 });
        if (!t) throw stErro("A IA não está disponível agora (confira a chave do Groq).", 503);
        await stAudit(ST_IA_ATOR, "IA redigiu análise do relatório", "relatorios", `pedido por ${q.nome}`);
        return res.json({ ok: true, texto: t, ia: true });
      }
      case "buscarUsuario": {
        if (!["resetSenha", "linkSenha", "bloquearUsuario", "bloquearEquipe", "sessoes", "resetMfa"].some((x) => q.perms.has(x))) throw stErro("Sem permissão.", 403);
        const u = await stUsuarioPor({ matricula: b.matricula, email: b.email });
        if (!u) throw stErro("Usuário não encontrado.", 404);
        const loja = u.lojaId ? (await stCol("lojas").doc(u.lojaId).get()).data() || {} : {};
        await stAudit(q, "Consultou usuário", u.id, `${u.nome} (${u.codigo || ""})`);
        return res.json({ ok: true, usuario: { uid: u.id, nome: u.nome || "", role: u.role || "", matricula: u.codigo || "", email: String(u.email || "").replace(/^(.{2})[^@]*/, "$1***"), ativo: u.ativo === true, bloqueadoPeloDono: !!u.bloqueadoPeloDono, motivoBloqueio: u.motivoBloqueio || "", lojaId: u.lojaId || "", lojaNome: loja.nome || "", lojaBloqueada: !!loja.bloqueada } });
      }
      case "lojas": {
        if (!q.perms.has("bloquearLoja") && !q.perms.has("resetVendas") && !q.perms.has("relatoriosTodos") && !q.perms.has("resetSolution")) throw stErro("Sem permissão.", 403);
        const l = (await stCol("lojas").get()).docs.map((d) => ({ id: d.id, nome: d.data().nome || d.id, bloqueada: !!d.data().bloqueada, motivoBloqueio: d.data().motivoBloqueio || "", cidade: d.data().cidade || "" }));
        return res.json({ ok: true, lojas: l.sort((a, b2) => a.nome.localeCompare(b2.nome)) });
      }
      case "rotinaAgora":
        so("DONO");
        return res.json({ ok: true, ...await stRotina("manual") });
    }
    throw stErro("Ação desconhecida.");
  } catch (e) {
    if (!e.status) console.error("suporte-tecnico", e);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "Erro no servidor do suporte técnico: " + e.message, ...e.mfa ? { mfa: true } : {} });
  }
}
// ======================= FIM DO SUPORTE TÉCNICO AVANÇADO =======================

// ======================= FASE 2 (auditoria 12/12): IA pelo servidor e conferências sem expor outras lojas =======================
// Os portais chamavam o Groq direto do navegador com a chave que ficava em config/sistema (qualquer pessoa logada lia).
// Agora o portal manda o pedido para cá e o servidor usa a chave guardada no cofre (segredos/ia) ou nos segredos do Worker.
var IA_PROXY_PERFIS = ["DONO", "FINANCEIRO", "SUPORTE", "GERENTE", "VENDEDOR", "COMERCIAL"];
var IA_PROXY_LIMITE_DIA = 600;
async function handlerIaProxy(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  try {
    const eu = await exigirEquipe(req, IA_PROXY_PERFIS), b = req.body || {};
    const caminho = String(b.caminho || "");
    if (!["chat/completions", "models"].includes(caminho)) return res.status(400).json({ erro: "Pedido de IA inv\xE1lido." });
    const chave = await chaveIA();
    if (!chave) return res.status(503).json({ erro: "A chave da IA n\xE3o est\xE1 no servidor. O Dono guarda a chave em Configura\xE7\xF5es, Intelig\xEAncia artificial." });
    if (caminho === "models") {
      const r2 = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: "Bearer " + chave } });
      const j2 = await r2.json().catch(() => ({}));
      return res.status(r2.status).json({ data: (j2.data || []).map((m) => ({ id: m.id, active: m.active })) });
    }
    const dia = hoje(), ref = db.collection("iaUso").doc(eu.uid.replace(/[^\w]/g, "_") + "_" + dia);
    const uso = (await ref.get()).data() || {};
    if ((uso.n || 0) >= IA_PROXY_LIMITE_DIA) return res.status(429).json({ erro: "Limite di\xE1rio de uso da IA atingido para este acesso. Tente amanh\xE3." });
    await ref.set({ n: (uso.n || 0) + 1, uid: eu.uid, role: eu.role, dia, em: Date.now() }, { merge: true });
    const c = b.corpo || {};
    const corpo = { model: String(c.model || "openai/gpt-oss-20b").slice(0, 80), messages: Array.isArray(c.messages) ? c.messages.slice(-30) : [], temperature: Math.max(0, Math.min(1.5, Number(c.temperature ?? 0.3))), max_tokens: Math.max(16, Math.min(2e3, Number(c.max_tokens || 500))) };
    for (const k of ["response_format", "reasoning_effort", "reasoning_format", "top_p"]) if (c[k] !== void 0) corpo[k] = c[k];
    if (!corpo.messages.length) return res.status(400).json({ erro: "Pedido de IA vazio." });
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { Authorization: "Bearer " + chave, "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && !(corpo.response_format && /json/.test(String(corpo.response_format.type || "")))) for (const ch of j.choices || []) if (ch?.message && typeof ch.message.content === "string") ch.message.content = textoLimpoIA(ch.message.content);
    return res.status(r.status).json(j);
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
// IMEI: o vendedor e o gerente sabem se o aparelho tem roubo comunicado ou contrato ativo em qualquer loja,
// mas s\xF3 recebem os dados (e o c\xF3digo secreto) dos aparelhos da pr\xF3pria loja.
var apMin = (id, a) => ({ id, imei: a.imei || "", imei2: a.imei2 || "", status: a.status || "", quitado: !!a.quitado, lojaId: a.lojaId || "", roubo: a.roubo ? { tipo: a.roubo.tipo || "", liberadoEm: a.roubo.liberadoEm || null } : null });
async function imeiConferir(b, eu) {
  const imei = String(b.imei || "").replace(/\D/g, "");
  if (imei.length < 14 || imei.length > 16) throw Object.assign(new Error("IMEI inv\xE1lido"), { status: 400 });
  const campos = b.campo === "imei2" ? ["imei2"] : b.campo === "imei" ? ["imei"] : ["imei", "imei2"], vistos = /* @__PURE__ */ new Set(), lista = [];
  let n = 0;
  for (const campo of campos) {
    const q = await db.collection("aparelhos").where(campo, "==", imei).get();
    for (const d of q.docs) {
      if (vistos.has(d.id)) continue;
      vistos.add(d.id);
      const a = d.data() || {}, minha = !["GERENTE", "VENDEDOR"].includes(eu.role) || a.lojaId && a.lojaId === eu.lojaId;
      lista.push(minha ? { ...a, ...apMin(d.id, a) } : { ...apMin("outra_" + ++n, a), lojaId: "", outraLoja: true });
    }
  }
  return { aparelhos: lista };
}
// Telefone do cliente: confere se o n\xFAmero j\xE1 \xE9 de outro CPF sem devolver o cadastro de outra loja.
async function telefoneConferir(b, eu) {
  const t = String(b.telefone || "").replace(/\D/g, ""), cpf = String(b.cpf || "").replace(/\D/g, "");
  if (t.length < 10 || t.length > 11) throw Object.assign(new Error("Telefone inv\xE1lido"), { status: 400 });
  const q = await db.collection("clientes").where("telefones", "array-contains", t).get();
  return { clientes: q.docs.filter((d) => d.id !== cpf).slice(0, 5).map((d) => ({ id: d.id.slice(0, 3) + "***" + d.id.slice(-2), mascarado: true, nome: String(d.data().nome || "").split(" ")[0] })) };
}
// ======================= FIM DA FASE 2 =======================

// worker/index.js
// api/crm-historico.js (CRM: enviar o histórico da conversa por e-mail, só para o cliente ou a loja do próprio atendimento)
var erroHx = (m, s = 400) => Object.assign(new Error(m), { status: s });
var HX_MAX_DIA = 40, HX_MAX_CONVERSA = 3, HX_MAX_MSGS = 200;
function hxMascara(e) {
  const [u, d] = String(e || "").split("@");
  if (!u || !d) return "";
  return (u.length <= 2 ? u[0] + "*" : u.slice(0, 2) + "***") + "@" + d;
}
var hxEmailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || ""));
async function hxEmailUsuario(uid) {
  if (!uid) return null;
  const u = (await db.collection("users").doc(String(uid)).get()).data();
  if (!u || u.ativo === false || !hxEmailOk(u.email)) return null;
  return { email: String(u.email).toLowerCase(), nome: u.nome || "" };
}
async function hxEmailLoja(lojaId) {
  if (!lojaId) return null;
  const q = await db.collection("users").where("lojaId", "==", String(lojaId)).get();
  const g = q.docs.map((d) => d.data()).find((u) => u.role === "GERENTE" && u.ativo !== false && hxEmailOk(u.email));
  return g ? { email: String(g.email).toLowerCase(), nome: g.nome || "" } : null;
}
async function hxEmailClienteVenda(vendaId) {
  if (!vendaId) return null;
  const v = (await db.collection("vendas").doc(String(vendaId)).get()).data();
  const e = v?.cliente?.email;
  return v && hxEmailOk(e) ? { email: String(e).toLowerCase(), nome: v.clienteNome || "", lojaId: v.lojaId || "" } : null;
}
var hxData = (ms) => new Date(Number(ms) || 0).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
// Lê a conversa e descobre, no servidor, para quem ela pode ir. Nunca aceita endereço digitado.
async function hxConversa(canal, id) {
  id = String(id || "").slice(0, 80);
  if (!id || /[\/]/.test(id)) throw erroHx("Conversa inv\xE1lida.");
  if (canal === "portal") {
    const a = (await db.collection("atendimentos").doc(id).get()).data();
    if (!a) throw erroHx("Conversa n\xE3o encontrada.", 404);
    if (a.origem === "DATACON") throw erroHx("Conversas do DATACON n\xE3o saem por aqui: os dados s\xE3o da empresa cliente.", 403);
    const msgs = (a.msgs || []).filter((m) => m && m.t && !m.interna).map((m) => ({ quem: m.de === "user" ? a.nome || a.abertoPorNome || "Voc\xEA" : m.de === "bot" ? "Assistente NexumCell" : "NexumCell" + (m.por && !m.auto ? " (" + String(m.por).split(" ")[0] + ")" : ""), t: m.t, em: m.em }));
    return { titulo: "Atendimento do portal", protocolo: a.protocolo || id.slice(0, 8).toUpperCase(), msgs, cliente: await hxEmailUsuario(a.abertoPor), rotuloCliente: "Quem abriu o atendimento", loja: await hxEmailLoja(a.lojaId) };
  }
  if (canal === "app") {
    const s = (await db.collection("suporteApp").doc(id).get()).data();
    if (!s) throw erroHx("Conversa n\xE3o encontrada.", 404);
    const ap = (await db.collection("aparelhos").doc(id).get()).data() || {};
    const q = await db.collection("suporteApp").doc(id).collection("msgs").get();
    const msgs = q.docs.map((d) => d.data()).filter((m) => m && m.texto && !m.interna).sort((x, y) => (x.em || 0) - (y.em || 0)).map((m) => ({ quem: m.de === "cliente" ? s.clienteNome || "Cliente" : "NexumCell" + (m.porNome ? " (" + m.porNome + ")" : ""), t: m.texto, em: m.em }));
    const cli = await hxEmailClienteVenda(ap.vendaId);
    return { titulo: "Conversa pelo app NexumCell", protocolo: "APP-" + String(s.vendaNumero || id.slice(0, 6)), msgs, cliente: cli, rotuloCliente: "Cliente do contrato", loja: await hxEmailLoja(ap.lojaId || cli?.lojaId) };
  }
  if (canal === "chamado") {
    const c = (await db.collection("chamados").doc(id).get()).data();
    if (!c) throw erroHx("Conversa n\xE3o encontrada.", 404);
    const msgs = [{ quem: c.abertoPorNome || "Loja", t: c.descricao || c.assunto || "", em: c.criadoEm }, ...(c.respostas || []).filter((r) => r && r.texto && !r.interna).map((r) => ({ quem: r.uid === c.abertoPor ? c.abertoPorNome || "Loja" : "NexumCell" + (r.nome ? " (" + String(r.nome).split(" ")[0] + ")" : ""), t: r.texto, em: r.em }))].filter((m) => m.t);
    const autor = await hxEmailUsuario(c.abertoPor);
    let lojaId = c.lojaId || "";
    if (!lojaId && c.abertoPor) lojaId = (await db.collection("users").doc(String(c.abertoPor)).get()).data()?.lojaId || "";
    return { titulo: "Chamado: " + (c.assunto || "sem assunto"), protocolo: "CH-" + id.slice(0, 6).toUpperCase(), msgs, cliente: autor, rotuloCliente: "Quem abriu o chamado", loja: await hxEmailLoja(lojaId) };
  }
  if (canal === "pedido") {
    const p = (await db.collection("pedidos").doc(id).get()).data();
    if (!p) throw erroHx("Conversa n\xE3o encontrada.", 404);
    const msgs = [{ quem: p.clienteNome || "Cliente", t: p.descricao || "", em: p.criadoEm }, { quem: "NexumCell", t: p.resposta || "", em: p.respondidoEm }].filter((m) => m.t);
    const cli = await hxEmailClienteVenda(p.vendaId);
    return { titulo: "Pedido pelo app NexumCell", protocolo: "PD-" + id.slice(0, 6).toUpperCase(), msgs, cliente: cli, rotuloCliente: "Cliente do contrato", loja: await hxEmailLoja(p.lojaId || cli?.lojaId) };
  }
  throw erroHx("Este tipo de conversa ainda n\xE3o pode ser enviado por e-mail.");
}
function hxTexto(c, para) {
  const linhas = c.msgs.slice(-HX_MAX_MSGS).map((m) => `${hxData(m.em)} - ${m.quem}:
${String(m.t).slice(0, 3e3)}`);
  return `Ol\xE1${para.nome ? ", " + String(para.nome).split(" ")[0] : ""}.

Segue a c\xF3pia da conversa com a NexumCell que voc\xEA pediu.

Protocolo: ${c.protocolo}

${linhas.join("\n\n")}

Se precisar de algo mais, responda este e-mail ou fale com a gente pelo app.`;
}
async function crmHistorico(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const eu = await exigirEquipe(req, ["DONO", "SUPORTE", "FINANCEIRO", "COMERCIAL"]);
    const b = req.body || {}, canal = String(b.canal || ""), c = await hxConversa(canal, b.id);
    if (b.acao === "destinos") {
      return res.json({ ligado: brevoLigado(), protocolo: c.protocolo, total: c.msgs.length, destinos: [
        { destino: "cliente", rotulo: c.rotuloCliente, email: c.cliente ? hxMascara(c.cliente.email) : "", ok: !!c.cliente },
        { destino: "loja", rotulo: "Gerente da loja", email: c.loja ? hxMascara(c.loja.email) : "", ok: !!c.loja }
      ] });
    }
    if (b.acao !== "enviar") throw erroHx("A\xE7\xE3o inv\xE1lida");
    if (!brevoLigado()) throw erroHx("O envio de e-mail (Brevo) n\xE3o est\xE1 ligado no servidor.", 503);
    const destino = b.destino === "loja" ? "loja" : b.destino === "cliente" ? "cliente" : "";
    const para = destino ? c[destino] : null;
    if (!para) throw erroHx(destino === "loja" ? "A loja n\xE3o tem gerente ativo com e-mail cadastrado." : "N\xE3o h\xE1 e-mail cadastrado para quem abriu esta conversa.");
    if (!c.msgs.length) throw erroHx("A conversa ainda n\xE3o tem mensagens.");
    const dia = hoje(), limRef = db.collection("crmHistoricoLimite").doc(eu.uid + "_" + dia), lim = (await limRef.get()).data() || {};
    const chave = canal + "_" + String(b.id).slice(0, 80), porConversa = (lim.conversas || {})[chave] || 0;
    if ((lim.total || 0) >= HX_MAX_DIA) throw erroHx(`Limite de ${HX_MAX_DIA} envios de hist\xF3rico por dia atingido.`, 429);
    if (porConversa >= HX_MAX_CONVERSA) throw erroHx(`Esta conversa j\xE1 foi enviada ${HX_MAX_CONVERSA} vezes hoje.`, 429);
    await limRef.set({ total: (lim.total || 0) + 1, conversas: { ...lim.conversas || {}, [chave]: porConversa + 1 }, uid: eu.uid, dia }, { merge: true });
    await enviarEmail({ para: para.email, assunto: `C\xF3pia da sua conversa com a NexumCell (${c.protocolo})`, titulo: c.titulo, texto: hxTexto(c, para), responderPara: process.env.EMAIL_SAC || void 0 });
    const em = Date.now();
    await db.collection("crmHistoricoEnvios").add({ em, canal, conversaId: String(b.id).slice(0, 80), protocolo: c.protocolo, destino, email: hxMascara(para.email), msgs: Math.min(c.msgs.length, HX_MAX_MSGS), uid: eu.uid, nome: eu.nome, role: eu.role });
    await log("Hist\xF3rico enviado por e-mail", canal + ":" + String(b.id).slice(0, 80), `${destino === "loja" ? "Gerente da loja" : c.rotuloCliente} (${hxMascara(para.email)})`, eu);
    return res.json({ ok: true, email: hxMascara(para.email) });
  } catch (e) {
    if (!e.status) console.error("crm-historico", e.message);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel concluir agora." });
  }
}

// api/crm-lojas.js (CRM: saúde das lojas parceiras, calculada à noite com dados reais)
var SL_PADRAO = { atrasoPct: [10, 20], travados: [3, 6], notasBaixas: [2, 4], chamadosAbertos: [3, 6] };
function slNivel(m, lim = SL_PADRAO) {
  const L = { ...SL_PADRAO, ...lim || {} }, motivos = [];
  let n = 0;
  const ver = (v, [a, b], txt) => {
    if (v >= b) { n = 2; motivos.push(txt); } else if (v >= a) { n = Math.max(n, 1); motivos.push(txt); }
  };
  ver(m.atrasoPct, L.atrasoPct, `${m.atrasoPct}% dos contratos ativos em atraso`);
  ver(m.travados, L.travados, `${m.travados} aparelho(s) bloqueado(s) agora`);
  ver(m.notasBaixas, L.notasBaixas, `${m.notasBaixas} nota(s) baixa(s) nos atendimentos em 30 dias`);
  ver(m.chamadosAbertos, L.chamadosAbertos, `${m.chamadosAbertos} chamado(s) em aberto`);
  return { nivel: ["OK", "ATENCAO", "ALTO"][n], motivos };
}
async function saudeLojasRotina(cfg = {}) {
  const agora = Date.now(), desde = agora - 30 * 864e5;
  const lojas = (await db.collection("lojas").get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => !l.bloqueada);
  if (!lojas.length) return { lojas: 0 };
  const m = Object.fromEntries(lojas.map((l) => [l.id, { ativos: 0, emAtraso: 0, parcelasAtraso: 0, travados: 0, chamados30: 0, chamadosAbertos: 0, atendimentos30: 0, notasBaixas: 0 }]));
  const h = hoje();
  for (const d of (await db.collection("aparelhos").where("status", "==", "ATIVO").get()).docs) {
    const a = d.data(), x = m[a.lojaId];
    if (!x) continue;
    x.ativos++;
    const at = (a.parcelas || []).filter((p) => !p.pago && p.venc && p.venc < h).length;
    if (at) { x.emAtraso++; x.parcelasAtraso += at; }
    try {
      const av = avaliarIos(a, agora);
      if (av && av.travar) x.travados++;
    } catch (e) {
    }
  }
  const users = Object.fromEntries((await db.collection("users").get()).docs.map((d) => [d.id, d.data()]));
  for (const d of (await db.collection("chamados").where("criadoEm", ">=", desde).get()).docs) {
    const c = d.data(), x = m[c.lojaId || users[c.abertoPor]?.lojaId];
    if (!x) continue;
    x.chamados30++;
    if (c.status !== "RESOLVIDO") x.chamadosAbertos++;
  }
  for (const d of (await db.collection("atendimentos").where("criadoEm", ">=", desde).get()).docs) {
    const a = d.data();
    if (a.origem === "DATACON") continue;
    const x = m[a.lojaId];
    if (!x) continue;
    x.atendimentos30++;
    const nota = Number(a.pesquisa?.nota) || 0;
    if (nota && nota <= 2) x.notasBaixas++;
  }
  const lim = cfg.saudeLojasLimites || {}, mudaram = [];
  for (const l of lojas) {
    const x = m[l.id];
    x.atrasoPct = x.ativos ? Math.round(x.emAtraso / x.ativos * 100) : 0;
    const { nivel, motivos } = slNivel(x, lim);
    const ref = db.collection("crmSaudeLojas").doc(l.id), antes = (await ref.get()).data() || {};
    await ref.set({ lojaId: l.id, lojaNome: l.nome || "", nivel, motivos, ...x, calculadoEm: agora, nivelAntes: antes.nivel || null, altoDesde: nivel === "ALTO" ? antes.nivel === "ALTO" ? antes.altoDesde || agora : agora : null });
    if (nivel === "ALTO" && antes.nivel !== "ALTO") mudaram.push({ nome: l.nome || l.id, motivos });
  }
  if (mudaram.length && brevoLigado() && process.env.DONO_EMAIL) {
    await enviarEmail({ para: process.env.DONO_EMAIL, assunto: `${mudaram.length} loja(s) com sa\xFAde em n\xEDvel alto`, titulo: "Sa\xFAde das lojas parceiras", texto: `Estas lojas entraram em n\xEDvel alto na conta desta noite:

${mudaram.map((x) => `${x.nome}: ${x.motivos.join("; ")}`).join("\n\n")}

Veja os detalhes no CRM, em Sa\xFAde das lojas.` }).catch((e) => console.error("saude-lojas email", e.message));
  }
  return { lojas: lojas.length, alto: mudaram.length };
}
async function crmLojas(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const eu = await exigirEquipe(req, ["DONO", "SUPORTE", "FINANCEIRO", "COMERCIAL"]);
    if ((req.body || {}).acao !== "recalcular") throw erroHx("A\xE7\xE3o inv\xE1lida");
    if (eu.role !== "DONO") throw erroHx("S\xF3 o dono recalcula a sa\xFAde das lojas na hora.", 403);
    const ref = db.collection("config").doc("saudeLojasRecalculo"), u = (await ref.get()).data() || {};
    if ((u.em || 0) > Date.now() - 10 * 6e4) throw erroHx("A conta foi refeita h\xE1 pouco. Tente de novo em alguns minutos.", 429);
    await ref.set({ em: Date.now(), por: eu.nome });
    const r = await saudeLojasRotina(await config());
    await log("Sa\xFAde das lojas recalculada", "crmSaudeLojas", `${r.lojas} loja(s)`, eu);
    return res.json({ ok: true, ...r });
  } catch (e) {
    if (!e.status) console.error("crm-lojas", e.message);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "N\xE3o foi poss\xEDvel concluir agora." });
  }
}

// ---------- fase 10: CRM empresarial (visão 360 por CPF, indicadores de clientes, reclamações formais com prazo) ----------
// Tudo lido do banco de verdade. Nada é enviado ao consumidor nem a Procon, consumidor.gov.br ou Reclame Aqui: a resposta é dada
// pela equipe na plataforma de origem e só registrada aqui, com o prazo, para ninguém perder o dia.
var CC_PERFIS = ["DONO", "SUPORTE", "FINANCEIRO"];
var ccErro = (m, s = 400) => Object.assign(new Error(m), { status: s });
var ccDig = (x) => String(x ?? "").replace(/\D/g, "");
var ccTxt = (s, n = 2e3) => String(s ?? "").trim().slice(0, n);
var ccHoje = (ms = Date.now()) => new Date(ms - 3 * 36e5).toISOString().slice(0, 10);
var ccDias = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
var ccDiaMs = (ms) => ms ? ccHoje(ms) : "";
var ccMascCpf = (c) => { c = ccDig(c); return c.length === 11 ? `***.${c.slice(3, 6)}.${c.slice(6, 9)}-**` : "***"; };
function ccCpfOk(c) {
  c = ccDig(c);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i);
    if (s * 10 % 11 % 10 !== Number(c[t])) return false;
  }
  return true;
}
var CC_CONTRATO = (v) => ["ATIVA", "QUITADA"].includes(v.status);
function ccQuitadoEm(v) {
  if (v.quitadoEm) return Number(v.quitadoEm) || new Date(v.quitadoEm).getTime() || 0;
  const pg = (v.parcelas || []).map((p) => p.pagoEm ? new Date(p.pagoEm).getTime() : 0).filter(Boolean);
  return pg.length ? Math.max(...pg) : Number(v.atualizadoEm) || Number(v.criadoEm) || 0;
}
function ccResumoVenda(v, ap, h) {
  const ps = v.parcelas || [], pagas = ps.filter((p) => p.pago).length;
  const ab = ps.filter((p) => !p.pago).sort((a, b) => String(a.venc).localeCompare(String(b.venc))), atr = ab.filter((p) => p.venc && p.venc < h);
  const trava = !ap ? null : ap.roubo && !ap.roubo.liberadoEm ? "ROUBO" : ap.quitado ? "QUITADO" : (ap.liberadoAte || 0) > Date.now() ? "LIBERADO" : ap.modo === "TRAVAR" ? "TRAVADO" : "NORMAL";
  return {
    id: v.id, numero: v.numero ?? null, status: v.status || "", criadoEm: v.criadoEm || 0, quitadoEm: v.status === "QUITADA" ? ccQuitadoEm(v) : null,
    lojaNome: v.lojaNome || "", aparelho: [v.aparelho?.marca, v.aparelho?.modelo].filter(Boolean).join(" "),
    parcelas: ps.length, pagas, emAtraso: atr.length, valorAtraso: Math.round(atr.reduce((s, p) => s + (Number(p.valor) || 0), 0) * 100) / 100,
    diasAtraso: atr[0] ? ccDias(atr[0].venc, h) : 0, proxima: !atr.length && ab[0] ? { venc: ab[0].venc, valor: Number(ab[0].valor) || 0 } : null, trava
  };
}
async function ccLista(col, campo, valor) {
  try {
    return (await db.collection(col).where(campo, "==", valor).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.error("crm-360", col, e.message);
    return null;
  }
}
var CC_FONTES = { vendas: "contratos", emprestimos: "empréstimos", preanalises: "pré-análises", ouvidoria: "ouvidoria", crmReclamacoes: "reclamações formais", crmPromessas: "promessas de pagamento", consultasCredito: "consultas de crédito" };
async function ccVisao360(cpf) {
  const h = ccHoje(), cols = Object.keys(CC_FONTES);
  const campos = { vendas: "clienteCpf" };
  const listas = await Promise.all(cols.map((c) => ccLista(c, campos[c] || "cpf", cpf)));
  const L = Object.fromEntries(cols.map((c, i) => [c, listas[i]]));
  const falhas = cols.filter((c) => L[c] === null).map((c) => CC_FONTES[c]);
  const cli = await db.collection("clientes").doc(cpf).get().then((s) => s.exists ? s.data() : null).catch(() => null);
  const vs = (L.vendas || []).filter((v) => v.status !== "REPROVADA").sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
  const aps = {};
  for (const v of vs.slice(0, 12)) if (v.aparelhoToken) aps[v.id] = await db.collection("aparelhos").doc(String(v.aparelhoToken)).get().then((s) => s.exists ? s.data() : null).catch(() => null);
  const contratos = vs.map((v) => ccResumoVenda(v, aps[v.id], h));
  const v0 = vs[0] || {}, c0 = v0.cliente || {};
  const nome = cli?.nome || v0.clienteNome || c0.nome || (L.ouvidoria || [])[0]?.nome || "";
  const telefones = [...new Set([...(cli?.telefones || []), ...(c0.telefones || [])].map(ccDig).filter((t) => t.length >= 10))].slice(0, 4);
  const emprestimos = (L.emprestimos || []).map((e) => ({ id: e.id, produto: e.produto || "", valor: Number(e.valor) || 0, status: e.status || "", criadoEm: e.criadoEm || 0 })).sort((a, b) => b.criadoEm - a.criadoEm);
  const preanalises = (L.preanalises || []).map((p) => ({ id: p.id, status: p.status || "", criadoEm: p.criadoEm || 0, limite: Number(p.limite) || 0 })).sort((a, b) => b.criadoEm - a.criadoEm);
  const ouvidoria = (L.ouvidoria || []).map((o) => ({ protocolo: o.protocolo || o.id, tipo: o.tipo || "", assunto: o.assunto || "", status: o.status || "", em: o.em || 0, prazo: o.prazo || "" })).sort((a, b) => b.em - a.em);
  const reclamacoes = (L.crmReclamacoes || []).map(rfResumo).sort((a, b) => b.criadoEm - a.criadoEm);
  const promessas = (L.crmPromessas || []).map((p) => ({ data: p.data || "", valor: Number(p.valor) || 0, status: p.status || "", numero: p.numero ?? null, em: p.em || 0, por: p.por || "" })).sort((a, b) => b.em - a.em);
  const consultas = (L.consultasCredito || []).map((c) => ({ tipo: c.tipo || "", fonte: c.fonte || "", resultado: c.resultado || "", em: c.em || 0, porNome: c.porNome || "" })).sort((a, b) => b.em - a.em);
  const ativos = contratos.filter((c) => c.status === "ATIVA"), atrasados = ativos.filter((c) => c.emAtraso > 0);
  const pagasTot = contratos.reduce((s, c) => s + c.pagas, 0);
  const resumo = {
    contratos: contratos.length, ativos: ativos.length, quitados: contratos.filter((c) => c.status === "QUITADA").length,
    emAtraso: atrasados.length, valorAtraso: Math.round(atrasados.reduce((s, c) => s + c.valorAtraso, 0) * 100) / 100,
    maiorAtrasoDias: Math.max(0, ...atrasados.map((c) => c.diasAtraso)), parcelasPagas: pagasTot,
    clienteDesde: contratos.length ? Math.min(...contratos.map((c) => c.criadoEm || Infinity)) : null,
    reclamacoesAbertas: reclamacoes.filter((r) => r.aberta).length, ouvidoriaAbertos: ouvidoria.filter((o) => !["RESPONDIDO", "ENCERRADO", "CONCLUIDO"].includes(o.status)).length,
    consultas90: consultas.filter((c) => c.em >= Date.now() - 90 * 864e5).length
  };
  const ev = [];
  for (const c of contratos) {
    ev.push({ em: c.criadoEm, tipo: "contrato", texto: `Contrato nº ${c.numero ?? "-"}${c.aparelho ? " · " + c.aparelho : ""}${c.lojaNome ? " · " + c.lojaNome : ""}` });
    if (c.quitadoEm) ev.push({ em: c.quitadoEm, tipo: "quitado", texto: `Quitou o contrato nº ${c.numero ?? "-"}` });
  }
  for (const e of emprestimos) ev.push({ em: e.criadoEm, tipo: "emprestimo", texto: `Pedido de empréstimo (${e.status || "sem situação"})` });
  for (const p of preanalises) ev.push({ em: p.criadoEm, tipo: "preanalise", texto: `Pré-análise de crédito (${p.status || "sem situação"})` });
  for (const o of ouvidoria) ev.push({ em: o.em, tipo: "ouvidoria", texto: `Ouvidoria ${o.protocolo}: ${o.assunto || o.tipo}` });
  for (const r of reclamacoes) ev.push({ em: r.criadoEm, tipo: "reclamacao", texto: `Reclamação ${RF_ORIGENS[r.origem]?.[0] || r.origem}${r.protocoloExterno ? " " + r.protocoloExterno : ""}` });
  for (const p of promessas) ev.push({ em: p.em, tipo: "promessa", texto: `Promessa de pagamento para ${p.data} (${p.status})` });
  for (const c of consultas.slice(0, 20)) ev.push({ em: c.em, tipo: "consulta", texto: `Consulta de crédito ${c.tipo}${c.fonte ? " · " + c.fonte : ""}${c.porNome ? " · por " + c.porNome : ""}` });
  return {
    ok: true, cpf: ccMascCpf(cpf), nome, telefones, cidade: [cli?.cidade || c0.cidade, cli?.uf || c0.uf].filter(Boolean).join("/"),
    resumo, contratos, emprestimos, preanalises, ouvidoria, reclamacoes, promessas, consultas: consultas.slice(0, 20),
    linhaDoTempo: ev.filter((x) => x.em).sort((a, b) => b.em - a.em).slice(0, 80), falhas, geradoEm: Date.now()
  };
}

// indicadores de clientes: segmentos, inativos (churn) e coortes, feitos à noite com todos os contratos reais
var CC_INATIVO_DIAS = 180;
async function indicadoresClientesRotina(agora = Date.now()) {
  const h = ccHoje(agora), por = {};
  for (const d of (await db.collection("vendas").get()).docs) {
    const v = { id: d.id, ...d.data() };
    if (!CC_CONTRATO(v)) continue;
    const cpf = ccDig(v.clienteCpf);
    if (cpf.length !== 11) continue;
    const x = por[cpf] = por[cpf] || { n: 0, primeiro: Infinity, ultimaCompra: 0, ativa: false, atraso: false, ultimaQuitacao: 0 };
    x.n++;
    x.primeiro = Math.min(x.primeiro, Number(v.criadoEm) || Infinity);
    x.ultimaCompra = Math.max(x.ultimaCompra, Number(v.criadoEm) || 0);
    if (v.status === "ATIVA") {
      x.ativa = true;
      if ((v.parcelas || []).some((p) => !p.pago && p.venc && p.venc < h)) x.atraso = true;
    } else x.ultimaQuitacao = Math.max(x.ultimaQuitacao, ccQuitadoEm(v));
  }
  const lim = agora - CC_INATIVO_DIAS * 864e5, novos = agora - 90 * 864e5;
  const seg = { novos: 0, emDia: 0, emAtraso: 0, podemRecomprar: 0, inativos: 0, recorrentes: 0 };
  const coortes = {};
  let jaQuitaram = 0, voltaram = 0;
  const meses = [];
  for (let i = 11; i >= 0; i--) { const dt = new Date(agora - 3 * 36e5); dt.setUTCDate(1); dt.setUTCMonth(dt.getUTCMonth() - i); meses.push(dt.toISOString().slice(0, 7)); }
  for (const m of meses) coortes[m] = { mes: m, clientes: 0, ativos: 0, quitaram: 0, recompraram: 0, emAtraso: 0, inativos: 0 };
  for (const x of Object.values(por)) {
    if (x.primeiro >= novos) seg.novos++;
    if (x.ativa) x.atraso ? seg.emAtraso++ : seg.emDia++;
    if (x.n >= 2) seg.recorrentes++;
    const quitouAlguma = x.ultimaQuitacao > 0, inativo = !x.ativa && quitouAlguma && Math.max(x.ultimaQuitacao, x.ultimaCompra) < lim;
    if (!x.ativa && quitouAlguma) inativo ? seg.inativos++ : seg.podemRecomprar++;
    if (quitouAlguma) { jaQuitaram++; if (x.n >= 2) voltaram++; }
    const c = coortes[ccHoje(x.primeiro).slice(0, 7)];
    if (c) {
      c.clientes++;
      if (x.ativa) c.ativos++;
      if (quitouAlguma) c.quitaram++;
      if (x.n >= 2) c.recompraram++;
      if (x.atraso) c.emAtraso++;
      if (inativo) c.inativos++;
    }
  }
  const total = Object.keys(por).length;
  const doc = {
    calculadoEm: agora, clientes: total, segmentos: seg, inativoDias: CC_INATIVO_DIAS,
    taxaInativos: jaQuitaram ? Math.round(seg.inativos / jaQuitaram * 1e3) / 10 : 0, taxaRecompra: jaQuitaram ? Math.round(voltaram / jaQuitaram * 1e3) / 10 : 0,
    coortes: meses.map((m) => coortes[m])
  };
  await db.collection("crmIndicadores").doc("clientes").set(doc);
  return { clientes: total };
}
async function crmClientes(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const eu = await exigirEquipe(req, CC_PERFIS), b = req.body || {};
    if (b.acao === "visao360") {
      const cpf = ccDig(b.cpf);
      if (!ccCpfOk(cpf)) throw ccErro("CPF inválido.");
      const r = await ccVisao360(cpf);
      await log("Visão 360 do cliente aberta", "cpf:" + ccMascCpf(cpf), `${r.resumo.contratos} contrato(s)`, eu);
      return res.json(r);
    }
    if (b.acao === "indicadores") {
      const d = (await db.collection("crmIndicadores").doc("clientes").get()).data() || null;
      return res.json({ ok: true, indicadores: d });
    }
    if (b.acao === "recalcular") {
      if (eu.role !== "DONO") throw ccErro("Só o dono refaz a conta na hora.", 403);
      const ref = db.collection("config").doc("indicadoresClientesRecalculo"), u = (await ref.get()).data() || {};
      if ((u.em || 0) > Date.now() - 10 * 6e4) throw ccErro("A conta foi refeita há pouco. Tente de novo em alguns minutos.", 429);
      await ref.set({ em: Date.now(), por: eu.nome });
      const r = await indicadoresClientesRotina();
      await log("Indicadores de clientes recalculados", "crmIndicadores", `${r.clientes} cliente(s)`, eu);
      return res.json({ ok: true, ...r });
    }
    throw ccErro("Ação inválida");
  } catch (e) {
    if (!e.status) console.error("crm-clientes", e.message);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "Não foi possível concluir agora." });
  }
}

// reclamações formais (Procon, consumidor.gov.br, Reclame Aqui, Banco Central, Justiça) com prazo
// O prazo sugerido é só um ponto de partida: vale o prazo escrito na notificação, que a equipe confere e ajusta ao registrar.
var RF_ORIGENS = { PROCON: ["Procon", 10, true], CONSUMIDOR_GOV: ["consumidor.gov.br", 10, true], RECLAME_AQUI: ["Reclame Aqui", 3, false], BACEN: ["Banco Central", 10, true], JUDICIAL: ["Juizado ou ação judicial", 15, true], OUTRO: ["Outro", 5, false] };
var RF_STATUS = { ABERTA: "Aberta", EM_ANALISE: "Em análise", RESPONDIDA: "Respondida", RESOLVIDA: "Encerrada: resolvida", NAO_RESOLVIDA: "Encerrada: não resolvida" };
var RF_ABERTAS = ["ABERTA", "EM_ANALISE", "RESPONDIDA"];
var rfData = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(new Date(s + "T12:00:00Z")) ? String(s) : "";
function rfResumo(r) {
  const h = ccHoje(), aberta = RF_ABERTAS.includes(r.status), aguardando = ["ABERTA", "EM_ANALISE"].includes(r.status);
  return {
    id: r.id, origem: r.origem, protocoloExterno: r.protocoloExterno || "", nome: r.nome || "", cpf: r.cpf ? ccMascCpf(r.cpf) : "", vendaNumero: r.vendaNumero ?? null,
    assunto: r.assunto || "", status: r.status, aberta, recebidaEm: r.recebidaEm || "", prazoEm: r.prazoEm || "",
    diasParaPrazo: aguardando && r.prazoEm ? ccDias(h, r.prazoEm) : null, vencida: aguardando && !!r.prazoEm && r.prazoEm < h,
    respondidaEm: r.respondidaEm || null, noPrazo: r.noPrazo ?? null, responsavelNome: r.responsavel?.nome || "", criadoEm: r.criadoEm || 0, encerradaEm: r.encerradaEm || null
  };
}
async function rfDoc(id) {
  const ref = db.collection("crmReclamacoes").doc(String(id || "").slice(0, 40)), s = await ref.get();
  if (!s.exists) throw ccErro("Reclamação não encontrada.", 404);
  return { ref, r: { id: s.id, ...s.data() } };
}
async function rfMudar(eu, id, campos, acao, texto = "") {
  const { ref, r } = await rfDoc(id);
  const hist = [...(r.historico || []), { em: Date.now(), por: eu.nome || "", acao, texto: ccTxt(texto, 2e3) }].slice(-100);
  const novo = { ...campos, historico: hist, atualizadoEm: Date.now() };
  if (campos.status) novo.aberta = RF_ABERTAS.includes(campos.status);
  await ref.set(novo, { merge: true });
  await log(acao, "crmReclamacoes:" + r.id, ccTxt(texto, 160), eu);
  return { ...r, ...novo };
}
async function rfCriar(eu, b) {
  const origem = String(b.origem || ""), o = RF_ORIGENS[origem];
  if (!o) throw ccErro("Escolha de onde veio a reclamação.");
  const protocoloExterno = ccTxt(b.protocoloExterno, 60), nome = ccTxt(b.nome, 120), assunto = ccTxt(b.assunto, 160), relato = ccTxt(b.relato, 6e3);
  if (o[2] && protocoloExterno.length < 3) throw ccErro(`Informe o número do protocolo do ${o[0]}.`);
  if (nome.length < 3) throw ccErro("Informe o nome do consumidor.");
  if (assunto.length < 3) throw ccErro("Informe o assunto.");
  if (relato.length < 15) throw ccErro("Copie ou resuma o que o consumidor reclamou (pelo menos 15 letras).");
  const cpf = ccDig(b.cpf);
  if (cpf && !ccCpfOk(cpf)) throw ccErro("CPF inválido.");
  const h = ccHoje(), recebidaEm = rfData(b.recebidaEm) || h, prazoEm = rfData(b.prazoEm);
  if (recebidaEm > h) throw ccErro("A data de recebimento não pode ser no futuro.");
  if (!prazoEm) throw ccErro("Informe o prazo de resposta escrito na notificação.");
  if (prazoEm < recebidaEm) throw ccErro("O prazo não pode ser antes do recebimento.");
  if (protocoloExterno) {
    const dup = (await db.collection("crmReclamacoes").where("protocoloExterno", "==", protocoloExterno).get()).docs.find((d) => d.data().origem === origem);
    if (dup) throw ccErro(`Esta reclamação já está registrada (${dup.id}).`, 409);
  }
  let venda = null;
  if (b.vendaNumero) {
    const l = (await db.collection("vendas").where("numero", "==", Number(b.vendaNumero)).get()).docs;
    if (!l.length) throw ccErro("Contrato não encontrado. Confira o número ou deixe em branco.");
    venda = { id: l[0].id, ...l[0].data() };
    if (cpf && ccDig(venda.clienteCpf) !== cpf) throw ccErro("Esse contrato é de outro CPF.");
  }
  const id = "RF" + h.slice(2).replace(/-/g, "") + String(Math.floor(Math.random() * 1e5)).padStart(5, "0");
  const doc = {
    origem, protocoloExterno, nome, cpf, telefone: ccDig(b.telefone).slice(0, 13), assunto, relato, recebidaEm, prazoEm,
    vendaId: venda?.id || "", vendaNumero: venda?.numero ?? null, lojaId: venda?.lojaId || "",
    status: "ABERTA", aberta: true, responsavel: { uid: eu.uid, nome: eu.nome || "" }, criadoEm: Date.now(), criadoPor: eu.nome || "",
    historico: [{ em: Date.now(), por: eu.nome || "", acao: "Registrou a reclamação", texto: `${o[0]}${protocoloExterno ? " " + protocoloExterno : ""}, prazo ${prazoEm}` }]
  };
  await db.collection("crmReclamacoes").doc(id).set(doc);
  await log("Reclamação formal registrada", "crmReclamacoes:" + id, `${o[0]} ${protocoloExterno}`.trim(), eu);
  return { ok: true, id, reclamacao: rfResumo({ id, ...doc }) };
}
async function rfPrazoRotina(agora = Date.now()) {
  const h = ccHoje(agora), perto = ccHoje(agora + 2 * 864e5), avisos = [];
  for (const d of (await db.collection("crmReclamacoes").where("aberta", "==", true).get()).docs) {
    const r = { id: d.id, ...d.data() };
    if (!["ABERTA", "EM_ANALISE"].includes(r.status) || !r.prazoEm) continue;
    const campo = r.prazoEm < h ? "avisoVencidoEm" : r.prazoEm <= perto ? "avisoPrazoEm" : "";
    if (!campo || r[campo]) continue;
    avisos.push({ r, campo });
  }
  if (!avisos.length) return { avisos: 0 };
  if (!brevoLigado() || !process.env.DONO_EMAIL) return { avisos: 0, semEmail: avisos.length };
  const linha = ({ r, campo }) => `${r.id} · ${RF_ORIGENS[r.origem]?.[0] || r.origem}${r.protocoloExterno ? " " + r.protocoloExterno : ""} · ${r.nome} · prazo ${r.prazoEm}${campo === "avisoVencidoEm" ? " (vencido)" : ""} · com ${r.responsavel?.nome || "ninguém"}`;
  await enviarEmail({ para: process.env.DONO_EMAIL, assunto: `${avisos.length} reclamação(ões) formal(is) perto do prazo ou vencida(s)`, titulo: "Reclamações formais", texto: `Estas reclamações ainda não foram respondidas:

${avisos.map(linha).join("\n")}

Veja e registre a resposta no CRM, em Reclamações formais.` });
  for (const a of avisos) await db.collection("crmReclamacoes").doc(a.r.id).set({ [a.campo]: agora }, { merge: true });
  return { avisos: avisos.length };
}
async function crmReclamacoes(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const eu = await exigirEquipe(req, CC_PERFIS), b = req.body || {};
    if (b.acao === "origens") return res.json({ ok: true, origens: Object.entries(RF_ORIGENS).map(([k, v]) => ({ id: k, nome: v[0], prazoSugerido: v[1], exigeProtocolo: v[2] })), status: RF_STATUS });
    if (b.acao === "listar") {
      const q = b.aba === "todas" ? db.collection("crmReclamacoes") : db.collection("crmReclamacoes").where("aberta", "==", true);
      const l = (await q.get()).docs.map((d) => rfResumo({ id: d.id, ...d.data() })).sort((a, c) => (a.vencida === c.vencida ? 0 : a.vencida ? -1 : 1) || String(a.prazoEm).localeCompare(String(c.prazoEm)) || c.criadoEm - a.criadoEm).slice(0, 300);
      return res.json({ ok: true, lista: l });
    }
    if (b.acao === "ver") {
      const { r } = await rfDoc(b.id);
      return res.json({ ok: true, reclamacao: { ...rfResumo(r), telefone: r.telefone || "", relato: r.relato || "", resposta: r.resposta || "", resultado: r.resultado || "", historico: r.historico || [] } });
    }
    if (b.acao === "criar") return res.json(await rfCriar(eu, b));
    const { r } = await rfDoc(b.id);
    if (b.acao === "assumir") {
      if (!RF_ABERTAS.includes(r.status)) throw ccErro("Esta reclamação já foi encerrada.");
      await rfMudar(eu, r.id, { responsavel: { uid: eu.uid, nome: eu.nome || "" }, status: r.status === "ABERTA" ? "EM_ANALISE" : r.status }, "Assumiu a reclamação");
      return res.json({ ok: true });
    }
    if (b.acao === "anotar") {
      const t = ccTxt(b.texto, 2e3);
      if (t.length < 3) throw ccErro("Escreva o andamento.");
      await rfMudar(eu, r.id, r.status === "ABERTA" ? { status: "EM_ANALISE" } : {}, "Registrou andamento", t);
      return res.json({ ok: true });
    }
    if (b.acao === "prazo") {
      if (!["ABERTA", "EM_ANALISE"].includes(r.status)) throw ccErro("O prazo só muda antes da resposta.");
      const p = rfData(b.prazoEm), mot = ccTxt(b.motivo, 300);
      if (!p || p < (r.recebidaEm || "")) throw ccErro("Informe um prazo válido.");
      if (mot.length < 5) throw ccErro("Diga por que o prazo mudou (ex.: prorrogação concedida pelo Procon).");
      await rfMudar(eu, r.id, { prazoEm: p, avisoPrazoEm: null, avisoVencidoEm: null }, "Mudou o prazo", `De ${r.prazoEm} para ${p}: ${mot}`);
      return res.json({ ok: true });
    }
    if (b.acao === "responder") {
      if (!["ABERTA", "EM_ANALISE"].includes(r.status)) throw ccErro("Esta reclamação já foi respondida ou encerrada.");
      const t = ccTxt(b.texto, 6e3);
      if (t.length < 15) throw ccErro("Copie a resposta que foi enviada na plataforma (pelo menos 15 letras).");
      const h = ccHoje();
      await rfMudar(eu, r.id, { status: "RESPONDIDA", resposta: t, respondidaEm: Date.now(), respondidaPor: eu.nome || "", noPrazo: !r.prazoEm || h <= r.prazoEm }, "Registrou a resposta", t.slice(0, 300));
      return res.json({ ok: true, noPrazo: !r.prazoEm || h <= r.prazoEm });
    }
    if (b.acao === "encerrar") {
      if (!RF_ABERTAS.includes(r.status)) throw ccErro("Esta reclamação já foi encerrada.");
      const resultado = ["RESOLVIDA", "NAO_RESOLVIDA"].includes(b.resultado) ? b.resultado : "";
      if (!resultado) throw ccErro("Escolha se foi resolvida ou não.");
      await rfMudar(eu, r.id, { status: resultado, resultado: ccTxt(b.texto, 2e3), encerradaEm: Date.now(), encerradaPor: eu.nome || "" }, "Encerrou a reclamação", `${RF_STATUS[resultado]}${b.texto ? ": " + ccTxt(b.texto, 300) : ""}`);
      return res.json({ ok: true });
    }
    if (b.acao === "reabrir") {
      if (eu.role !== "DONO") throw ccErro("Só o dono reabre uma reclamação encerrada.", 403);
      if (RF_ABERTAS.includes(r.status)) throw ccErro("Esta reclamação já está aberta.");
      const t = ccTxt(b.texto, 1e3);
      if (t.length < 5) throw ccErro("Diga por que está reabrindo.");
      await rfMudar(eu, r.id, { status: r.resposta ? "RESPONDIDA" : "EM_ANALISE", encerradaEm: null }, "Reabriu a reclamação", t);
      return res.json({ ok: true });
    }
    throw ccErro("Ação inválida");
  } catch (e) {
    if (!e.status) console.error("crm-reclamacoes", e.message);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : "Não foi possível concluir agora." });
  }
}

// Fase 5: registro das integracoes recebidas (so dados tecnicos: rota, acao, versao da assinatura, resultado; nenhum dado pessoal).
// Falha vira um documento em integracaoEventos (guardado 30 dias); sucesso so atualiza plataforma/integracoes (uma gravacao).
async function registrarIntegracao(ev) {
  const em = Date.now();
  if (ev.ok) return db.collection("plataforma").doc("integracoes").set({ [ev.rota.replace(/[^a-z0-9]/gi, "_")]: { ultimoOk: em, versao: ev.versao, origem: ev.origem } }, { merge: true });
  return db.collection("integracaoEventos").add({ ...ev, em, expiraEm: new Date(em + 30 * 864e5) });
}
function comRegistro(rota, origem, fn) {
  return async (req, res) => {
    if (req.method !== "POST") return fn(req, res);
    let st = 200, msg = "";
    const st0 = res.status, js0 = res.json, t0 = Date.now();
    res.status = (n) => {
      st = n;
      return st0.call(res, n);
    };
    res.json = (o) => {
      if (o && o.erro) msg = String(o.erro).slice(0, 160);
      else if (o && o.repetido) msg = "Mensagem repetida ignorada";
      return js0.call(res, o);
    };
    try {
      await fn(req, res);
    } catch (e) {
      st = e.status || 500;
      msg = String(e.message || e).slice(0, 160);
      throw e;
    } finally {
      const ok = st < 400;
      if (!ok && req.integracao?.id && !req.integracao.repetida) await db.collection("integracaoIds").doc(req.integracao.id).delete().catch(() => null);
      await registrarIntegracao({ direcao: "ENTRADA", origem, rota, acao: String(req.body?.acao || "").replace(/[^\w-]/g, "").slice(0, 30), versao: req.integracao?.versao || 0, status: st, ok, msg, ms: Date.now() - t0 }).catch(() => null);
    }
  };
}
// api/lgpd.js — fase 7 (auditoria 12/12/2026): direitos do titular (LGPD art. 18) e prazos de guarda.
// copia: cópia completa dos dados de um CPF (cadastro, contratos, pedidos, ouvidoria, pré-análises, consultas de crédito
// e aparelhos, sem assinatura, texto do contrato nem as fotos), feita pelo servidor e registrada no log.
// apagarBiometria: apaga fotos do documento, comprovantes, selfie e quadros da prova de vida de contratos ENCERRADOS.
// Rotina da noite: apaga as consultas de crédito vencidas (expiraEm) e, só se a Wevellen definir um prazo em dias,
// a biometria dos contratos encerrados há mais tempo que esse prazo. Prazo 0 = desligado (padrão).
var LGPD_PADRAO = { biometriaDias: 0, prazoPedidoDias: 15 };
var LGPD_FIM = ["QUITADA", "CANCELADA", "RETOMADA", "REPROVADA"];
var LGPD_FOTOS = ["frente", "verso", "selfie", "foto", "vidaQuadros", "comprRenda", "comprEndereco", "fotos"];
function lgpdErro(m, s = 400) {
  return Object.assign(new Error(m), { status: s });
}
function lgpdCpf(x) {
  const c = String(x || "").replace(/\D/g, "");
  if (c.length !== 11) throw lgpdErro("CPF inv\xE1lido");
  return c;
}
function lgpdFimEm(v) {
  return Math.max(...["quitadoEm", "canceladaEm", "canceladoEm", "reprovadoEm", "retomadoEm"].map((k) => Number(v[k]) || 0));
}
function lgpdTemFoto(d) {
  return LGPD_FOTOS.some((k) => Array.isArray(d[k]) ? d[k].length > 0 : !!d[k]);
}
function lgpdSemFotos(d) {
  const o = {};
  for (const [k, x] of Object.entries(d || {})) if (!LGPD_FOTOS.includes(k) && !(typeof x === "string" && x.startsWith("data:"))) o[k] = x;
  return o;
}
async function lgpdLista(col, campo, valor) {
  return (await db.collection(col).where(campo, "==", valor).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
}
async function lgpdCopia(cpf, por) {
  const cfg = await config();
  const vendas = await lgpdLista("vendas", "clienteCpf", cpf);
  const cadastro = (await db.collection("clientes").doc(cpf).get()).data() || null;
  if (!vendas.length && !cadastro) throw lgpdErro("Nenhum dado encontrado para este CPF", 404);
  const contratos = vendas.map(({ assinatura, contratoTexto, ...r }) => lgpdSemFotos(r));
  const pedidos = [], docs = [], aparelhos = [];
  for (const v of vendas) {
    for (const p of await lgpdLista("pedidos", "vendaId", v.id)) pedidos.push(lgpdSemFotos(p));
    for (const d of await lgpdLista("docs", "vendaId", v.id)) docs.push({ vendaId: v.id, tipo: d.tipo || "CADASTRO", fotosGuardadas: lgpdTemFoto(d), ...d.apagadoEm ? { apagadoEm: d.apagadoEm } : {} });
    if (v.aparelhoToken) {
      const a = (await db.collection("aparelhos").doc(v.aparelhoToken).get()).data();
      if (a) aparelhos.push({ vendaId: v.id, marca: a.marca || v.marca || "", modelo: a.modelo || v.modelo || "", imei: a.imei || v.imei || "", modo: a.modo || "", ultimoContato: a.ultimoContato || a.vistoEm || null });
    }
  }
  const ouvidoria = (await lgpdLista("ouvidoria", "cpf", cpf)).map(lgpdSemFotos);
  const preanalises = (await lgpdLista("preanalises", "cpf", cpf)).map(lgpdSemFotos);
  const consultas = (await lgpdLista("consultasCredito", "cpf", cpf)).map(({ expiraEm, ...c }) => ({ ...c, guardadaAte: expiraEm instanceof Date ? expiraEm.toISOString() : expiraEm || null }));
  const nome = cadastro?.nome || vendas[0]?.clienteNome || "";
  await db.collection("logs").add({ em: Date.now(), acao: "C\xF3pia LGPD gerada pelo servidor", alvo: cpf, det: `${contratos.length} contrato(s)`, por: por.nome || por.role });
  return {
    geradoEm: (/* @__PURE__ */ new Date()).toISOString(),
    controlador: cfg.empresa || {},
    encarregado: cfg.lgpd?.encarregado || null,
    titular: { nome, cpf },
    cadastro: cadastro ? lgpdSemFotos(cadastro) : null,
    contratos,
    pedidos,
    ouvidoria,
    preanalises,
    consultasDeCredito: consultas,
    aparelhos,
    documentosEBiometria: docs,
    observacao: "As fotos do documento, os comprovantes e a biometria facial n\xE3o v\xE3o neste arquivo: ficam guardados com acesso restrito e podem ser enviados separadamente se o titular pedir."
  };
}
async function lgpdApagarFotos(vendaId, porNome) {
  const v = (await db.collection("vendas").doc(vendaId).get()).data();
  if (!v) throw lgpdErro("contrato n\xE3o encontrado", 404);
  if (!LGPD_FIM.includes(v.status)) throw lgpdErro("O contrato ainda est\xE1 ativo: as fotos e a biometria precisam ser mantidas enquanto ele durar.");
  const agora = Date.now(), limpo = Object.fromEntries(LGPD_FOTOS.map((k) => [k, k === "fotos" || k === "vidaQuadros" ? [] : ""]));
  const ds = await lgpdLista("docs", "vendaId", vendaId);
  for (const d of ds) if (lgpdTemFoto(d)) await db.collection("docs").doc(d.id).set({ ...limpo, apagadoEm: agora, apagadoPor: porNome }, { merge: true });
  let selfieApp = false;
  if (v.aparelhoToken) {
    const s = await db.collection("selfiesApp").doc(v.aparelhoToken).get();
    if (s.exists && s.data().foto) {
      await db.collection("selfiesApp").doc(v.aparelhoToken).set({ foto: "", apagadoEm: agora }, { merge: true });
      selfieApp = true;
    }
  }
  await db.collection("vendas").doc(vendaId).set({ biometriaApagadaEm: agora }, { merge: true });
  await db.collection("logs").add({ em: agora, acao: "Fotos e biometria apagadas (LGPD)", alvo: vendaId, det: `${ds.length} documento(s)${selfieApp ? " e a selfie do app" : ""}`, por: porNome });
  return { documentos: ds.length, selfieApp };
}
async function lgpdRotina(cfg) {
  const r = { consultasApagadas: 0, biometriasApagadas: 0, pedidosAtrasados: 0 };
  const velhas = (await db.collection("consultasCredito").where("expiraEm", "<", /* @__PURE__ */ new Date()).limit(300).get()).docs;
  for (const d of velhas) {
    await d.ref.delete();
    r.consultasApagadas++;
  }
  try {
    const fotos = (await db.collection("metasDiario").where("expiraEm", "<", /* @__PURE__ */ new Date()).limit(300).get()).docs;
    for (const d of fotos) await d.ref.delete();
    r.metasFotosApagadas = fotos.length;
  } catch (e) {
    console.error("metas-fotos", e.message);
  }
  const L = { ...LGPD_PADRAO, ...cfg.lgpd || {} }, dias = Number(L.biometriaDias) || 0;
  if (dias > 0) {
    const limite = Date.now() - dias * 864e5;
    for (const st of LGPD_FIM) {
      if (r.biometriasApagadas >= 40) break;
      const vs = (await db.collection("vendas").where("status", "==", st).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      for (const v of vs) {
        if (r.biometriasApagadas >= 40) break;
        const fim = lgpdFimEm(v);
        if (v.biometriaApagadaEm || !fim || fim > limite) continue;
        try {
          await lgpdApagarFotos(v.id, "Rotina LGPD (prazo de " + dias + " dias)");
          r.biometriasApagadas++;
        } catch (e) {
          console.warn("lgpd biometria", v.id, e.message);
        }
      }
    }
  }
  const prazo = (Number(L.prazoPedidoDias) || 15) * 864e5;
  for (const tipo of ["LGPD_COPIA", "LGPD_EXCLUSAO"]) r.pedidosAtrasados += (await lgpdLista("pedidos", "tipo", tipo)).filter((p) => p.status === "ABERTO" && (p.criadoEm || 0) < Date.now() - prazo).length;
  return r;
}
async function handlerLgpd(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  try {
    const b = req.body || {}, acao = String(b.acao || "");
    if (acao === "copia") {
      const eu = await exigirEquipe(req, ["DONO", "FINANCEIRO"]);
      let cpf = b.cpf;
      if (!cpf && b.pedidoId) {
        const p = (await db.collection("pedidos").doc(String(b.pedidoId)).get()).data();
        const v = p?.vendaId ? (await db.collection("vendas").doc(p.vendaId).get()).data() : null;
        cpf = v?.clienteCpf;
      }
      return res.status(200).json(await lgpdCopia(lgpdCpf(cpf), eu));
    }
    if (acao === "apagarBiometria") {
      const eu = await exigirEquipe(req, ["DONO"]);
      let vendaId = String(b.vendaId || "");
      if (!vendaId && b.pedidoId) vendaId = (await db.collection("pedidos").doc(String(b.pedidoId)).get()).data()?.vendaId || "";
      if (!vendaId) throw lgpdErro("contrato n\xE3o informado");
      return res.status(200).json({ ok: true, ...await lgpdApagarFotos(vendaId, eu.nome || "Dono") });
    }
    if (acao === "status") {
      await exigirEquipe(req, ["DONO"]);
      const cfg = await config();
      return res.status(200).json({ config: { ...LGPD_PADRAO, ...cfg.lgpd || {} } });
    }
    throw lgpdErro("a\xE7\xE3o desconhecida");
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

var ROTAS = { "crm-historico": crmHistorico, "crm-lojas": crmLojas, "crm-clientes": crmClientes, "crm-reclamacoes": crmReclamacoes, "email-atendimento": handler32, religar: handler40, "notebook-auto": handler41, "contato-codigo": handler2, "comercial-cliente": comercialCliente, mfa: handler3, conciliar: handler42, "guia-feedback": guiaFeedback, "nexum-pay": comRegistro("nexum-pay", "NEXUM PAY", handler11), "datacon-metas": comRegistro("datacon-metas", "DATACON", handler34), "datacon-suporte": comRegistro("datacon-suporte", "DATACON", handler35), comercial: handler4, envio: handlerEnvio, "assistente-dono": handler38, "venda-acoes": handler39, "ia-proxy": handlerIaProxy, metas: handler19, atendimento: handler36, localizar: handler37, "ajuda-artigos": ajudaArtigos, credito: handlerCredito, lgpd: handlerLgpd, "avisar-dono": handler33, equipe: handler17, ia: handler8, emprestimo: handler9, "crm-ia": handler18, ouvidoria: handler31, ios: handler28, codigo, acordo, instalacao: handler15, "cliente-app": async (req, res) => {
  if (req.method === "POST" && ["promessa", "prazo", "liberar", "recompra"].includes(req.body?.acao) && await stClienteBloqueado(req.body?.token)) {
    cors(req, res);
    return res.status(403).json({ erro: "Este atendimento pelo app est\xE1 indispon\xEDvel para o seu cadastro. Fale com a loja." });
  }
  return handler27(req, res);
}, "suporte-tecnico": handlerSuporteTecnico, pix: handler, loja: handler5, "pix-automatico": handler6, "asaas-webhook": handler13, assistente: handler14, avisos: handler20, nf: handler21, assinatura: handler22, "zapsign-webhook": handler23, preanalise: handler7, credenciamento: handler24, push: handler25, saas: handler12, motor: handler16, repasse: handler10, remota: handler26, "remover-codigo": handler29, lead: handler30 };
function carregarEnv(env2) {
  globalThis.process = globalThis.process || { env: {} };
  globalThis.process.env = globalThis.process.env || {};
  for (const [k, v] of Object.entries(env2 || {})) if (typeof v === "string") globalThis.process.env[k] = v;
  globalThis.__ligacoes = env2 || {};
}
async function atender(request) {
  const url = new URL(request.url), nome = url.pathname.replace(/^\/api\//, "").replace(/\/$/, "");
  if (url.pathname === "/" || url.pathname === "/api") return new Response("NexumCell: servidor no ar \u2714", { headers: { "content-type": "text/plain; charset=utf-8" } });
  const fn = ROTAS[nome];
  if (!fn) return new Response(JSON.stringify({ erro: "rota n\xE3o existe" }), { status: 404, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  const headers = {};
  request.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v;
  });
  let body = {}, rawBody;
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    const t = await request.text();
    rawBody = t;
    try {
      body = t ? JSON.parse(t) : {};
    } catch (e) {
      body = {};
    }
  }
  const req = { method: request.method, headers, body, rawBody, query: Object.fromEntries(url.searchParams), url: url.pathname + url.search };
  let status = 200, saida2 = null, feito = false;
  const h = new Headers();
  const res = {
    setHeader: (k, v) => {
      h.set(k, v);
      return res;
    },
    status: (n) => {
      status = n;
      return res;
    },
    json: (o) => {
      h.set("content-type", "application/json; charset=utf-8");
      saida2 = JSON.stringify(o);
      feito = true;
      return res;
    },
    send: (t) => {
      saida2 = t;
      feito = true;
      return res;
    },
    end: (t) => {
      if (t !== void 0) saida2 = t;
      feito = true;
      return res;
    }
  };
  await fn(req, res);
  if (!feito) status = status || 204;
  return new Response(status === 204 ? null : saida2, { status, headers: h });
}
var index_default = {
  async fetch(request, env2) {
    carregarEnv(env2);
    try {
      const resp = await atender(request);
      if (resp.status >= 500) await stContarErroHttp(new URL(request.url).pathname.replace(/^\/api\//, ""));
      return resp;
    } catch (e) {
      console.error(e);
      return new Response(JSON.stringify({ erro: e.message }), { status: e.status || 500, headers: { "content-type": "application/json" } });
    }
  },
  async scheduled(event, env2, ctx) {
    carregarEnv(env2);
    const qual = event.cron === (env2.CRON_NOITE || "0 22 * * *") ? "noite" : ["*/15 * * * *", "0 * * * *", env2.CRON_HORA].includes(event.cron) ? "hora" : "manha";
    const t = new Date(event.scheduledTime || Date.now()), manhaJunto = qual === "hora" && event.cron === "*/15 * * * *" && t.getUTCHours() === 12 && t.getUTCMinutes() < 45;
    const rodar = (q) => rotinas(q).then((r) => console.log("rotina", q, JSON.stringify(r))).catch((e) => console.error("rotina", q, e));
    ctx.waitUntil(manhaJunto ? rodar("manha").then(() => rodar("hora")) : rodar(qual));
    if (qual !== "noite") ctx.waitUntil(stRotina(manhaJunto ? "manha" : qual).then((r) => console.log("suporte-tecnico", JSON.stringify(r))).catch((e) => console.error("suporte-tecnico", e)));
  }
};
export {
  index_default as default
};
