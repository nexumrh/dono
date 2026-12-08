// Verificação em duas etapas da equipe NexumCell (Dono, Financeiro, SOLUTION e Comercial) com o Google Authenticator.
// 1º acesso: código por e-mail (prova que é a pessoa) → cadastra o Google Authenticator (QR Code) → confirma um código do app.
// Depois: a cada login novo, código de 6 dígitos do Google Authenticator (TOTP, 30 s).
// A sessão aprovada fica presa ao "auth_time" do login e vale por 30 dias. As regras do Firestore (mfaOk) e o servidor
// (exigirEquipe) só aceitam esses perfis com a sessão aprovada.
// POST /api/mfa  (Authorization: Bearer <idToken>)
//   {acao:'status'}               → { precisa, ok, totp, email }
//   {acao:'enviar'}               → código por e-mail (só no cadastro do app; 1 por minuto, até 6 por hora)
//   {acao:'verificar', codigo}    → confere o código do e-mail e libera o cadastro do app (15 min)
//   {acao:'totpNovo'}             → segredo + link otpauth:// para o QR Code (depois do e-mail)
//   {acao:'totpAtivar', codigo}   → confirma o primeiro código do app e aprova a sessão
//   {acao:'totp', codigo}         → login com o código do app (5 erros seguidos = espera 15 min)
//   {acao:'resetar', uid}         → Dono: apaga o autenticador de alguém da equipe (celular perdido/trocado)
// Emergência: no Cloudflare, variável MFA_DESLIGADO=1 aprova sozinho (use só se o Dono perder o celular; apague depois).
import { db, auth, cors } from './_base.js';
import { enviarEmail, moldura } from './_brevo.js';

export const PERFIS_MFA = ['DONO', 'FINANCEIRO', 'SUPORTE', 'COMERCIAL'];
const DIAS = 30, EMISSOR = 'NexumCell';
const erro = (m, s = 400) => Object.assign(new Error(m), { status: s });
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const mascara = (e) => String(e || '').replace(/^(.{2})[^@]*(@.*)$/, '$1***$2');
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = (bytes) => { let bits = '', out = ''; for (const b of bytes) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]; return out; };
const b32dec = (s) => { let bits = ''; for (const c of String(s).replace(/=+$/, '').toUpperCase()) { const v = B32.indexOf(c); if (v < 0) continue; bits += v.toString(2).padStart(5, '0'); } const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return new Uint8Array(out); };
export async function totpCodigo(segredo, passo) {
  const key = await crypto.subtle.importKey('raw', b32dec(segredo), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new ArrayBuffer(8), dv = new DataView(msg); dv.setUint32(0, Math.floor(passo / 2 ** 32)); dv.setUint32(4, passo >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg)), o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
// aceita o código do passo atual e de 1 passo antes/depois (relógio do celular um pouco errado); devolve o passo usado
async function totpConfere(segredo, codigo, ultimoPasso = 0) {
  const c = String(codigo || '').replace(/\D/g, ''); if (c.length !== 6) return 0;
  const agora = Math.floor(Date.now() / 30000);
  for (const p of [agora, agora - 1, agora + 1]) if (p > ultimoPasso && (await totpCodigo(segredo, p)) === c) return p;
  return 0;
}

export async function perfilDe(u) {
  const dono = !!u.email && String(u.email).toLowerCase() === String(process.env.DONO_EMAIL || '').toLowerCase();
  const me = (await db.collection('users').doc(u.uid).get()).data() || {};
  return { role: dono ? 'DONO' : me.role || '', me };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const idt = String(req.headers.authorization || '').replace('Bearer ', '');
    let u; try { u = await auth.verifyIdToken(idt); } catch (e) { throw erro('Entre de novo.', 401); }
    const { role, me } = await perfilDe(u), b = req.body || {}, ref = db.collection('mfa').doc(u.uid), agora = Date.now(), at = Number(u.auth_time);
    if (!PERFIS_MFA.includes(role)) return res.status(200).json({ ok: true, precisa: false });
    const d = (await ref.get()).data() || {}, nome = me.nome || u.email || '';
    const em = Object.fromEntries(Object.entries(d.em || {}).filter(([, t]) => agora - t < DIAS * 864e5));
    const sessoes = (d.sessoes || []).filter((s) => em[s]), aprovada = sessoes.includes(at);
    const log = (acao, detalhe) => db.collection('logs').add({ em: agora, uid: u.uid, nome, role, acao, alvo: u.uid, detalhe }).catch(() => {});
    const aprovar = async (por, extra = {}) => { em[at] = agora; const ss = [...new Set([...sessoes, at])].sort((x, y) => em[y] - em[x]).slice(0, 8);
      for (const k of Object.keys(em)) if (!ss.includes(Number(k))) delete em[k];
      await ref.set({ sessoes: ss, em, codigo: null, ultimoOk: agora, ultimoPor: por, ...extra }, { merge: true }); await log('Entrou com verificação em duas etapas', por); };
    const email = me.email || u.email || '', temTotp = !!d.totp?.ativo;
    const emailOk = d.emailOk && d.emailOk.authTime === at && agora - d.emailOk.em < 15 * 60e3;

    if (b.acao === 'status') {
      if (process.env.MFA_DESLIGADO === '1' && !aprovada) await aprovar('emergência (MFA_DESLIGADO)');
      return res.status(200).json({ ok: process.env.MFA_DESLIGADO === '1' || aprovada, precisa: true, totp: temTotp, emailOk: !!emailOk, email: mascara(email) });
    }
    if (b.acao === 'enviar') {
      if (temTotp) throw erro('Use o código do Google Authenticator. Se perdeu o celular, peça ao Dono para redefinir.', 409);
      const env = (d.envios || []).filter((t) => agora - t < 36e5);
      if (env.length && agora - env[env.length - 1] < 60e3) throw erro('Espere 1 minuto para pedir outro código.', 429);
      if (env.length >= 6) throw erro('Muitos códigos pedidos. Tente de novo daqui a 1 hora.', 429);
      if (!email) throw erro('Seu cadastro está sem e-mail. Peça ao Dono para colocar.');
      const n = new Uint32Array(1); crypto.getRandomValues(n); const cod = String(n[0] % 1e6).padStart(6, '0');
      await ref.set({ codigo: { hash: await sha(u.uid + ':' + cod), ate: agora + 10 * 60e3, tentativas: 0, authTime: at }, envios: [...env, agora] }, { merge: true });
      await enviarEmail({ para: email, assunto: `Seu código de acesso NexumCell: ${cod}`, html: moldura('Código de acesso',
        `Seu código para ativar a verificação em duas etapas no sistema NexumCell é:\n\n${cod}\n\nEle vale por 10 minutos. Se não foi você, troque a sua senha agora e avise o Dono.`) });
      return res.status(200).json({ ok: true, email: mascara(email) });
    }
    if (b.acao === 'verificar') {
      if (temTotp) throw erro('Use o código do Google Authenticator.', 409);
      const c = d.codigo; if (!c || agora > c.ate) throw erro('Código vencido. Peça outro.', 410);
      if (c.authTime !== at) throw erro('Peça um código novo neste aparelho.', 409);
      if (c.tentativas >= 5) throw erro('Muitas tentativas. Peça outro código.', 429);
      if (await sha(u.uid + ':' + String(b.codigo || '').replace(/\D/g, '')) !== c.hash) {
        await ref.set({ codigo: { ...c, tentativas: c.tentativas + 1 } }, { merge: true });
        if (c.tentativas + 1 >= 3) await log('Código de acesso errado várias vezes', `${c.tentativas + 1} tentativas (e-mail)`);
        throw erro(`Código errado. Restam ${4 - c.tentativas} tentativa(s).`, 401);
      }
      await ref.set({ codigo: null, emailOk: { authTime: at, em: agora } }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'totpNovo') {
      if (temTotp) throw erro('O Google Authenticator já está ativo nesta conta.', 409);
      if (!emailOk) throw erro('Confirme primeiro o código enviado ao seu e-mail.', 403);
      const seg = d.totpPendente?.authTime === at && d.totpPendente.segredo ? d.totpPendente.segredo : b32enc(crypto.getRandomValues(new Uint8Array(20)));
      await ref.set({ totpPendente: { segredo: seg, authTime: at, em: agora } }, { merge: true });
      const conta = encodeURIComponent(`${EMISSOR}:${email || nome}`);
      return res.status(200).json({ ok: true, segredo: seg.replace(/(.{4})/g, '$1 ').trim(), uri: `otpauth://totp/${conta}?secret=${seg}&issuer=${EMISSOR}&algorithm=SHA1&digits=6&period=30` });
    }
    if (b.acao === 'totpAtivar') {
      const pend = d.totpPendente; if (!emailOk || !pend || pend.authTime !== at) throw erro('Comece de novo o cadastro do Google Authenticator.', 409);
      const passo = await totpConfere(pend.segredo, b.codigo); if (!passo) throw erro('Código não confere. Veja se o relógio do celular está na hora certa e digite o código atual do app.', 401);
      await aprovar('Google Authenticator (cadastro)', { totp: { ativo: true, segredo: pend.segredo, ativadoEm: agora, ultimoPasso: passo, erros: 0 }, totpPendente: null, emailOk: null });
      await log('Ativou o Google Authenticator', '');
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'totp') {
      if (!temTotp) throw erro('O Google Authenticator ainda não foi cadastrado.', 409);
      const tt = d.totp; if (tt.bloqueadoAte && agora < tt.bloqueadoAte) throw erro(`Muitos códigos errados. Tente de novo em ${Math.ceil((tt.bloqueadoAte - agora) / 60e3)} min.`, 429);
      const passo = await totpConfere(tt.segredo, b.codigo, tt.ultimoPasso || 0);
      if (!passo) { const e2 = (tt.erros || 0) + 1, bloq = e2 >= 5 ? agora + 15 * 60e3 : null; await ref.set({ totp: { ...tt, erros: bloq ? 0 : e2, bloqueadoAte: bloq } }, { merge: true });
        if (e2 >= 3) await log('Código do Google Authenticator errado várias vezes', `${e2} erros${bloq ? ' · bloqueado 15 min' : ''}`);
        throw erro(bloq ? 'Muitos códigos errados. Aguarde 15 minutos.' : 'Código incorreto ou já usado. Digite o código que aparece agora no app.', 401); }
      await aprovar('Google Authenticator', { totp: { ...tt, ultimoPasso: passo, erros: 0, bloqueadoAte: null } });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'resetar') {
      if (role !== 'DONO' || !aprovada) throw erro('Só o Dono, já verificado, redefine o autenticador.', 403);
      const alvo = String(b.uid || ''); if (!alvo) throw erro('Escolha a pessoa.');
      await db.collection('mfa').doc(alvo).set({ totp: null, totpPendente: null, sessoes: [], em: {}, resetadoEm: agora, resetadoPor: nome }, { merge: true });
      await db.collection('logs').add({ em: agora, uid: u.uid, nome, role, acao: 'Redefiniu o Google Authenticator', alvo, detalhe: String(b.nome || '') }).catch(() => {});
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'sairTodos') { await ref.set({ sessoes: [], em: {} }, { merge: true }); return res.status(200).json({ ok: true }); }
    throw erro('ação desconhecida');
  } catch (e) { return res.status(e.status || 500).json({ erro: e.message }); }
}
