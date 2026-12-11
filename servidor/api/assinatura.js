// Assinatura do contrato com prova jurídica.
// 1) Carimbo do servidor (grátis, sempre ligado): quando o cliente assina pelo link, o portal do cliente chama
//    POST /api/assinatura {"acao":"carimbo","tk":".."} e o servidor grava IP, país, navegador, data e hora do servidor
//    e o hash SHA-256 do contrato assinado. Isso prova quando e de onde foi assinado (MP 2.200-2/2001, art. 10, §2º;
//    Lei 14.063/2020: assinatura eletrônica avançada quando há como identificar o signatário e detectar alteração).
// 2) ZapSign (opcional, pago por documento): POST {"acao":"zapsign","vendaId":".."} (equipe) cria o documento na ZapSign
//    com selfie + foto do documento do cliente e devolve o link de assinatura. A ZapSign guarda o PDF assinado com
//    trilha de auditoria e valida a assinatura. Variáveis: ZAPSIGN_TOKEN, ZAPSIGN_URL (sandbox ou produção).
//    POST {"acao":"zapsignArquivo","vendaId":".."} devolve o link (temporário, 60 min) do PDF assinado.
import { db, cors, exigirEquipe } from './_base.js';
import { enviarEmail, brevoLigado } from './_brevo.js';

const ZURL = () => (process.env.ZAPSIGN_URL || 'https://sandbox.api.zapsign.com.br/api/v1').replace(/\/$/, '');
export async function zapsign(caminho, opts = {}) {
  if (!process.env.ZAPSIGN_TOKEN) throw new Error('ZapSign não configurada (falta ZAPSIGN_TOKEN no servidor)');
  const r = await fetch(ZURL() + caminho, { ...opts, headers: { Authorization: 'Bearer ' + process.env.ZAPSIGN_TOKEN, 'Content-Type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('ZapSign ' + r.status + ': ' + (j.detail || j.message || JSON.stringify(j)));
  return j;
}
export async function sha256(txt) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// contrato em HTML → markdown simples (a ZapSign monta o PDF a partir do markdown)
export function htmlParaMarkdown(html) {
  return String(html || '')
    .replace(/<h[1-3][^>]*>(.*?)<\/h[1-3]>/gis, '\n## $1\n').replace(/<h4[^>]*>(.*?)<\/h4>/gis, '\n### $1\n')
    .replace(/<(b|strong)>(.*?)<\/\1>/gis, '**$2**').replace(/<li[^>]*>/gi, '\n- ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
const ipDo = (req) => String(req.headers['cf-connecting-ip'] || req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || '').trim();

// dez/2026: contrato assinado vai sozinho para o e-mail do cliente (uma vez por venda; reenvio só pela equipe)
const b64 = (txt) => { const u = new TextEncoder().encode(String(txt)); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const escC = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export async function enviarContratoEmail(vendaId, { forcar = false, por = 'Sistema' } = {}) {
  if (!brevoLigado()) return { enviado: false, motivo: 'e-mail não configurado no servidor' };
  const ref = db.collection('vendas').doc(String(vendaId || '')), v = (await ref.get()).data();
  if (!v) return { enviado: false, motivo: 'venda não encontrada' };
  const para = String(v.cliente?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) return { enviado: false, motivo: 'cliente sem e-mail cadastrado' };
  if (v.contratoEnviado?.em && !forcar) return { enviado: true, ja: true, para: v.contratoEnviado.para };
  if (!v.contratoTexto || !v.assinadoEm) return { enviado: false, motivo: 'contrato ainda não assinado' };
  const nome = String(v.clienteNome || v.cliente?.nome || '').split(' ')[0] || 'cliente';
  const dig = v.assinaturaDigital || {}, carimbo = v.carimboAssinatura || {};
  const corpo = /<[a-z][\s\S]*>/i.test(v.contratoTexto) ? v.contratoTexto : `<pre style="white-space:pre-wrap;font-family:Arial,sans-serif">${escC(v.contratoTexto)}</pre>`;
  const doc = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Contrato NexumCell nº ${escC(v.numero)}</title></head><body style="font-family:Arial,Helvetica,sans-serif;color:#1B2540;max-width:820px;margin:24px auto;padding:0 16px">${corpo}
<hr><p style="font-size:12px;color:#555">Assinado eletronicamente em ${escC(new Date(v.assinadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}${dig.codigo ? ' · código de verificação ' + escC(dig.codigo) : ''}${dig.hash ? ' · hash ' + escC(dig.hash) : ''}${carimbo.servidorData ? ' · carimbo do servidor ' + escC(carimbo.servidorData) : ''}.</p>
${v.assinatura && /^data:image\//.test(v.assinatura) ? `<p><img src="${v.assinatura}" alt="Assinatura" style="max-width:320px"></p>` : ''}</body></html>`;
  const html = `<!doctype html><html><body style="margin:0;background:#F2F4F8;font-family:Arial,Helvetica,sans-serif;color:#1B2540"><div style="max-width:560px;margin:0 auto;padding:24px 14px">
<div style="background:#0E1A3A;color:#F3D98B;border-radius:14px 14px 0 0;padding:18px 22px;font-size:19px;font-weight:bold">Seu contrato NexumCell</div>
<div style="background:#fff;border-radius:0 0 14px 14px;padding:22px;font-size:15px;line-height:1.5"><p style="margin:0 0 14px">Olá, ${escC(nome)}.</p>
<p style="margin:0 0 14px">Segue em anexo a cópia do contrato nº ${escC(v.numero)} que você assinou${v.lojaNome ? ' na ' + escC(v.lojaNome) : ''}. Guarde este e-mail: ele é a sua via do contrato.</p>
${dig.codigo ? `<p style="margin:0 0 14px">Código de verificação da assinatura: <b>${escC(dig.codigo)}</b></p>` : ''}
<p style="margin:0">Qualquer dúvida, fale com a central NexumCell pelo app ou pelo WhatsApp.</p></div>
<p style="font-size:12px;color:#7A86A3;text-align:center;margin-top:14px">Mensagem automática do sistema NexumCell.</p></div></body></html>`;
  await enviarEmail({ para, assunto: `Seu contrato NexumCell nº ${v.numero}`, html, texto: `Olá, ${nome}. Segue em anexo a cópia do contrato nº ${v.numero} que você assinou.`, anexos: [{ name: `contrato-nexumcell-${v.numero}.html`, content: b64(doc) }] });
  const agora = Date.now();
  await ref.set({ contratoEnviado: { em: agora, para, por } }, { merge: true });
  await db.collection('logs').add({ em: agora, acao: 'Contrato enviado por e-mail ao cliente', alvo: vendaId, det: para, por });
  return { enviado: true, para };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const b = req.body || {};
    if (b.acao === 'carimbo') {
      const ref = db.collection('assinaturas').doc(String(b.tk || '')), s = await ref.get();
      if (!s.exists) return res.status(404).json({ erro: 'link não encontrado' });
      const a = s.data();
      if (a.status !== 'ASSINADO') return res.status(400).json({ erro: 'ainda não assinado' });
      if (a.carimbo) return res.status(200).json(a.carimbo);
      if (Date.now() - (a.assinadoEm || 0) > 15 * 60e3) return res.status(400).json({ erro: 'assinatura antiga: carimbo só na hora da assinatura' });
      const hashConteudo = await sha256([a.contrato, a.assinatura, a.assinadoEm, a.vendaId].join('|'));
      const carimbo = { servidorEm: Date.now(), servidorData: new Date().toISOString(), ip: ipDo(req), pais: String(req.headers['cf-ipcountry'] || ''),
        navegador: String(req.headers['user-agent'] || '').slice(0, 250), hashConteudo, codigo: hashConteudo.slice(0, 10).toUpperCase() };
      await ref.set({ carimbo }, { merge: true });
      if (a.vendaId) await db.collection('vendas').doc(a.vendaId).set({ carimboAssinatura: carimbo }, { merge: true });
      if (a.vendaId) await enviarContratoEmail(a.vendaId).catch((e) => console.warn('contrato por e-mail', e.message));
      return res.status(200).json(carimbo);
    }
    if (b.acao === 'enviarContrato') {
      const quem = await exigirEquipe(req, ['DONO', 'GERENTE', 'VENDEDOR', 'FINANCEIRO', 'SUPORTE', 'COMERCIAL']);
      return res.status(200).json(await enviarContratoEmail(b.vendaId, { forcar: !!b.reenviar && ['DONO', 'FINANCEIRO', 'SUPORTE'].includes(quem.role), por: quem.nome || quem.role }));
    }
    if (b.acao === 'zapsign') {
      const quem = await exigirEquipe(req);
      const vref = db.collection('vendas').doc(String(b.vendaId)), v = (await vref.get()).data();
      if (!v) throw Object.assign(new Error('venda não encontrada'), { status: 404 });
      if (v.zapsign?.status === 'pendente' && v.zapsign.signUrl) return res.status(200).json(v.zapsign);
      const tel = String((v.cliente?.telefones || [])[0] || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
      const doc = await zapsign('/docs/', { method: 'POST', body: JSON.stringify({
        name: `Contrato ${v.numero} — ${v.clienteNome}`.slice(0, 255), markdown_text: htmlParaMarkdown(b.contratoHtml || v.contratoTexto || ''),
        lang: 'pt-br', external_id: String(b.vendaId), disable_signer_emails: true, brand_primary_color: '#0E1A3A',
        signers: [{ name: v.clienteNome, email: v.cliente?.email || '', phone_country: '55', phone_number: tel, auth_mode: 'assinaturaTela',
          require_selfie_photo: true, require_document_photo: true, lock_name: true, external_id: String(v.clienteCpf || ''), send_automatic_email: false, send_automatic_whatsapp: false }],
      }) });
      const sg = (doc.signers || [])[0] || {};
      const z = { docToken: doc.token, signerToken: sg.token || '', signUrl: sg.sign_url || '', status: 'pendente', criadoEm: Date.now(), por: quem.nome };
      await vref.set({ zapsign: z, contratoTexto: b.contratoHtml || v.contratoTexto || '' }, { merge: true });
      await db.collection('logs').add({ em: Date.now(), acao: 'Contrato enviado para assinatura ZapSign', alvo: b.vendaId, det: doc.token, por: quem.nome });
      return res.status(200).json(z);
    }
    if (b.acao === 'zapsignArquivo') {
      await exigirEquipe(req);
      const v = (await db.collection('vendas').doc(String(b.vendaId)).get()).data();
      if (!v?.zapsign?.docToken) throw new Error('este contrato não foi assinado pela ZapSign');
      const d = await zapsign('/docs/' + v.zapsign.docToken + '/');
      return res.status(200).json({ status: d.status, arquivo: d.signed_file || d.original_file || '' });
    }
    return res.status(400).json({ erro: 'ação desconhecida' });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
