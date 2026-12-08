// Saúde dos sistemas: cada peça grava um "sinal de vida" em plataforma/saude e a rotina de 15 em 15 min confere.
// Se algo parar, o Dono recebe notificação no portal + e-mail (o WhatsApp pode ser justamente o que caiu) e,
// quando volta, recebe o aviso de que normalizou. Repete o alerta a cada 6 h enquanto continuar parado.
//   robô do WhatsApp (programa no PC)  → plataforma/waWebStatus.vivoEm (1 min); alerta se passar de 10 min, se desconectar ou se houver mensagens presas
//   rotinas do servidor (15 min e manhã) → alerta se a da manhã não rodar em 26 h
//   webhook do Asaas                    → alerta se o Asaas recebeu pagamentos nas últimas 24 h e o webhook não chegou
import { db, config, asaas, asaasLigadoSrv } from './_base.js';
import { enviarEmail, moldura, brevoLigado } from './_brevo.js';

const REF = () => db.collection('plataforma').doc('saude');
export async function sinal(peca, extra = {}) { try { await REF().set({ [peca]: { em: Date.now(), ...extra } }, { merge: true }); } catch (e) {} }

async function avisar(cfg, titulo, texto) {
  await db.collection('notificacoes').add({ para: 'DONO', tipo: 'SAUDE', em: Date.now(), lida: false, titulo, texto }).catch(() => {});
  try {
    const para = [process.env.DONO_EMAIL, ...String(cfg.resumoEmailsExtras || '').split(/[,;\s]+/)].filter((x) => /@/.test(x || ''));
    if (para.length && brevoLigado()) await enviarEmail({ para, assunto: `NexumCell · ${titulo}`, html: moldura(titulo, texto + '\n\nVeja em Painel do Dono → Saúde dos sistemas.') });
  } catch (e) { console.error('saude email', e.message); }
}

export async function saudeRotina(qual) {
  const cfg = await config(), agora = Date.now(), s = (await REF().get()).data() || {}, al = { ...(s.alertas || {}) }, probs = {};
  await sinal(qual === 'manha' ? 'cronManha' : 'cronHora');
  s[qual === 'manha' ? 'cronManha' : 'cronHora'] = { em: agora };
  // 1) robô do WhatsApp
  const ws = (await db.collection('plataforma').doc('waWebStatus').get()).data() || {}, robo = ws.vivoEm || 0;  // o programa grava vivoEm a cada 1 min
  let presas = 0; try { presas = (await db.collection('waSaida').where('status', '==', 'PENDENTE').get()).docs.filter((d) => agora - (d.data().em || 0) > 10 * 60e3).length; } catch (e) {}
  if (robo && agora - robo > 10 * 60e3) probs.robo = `O robô do WhatsApp parou de dar sinal há ${Math.round((agora - robo) / 60e3)} min${presas ? ` e há ${presas} mensagem(ns) esperando para sair` : ''}. Confira se o computador está ligado, com internet, e se o programa do WhatsApp está aberto.`;
  else if (robo && ws.status && ws.status !== 'conectado' && presas) probs.robo = `O programa do WhatsApp está aberto, mas desconectado do WhatsApp (${ws.status}). Abra o CRM e leia o QR Code de novo.`;
  else if (presas >= 3) probs.robo = `Há ${presas} mensagens do WhatsApp esperando para sair há mais de 10 min. O robô pode estar desconectado do WhatsApp (QR Code).`;
  // 2) rotina da manhã (cobrança, lembretes, propostas)
  if (s.cronManha?.em && agora - s.cronManha.em > 26 * 36e5) probs.cron = `A rotina da manhã (lembretes de cobrança e propostas) não roda há ${Math.round((agora - s.cronManha.em) / 36e5)} h. Confira os Cron Triggers do servidor no Cloudflare.`;
  // 3) webhook do Asaas (conferido uma vez por hora; nas outras rodadas o estado fica como está)
  const checados = ['robo', 'cron'];
  if (new Date().getUTCMinutes() < 15 && (await asaasLigadoSrv())) {
    checados.push('webhook', 'asaasErro');
    try {
      const ontem = new Date(agora - 864e5).toISOString().slice(0, 10), rec = (await asaas(`/payments?status=RECEIVED&paymentDate%5Bge%5D=${ontem}&limit=1`)).totalCount || 0, wh = s.webhook?.em || 0;
      if (rec > 0 && agora - wh > 24 * 36e5) probs.webhook = `O Asaas recebeu ${rec} pagamento(s) desde ontem, mas o aviso (webhook) não chega ao servidor há ${wh ? Math.round((agora - wh) / 36e5) + ' h' : 'muito tempo'}. As baixas automáticas podem estar paradas: confira em Asaas → Integrações → Webhooks (fila pausada ou token errado).`;
    } catch (e) { probs.asaasErro = `O servidor não conseguiu falar com o Asaas: ${String(e.message).slice(0, 160)}`; }
  }
  const NOMES = { robo: ['Robô do WhatsApp parado', 'Robô do WhatsApp voltou'], cron: ['Rotina da manhã parada', 'Rotina da manhã voltou'], webhook: ['Baixas do Asaas paradas', 'Baixas do Asaas voltaram'], asaasErro: ['Asaas fora do ar', 'Asaas voltou'] };
  const r = { alertas: 0, normalizados: 0 };
  for (const k of checados) {
    const p = probs[k];
    if (p) { if (!al[k] || agora - al[k].avisadoEm > 6 * 36e5) { await avisar(cfg, NOMES[k][0], p); r.alertas++; al[k] = { desde: al[k]?.desde || agora, avisadoEm: agora, texto: p }; } else al[k] = { ...al[k], texto: p }; }
    else if (al[k]) { await avisar(cfg, NOMES[k][1], `Normalizou depois de ${Math.max(1, Math.round((agora - al[k].desde) / 60e3))} min.`); delete al[k]; r.normalizados++; }
  }
  await REF().update({ alertas: al, conferidoEm: agora, presas });  // update troca o mapa inteiro (apaga os normalizados)
  return r;
}
