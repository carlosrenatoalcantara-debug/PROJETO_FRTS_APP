# Forte Charge

Prestação de contas mensal dos carregadores em condomínio. Tela `/forte-charge`, API `/api/charge`, bloco de permissão `charge` (por padrão, só o administrador).

## Regras

- Valor do kWh = (total da conta − multas, juros e parcelamentos + custo dos créditos de energia solar) ÷ kWh faturados, com 6 casas.
- Custo dos créditos = valor abatido na conta − desconto com que o condomínio compra (cadastrado no local, por período). Conta com crédito e sem desconto informado não fecha; use 0 quando não houver.
- Restituição = kWh carregados × valor do kWh.
- Simples = alíquota × repasse (recargas − taxa da plataforma − comissão), sem abater a restituição.
- A recarga pertence ao mês em que começou (horário de Fortaleza). O mês vai de 01 a 30/31.
- O valor do kWh vem da **última conta disponível** do condomínio, mesmo que a leitura pegue parte de dois meses: a de referência mais nova, até a do mês seguinte ao das recargas. Mês fechado fica com a conta usada no fechamento. Conta com mais de um mês de atraso gera aviso.
- Tudo é por condomínio: arquivo ou recarga de outro não é gravado nem mostrado.
- Alíquota, comissão e desconto dos créditos têm mês de início.

## Fluxo

**Entrada única** (`POST /entrada`, `chargeEntrada.js`): recebe até 12 arquivos de um condomínio (`local_id`), reconhece cada um pelo conteúdo e grava sozinha só o que não deixa dúvida (estação ou UC cadastrada, totais batendo, nada já gravado com outro valor). O resto volta como "conferir". Conta gravada assim fica marcada `automatica`. Fechar o mês continua manual.

**Buscar no Clube Charger** (favorito, `frontend/public/charge/coletor.js`): na sessão da pessoa no painel, baixa o CSV e o PDF `operator_overview` do mês escolhido e devolve à aba do Forte Charge que abriu o painel; dali segue pela entrada única. Em mês corrente o PDF vai até ontem.

**Baixar a conta de luz**: o sistema abre o site da concessionária e deixa CPF/CNPJ (gravado cifrado) e unidade prontos para copiar. O CNPJ é preenchido pela conta da Enel; a da Cosern vem mascarada e precisa ser digitado. Login e verificação humana ficam com a pessoa: a Enel bloqueia navegador automatizado e a Neoenergia usa reCAPTCHA, então não há robô no servidor.

1. **Importar** o CSV (telefone e término) e o PDF de resultados (início, taxa, comissão) do Clube Charger. A prévia não grava. Só casa quando há uma única possibilidade; o resto vira pendência.
2. **Conta de luz** (Cosern ou Enel): os itens são lidos do PDF e a pessoa confirma. A soma precisa bater com o total e a unidade consumidora com a do local. O arquivo não é guardado.
3. **Fechar**: grava uma fotografia imutável. Correção gera nova revisão com motivo. Avisos em aberto exigem justificativa.

O local guarda para onde vai a restituição (Pix ou conta bancária, JSON cifrado). Aparece no fechamento para copiar; não entra nos relatórios. O sistema não faz a transferência.

O relatório do condomínio não mostra receita, taxas, imposto nem resultado. Telefones são gravados cifrados.

## Acesso do síndico

Página `/condominio`, API `/api/charge-portal`. Conta em `charge_acessos`, fora dos usuários da equipe, com sessão de 8 h assinada por chave derivada própria: um token não serve na área do outro. O administrador cria o acesso e envia o link (7 dias, uso único); senha esquecida = link novo. O síndico vê apenas a última revisão dos meses fechados dos locais liberados e o relatório do condomínio.

## Onde fica

- Regras puras: `backend/src/dominio/charge/`
- Banco: `backend/src/models/Charge.js` · serviço: `chargeService.js` · PDF: `chargePdf.js`
- Teste: `node backend/src/dominio/__checks__/forteCharge.check.js`

Fora desta versão: envio automático, API do Clube Charger, Tupi e ponto de rua.
