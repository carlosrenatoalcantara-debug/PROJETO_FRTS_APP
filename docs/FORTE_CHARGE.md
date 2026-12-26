# Forte Charge

Prestação de contas mensal dos carregadores em condomínio. Tela `/forte-charge`, API `/api/charge`, bloco de permissão `charge` (por padrão, só o administrador).

## Regras

- Valor do kWh = (total da conta − multas, juros e parcelamentos + custo dos créditos de energia solar) ÷ kWh faturados, com 6 casas.
- Custo dos créditos = valor abatido na conta − desconto com que o condomínio compra (cadastrado no local, por período). Conta com crédito e sem desconto informado não fecha; use 0 quando não houver.
- Restituição = kWh carregados × valor do kWh.
- Simples = alíquota × repasse (recargas − taxa da plataforma − comissão), sem abater a restituição.
- A recarga pertence ao mês em que começou (horário de Fortaleza). A conta usada é a que tem o mês como referência.
- Alíquota, comissão e desconto dos créditos têm mês de início.

## Fluxo

1. **Importar** o CSV (telefone e término) e o PDF de resultados (início, taxa, comissão) do Clube Charger. A prévia não grava. Só casa quando há uma única possibilidade; o resto vira pendência.
2. **Conta de luz** (Cosern ou Enel): os itens são lidos do PDF e a pessoa confirma. A soma precisa bater com o total e a unidade consumidora com a do local. O arquivo não é guardado.
3. **Fechar**: grava uma fotografia imutável. Correção gera nova revisão com motivo. Avisos em aberto exigem justificativa.

O relatório do condomínio não mostra receita, taxas, imposto nem resultado. Telefones são gravados cifrados.

## Acesso do síndico

Página `/condominio`, API `/api/charge-portal`. Conta em `charge_acessos`, fora dos usuários da equipe, com sessão de 8 h assinada por chave derivada própria: um token não serve na área do outro. O administrador cria o acesso e envia o link (7 dias, uso único); senha esquecida = link novo. O síndico vê apenas a última revisão dos meses fechados dos locais liberados e o relatório do condomínio.

## Onde fica

- Regras puras: `backend/src/dominio/charge/`
- Banco: `backend/src/models/Charge.js` · serviço: `chargeService.js` · PDF: `chargePdf.js`
- Teste: `node backend/src/dominio/__checks__/forteCharge.check.js`

Fora desta versão: envio automático, API do Clube Charger, Tupi e ponto de rua.
