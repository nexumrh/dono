// NexumCell WhatsApp — liga o WhatsApp ao CRM NexumCell pelo QR code.
// Firestore (projeto nexumcell, conta de serviço em conta-servico.json):
//   plataforma/waWebStatus {status: 'qr'|'conectado'|'desconectado', numero, nome, vivoEm, conectadoEm, robo, versao}
//   plataforma/waWebQr     {qr: dataURL, em}            (só o dono lê)
//   plataforma/waWebCmd    {cmd: 'desconectar'|'novoqr', em}
//   waConversas/{numero}   {numero, nome, ultimaMsg, ultimaDe, atualizadoEm, naoLido, fila, cpf} + /msgs
//   waSaida/{id}           {numero, texto, arquivo?, status:'PENDENTE'|'ENVIADO'|'ERRO'}  ← o CRM grava, o programa envia
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import admin from 'firebase-admin';
import QRCode from 'qrcode';
import pino from 'pino';
import baileys, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, downloadMediaMessage } from '@whiskeysockets/baileys';

const VERSAO = '2.0';
import { montar, pedirAcordo, conferirCpf, intencao, pedirVencimento, passoRoubo, conferirComprovante, ehEspanhol, URL_CLIENTE } from './autoatendimento.js';
const DIR = path.dirname(fileURLToPath(import.meta.url));
const arqConta = path.join(DIR, 'conta-servico.json');
if (!fs.existsSync(arqConta)) { console.error('Falta o arquivo conta-servico.json nesta pasta. Veja o LEIA-ME.'); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(arqConta, 'utf8'))) });
const db = admin.firestore();
const st = db.doc('plataforma/waWebStatus'), qrDoc = db.doc('plataforma/waWebQr');
const makeWASocket = baileys.default || baileys;
let sock = null, numeroConectado = '', robo = true;

const so = (s) => String(s || '').replace(/\D/g, '');
// Contas com número oculto: o WhatsApp manda um código interno (LID, ex.: 61864792834257@lid) no lugar do telefone.
// Guardamos o endereço real de cada conversa (campo jid) e respondemos sempre para ele.
const jids = new Map();
// Celular do Brasil e o 9º dígito: muita conta de WhatsApp antiga continua registrada SEM o 9 (55 45 9912-3456 vira 554599123456).
// Mandar para o endereço com o 9 quando a conta é sem o 9 (ou o contrário) não dá erro: a mensagem sai e nunca chega.
// Por isso o número é conferido no WhatsApp (onWhatsApp) e a mensagem vai para o endereço que o WhatsApp devolve.
function variantesBR(d) {
  d = so(d); if (!d) return [];
  if (d.length === 10 || d.length === 11) d = '55' + d;
  const v = [d];
  if (/^55\d{2}9[6-9]\d{7}$/.test(d)) v.push(d.slice(0, 4) + d.slice(5));          // 13 dígitos: tenta também sem o 9
  else if (/^55\d{2}[6-9]\d{7}$/.test(d)) v.push(d.slice(0, 4) + '9' + d.slice(4)); // 12 dígitos de celular: tenta também com o 9
  return v;
}
async function jidSalvo(d) {
  for (const id of [...new Set([d, d.replace(/^55/, ''), ...variantesBR(d), ...variantesBR(d).map((x) => x.replace(/^55/, ''))])]) {
    try { const j = (await db.collection('waConversas').doc(id).get()).data()?.jid; if (j) return j; } catch (e) { }
  }
  return '';
}
async function jidDe(n) {
  const d = so(n); if (!d) throw new Error('Número vazio');
  if (jids.has(d)) return jids.get(d);
  const salvo = await jidSalvo(d); if (salvo) { jids.set(d, salvo); return salvo; }
  if (d.length >= 14) return d + '@lid';   // conversas antigas sem jid: 14+ dígitos é código LID, não telefone
  // número que ainda não falou com a NexumCell: pergunta ao WhatsApp qual é o endereço certo
  let r = null;   // null = não deu para perguntar; [] = o WhatsApp respondeu que nenhuma das formas tem conta
  try { r = await sock.onWhatsApp(...variantesBR(d)); } catch (e) { console.error('onWhatsApp', e.message); }
  const ok = Array.isArray(r) && r.find((x) => x?.exists && x.jid);
  if (ok) { jids.set(d, ok.jid); db.collection('waConversas').doc(d).set({ jid: ok.jid, jidConferidoEm: Date.now() }, { merge: true }).catch(() => {}); return ok.jid; }
  if (Array.isArray(r)) throw new Error('Este número não tem WhatsApp (confira o telefone no cadastro)');
  return (variantesBR(d)[0] || d) + '@s.whatsapp.net';   // não deu para conferir agora: manda como está
}
async function enderecoDe(key) {
  const rj = key.remoteJid || '', pn = [key.senderPn, key.remoteJidAlt, key.participantPn].find((x) => /@s\.whatsapp\.net$/.test(x || ''));
  if (!rj.endsWith('@lid')) { const n = so(rj.split('@')[0].split(':')[0]); return { numero: n, jid: n + '@s.whatsapp.net', lid: false }; }
  let tel = pn; if (!tel) try { tel = await sock?.signalRepository?.lidMapping?.getPNForLID?.(rj); } catch (e) { }
  if (tel && /@s\.whatsapp\.net$/.test(tel)) { const n = so(tel.split('@')[0].split(':')[0]); return { numero: n, jid: rj, lid: false, lidJid: rj, pnJid: n + '@s.whatsapp.net' }; }   // responde no LID: mandar para o telefone gera "Aguardando mensagem"
  return { numero: so(rj.split('@')[0]), jid: rj, lid: true };
}
// "Aguardando mensagem" no celular: o WhatsApp pede o reenvio quando a chave de criptografia não bate.
// Guardamos as mensagens enviadas e entregamos de novo pelo getMessage; o contador de tentativas evita loop.
const enviadas = new Map();
function guardar(m) { if (m?.key?.id && m.message) { enviadas.set(m.key.id, m.message); if (enviadas.size > 3000) enviadas.delete(enviadas.keys().next().value); } }
async function enviarWA(jid, conteudo, opc) { const m = await sock.sendMessage(jid, conteudo, opc); guardar(m); return m; }
const tentativas = new Map(), retryCache = { get: (k) => tentativas.get(k), set: (k, v) => { tentativas.set(k, v); if (tentativas.size > 5000) tentativas.delete(tentativas.keys().next().value); return true; }, del: (k) => tentativas.delete(k), flushAll: () => tentativas.clear() };
const MENU = '*NexumCell · Central de Atendimento*\n\nOlá! Seja bem-vindo(a) ao atendimento oficial da NexumCell.\nPara darmos andamento, responda com o *número* da opção desejada:\n\n*PAGAMENTOS*\n*1* – Pagar parcela via PIX\n*2* – Renegociar débitos ou quitar o contrato\n*3* – Liberação temporária do aparelho para pagamento\n\n*CONTRATO*\n*4* – Segunda via do contrato (PDF)\n*5* – Alteração da data de vencimento\n*6* – Acompanhar solicitações e declaração de quitação\n\n*APARELHO*\n*7* – Como pagar e utilizar o aplicativo\n*8* – Comunicar roubo, furto ou perda\n\n*COMPRAR UM CELULAR*\n*9* – Quero comprar um celular\n*10* – Fazer a pré-análise de crédito\n*11* – Nova compra e programa de indicação\n\n*OUTROS ASSUNTOS*\n*12* – Falar com o Suporte\n*13* – Falar com o Financeiro\n*14* – Seja uma loja parceira\n\nRealizou o pagamento por outro meio? Envie a *foto do comprovante* nesta conversa.\nPara retornar a este menu, digite *0*.';
const MENU_ES = '*NexumCell · Central de Atención*\n\n¡Hola! Bienvenido(a) a la atención oficial de NexumCell.\nPara continuar, responda con el *número* de la opción deseada:\n\n*PAGOS*\n*1* – Pagar cuota por PIX\n*2* – Renegociar deudas o cancelar el contrato\n*3* – Liberación temporal del aparato para pagar\n\n*CONTRATO*\n*4* – Segunda vía del contrato (PDF)\n*5* – Cambio de la fecha de vencimiento\n*6* – Seguimiento de solicitudes y declaración de pago total\n\n*APARATO*\n*7* – Cómo pagar y usar la aplicación\n*8* – Comunicar robo, hurto o pérdida\n\n*COMPRAR UN CELULAR*\n*9* – Quiero comprar un celular\n*10* – Hacer el preanálisis de crédito\n*11* – Nueva compra y programa de recomendación\n\n*OTROS ASUNTOS*\n*12* – Hablar con Soporte\n*13* – Hablar con Financiero\n*14* – Sea una tienda asociada\n\n¿Pagó por otro medio? Envíe la *foto del comprobante* en esta conversación.\nPara volver a este menú, escriba *0*.';
const FILA_OPC = { '12': 'suporte', '13': 'financeiro', '14': 'comercial' };
const AUTO_OPC = { '1': 'pagar', '2': 'acordo', '3': 'liberar', '4': 'contrato', '5': 'vencimento', '6': 'pedidos', '7': 'guia', '8': 'roubo', '11': 'comprar' };
// 2.0: menu em ordem. Quem recebeu o menu antigo (sem menuV 2 na conversa) continua sendo entendido pelos números antigos.
const MENU_ANTIGO = { '4': '2', '5': '3', '2': '4', '6': '5', '8': '6', '3': '7', '7': '8', '13': '9', '14': '10', '9': '11', '10': '12', '11': '13', '12': '14' };
const opcMenu = (txt, c) => { const n = String(parseInt(String(txt).replace(/[^0-9]/g, ''), 10) || ''); return c?.menuV === 2 ? n : (MENU_ANTIGO[n] || n); };
// avisos de cobrança gravados pelo servidor com os números antigos: renumera na saída (1 e 0 não mudam)
const COBR_ANTIGO = { '3': '7', '4': '2', '5': '3' };
const renumerarCobranca = (t) => String(t || '').replace(/\*([345])\*(?=\s+(?:para|se|ou))/g, (_, n) => `*${COBR_ANTIGO[n]}*`);
let _cfg = null;
async function cfgSistema() { if (_cfg && _cfg.em > Date.now() - 300e3) return _cfg.d; let d = {}; try { d = (await db.collection('config').doc('sistema').get()).data() || {}; } catch (e) { } _cfg = { em: Date.now(), d }; return d; }
const NOME_FILA = { suporte: 'Suporte', financeiro: 'Financeiro', comercial: 'Comercial' };
// quem quer COMPRAR (opção 13/14 ou escreveu que quer comprar/pré-análise) vai direto para o Comercial, sem pedir CPF
const QUER_COMPRAR = (t) => /(quero comprar|comprar (um |o )?(cel|celular|aparelho|smartphone|iphone|samsung|motorola|xiaomi)|quero (um )?(cel|celular) (novo|parcelado)|pr[eé].?an[aá]lise|preanalise|quero ser cliente|ser cliente|n[aã]o sou cliente)/i.test(String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
async function irComercial(numero, ref, dados, pre) {
  Object.assign(dados, { fila: 'comercial', naoCliente: true, aguardandoMenu: false, aguardandoId: false, naoLido: true, fim: false, origemVenda: 'WHATSAPP', interesse: pre ? 'PREANALISE' : 'COMPRA', interesseEm: Date.now() });
  await ref.set(dados, { merge: true });
  await enviarTexto(numero, pre
    ? `*Pré-análise de crédito NexumCell*\n\nÉ gratuita e sem compromisso. Faça por aqui:\n${URL_CLIENTE}seja-cliente.html\n\nO nosso Comercial também já recebeu o seu contato e continua com você nesta conversa.`
    : `*Que bom que você quer um celular novo!*\n\nO nosso *Comercial* já recebeu o seu contato e continua com você nesta conversa.\nPara agilizar, diga qual aparelho você procura e a cidade onde está.\n\nSe quiser adiantar, faça a pré-análise gratuita:\n${URL_CLIENTE}seja-cliente.html`, true);
}

async function status(d) { await st.set({ ...d, vivoEm: Date.now(), versao: VERSAO }, { merge: true }).catch((e) => console.error('status', e.message)); }
setInterval(() => status({}), 60e3);
st.onSnapshot((s) => { robo = s.data()?.robo !== false; });

async function acharCliente(numero) {
  const t = so(numero).replace(/^55(?=\d{10,11}$)/, '');
  try { const q = await db.collection('clientes').where('telefones', 'array-contains', t).limit(1).get(); if (!q.empty) return { cpf: q.docs[0].id, nome: q.docs[0].data().nome || '' }; } catch (e) { }
  return null;
}

const CRM_URL = (process.env.CRM_URL || 'https://nexumrh.github.io/dono/crm/').replace(/\/?$/, '/');
let _chaveIA = null;
async function chaveIA() { if (_chaveIA && _chaveIA.em > Date.now() - 600e3) return _chaveIA.v; let v = process.env.GROQ_API_KEY || '';
  if (!v) try { v = (await db.collection('segredos').doc('ia').get()).data()?.chave || ''; } catch (e) { }
  if (!v) try { v = (await db.collection('config').doc('sistema').get()).data()?.iaChave || ''; } catch (e) { }
  _chaveIA = { em: Date.now(), v }; return v; }
let _modelos = null;
async function modelos() { if (_modelos && _modelos.em > Date.now() - 3600e3) return _modelos.v; const chave = await chaveIA(); if (!chave) return [];
  try { const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: 'Bearer ' + chave } }); const ids = ((await r.json()).data || []).filter((m) => m.active !== false).map((m) => m.id); _modelos = { em: Date.now(), v: ids }; return ids; } catch (e) { return []; } }
async function groqChat(msgs, { visao = false, json = false, max = 600 } = {}) {
  const chave = await chaveIA(); if (!chave) throw new Error('sem chave de IA'); const ids = await modelos();
  const pref = visao ? [/llama-4-(scout|maverick)/, /vision/] : [/gpt-oss-120b/, /llama-3\.3-70b/, /gpt-oss-20b/, /llama-4/];
  const modelo = process.env[visao ? 'GROQ_MODELO_VISAO' : 'GROQ_MODELO'] || pref.map((rx) => ids.find((i) => rx.test(i))).find(Boolean) || (visao ? 'meta-llama/llama-4-scout-17b-16e-instruct' : 'llama-3.3-70b-versatile');
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelo, messages: msgs, temperature: 0, max_tokens: max, ...(json ? { response_format: { type: 'json_object' } } : {}) }) });
  if (!r.ok) throw new Error('IA ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 200)); return (await r.json()).choices?.[0]?.message?.content || ''; }
async function lerComprovante(dataUrl) {
  const t = await groqChat([{ role: 'system', content: 'Você lê comprovantes de pagamento brasileiros (Pix, TED, boleto, depósito). Extraia os dados exatamente como aparecem. Não invente: campo que não aparece fica vazio.' },
    { role: 'user', content: [{ type: 'text', text: 'Leia esta imagem e responda em JSON: {"ehComprovante":true|false,"tipo":"PIX|TED|BOLETO|DEPOSITO|OUTRO","valor":0.00,"data":"AAAA-MM-DD","hora":"HH:MM","pagador":"","recebedor":"","banco":"","idTransacao":"código/ID/autenticação","duvidas":"algo estranho (editada, cortada, valor ilegível) ou vazio"}' }, { type: 'image_url', image_url: { url: dataUrl } }] }], { visao: true, json: true, max: 400 });
  return JSON.parse(t); }
const _trad = new Map();
async function paraEspanhol(t) { if (!t || t.length < 2) return t; if (_trad.has(t)) return _trad.get(t);
  try { const r = await groqChat([{ role: 'system', content: 'Traduza a mensagem de WhatsApp do português do Brasil para o espanhol (Paraguai/Argentina), com o mesmo tom. Mantenha exatamente: links, números, valores em R$, *negritos*, quebras de linha e nomes. Responda só com a tradução.' }, { role: 'user', content: t }], { max: 900 });
    const v = r.trim() || t; if (_trad.size > 300) _trad.clear(); _trad.set(t, v); return v; } catch (e) { return t; } }
const idioma = new Map();   // número → 'es' quando o cliente escreve em espanhol
async function idiomaDe(numero) { const n = so(numero); if (!idioma.has(n)) { try { idioma.set(n, (await db.collection('waConversas').doc(n).get()).data()?.idioma || 'pt'); } catch (e) { idioma.set(n, 'pt'); } } return idioma.get(n); }
async function traduz(numero, t) { if (await idiomaDe(numero) !== 'es') return t; if (t === MENU) return MENU_ES; return paraEspanhol(t); }
async function transcrever(buf, tipo) { const chave = await chaveIA(); if (!chave || buf.length > 20e6) return '';
  const fd = new FormData(); fd.append('file', new Blob([buf], { type: tipo.split(';')[0] }), 'audio.ogg'); fd.append('model', 'whisper-large-v3-turbo'); fd.append('language', 'pt'); fd.append('response_format', 'json');
  const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + chave }, body: fd });
  if (!r.ok) { console.error('transcrição', r.status, await r.text().catch(() => '')); return ''; } return String((await r.json()).text || '').trim(); }

async function recebida(m) {
  if (!m.message || m.key.fromMe || m.key.remoteJid.endsWith('@g.us') || m.key.remoteJid === 'status@broadcast') return;
  const end = await enderecoDe(m.key); let numero = end.numero;
  if (!end.lid) { for (const alt of variantesBR(numero).slice(1)) { try { if (!(await db.collection('waConversas').doc(numero).get()).exists && (await db.collection('waConversas').doc(alt).get()).exists) numero = alt; } catch (e) { } } }
  jids.set(numero, end.jid); for (const alt of variantesBR(numero)) jids.set(alt, end.jid);
  const msg = m.message; let texto = msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage?.caption || msg.documentMessage?.fileName || (msg.audioMessage ? '[áudio]' : msg.imageMessage ? '[foto]' : msg.stickerMessage ? '[figurinha]' : '[mensagem]');
  const ref = db.collection('waConversas').doc(numero), c = (await ref.get()).data() || {}, agora = Date.now();
  const dados = { numero, jid: end.jid, lid: end.lid, ...(end.lidJid ? { lidJid: end.lidJid } : {}), nome: c.nome || m.pushName || '', ultimaMsg: texto.slice(0, 200), ultimaDe: 'cliente', atualizadoEm: agora, naoLido: true, fim: false };
  if (!c.criadoEm) { dados.criadoEm = agora; const cli = await acharCliente(numero); if (cli) Object.assign(dados, { cpf: cli.cpf, nome: cli.nome || dados.nome, cliente: true }); }
  const extra = {};
  // áudio: transcreve com a IA (Groq Whisper) para a equipe ler no CRM
  if (msg.audioMessage) { try { const buf = await downloadMediaMessage(m, 'buffer', {}); const tr = await transcrever(buf, msg.audioMessage.mimetype || 'audio/ogg'); if (tr) { texto = '[áudio] ' + tr; extra.transcrito = true; } } catch (e) { console.error('áudio', e.message); } }
  // foto ou PDF: guarda para o CRM abrir (e ler o comprovante com a IA)
  const midia = msg.imageMessage || (msg.documentMessage && /pdf|image/.test(msg.documentMessage.mimetype || '') ? msg.documentMessage : null);
  if (midia) { try { const buf = await downloadMediaMessage(m, 'buffer', {}); if (buf.length <= 900000) { const tipo = midia.mimetype || 'image/jpeg', nome = midia.fileName || (tipo.includes('pdf') ? 'documento.pdf' : 'foto.jpg');
    const a = await db.collection('crmArquivos').add({ nome, tipo, data: `data:${tipo};base64,${buf.toString('base64')}`, em: agora, por: 'Cliente (WhatsApp)', key: 'wa:' + numero });
    extra.arquivo = { nome, tipo, id: a.id, url: CRM_URL + 'arquivo.html?id=' + a.id }; extra._dataUrl = `data:${tipo};base64,${buf.toString('base64')}`; } } catch (e) { console.error('mídia', e.message); } }
  dados.ultimaMsg = texto.slice(0, 200);
  { const { _dataUrl, ...gravar } = extra; await ref.collection('msgs').add({ de: 'cliente', t: texto, em: agora, id: m.key.id, ...gravar }); }
  // mensagens em massa: SAIR para parar e VOLTAR para receber de novo (os avisos automáticos de vencimento do contrato continuam)
  { const t0 = texto.trim().replace(/[*_.!]/g, '').trim(), emAt = !!(c.fila && !c.fim);
    if (/^(sair|parar|stop|salir|baja|n[aã]o quero (mais )?receber( mensagens)?)$/i.test(t0)) {
      await ref.set({ ...dados, optOut: true, optOutEm: agora, optOutPor: '', naoLido: emAt, fim: !emAt }, { merge: true });
      await enviarTexto(numero, '*Pronto.* Você não vai mais receber ofertas, mensagens de aniversário e mensagens em massa da NexumCell.\nOs avisos de vencimento do seu contrato continuam, para você não perder o prazo.\n\nPara voltar a receber, responda *VOLTAR*.', true); return;
    }
    if (c.optOut && /^(voltar|volver|receber|quero receber|voltar a receber)$/i.test(t0)) {
      await ref.set({ ...dados, optOut: false, optOutVoltouEm: agora, naoLido: emAt, fim: !emAt }, { merge: true });
      await enviarTexto(numero, '*Pronto.* Você voltou a receber as mensagens da NexumCell.\n\nPara parar, responda *SAIR*.', true); return;
    } }
  // resposta da pesquisa de satisfação (nota de 1 a 5) enviada ao finalizar o atendimento
  if (c.pesquisaEm && agora - c.pesquisaEm < 24 * 3600e3 && /^[1-5]$/.test(texto.trim())) {
    await db.collection('crmAvaliacoes').add({ key: c.pesquisaKey || 'wa:' + numero, nota: +texto.trim(), uid: c.pesquisaUid || '', nome: c.pesquisaAtendente || '', fila: c.pesquisaFila || '', canal: 'wa', numero, em: agora, via: 'whatsapp' });
    // nota 1 ou 2: o CRM abre um retorno para o supervisor no mesmo dia
    await enviarTexto(numero, +texto.trim() <= 2 ? 'Sentimos muito que o atendimento não tenha sido bom. Um responsável da NexumCell vai falar com você para entender o que aconteceu e resolver.\n\n*NexumCell*' : 'Agradecemos a sua avaliação. Ela é muito importante para melhorarmos continuamente o nosso atendimento.\n\n*NexumCell*', true);
    await ref.set({ ...dados, naoLido: false, fim: true, pesquisaEm: null }, { merge: true }); return;
  }
  const txt = texto.trim(), aberto = !c.fila || c.fim;
  if (!msg.audioMessage && !midia && txt.length > 3) { const es = ehEspanhol(txt) ? 'es' : (/^(oi|ola|olá|bom dia|boa tarde|boa noite|quero|preciso|obrigad)/i.test(txt) ? 'pt' : ''); if (es && es !== (c.idioma || 'pt')) { dados.idioma = es; idioma.set(numero, es); } }
  // venda do comercial: o cliente responde ACEITO à oferta → fica confirmada e o comercial transfere para a instalação
  if (/^\s*aceito\b/i.test(txt)) {
    try { const tel = numero.replace(/^55(?=\d{10,11}$)/, ''), vs = (await db.collection('vendas').where('canal', '==', 'COMERCIAL').where('remota.tel', '==', tel).get()).docs
        .map((d) => ({ id: d.id, ...d.data() })).filter((v) => v.comercial?.etapa === 'OFERTA' && !v.comercial?.aceiteEm && v.status === 'APROVADA');
      if (vs.length) { const v = vs[0]; await db.collection('vendas').doc(v.id).set({ comercial: { ...v.comercial, aceiteEm: agora } }, { merge: true });
        await db.collection('logs').add({ em: agora, acao: 'Venda do comercial: cliente aceitou a oferta (WhatsApp)', alvo: v.id, detalhe: `nº ${v.numero}`, nome: 'Cliente', role: 'CLIENTE' }).catch(() => {});
        await enviarTexto(numero, `*Proposta confirmada*\n\nObrigado, ${String(v.clienteNome || '').split(' ')[0]}. A sua proposta foi confirmada.\nEm instantes o nosso Comercial confirma com você o endereço e o dia da entrega.`, true);
        await ref.set({ ...dados, fila: 'comercial', aguardandoMenu: false, naoLido: true, verificadoEm: agora, cpf: v.clienteCpf || dados.cpf || null }, { merge: true }); return; } } catch (e) { console.error('aceite', e.message); }
  }
  // compra de celular / pré-análise: vai para o Comercial (não precisa ser cliente)
  if (robo && !(c.fila && !c.fim && c.fila !== 'comercial')) { const o = opcMenu(txt, c), so = /^\*?\d{1,2}\*?$/.test(txt);
    if ((so && (o === '9' || o === '10')) || (!so && QUER_COMPRAR(txt) && c.fila !== 'comercial')) { await irComercial(numero, ref, dados, (so && o === '10') || /pr[eé].?an[aá]lise|preanalise/i.test(txt)); return; } }
  // identificação: antes do atendimento automático, confirma o CPF e a data de nascimento do titular (vale 24 horas)
  const emAtendimento = c.fila && !c.fim, verificado = (c.verificadoEm || 0) > agora - 24 * 3600e3 || c.naoCliente;
  if (robo && !emAtendimento && !verificado && !c.aguardandoRoubo) {
    if (/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(txt)) {
      const r = await conferirCpf(db, txt);
      if (r.erro) { await enviarTexto(numero, r.erro, true); await ref.set({ ...dados, aguardandoId: true }, { merge: true }); return; }
      const pend = c.aguardandoCpf || null;
      Object.assign(dados, { cpf: r.cpf, cliente: true, verificadoEm: agora, aguardandoId: false, aguardandoCpf: null, aguardandoMenu: true, fila: null, ...(r.nome ? { nome: r.nome } : {}) });
      await ref.set(dados, { merge: true });
      await enviarTexto(numero, `Identificação confirmada. Obrigado${r.nome ? ', *' + String(r.nome).split(' ')[0] + '*' : ''}.`, true);
      if (pend) { await autoatender(numero, pend, { ...c, ...dados }); return; }
      await enviarTexto(numero, MENU, true); return;
    }
    if (/(n[aã]o sou cliente|nao tenho contrato|n[aã]o tenho cadastro|quero (comprar|ser cliente)|ser cliente)/i.test(txt)) {
      Object.assign(dados, { naoCliente: true, aguardandoId: false, aguardandoMenu: true, fila: null }); await ref.set(dados, { merge: true });
      await enviarTexto(numero, `*Seja bem-vindo(a) à NexumCell*\n\nPara comprar o seu celular parcelado, faça a pré-análise de crédito gratuitamente e sem compromisso:\n${URL_CLIENTE}seja-cliente.html\n\nSe preferir falar com a nossa equipe:\n*12* – Suporte\n*14* – Seja uma loja parceira (Comercial)`, true); return;
    }
    const opc0 = opcMenu(txt, c), pend = c.aguardandoCpf || intencao(txt) || (/^\*?\d{1,2}\*?$/.test(txt) ? AUTO_OPC[opc0] : null) || null;
    await enviarTexto(numero, c.aguardandoId
      ? 'Para continuar, envie em uma única mensagem o *CPF do titular* e a *data de nascimento*, conforme o exemplo:\n123.456.789-00 10/05/1990\n\nAinda não é cliente? Responda *NÃO SOU CLIENTE*.'
      : '*NexumCell · Central de Atendimento*\n\nOlá! Seja bem-vindo(a) ao atendimento oficial da NexumCell.\n\nPara a sua segurança, antes de continuar precisamos confirmar a sua identidade. Envie em uma única mensagem o *CPF do titular do contrato* e a *data de nascimento*, conforme o exemplo:\n123.456.789-00 10/05/1990\n\nAinda não é cliente? Responda *NÃO SOU CLIENTE*.', true);
    await ref.set({ ...dados, aguardandoId: true, aguardandoMenu: false, ...(pend ? { aguardandoCpf: pend } : {}) }, { merge: true }); return;
  }
  // comprovante: a IA lê a foto, confere e libera enquanto o financeiro dá baixa
  if (robo && extra.arquivo && /^image\//.test(extra.arquivo.tipo) && extra._dataUrl) {
    const r = await conferirComprovante(db, { numero, cpf: c.cpf || dados.cpf, dataUrl: extra._dataUrl, arquivo: { id: extra.arquivo.id, url: extra.arquivo.url, nome: extra.arquivo.nome }, ler: lerComprovante, cfg: await cfgSistema() }).catch((e) => { console.error('comprovante', e.message); return null; });
    if (r) { await enviarItens(numero, [{ texto: r.texto }]); await ref.set({ ...dados, ...(r.ok ? { naoLido: false } : { fila: 'financeiro', aguardandoMenu: false }) }, { merge: true }); return; }
  }
  // troca do vencimento: o cliente respondeu o novo dia
  if (c.aguardandoVenc && c.aguardandoVenc.ate > agora && /^(dia\s*)?\d{1,2}$/i.test(txt)) {
    const dia = parseInt(txt.replace(/\D/g, ''), 10);
    if (dia >= 1 && dia <= 28) { await enviarItens(numero, [{ texto: await pedirVencimento(db, c.aguardandoVenc, dia) }]); await ref.set({ ...dados, aguardandoVenc: null, naoLido: true, fila: c.fila || 'financeiro', aguardandoMenu: false }, { merge: true }); return; }
    await enviarTexto(numero, 'Por favor, informe um dia entre *1* e *28*, respondendo apenas com o número.', true); await ref.set(dados, { merge: true }); return;
  }
  // roubo, furto ou perda: o que e onde → CONFIRMO → trava
  if (c.aguardandoRoubo && c.aguardandoRoubo.ate > agora && txt !== '0') {
    const r = await passoRoubo(db, c.aguardandoRoubo, txt); await enviarItens(numero, [{ texto: r.resposta }]);
    await ref.set({ ...dados, aguardandoRoubo: r.pend, ...(r.fila ? { fila: r.fila, aguardandoMenu: false, naoLido: true } : {}) }, { merge: true }); return;
  }
  // renegociação: o cliente respondeu em quantas vezes quer o acordo
  if (c.aguardandoAcordo && c.aguardandoAcordo.ate > agora && /^\d{1,2}(x| vezes)?$/i.test(txt)) {
    const n = parseInt(txt, 10), max = c.aguardandoAcordo.max || 4;
    if (n >= 1 && n <= max) { const r = await pedirAcordo(db, c.aguardandoAcordo, n, await cfgSistema()); await enviarItens(numero, [{ texto: r }]); await ref.set({ ...dados, aguardandoAcordo: null, fila: 'financeiro', aguardandoMenu: false }, { merge: true }); return; }
    await enviarTexto(numero, `Por favor, informe a quantidade de parcelas, de *1* a *${max}*, respondendo apenas com o número.`, true); await ref.set(dados, { merge: true }); return;
  }
  // o cliente mandou CPF + nascimento para achar o contrato
  if (c.aguardandoCpf && /\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(txt)) {
    const r = await conferirCpf(db, txt);
    if (r.erro) { await enviarTexto(numero, r.erro, true); await ref.set(dados, { merge: true }); return; }
    Object.assign(dados, { cpf: r.cpf, cliente: true, aguardandoCpf: null, ...(r.nome && !c.nome ? { nome: r.nome } : {}) });
    await ref.set(dados, { merge: true }); await autoatender(numero, c.aguardandoCpf, { ...c, ...dados }); return;
  }
  if (robo && txt === '0') { Object.assign(dados, { aguardandoMenu: true, fila: null, fim: false, aguardandoRoubo: null, aguardandoVenc: null, aguardandoAcordo: null, aguardandoCpf: null }); await enviarTexto(numero, MENU, true); await ref.set(dados, { merge: true }); return; }
  if (robo && aberto) {
    const opc = opcMenu(txt, c), soNumero = /^\*?\d{1,2}\*?$/.test(txt);
    if (soNumero && FILA_OPC[opc] && c.aguardandoMenu) { dados.fila = FILA_OPC[opc]; dados.aguardandoMenu = false; await enviarTexto(numero, `Sua solicitação foi encaminhada ao setor *${NOME_FILA[FILA_OPC[opc]]}*.\nEm instantes, um de nossos atendentes dará continuidade ao seu atendimento por esta conversa.\n\nPara agilizar, descreva brevemente o motivo do contato.`, true); }
    else if (soNumero && AUTO_OPC[opc] && c.aguardandoMenu) { await ref.set({ ...dados, naoLido: false }, { merge: true }); await autoatender(numero, AUTO_OPC[opc], { ...c, ...dados }); return; }
    else if (intencao(txt)) { await ref.set({ ...dados, naoLido: false, aguardandoMenu: true }, { merge: true }); await autoatender(numero, intencao(txt), { ...c, ...dados }); return; }
    else if (!c.aguardandoMenu || c.fim) { dados.aguardandoMenu = true; dados.fila = null; await enviarTexto(numero, MENU, true); }
    else if (c.aguardandoMenu && !msg.audioMessage) await enviarTexto(numero, 'Não identificamos a opção desejada. Por favor, responda apenas com o *número* da opção do menu.\nPara ver o menu novamente, digite *0*. Para falar com um atendente, responda *12*.', true);
  }
  await ref.set(dados, { merge: true });
}

async function enviarTexto(numero, texto, doRobo, menuNovo) {
  if (!sock) throw new Error('WhatsApp desconectado');
  await enviarWA(await jidDe(numero), { text: await traduz(numero, texto) });
  if (doRobo) await db.collection('waConversas').doc(so(numero)).collection('msgs').add({ de: 'robo', t: texto, em: Date.now() });
  if (doRobo || menuNovo) await marcarMenuNovo(numero);
}

// envia textos e imagens (guia) e registra na conversa para o CRM ver
// 2.0: a conversa que recebeu mensagem do robô ou aviso de cobrança já está nos números novos
const marcarMenuNovo = (numero) => db.collection('waConversas').doc(so(numero)).set({ menuV: 2 }, { merge: true }).catch(() => {});
async function enviarItens(numero, itens, por) {
  await marcarMenuNovo(numero);
  const conv = db.collection('waConversas').doc(so(numero)).collection('msgs');
  for (const it of itens) {
    if (it.imagem) {
      try { await enviarWA(await jidDe(numero), { image: { url: it.imagem.url }, caption: await traduz(numero, it.imagem.legenda || '') }); }
      catch (e) { console.error('imagem', e.message); await enviarWA(await jidDe(numero), { text: (it.imagem.legenda ? it.imagem.legenda + '\n' : '') + it.imagem.url }); }
      await conv.add({ de: 'robo', t: it.imagem.legenda || '', em: Date.now(), por: por || 'Autoatendimento', arquivo: { nome: it.imagem.url.split('/').pop(), tipo: 'image/png', url: it.imagem.url } });
      await new Promise((r) => setTimeout(r, 1200));
    } else if (it.imagemB64) {
      try { await enviarWA(await jidDe(numero), { image: Buffer.from(String(it.imagemB64).replace(/^data:[^,]+,/, ''), 'base64'), caption: await traduz(numero, it.legenda || '') }); } catch (e) { console.error('qr', e.message); }
      await conv.add({ de: 'robo', t: it.legenda || '[QR Code PIX]', em: Date.now(), por: por || 'Autoatendimento' });
    } else if (it.pdf) {
      try { if (it.legenda) await enviarWA(await jidDe(numero), { text: await traduz(numero, it.legenda) });
        await enviarWA(await jidDe(numero), { document: it.pdf, mimetype: 'application/pdf', fileName: it.nome || 'documento.pdf' });
        let arq = null; if (it.pdf.length <= 900000) { const a = await db.collection('crmArquivos').add({ nome: it.nome || 'documento.pdf', tipo: 'application/pdf', data: 'data:application/pdf;base64,' + it.pdf.toString('base64'), em: Date.now(), por: por || 'Autoatendimento', key: 'wa:' + so(numero) }); arq = { nome: it.nome || 'documento.pdf', tipo: 'application/pdf', id: a.id, url: CRM_URL + 'arquivo.html?id=' + a.id }; }
        await conv.add({ de: 'robo', t: it.legenda || it.nome || 'PDF', em: Date.now(), por: por || 'Autoatendimento', ...(arq ? { arquivo: arq } : {}) });
      } catch (e) { console.error('pdf', e.message); }
      await new Promise((r) => setTimeout(r, 900));
    } else if (it.texto) { await enviarWA(await jidDe(numero), { text: await traduz(numero, it.texto) }); await conv.add({ de: 'robo', t: it.texto, em: Date.now(), por: por || 'Autoatendimento' }); }
  }
}
async function autoatender(numero, acao, c, por) {
  if (!sock) throw new Error('WhatsApp desconectado');
  const r = await montar(db, acao, { numero, cpf: c.cpf, c, cfg: await cfgSistema() });
  await enviarItens(numero, r.msgs, por);
  const ult = [...r.msgs].reverse().find((m) => m.texto);
  await db.collection('waConversas').doc(so(numero)).set({ ...r.estado, ...(ult ? { ultimaMsg: ult.texto.slice(0, 200), ultimaDe: 'equipe' } : {}), autoUltima: acao, autoEm: Date.now() }, { merge: true });
}
// anexo da fila: foto ou PDF de verdade (arquivos do CRM vêm do crmArquivos); se falhar, manda o link
async function enviarArquivo(numero, a, texto) {
  let buf = null, tipo = a.tipo || '';
  if (a.id) { try { const d = (await db.collection('crmArquivos').doc(a.id).get()).data(); const m = String(d?.data || '').match(/^data:([^;]+);base64,(.*)$/); if (m) { tipo = m[1]; buf = Buffer.from(m[2], 'base64'); } } catch (e) { } }
  const fonte = buf || (/\.(png|jpe?g|webp|pdf)(\?|$)/i.test(a.url || '') ? { url: a.url } : null);
  if (!tipo && /\.pdf/i.test(a.url || '')) tipo = 'application/pdf'; if (!tipo && fonte) tipo = 'image/png';
  if (fonte && /^image\//.test(tipo)) return enviarWA(await jidDe(numero), { image: fonte, caption: texto || '' });
  if (fonte && /pdf/.test(tipo)) { if (texto) await enviarWA(await jidDe(numero), { text: texto }); return enviarWA(await jidDe(numero), { document: fonte, mimetype: 'application/pdf', fileName: a.nome || 'documento.pdf' }); }
  return enviarWA(await jidDe(numero), { text: (texto ? texto + '\n' : '') + `${a.nome || 'Arquivo'}: ${a.url}` });
}

// cliente que respondeu SAIR não recebe mensagem em massa (confere o número com e sem o 9)
async function naoQuerMassa(numero) {
  for (const id of new Set([...variantesBR(numero), ...variantesBR(numero).map((x) => x.replace(/^55/, ''))])) {
    try { if ((await db.collection('waConversas').doc(id).get()).data()?.optOut === true) return true; } catch (e) { }
  }
  return false;
}
// fila de saída gravada pelo CRM: uma de cada vez; mensagens em massa respeitam o horário (naoAntes) e um intervalo entre elas
let saidaOcupada = false;
async function processarSaida() {
  if (saidaOcupada || !sock) return; saidaOcupada = true;
  try {
    const s = await db.collection('waSaida').where('status', '==', 'PENDENTE').limit(30).get();
    const docs = s.docs.sort((a, b) => (a.data().em || 0) - (b.data().em || 0));
    for (const d of docs) {
      const x = d.data(); if ((x.naoAntes || 0) > Date.now()) continue;
      // mensagens em massa do CRM respeitam o SAIR; a cobrança automática do contrato (campanha 'cobranca') continua
      if (x.campanha && x.campanha !== 'cobranca' && await naoQuerMassa(x.numero)) { await d.ref.update({ status: 'CANCELADO', erro: 'O cliente pediu para não receber mensagens em massa (respondeu SAIR).' }).catch(() => {}); continue; }
      try {
        await d.ref.update({ status: 'ENVIANDO' });
        if (x.auto) { const c = (await db.collection('waConversas').doc(so(x.numero)).get()).data() || {}; if (x.cpf && !c.cpf) c.cpf = x.cpf; await autoatender(x.numero, x.auto, c, x.por); }
        else if (x.arquivo?.url) { try { await enviarArquivo(x.numero, x.arquivo, x.texto || ''); } catch (e) { console.error('anexo', e.message); await enviarTexto(x.numero, (x.texto ? x.texto + '\n' : '') + `${x.arquivo.nome}: ${x.arquivo.url}`); } }
        else if (x.campanha === 'cobranca') await enviarTexto(x.numero, renumerarCobranca(x.texto) || ' ', false, true);
        else await enviarTexto(x.numero, x.texto || ' ');
        await d.ref.update({ status: 'ENVIADO', enviadoEm: Date.now() });
        if (x.campanha) await new Promise((r) => setTimeout(r, 10000 + Math.random() * 8000));
      } catch (e) { await d.ref.update({ status: 'ERRO', erro: e.message }).catch(() => {}); }
    }
  } catch (e) { console.error('waSaida', e.message); } finally { saidaOcupada = false; }
}
function ouvirSaida() {
  setInterval(processarSaida, 5000);
  return db.collection('waSaida').where('status', '==', 'PENDENTE').onSnapshot(() => processarSaida(), (e) => console.error('waSaida', e.message));
}

async function conectar() {
  const { state, saveCreds } = await useMultiFileAuthState(path.join(DIR, 'sessao'));
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  sock = makeWASocket({ auth: state, version, logger: pino({ level: 'silent' }), printQRInTerminal: false, browser: ['NexumCell CRM', 'Chrome', VERSAO], msgRetryCounterCache: retryCache, getMessage: async (k) => enviadas.get(k.id) || undefined, markOnlineOnConnect: false, syncFullHistory: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', async (u) => {
    if (u.qr) { await qrDoc.set({ qr: await QRCode.toDataURL(u.qr, { margin: 1, width: 320 }), em: Date.now() }); await status({ status: 'qr' }); console.log('QR code novo: leia pelo CRM → WhatsApp'); }
    if (u.connection === 'open') { numeroConectado = so(sock.user?.id?.split(':')[0]); await qrDoc.set({ qr: null, em: Date.now() }); await status({ status: 'conectado', numero: numeroConectado, nome: sock.user?.name || '', conectadoEm: Date.now() }); console.log('Conectado:', numeroConectado); }
    if (u.connection === 'close') {
      const cod = u.lastDisconnect?.error?.output?.statusCode;
      await status({ status: 'desconectado' });
      if (cod === DisconnectReason.loggedOut) { fs.rmSync(path.join(DIR, 'sessao'), { recursive: true, force: true }); console.log('Desconectado pelo celular. Gerando QR novo…'); }
      setTimeout(conectar, 3000);
    }
  });
  sock.ev.on('messages.upsert', async ({ messages, type }) => { if (type !== 'notify') return; for (const m of messages) await recebida(m).catch((e) => console.error('recebida', e.message)); });
}

db.doc('plataforma/waWebCmd').onSnapshot(async (s) => {
  const c = s.data(); if (!c || !c.em || c.em < Date.now() - 60e3 || c.feito) return;
  await s.ref.set({ feito: true }, { merge: true });
  if (c.cmd === 'desconectar' || c.cmd === 'novoqr') { try { await sock?.logout(); } catch (e) { } fs.rmSync(path.join(DIR, 'sessao'), { recursive: true, force: true }); setTimeout(conectar, 1500); }
});

console.log(`NexumCell WhatsApp ${VERSAO} — deixe esta janela aberta.`);
await status({ status: 'iniciando' });
ouvirSaida();
conectar();
