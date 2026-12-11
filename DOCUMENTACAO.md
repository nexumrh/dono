# NexumCell: documentação técnica

Este guia é para quem precisar dar manutenção no sistema sem ter construído ele. Ele explica o que existe, onde fica e como publicar.

## 1. Visão geral

A NexumCell é uma financeira de crediário de celular. O cliente compra parcelado e o aparelho fica com o app de trava. Se ele não paga, o aparelho trava. Quando quita, a trava sai.

| Peça | Onde fica | O que faz |
|---|---|---|
| Portais da equipe | repositórios `dono`, `gerente`, `vendedor`, `financeiro`, `suporte` (SOLUTION) e `comercial-nexumcell` (GitHub Pages) | Mesmo `index.html` em todos, mudando só `const PORTAL = '...'`. O perfil do usuário decide as telas. |
| CRM | `dono/crm/index.html` | Atendimento (WhatsApp, chamados), venda a distância do Comercial, localizar cliente e protocolo. |
| Robô do WhatsApp | `dono/crm/whatsapp/index.js` (Node, roda num computador) | Conecta o número por QR Code, responde o menu e envia o que o servidor coloca em `waSaida`. |
| Servidor | `dono/servidor` (Cloudflare Worker) | Asaas, nota fiscal, assinatura, rotinas automáticas, IA, verificação em duas etapas, saúde dos sistemas. |
| App e site do cliente | repositório `cliente` | App do cliente, pré-análise, cadastro a distância, escolha do aparelho, proposta (Concordo / Não concordo). |
| App de trava (Android) | repositório `trava` | O CI gera o APK a cada push (releases). |
| Nexum Pay | repositório `paynexum` | Mensalidades das lojas e licenças (servidor próprio). |
| Banco de dados | Firebase do projeto `nexumcell` (Firestore + Authentication) | Regras em `dono/firestore.rules`. |

## 2. Como publicar

- **Portais e páginas:** basta um merge na `main`, e o GitHub Pages publica em cerca de 1 minuto. A página do Comercial é gerada a partir da do Financeiro:
  ```
  sed "s/^const PORTAL = 'financeiro';/const PORTAL = 'comercial';/" financeiro/index.html > comercial-nexumcell/index.html
  ```
- **Servidor:**
  1. Gere o arquivo com o comando abaixo, dentro de `dono/servidor`:
     ```
     npx esbuild worker/index.js --bundle --format=esm --platform=neutral --main-fields=module,main --alias:firebase-admin=./worker/firebase-rest.js --external:'node:*' --outfile=servidor-colar.js
     ```
  2. No Cloudflare, abra Workers, depois o worker da NexumCell, depois Editar código. Cole o conteúdo de `servidor-colar.js` e clique em Implantar.
- **Regras do Firestore:** no Firebase, abra Firestore Database e depois Regras. Cole o `firestore.rules` e clique em Publicar.
- **Robô do WhatsApp:** baixe a pasta `crm/whatsapp` de novo e reinicie o programa no computador.
- **Ordem quando a mudança mexe em segurança** (por exemplo, a verificação em duas etapas): primeiro o servidor, depois as regras. Os portais já publicam sozinhos.

## 3. Segredos do servidor (Cloudflare → Worker → Configurações → Variáveis)

Nunca coloque segredos no GitHub.

| Variável | Para quê |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | JSON da conta de serviço do Firebase (acesso total ao banco) |
| `DONO_EMAIL` | E-mail do Dono (recebe alertas; sempre entra como Dono) |
| `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` | Cobranças. O ambiente sai da chave: `_hmlg_` = sandbox. A chave também pode ficar no cofre do Painel. |
| `BREVO_API_KEY`, `BREVO_REMETENTE`, `BREVO_REMETENTE_NOME`, `BREVO_SMS_REMETENTE`, `BREVO_WHATSAPP_NUMERO` | E-mail, SMS e WhatsApp oficial. O e-mail também manda o código do 1º acesso da verificação em duas etapas. |
| `FOCUS_NFE_TOKEN`, `FOCUS_NFE_URL` | Nota fiscal |
| `ZAPSIGN_TOKEN`, `ZAPSIGN_URL`, `ZAPSIGN_WEBHOOK_TOKEN` | Assinatura do contrato pela ZapSign (opcional) |
| `GROQ_API_KEY` e `GROQ_MODELO*` | IA (assistentes, análise, CRM) |
| `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_URL` | Frete pelas transportadoras (opcional; sem ele usa a tabela das Configurações) |
| `NEXUM_PAY_URL`, `NEXUM_PAY_SEGREDO` | Integração com o Nexum Pay (também há o Service Binding `NEXUMPAY`) |
| `KME_SEGREDO`, `SIMPLEMDM_API_KEY`, `LINK_SECRET`, `CRON_SECRET`, `DATACON_SEGREDO`, `MESTRE_REMOCAO` | Trava, links assinados, rotinas e integrações internas |
| `CLIENTE_URL`, `PORTAL_CLIENTE_URL`, `PORTAL_ORIGEM` | Endereços das páginas |
| `ROTINA_MAX` | Limite de mensagens por rodada (plano grátis do Cloudflare: 50 chamadas externas) |
| `MFA_DESLIGADO` | **Só para emergência:** com `1`, a verificação em duas etapas aprova sozinha. Use se o e-mail cair e depois apague. |

## 4. Rotinas automáticas (Cron Triggers em `wrangler.toml`)

- **A cada 15 min:**
  - saúde dos sistemas;
  - IA autônoma (aprovações, pré-análises);
  - aprovação automática da equipe;
  - fila de cobrança;
  - empréstimos;
  - CRM automático;
  - metas.
- **Manhã, 9h de Brasília** (roda 3 vezes seguidas dentro do ciclo de 15 min):
  - lembretes de vencimento e atraso;
  - robô de voz;
  - aniversários e relatórios semanais;
  - pós-venda;
  - cobrança pelo WhatsApp;
  - propostas do Comercial: lembrete no 2º dia, cancelamento da vencida e lembrete da entrada não paga.
- **Noite, 19h de Brasília:**
  - resumo do dia ao Dono;
  - pré-aprovados, score e limites;
  - repasses, backup, instalações, negativação e cashback.

## 5. Segurança

- **Perfis:** `DONO`, `FINANCEIRO`, `SUPORTE` (SOLUTION), `COMERCIAL`, `GERENTE` e `VENDEDOR`. As funções `staff()` e `hasRole()` das regras decidem o acesso.
- **Verificação em duas etapas** (`api/mfa.js`): vale para Dono, Financeiro, SOLUTION e Comercial, com o **Google Authenticator**.
  - No 1º acesso, a pessoa confirma um código enviado por e-mail e cadastra o app (QR Code ou chave). Depois, cada login novo pede o código de 6 dígitos do app.
  - 5 códigos errados seguidos bloqueiam por 15 minutos, e um código já usado não vale de novo.
  - A sessão aprovada fica presa ao `auth_time` do login, guardado em `mfa/{uid}.sessoes`, e vale por 30 dias.
  - A exigência fica nas regras (`mfaOk()`), no servidor (`exigirEquipe`) e na tela de login dos portais, do CRM e do app Metas.
  - A coleção `mfa` (com o segredo do autenticador) não pode ser lida nem gravada por nenhum portal.
  - **Celular perdido ou trocado:** o Dono abre Configurações → Segurança da equipe → Redefinir autenticador. Se for o próprio Dono, use a variável `MFA_DESLIGADO=1` no Cloudflare, entre, redefina e apague a variável.
- **Notebook aprovado para vender:** coleção `dispositivos`, com revisão mensal pelo gerente.
- **Registro de ações:** coleção `logs`, com quem fez, o quê e quando.
- **Cofre:** a coleção `segredos` (chave do Asaas colada pelo Painel) só é lida pelo servidor.

## 6. Saúde dos sistemas (`api/saude.js`)

A cada 15 minutos o servidor confere quatro coisas:

- **Robô do WhatsApp:** usa o `plataforma/waWebStatus.vivoEm`, que o programa grava a cada minuto, mais as mensagens presas em `waSaida`.
- **Rotina da manhã:** verifica se ela rodou nas últimas 26 h.
- **Webhook do Asaas:** uma vez por hora, compara os pagamentos recebidos no Asaas com o último aviso que chegou ao servidor.
- **Conexão com o Asaas.**

Se algo parar, o Dono recebe uma notificação no portal e um e-mail, repetidos a cada 6 h. Quando volta, recebe o aviso de que normalizou. O estado fica em `plataforma/saude` e aparece no card "Saúde dos sistemas" do Painel.

## 7. Venda a distância (Comercial)

1. **Lead:** chega pelo site, pelo tráfego pago (UTM) ou pelas opções 13/14 do WhatsApp.
2. **Pré-análise:** o Comercial cria a venda e envia o link de cadastro a distância.
3. **Análise:** se aprovada, o cliente recebe o link de escolha (`cliente/escolher.html`).
4. **Proposta:** inclui aparelho, acessórios, seguro, frete, entrada, parcelas, juros e CET. O cliente abre em `cliente/proposta.html`, onde também baixa o PDF.
5. **Resposta:**
   - "Não concordo" cancela a venda.
   - "Concordo" gera o PIX da entrada no Asaas (`externalReference` = `entrada:<vendaId>`).
6. **Entrada:** o webhook dá baixa. Se o cliente pagou por fora, o Dono ou o Financeiro registra.
7. **Envio:** a transferência para a loja por envio só é liberada com a entrada paga. A loja instala a trava, colhe a assinatura do contrato e envia.
8. **Depois do envio:** rastreio, nota fiscal (aparelho, acessórios e frete; o seguro vai nas informações adicionais) e lançamento manual no DATACON, com o protocolo guardado.

## 8. Indicadores de risco

A tela "Inadimplência (loja, vendedor e safra)" mostra:

- **Por safra (mês da venda):**
  - 1ª parcela atrasada 5 dias ou mais;
  - já atrasou 30+ dias e 60+ dias;
  - inadimplente hoje;
  - retomados e quitados;
  - valor financiado e valor em atraso.
- **Por modelo de aparelho.**
- **Por loja e por vendedor.**

## 9. Testes

- **Portais:** abrir sem `apiKey` entra no modo demonstração. O script de varredura clica em todas as abas de cada perfil e lista os erros.
- **Nexum Pay:** rodar em sequência:
  ```
  node teste/build-teste.mjs
  node teste/servir.mjs   (em segundo plano)
  node teste/cenario.mjs
  ```
  O resultado esperado é "TUDO OK".
- **Antes de pôr no ar uma mudança grande:** faça uma venda completa de teste com o Asaas em sandbox e o celular de alguém da equipe.

## 10. Pendências jurídicas (validar com advogado e contador)

- **Crediário com juros:**
  - confirmar que preço à vista, valor financiado, taxa mensal e anual, IOF e CET aparecem antes da assinatura (CDC, art. 52);
  - conferir se a cobrança de IOF se aplica ao modelo da NexumCell (venda a prazo da própria loja × operação de crédito).
- **Empréstimo em dinheiro (módulo Empréstimos):** em geral exige autorização do Banco Central (SCD/SEP) ou parceria com uma instituição autorizada (correspondente bancário).
- **Seguro:** só pode ser vendido com uma seguradora ou corretora registrada na SUSEP. Definir quem emite a apólice e como fica a nota fiscal.
- **Trava do aparelho:**
  - cláusula clara, com o consentimento do cliente registrado;
  - regras de bloqueio e desbloqueio, com aviso antes de travar;
  - nunca bloquear chamadas de emergência.
- **Negativação e cobrança:**
  - aviso prévio antes de negativar (CDC, art. 43);
  - horários e frequência das mensagens de cobrança.
- **LGPD:**
  - base legal para análise de crédito, selfie e documento;
  - tempo de guarda dos dados;
  - canal do titular e encarregado (DPO).
- **Venda a distância:** direito de arrependimento de 7 dias após o recebimento (CDC, art. 49), com a regra de devolução do aparelho e da entrada.

## 11. Padrão de mercado na venda (dez/2026, referência CrediSmart/PayJoy)

- **Confirmação do cliente por código** (`api/contato-codigo.js`): na etapa Contato, o vendedor manda um código para o WhatsApp (robô, e SMS se o Brevo estiver ligado) e para o e-mail do cliente. Os códigos ficam em `codigosContato`, que só o servidor lê. O motor manda para análise manual a proposta sem contato confirmado. Se o Brevo não estiver ligado, o e-mail não é exigido.
- **Pontuação MA/AL/ME/BA/MB** (`motor.js`, `MOTOR_PADRAO.faixas`): a nota da proposta vira uma sigla, e a sigla define a entrada mínima, o teto financiado e o máximo de parcelas (`analise.sigla`, `entradaMinPct`, `parcelasMax`). O Dono edita em Regras de crédito.
- **Espera de reanálise** (`diasNovaAnalise`, padrão 60): o CPF reprovado é bloqueado no portal e reprovado pelo motor até a data.
- **Documento** (`docMaxAnos`, padrão 10; `rgExigeCpf`): no portal, bloqueia o documento antigo e pergunta sobre o RG sem CPF; no motor, manda o documento antigo para análise.
- **Simulador**: tem barra da entrada, dia do pagamento de 1 a 28 e cronograma de parcelas.
- **Aparelhos aceitos na trava**: no Catálogo, um modelo entra quando tem instalação concluída ou quando é marcado como testado (`config.aparelhosAceitos`). A regra `soAparelhosAceitos` bloqueia a venda com trava dos outros modelos.
- **Chip retirado**: o app da trava (`Sync.kt`) trata como troca um aparelho sem chip por mais de `horasSemChip` (padrão 6 h). Isso vale quando "Quando trocarem ou tirarem o chip" está em "Travar".

## 12. IDs, conferência da IA e links de venda (dez/2026)

- **Treinamentos:** a aula "Crédito responsável" saiu. O Dono escolhe em Treinamento quais aulas a equipe assiste (`config.treinoOcultos`; por padrão "Empréstimos e crédito" fica oculta). Aula oculta deixa de ser obrigatória.
- **ID NexumCell:** cada usuário tem `users.codigo` (VND-, GER-, SUP-…) e cada loja `lojas.codigo` (NXL-0001…), criados pelo portal do Dono. O ID aparece no menu, embaixo do nome do portal. O chat do portal leva `codigoUser`/`lojaCodigo`; o SOLUTION (portal e CRM) pede o ID e confere com o cadastro, gravando `atendimentos.idValidacao` (só a equipe grava).
- **ID da venda:** a venda nasce com `protocolo` (V+AAMMDD-número), mostrado ao vendedor no cadastro. No Protocolo e no CRM aparece "Onde está a venda" com o que falta.
- **Aprovação:** o motor (`motor.js`) não aprova sozinho sem a leitura da IA (código 444) e a biometria confirmada (código 1090). Na Análise, aprovar exige score e a conferência da IA (`vendas.conferenciaIA`: documento × cadastro e rosto × documento). Sem IA, só o Dono aprova, confirmando que conferiu pessoalmente.
- **Leitura do documento:** regras extras no prompt (CPF, RG da CNH, filiação, naturalidade, Nº REGISTRO) e segunda leitura só dos campos que mais erram; divergência fica em amarelo com o código 444.
- **Renda e regime:** renda por faixa (até 1.500, 1.500–2.500, 2.500–3.500, 3.500–4.500, acima) e regime (CLT, PJ, autônomo, MEI, servidor público, aposentado, outros) em `cliente.rendaFaixa` e `cliente.regime`.
- **Contrato por e-mail** (`assinatura.js`, ação `enviarContrato`): ao assinar, a cópia vai para o e-mail do cliente pelo Brevo (`vendas.contratoEnviado`).
- **Notebook** (`api/notebook-auto.js`): o notebook cadastrado dentro do raio da loja (localização obrigatória no credenciamento) é aprovado sozinho, respeitando o limite de notebooks.
- **IMEI na devolução e na busca:** recolhido, retomado e troca/devolução pedem o IMEI (*#06#), conferem com a venda e barram se o cliente pediu bloqueio nesse IMEI.
- **Sessão do QR:** a confirmação do rosto fica guardada no notebook pelas horas da sessão de venda; sair e entrar de novo não pede o QR outra vez.
- **Links de venda:** aba nova no Comercial, Dono e SOLUTION com todos os links (pré-análise e vitrine com o ID de quem envia, site para lojas, páginas das cidades, documentos). O Dono escolhe a loja própria do Comercial (`config.lojaComercial`).
