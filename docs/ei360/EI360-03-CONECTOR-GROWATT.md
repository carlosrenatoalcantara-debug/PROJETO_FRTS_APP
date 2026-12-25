# EI360-03 — Conector Growatt (OpenAPI V4)

**Estado:** leitura da API homologada com a conta real em 25/12/2026, no tipo `max` (conferido com o portal). O tipo `min` está fora: ver Em aberto. Conector registrado, com tela e coleta diária. O caminho completo (tela → banco → coleta) foi testado com a Growatt simulada; ainda não rodou com a conta real.

Fonte: [New API](https://www.showdoc.com.cn/2540838290984246/0), lida em 25/12/2026.

## O que coleta
- **Energia por dia** de cada inversor, em kWh, ligada ao ativo pelo **número de série**.
- A V4 não tem total diário: `queryDevicesHistoricalData` devolve as leituras do dia, cada uma com o acumulado (`eacToday`; `powerToday` no tipo `inv`). O conector usa o maior valor do dia e descarta o total de ontem que o inversor pode repetir ao amanhecer.
- Só dias encerrados há 6 h ou mais. Pede do mais novo para o mais antigo, até 50 séries por chamada: relê sempre os últimos 7 dias e, até 30 dias atrás, só o que falta.
- Somente leitura: nenhum endpoint de ajuste é usado.

## Conexão e coleta
- Configurações → Monitoramento → Growatt. Só pede o token. Rotas `GET|PUT|DELETE /api/ei360/growatt` e `POST /api/ei360/growatt/coletar`, com as mesmas permissões da Deye.
- O token é conferido na Growatt antes de gravar; se não alcançar nenhum equipamento, é recusado.
- Automática às 7h30, junto com a Deye.

## O que a conta real mostrou
- A V1 (`/v1/plant/list`) devolve zero usinas para token de instalador; a V4 devolve os equipamentos.
- As horas vêm no horário local da usina, sem informar o fuso. O conector assume `America/Fortaleza`.
- Os valores são float de 32 bits (137,10000610…); são arredondados a 3 casas.

## Limites
- A documentação fala em uma consulta a cada 5 minutos, sem dizer se por token ou por equipamento. No teste, tipos diferentes em sequência passaram. Repetir com os mesmos equipamentos em outro dia não foi testado.
- Se o limite aparecer, o conector espera 5 minutos e repete, até cerca de 1 hora por coleta. O que faltar fica para a próxima, e a tela avisa quantos dias.

## Token
Portal oss.growatt.com → API Management. O token chega por e-mail. O vínculo dos equipamentos é feito em "Set synchronize devices", com o código do instalador.

## Homologação
`cd backend && npm run ei360:growatt:homologar`: pede o token no terminal, não grava nada e omite séries.

## Em aberto
- Tipo `min` (ex.: MIN 5000TL-X): `eacToday` veio com 0,4 kWh enquanto o portal mostrava 32,2. Falta descobrir o campo certo; o script de homologação lista todos os contadores.
- Híbridos e baterias (`sph`, `spa`, `storage`, `wit`, `sph-s`, `noah`): a energia de saída inclui descarga da bateria; não homologados, ficam de fora com aviso na tela.
- Tipo `inv`: segue a documentação; nenhum apareceu na conta.
- Usina em outro fuso: não atendida.
