# Forte Charge

Prestação de contas mensal dos carregadores em condomínio. Tela `/forte-charge`, API `/api/charge`, bloco de permissão `charge` (por padrão, só o administrador).

## Regras

- Valor do kWh = valor pago em reais ÷ kWh faturados, com 6 casas. Valor pago = total da conta − multas, juros e parcelamentos + o que o condomínio pagou à parte pelos créditos solares, em reais (campo da conta).
- Conta com crédito solar e sem esse campo preenchido gera aviso; 0 quando o condomínio não paga à parte.
- Restituição = kWh carregados × valor do kWh.
- Simples = alíquota × repasse (recargas − taxa da plataforma − comissão), sem abater a restituição.
- A recarga pertence ao mês em que começou (horário de Fortaleza). O mês vai de 01 a 30/31.
- O valor do kWh vem da **última conta disponível** do condomínio, mesmo que a leitura pegue parte de dois meses: a de referência mais nova, até a do mês seguinte ao das recargas. Mês fechado fica com a conta usada no fechamento. Conta com mais de um mês de atraso gera aviso.
- Tudo é por condomínio: arquivo ou recarga de outro não é gravado nem mostrado.
- Alíquota e comissão têm mês de início.
- Um condomínio tem um ou mais carregadores, cada um com a sua estação do painel; todos usam a mesma conta de luz e a mesma restituição. O relatório separa recargas, kWh e valor por carregador. Estação vazia = ainda não instalado. Carregador com recarga gravada não pode ser removido.
- Estação do relatório que não é de nenhum condomínio gera aviso: pode ser um carregador novo sem cadastro.

## Fluxo

**Entrada única** (`POST /entrada`, `chargeEntrada.js`): recebe até 12 arquivos de um condomínio (`local_id`), reconhece cada um pelo conteúdo e grava sozinha só o que não deixa dúvida (estação ou UC cadastrada, totais batendo, nada já gravado com outro valor). O resto volta como "conferir". Conta gravada assim fica marcada `automatica`. Fechar o mês continua manual.

**Buscar no Clube Charger** (favorito, `frontend/public/charge/coletor.js`): na sessão da pessoa no painel, baixa o CSV e o PDF `operator_overview` do mês escolhido e devolve à aba do Forte Charge que abriu o painel; dali segue pela entrada única. Em mês corrente o PDF vai até ontem.

**Baixar a conta de luz**: o sistema abre o site da concessionária e deixa CPF/CNPJ (gravado cifrado) e unidade prontos para copiar. O CNPJ é preenchido pela conta da Enel; a da Cosern vem mascarada e precisa ser digitado. Login e verificação humana ficam com a pessoa: a Enel bloqueia navegador automatizado e a Neoenergia usa reCAPTCHA, então não há robô no servidor.

1. **Importar** o CSV (telefone e término) e o PDF de resultados (início, taxa, comissão) do Clube Charger. A prévia não grava. Só casa quando há uma única possibilidade; o resto vira pendência.
2. **Conta de luz** (Cosern ou Enel): os itens são lidos do PDF e a pessoa confirma. A soma precisa bater com o total e a unidade consumidora com a do local. O PDF vai para a pasta do condomínio.
3. **Fechar**: grava uma fotografia imutável. Correção gera nova revisão com motivo. Avisos em aberto exigem justificativa.

**Pasta do condomínio** (`chargePasta.js`): `Contas de energia/<ano>/<mm-aaaa>.pdf`, `Relatórios/<ano>/<mm-aaaa> - revisão N.pdf` (só o do condomínio, gerado do fechamento) e `Documentos/`. O CSV e o PDF do Clube Charger não são guardados: trazem recargas de vários condomínios e telefones.

**Cópia no OneDrive** (`onedrive.js`): o servidor não alcança o OneDrive. O Edge ou Chrome grava na pasta que a pessoa escolheu uma vez, com a pasta de todos os condomínios. Só acrescenta: nunca altera nem apaga.

O cadastro completo aparece no alto da página do condomínio, com o que falta preencher. A conta carregada completa os campos vazios (titular, CNPJ, endereço, classificação, número do cliente ou conta contrato). O titular da conta pode não ser o condomínio, por isso são dois CNPJs.

O local guarda para onde vai a restituição (Pix ou conta bancária, JSON cifrado). Aparece no fechamento para copiar; não entra nos relatórios. O sistema não faz a transferência.

O relatório do condomínio não mostra receita, taxas, imposto nem resultado. Telefones são gravados cifrados.

## Acesso do síndico

Página `/condominio`, API `/api/charge-portal`. Conta em `charge_acessos`, fora dos usuários da equipe, com sessão de 8 h assinada por chave derivada própria: um token não serve na área do outro. O administrador cria o acesso e envia o link (7 dias, uso único); senha esquecida = link novo. O síndico vê apenas a última revisão dos meses fechados dos locais liberados e o relatório do condomínio.

## Envio automático

Todo dia 10, às 9h de Fortaleza (`chargeEnvio.js`), quem tem acesso e senha criada recebe um e-mail com kWh, valor e o endereço `/condominio`. Sem PDF e sem dados de motoristas. Nasce desligado e se liga por condomínio. Só vai mês fechado; nova revisão gera novo aviso. Falha ou fechamento atrasado: tenta de novo toda manhã até o dia 28. Quem ligou o envio recebe lembrete nos dias 8 e 10 se faltar fechar. `CHARGE_ENVIO=desligado` para tudo.

## Onde fica

- Regras puras: `backend/src/dominio/charge/`
- Banco: `backend/src/models/Charge.js` · serviço: `chargeService.js` · PDF: `chargePdf.js`
- Teste: `node backend/src/dominio/__checks__/forteCharge.check.js`

Fora desta versão: API do Clube Charger, Tupi e ponto de rua.
