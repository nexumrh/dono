// Verificação em duas etapas da equipe NexumCell (Dono, Financeiro, SOLUTION e Comercial).
// Depois da senha, o portal/CRM pede um código de 6 dígitos mandado por e-mail. A sessão aprovada fica presa ao
// "auth_time" do login (outro login, mesmo com a senha certa, pede código de novo) e vale por 30 dias.
// As regras do Firestore (função mfaOk) e o servidor (exigirEquipe) só aceitam esses perfis com a sessão aprovada.
// POST /api/mfa  (Authorization: Bearer <idToken>)
//   {acao:'status'}            → { precisa, ok, email }
//   {acao:'enviar'}            → manda o código por e-mail (1 por minuto, no máximo 6 por hora)
//   {acao:'verificar', codigo} → aprova esta sessão (5 tentativas por código, vale 10 minutos)
// Emergência (e-mail fora do ar): no Cloudflare, variável MFA_DESLIGADO=1 aprova sozinho (desligue depois).
import { db, auth, cors } from './_base.js';
import { enviarEmail, moldura } from './_brevo.js';

export const PERFIS_MFA = ['DONO', 'FINANCEIRO', 'SUPORTE', 'COMERCIAL'];
const DIAS = 30;
const erro = (m, s = 400) => Object.assign(new Error(m), { status: s });
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const mascara = (e) => String(e || '').replace(/^(.{2})[^@]*(@.*)$/, '$1***$2');

export async function perfilDe(u) {
  const dono = String(u.email || '').toLowerCase() === String(process.env.DONO_EMAIL || '').toLowerCase() && !!u.email;
  const me = (await db.collection('users').doc(u.uid).get()).data() || {};
  return { role: dono ? 'DONO' : me.role || '', me };
}
// true quando a sessão deste token já passou pelo código (ou o perfil não precisa)
export async function sessaoAprovada(u, role) {
  if (!PERFIS_MFA.includes(role) || process.env.MFA_DESLIGADO === '1') return true;
  const d = (await db.collection('mfa').doc(u.uid).get()).data() || {};
  return (d.sessoes || []).includes(Number(u.auth_time));
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const idt = String(req.headers.authorization || '').replace('Bearer ', '');
    let u; try { u = await auth.verifyIdToken(idt); } catch (e) { throw erro('Entre de novo.', 401); }
    const { role, me } = await perfilDe(u), b = req.body || {}, ref = db.collection('mfa').doc(u.uid), agora = Date.now(), at = Number(u.auth_time);
    if (!PERFIS_MFA.includes(role)) return res.status(200).json({ ok: true, precisa: false });
    const d = (await ref.get()).data() || {};
    // tira as sessões aprovadas há mais de 30 dias
    const em = Object.fromEntries(Object.entries(d.em || {}).filter(([, t]) => agora - t < DIAS * 864e5));
    const sessoes = (d.sessoes || []).filter((s) => em[s]);
    const aprovar = async (por) => { em[at] = agora; const ss = [...new Set([...sessoes, at])].sort((x, y) => em[y] - em[x]).slice(0, 8);
      for (const k of Object.keys(em)) if (!ss.includes(Number(k))) delete em[k];
      await ref.set({ sessoes: ss, em, codigo: null, ultimoOk: agora, ultimoPor: por }, { merge: true });
      await db.collection('logs').add({ em: agora, uid: u.uid, nome: me.nome || u.email || '', role, acao: 'Entrou com verificação em duas etapas', alvo: u.uid, detalhe: por }).catch(() => {}); };
    const email = me.email || u.email || '';
    if (b.acao === 'status') {
      if (process.env.MFA_DESLIGADO === '1' && !sessoes.includes(at)) await aprovar('emergência (MFA_DESLIGADO)');
      return res.status(200).json({ ok: process.env.MFA_DESLIGADO === '1' || sessoes.includes(at), precisa: true, email: mascara(email) });
    }
    if (b.acao === 'enviar') {
      const env = (d.envios || []).filter((t) => agora - t < 36e5);
      if (env.length && agora - env[env.length - 1] < 60e3) throw erro('Espere 1 minuto para pedir outro código.', 429);
      if (env.length >= 6) throw erro('Muitos códigos pedidos. Tente de novo daqui a 1 hora.', 429);
      if (!email) throw erro('Seu cadastro está sem e-mail. Peça ao Dono para colocar.');
      const n = new Uint32Array(1); crypto.getRandomValues(n); const cod = String(n[0] % 1e6).padStart(6, '0');
      await ref.set({ codigo: { hash: await sha(u.uid + ':' + cod), ate: agora + 10 * 60e3, tentativas: 0, authTime: at }, envios: [...env, agora], sessoes, em }, { merge: true });
      await enviarEmail({ para: email, assunto: `Seu código de acesso NexumCell: ${cod}`, html: moldura('Código de acesso',
        `Seu código para entrar no sistema NexumCell é:\n\n${cod}\n\nEle vale por 10 minutos. Se não foi você que tentou entrar, troque a sua senha agora e avise o Dono.`) });
      return res.status(200).json({ ok: true, email: mascara(email) });
    }
    if (b.acao === 'verificar') {
      const c = d.codigo; if (!c || agora > c.ate) throw erro('Código vencido. Peça outro.', 410);
      if (c.authTime !== at) throw erro('Peça um código novo neste aparelho.', 409);
      if (c.tentativas >= 5) throw erro('Muitas tentativas. Peça outro código.', 429);
      if (await sha(u.uid + ':' + String(b.codigo || '').replace(/\D/g, '')) !== c.hash) {
        await ref.set({ codigo: { ...c, tentativas: c.tentativas + 1 } }, { merge: true });
        if (c.tentativas + 1 >= 3) await db.collection('logs').add({ em: agora, uid: u.uid, nome: me.nome || u.email || '', role, acao: 'Código de acesso errado várias vezes', alvo: u.uid, detalhe: `${c.tentativas + 1} tentativas` }).catch(() => {});
        throw erro(`Código errado. Restam ${4 - c.tentativas} tentativa(s).`, 401);
      }
      await aprovar('código por e-mail');
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'sairTodos') { await ref.set({ sessoes: [], em: {} }, { merge: true }); return res.status(200).json({ ok: true }); }
    throw erro('ação desconhecida');
  } catch (e) { return res.status(e.status || 500).json({ erro: e.message }); }
}
