// Servidor da NexumCell no Cloudflare Workers: um único Worker atende todas as rotas /api/...
// Os arquivos de api/ são os mesmos da Vercel; aqui só traduzimos o pedido/resposta do Cloudflare
// para o formato (req, res) que eles usam. Rotinas diárias: [triggers] crons no wrangler.toml.
import pix from '../api/pix.js';
import contatoCodigo from '../api/contato-codigo.js';
import mfa from '../api/mfa.js';
import comercial, { comercialCliente } from '../api/comercial.js';
import loja from '../api/loja.js';
import pixAutomatico from '../api/pix-automatico.js';
import asaasWebhook from '../api/asaas-webhook.js';
import assistente from '../api/assistente.js';
import avisos from '../api/avisos.js';
import nf from '../api/nf.js';
import assinatura from '../api/assinatura.js';
import zapsignWebhook from '../api/zapsign-webhook.js';
import preanalise from '../api/preanalise.js';
import credenciamento from '../api/credenciamento.js';
import push from '../api/push.js';
import saas from '../api/saas.js';
import motor from '../api/motor.js';
import repasse from '../api/repasse.js';
import remota from '../api/remota.js';
import { codigo, acordo } from '../api/seguranca.js';
import instalacao from '../api/instalacao.js';
import clienteApp from '../api/cliente-app.js';
import { rotinas } from '../api/cron.js';
import ios from '../api/ios.js';
import removerCodigo from '../api/remover-codigo.js';
import lead from '../api/lead.js';
import equipe from '../api/equipe.js';
import ia from '../api/ia-autonoma.js';
import emprestimo from '../api/emprestimo.js';
import crmIa from '../api/crm-ia.js';
import ouvidoria from '../api/ouvidoria.js';
import emailAtendimento from '../api/email-atendimento.js';
import avisarDono from '../api/avisar-dono.js';
import metas from '../api/metas.js';
import dataconMetas from '../api/datacon-metas.js';
import nexumPay from '../api/nexum-pay.js';
import dataconSuporte from '../api/datacon-suporte.js';
import atendimento from '../api/atendimento.js';
import localizar from '../api/localizar.js';
import assistenteDono from '../api/assistente-dono.js';
import vendaAcoes from '../api/venda-acoes.js';
import { ajudaArtigos } from '../api/crm-extra.js';
import religar from '../api/religar.js';
import notebookAuto from '../api/notebook-auto.js';
import conciliar, { guiaFeedback } from '../api/conciliar.js';

const ROTAS = { 'email-atendimento': emailAtendimento, religar, 'notebook-auto': notebookAuto, 'contato-codigo': contatoCodigo, 'comercial-cliente': comercialCliente, mfa, conciliar, 'guia-feedback': guiaFeedback, 'nexum-pay': nexumPay, 'datacon-metas': dataconMetas, 'datacon-suporte': dataconSuporte, comercial, 'assistente-dono': assistenteDono, 'venda-acoes': vendaAcoes, metas, atendimento, localizar, 'ajuda-artigos': ajudaArtigos, 'avisar-dono': avisarDono, equipe, ia, emprestimo, 'crm-ia': crmIa, ouvidoria, ios, codigo, acordo, instalacao, 'cliente-app': clienteApp, pix, loja, 'pix-automatico': pixAutomatico, 'asaas-webhook': asaasWebhook, assistente, avisos, nf, assinatura, 'zapsign-webhook': zapsignWebhook, preanalise, credenciamento, push, saas, motor, repasse, remota, 'remover-codigo': removerCodigo, lead };

function carregarEnv(env) {
  globalThis.process = globalThis.process || { env: {} };
  globalThis.process.env = globalThis.process.env || {};
  for (const [k, v] of Object.entries(env || {})) if (typeof v === 'string') globalThis.process.env[k] = v;
  globalThis.__ligacoes = env || {};   // Service Bindings (ex.: NEXUMPAY) para chamar workers da mesma conta
}

async function atender(request) {
  const url = new URL(request.url), nome = url.pathname.replace(/^\/api\//, '').replace(/\/$/, '');
  if (url.pathname === '/' || url.pathname === '/api') return new Response('NexumCell: servidor no ar ✔', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const fn = ROTAS[nome];
  if (!fn) return new Response(JSON.stringify({ erro: 'rota não existe' }), { status: 404, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
  const headers = {}; request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  let body = {}, rawBody;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) { const t = await request.text(); rawBody = t; try { body = t ? JSON.parse(t) : {}; } catch (e) { body = {}; } }
  const req = { method: request.method, headers, body, rawBody, query: Object.fromEntries(url.searchParams), url: url.pathname + url.search };
  let status = 200, saida = null, feito = false; const h = new Headers();
  const res = {
    setHeader: (k, v) => { h.set(k, v); return res; },
    status: (n) => { status = n; return res; },
    json: (o) => { h.set('content-type', 'application/json; charset=utf-8'); saida = JSON.stringify(o); feito = true; return res; },
    send: (t) => { saida = t; feito = true; return res; },
    end: (t) => { if (t !== undefined) saida = t; feito = true; return res; },
  };
  await fn(req, res);
  if (!feito) status = status || 204;
  return new Response(status === 204 ? null : saida, { status, headers: h });
}

export default {
  async fetch(request, env) {
    carregarEnv(env);
    try { return await atender(request); }
    catch (e) { console.error(e); return new Response(JSON.stringify({ erro: e.message }), { status: e.status || 500, headers: { 'content-type': 'application/json' } }); }
  },
  async scheduled(event, env, ctx) {
    carregarEnv(env);
    // "*/15 * * * *" (a cada 15 min): IA autônoma (aprovações, pré-análises, lista negra, aviso do atendimento),
    // aprovação automática da equipe em 2 h e fila de cobrança dos vendedores. ("0 * * * *" antigo também vale.)
    const qual = event.cron === (env.CRON_NOITE || '0 22 * * *') ? 'noite' : ['*/15 * * * *', '0 * * * *', env.CRON_HORA].includes(event.cron) ? 'hora' : 'manha';
    // a rotina da manhã também roda dentro do "*/15" às 12:00, 12:15 e 12:30 UTC (9h de Brasília), 3 vezes seguidas como antes
    const t = new Date(event.scheduledTime || Date.now()), manhaJunto = qual === 'hora' && event.cron === '*/15 * * * *' && t.getUTCHours() === 12 && t.getUTCMinutes() < 45;
    const rodar = (q) => rotinas(q).then((r) => console.log('rotina', q, JSON.stringify(r))).catch((e) => console.error('rotina', q, e));
    ctx.waitUntil(manhaJunto ? rodar('manha').then(() => rodar('hora')) : rodar(qual));
  },
};
