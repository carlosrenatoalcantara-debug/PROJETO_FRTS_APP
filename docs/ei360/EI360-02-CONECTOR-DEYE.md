# EI360-02 — Conector Deye (DeyeCloud OpenAPI)

**Estado:** código e testes simulados prontos; **falta homologar com a conta real**. O conector não está registrado no servidor: `/api/ei360/sources` segue mostrando a Deye como não configurada.

Fonte: [Quick Start](https://developer.deyecloud.com/start) e a especificação `https://us1-developer.deyecloud.com/v2/api-docs`, lidas em 25/12/2026.

## O que coleta
Energia gerada por dia e por inversor/microinversor (`/device/history`, granularidade 2, chave `generation`), ligada ao ativo pelo **número de série** do cadastro.

- Só dias encerrados há 6 h ou mais, no fuso do equipamento. A ingestão não regrava leituras; o dia corrente ficaria congelado com valor parcial.
- Somente leitura: nenhum endpoint de comando (`/order/*`) é usado.
- Série repetida em dois ativos não é atribuída a nenhum.

## Credenciais (`secrets` da conexão, cifradas)
`regiao` (`us`, `eu`, `india`), `app_id`, `app_secret`, `email` (ou `username`, ou `mobile` + `country_code`), `password_sha256`, `company_id` (conta de empresa). O token vale 60 dias; o conector pede um por coleta.

## Homologação
1. Criar a aplicação em https://developer.deyecloud.com/app e anotar AppId e AppSecret.
2. `cd backend && npm run ei360:deye:homologar`: pede as credenciais no terminal, não grava nada e omite séries e nomes de usina.
3. Conferir a geração diária com o aplicativo da Deye.

## Em aberto, depende da homologação
- Nomes e unidades dos pontos de potência, consumo e rede (a Deye não os documenta).
- Se `endAt` entra no resultado (o código aceita os dois casos) e o formato do fuso.
- Limite de requisições: não encontrado na documentação.
- Datalogger que fica offline por mais de 6 h e envia depois: o dia pode ter sido gravado incompleto. Exige decidir como corrigir leitura já salva.
- Tela/rota de cadastro da conexão e agendamento da coleta.
