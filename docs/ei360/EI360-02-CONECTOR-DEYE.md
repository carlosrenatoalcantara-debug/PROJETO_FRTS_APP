# EI360-02 — Conector Deye (DeyeCloud OpenAPI)

**Estado:** leitura da API homologada com a conta real em 25/12/2026 (micro e inversor string). Conector registrado, com tela de conexão e coleta diária. O caminho completo (tela → banco → coleta) foi testado com a Deye simulada; ainda não rodou com a conta real.

Fonte: [Quick Start](https://developer.deyecloud.com/start) e a especificação `https://us1-developer.deyecloud.com/v2/api-docs`, lidas em 25/12/2026.

## O que coleta
- **Energia por dia** (`/device/history`, granularidade 2, chave `Production`, kWh).
- **Potência CA atual** (`/device/latest`, chave `TotalActiveACOutputPower`, W), com a hora do equipamento.

Por inversor/microinversor, ligado ao ativo pelo **número de série** do cadastro.

- Só dias encerrados há 6 h ou mais, no fuso do equipamento. Cada coleta relê os últimos 15 dias: se o equipamento ficou sem internet e completou o dia depois, o valor sobe. Nunca desce, para uma resposta zerada da Deye não apagar o que já foi lido.
- Somente leitura: nenhum endpoint de comando (`/order/*`) é usado.
- Série repetida em dois ativos não é atribuída a nenhum.

## Conexão e coleta
- Configurações → Monitoramento. Ver: bloco `fv.engenharia`. Conectar, coletar e desconectar: `configuracoes` nível `administrar`. Uma conexão por empresa.
- Rotas: `GET|PUT|DELETE /api/ei360/deye` e `POST /api/ei360/deye/coletar` (202; o andamento sai no GET).
- A credencial é conferida na Deye antes de gravar. Exige `ENCRYPTION_KEY` no servidor. Desconectar apaga a credencial e mantém as leituras.
- Automática às 7h30 (America/Fortaleza), só energia: 30 dias na primeira vez, 15 nas seguintes. `EI360_AGENDA=desligada` desliga.
- A trava contra coleta dupla vale por processo. Com mais de uma instância do servidor, a coleta repetiria chamadas à Deye, sem duplicar leituras.

## Credenciais (`secrets` da conexão, cifradas)
`regiao` (`us`, `eu`, `india`), `app_id`, `app_secret`, `email` (ou `username`, ou `mobile` + `country_code`), `password_sha256`, `company_id` (conta de empresa). O token vale 60 dias; o conector pede um por coleta.

## O que a conta real mostrou de diferente da documentação
- A energia diária vem como `Production`, não `generation`.
- `/device/list` volta vazio em conta de empresa: os equipamentos saem de `/station/list` + `/station/device` (10 usinas por vez).
- O dia de `endAt` entra no resultado.
- Conta com `company_id`: sem ele o acesso é o pessoal, sem usinas.
- O fuso da usina pode estar cadastrado errado no portal (apareceram Cayenne e Buenos Aires); o conector usa o do equipamento.

## Homologação
1. Criar a aplicação em https://developer.deyecloud.com/app e anotar AppId e AppSecret.
2. `cd backend && npm run ei360:deye:homologar`: pede as credenciais no terminal, não grava nada e omite séries e nomes de usina.
3. Conferir a geração diária com o aplicativo da Deye.

## Em aberto
- Consumo e rede: vieram zerados no inversor de exemplo (sem medidor); não são coletados.
- Inversor híbrido/bateria: nenhum apareceu na amostra; não homologado.
- Limite de requisições: não encontrado na documentação.
- Datalogger offline por mais de 15 dias: os dias mais antigos ficam como estavam.
- Gráficos e alertas sobre as leituras: ainda não existem.
