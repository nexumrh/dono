# NexumCell WhatsApp (QR code)

Programa que liga o WhatsApp da NexumCell ao **CRM NexumCell**. Ele precisa ficar ligado 24 horas
(num computador da empresa ou numa VPS). As mensagens entram no CRM e saem por ele; continuam no celular.

## Como ligar
1. Instale o **Node.js** (versão LTS) em https://nodejs.org
2. Coloque nesta pasta o arquivo **conta-servico.json** (Firebase → Configurações do projeto → Contas de serviço →
   Gerar nova chave privada). É a mesma conta de serviço do servidor.
3. Windows: dê dois cliques em **iniciar.bat**. VPS/Linux: `npm install` e depois `npm start` (use `pm2 start index.js` para ficar sempre ligado).
4. Abra o CRM → **WhatsApp** e leia o QR code com o celular da NexumCell (WhatsApp → Aparelhos conectados → Conectar um aparelho).

## O que ele faz
- Mensagem recebida vira atendimento no CRM (fila Suporte, Financeiro ou Comercial).
- Robô de triagem e **autoatendimento** (liga/desliga no CRM → WhatsApp). O menu tem 12 opções:
  1 pagar a parcela (valor de hoje e link do PIX) · 2 contrato em PDF · 3 como pagar e usar o app (6 imagens) ·
  4 renegociar (atraso, quitação com desconto e pedido de acordo) · 5 celular travado: libera 20 min para pagar (2 vezes por parcela) ·
  6 mudar o dia do vencimento · 7 celular roubado, furtado ou perdido (trava depois do CONFIRMO) · 8 meus pedidos e declaração de quitação ·
  9 comprar outro celular (pré-aprovado, lojas da cidade) e indique e ganhe · 10 Suporte · 11 Financeiro · 12 Comercial.
  Também entende frases como "quero o boleto", "como pago?", "meu celular travou", "fui roubado", "quero mudar o vencimento".
  Acha o contrato pelo número do WhatsApp; se não achar, pede CPF e data de nascimento (a mesma conferência do app).
- **Comprovante:** o cliente manda a foto, a IA lê (valor, data, recebedor, ID), confere com a parcela e, se estiver tudo certo,
  libera o celular por 24 h e abre um pedido "Comprovante (WhatsApp)" para o financeiro dar a baixa. O mesmo comprovante não vale duas vezes.
- **Espanhol:** quem escreve em espanhol recebe o menu e as respostas em espanhol (a IA traduz).
- **Avisos de cobrança** (liga/desliga no CRM → WhatsApp): 3 dias antes, no dia e 1, 3 e 7 dias de atraso, das 8h às 20h,
  com intervalo entre as mensagens. O cliente responde 1, 3, 4 ou 5 e o autoatendimento resolve.
- A IA do CRM (resposta automática) também manda esses itens sozinha quando o cliente pede.
- Envia o que a equipe escreve no CRM, inclusive fotos e PDFs como arquivo de verdade.

## Atualizar para a versão 1.9
Feche a janela do programa, troque os arquivos **index.js**, **autoatendimento.js**, **pdf.js** e **package.json** desta pasta e abra o
**iniciar.bat** de novo. Não precisa ler o QR code de novo. No CRM → WhatsApp aparece "versão 1.9".
- 1.9: venda para quem não é cliente: se o CPF e a data de nascimento não forem encontrados, o robô pede de novo; na 2ª vez (ou na opção 9 / "não sou cliente") manda o link da pré-análise com o WhatsApp já preenchido. O cliente responde *PRONTO*, o robô acha a pré-análise pelo número, conta o resultado e passa a conversa para o *Comercial* com o resumo (ou o print, se o cliente mandar).
- 1.8: o menu numerado vem primeiro ("oi", "boa tarde" ou qualquer texto solto recebe o menu); CPF e data de nascimento só são pedidos nas opções que usam o contrato (1, 2, 4, 5, 6, 7 e 8). Pesquisa de satisfação entende "5", "nota 5", estrelas e palavras (ótimo, ruim…); nota até 3 pede o motivo e o comentário aparece no painel de satisfação do CRM; "obrigado" depois da pesquisa não abre atendimento novo.
- 1.7: vendas do comercial: o cliente responde ACEITO à oferta e a venda fica confirmada para a instalação.
- 1.6: corrige o "Aguardando mensagem" no celular do cliente (reenvio automático quando o WhatsApp pede e resposta sempre pelo mesmo endereço da conversa).
- 1.5: pede CPF e data de nascimento antes de atender; contrato, extrato de parcelas e quitação vão como PDF; parcela vai com QR Code e código PIX (sem link); guias com imagens para instalar a trava e fazer a venda (enviados pelo CRM).
- 1.4: mensagens do robô reescritas em tom profissional (menu por assunto, avisos e confirmações).
- 1.3: responde também os clientes com número oculto pelo WhatsApp (código LID); antes a resposta aparecia no CRM mas não chegava.
- A sessão fica salva na pasta `sessao/`: não precisa ler o QR code de novo ao reiniciar.

Conexão não oficial: não mande mensagens em massa nem para quem nunca falou com a NexumCell.
