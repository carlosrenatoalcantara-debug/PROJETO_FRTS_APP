# EI360-01 — Relatório de Encerramento

**Data:** 13/12/2026  
**Repositório:** `carlosrenatoalcantara-debug/PROJETO_FRTS_APP`  
**Branch de trabalho:** `feature/ei360`

## 1. Resumo

A EI360-01 estabeleceu uma fundação nativa no backend existente do Forte Solar para registrar conexões de fontes, definir um contrato canônico de telemetria, aplicar escopo de tenant durante a ingestão e catalogar provedores candidatos. Foram acrescentados modelos, serviços, rotas de consulta, validações e testes unitários.

A implementação é aditiva: reutiliza Empresa, Cliente e AtivoEquipamento já existentes, sem criar cadastros paralelos para esses conceitos. O tipo `medidor` foi acrescentado ao cadastro existente de equipamentos.

### Efetivamente implementado

- Modelos Mongo/Mongoose para conexões EI360 e leituras de telemetria.
- Criptografia de credenciais de conexão por meio do serviço de criptografia já existente.
- Contrato de normalização e validação para leituras energéticas.
- Registro/catálogo de provedores e interfaces internas para conectores.
- Serviço de ingestão com escopo de empresa, validação de ativos, idempotência e deduplicação e tratamento de conflitos de eventos na mesma remessa.
- Rotas autenticadas para consultar estado e fontes suportadas.
- Inclusão dos modelos EI360 no registro central de escopos multi-tenant.
- Testes unitários da fundação e regressão de segurança de ativos.
- Documentação técnica da fundação em `docs/ei360/EI360-01-FUNDACAO.md`.

### Apenas preparado ou documentado

- Conectores de fabricantes, SolarZ, Tuya/Smart Life, Solarman, gateway local e importação manual aparecem no catálogo; nenhum conector externo concreto está habilitado/operacional.
- Não há fluxo de interface para cadastrar conexões, consentimentos ou credenciais.
- A ingestão é um serviço interno; não há endpoint público de sincronização, worker, agenda ou webhook.
- OCR, interpretação de faturas, conciliação energética, créditos, rateio, dashboards e alertas não foram implementados.
- Não foram configurados credenciais, APIs externas, infraestrutura de jobs ou armazenamento de faturas.

## 2. Arquivos

Comparação da fundação contra o ponto-base anterior à EI360-01 (`bacec86bdad150be434806fdf70e39e6a451eb63`) identificou as alterações abaixo. Não houve arquivo removido nesse intervalo.

| Arquivo | Estado | Finalidade |
|---|---|---|
| `backend/package.json` | Modificado | Adiciona o comando de teste focado da fundação EI360. |
| `backend/src/dominio/tenancy/index.js` | Modificado | Inclui os modelos EI360 no registro central de escopo de tenant. |
| `backend/src/ei360/connectorRegistry.js` | Criado | Catálogo e registro de conectores/provedores. |
| `backend/src/ei360/telemetryContract.js` | Criado | Contrato canônico, validação e normalização de telemetria. |
| `backend/src/models/AtivoEquipamento.js` | Modificado | Acrescenta o tipo de equipamento medidor ao modelo existente. |
| `backend/src/models/EI360Connection.js` | Criado | Persistência de conexões, escopo, estado, consentimentos e credencial cifrada. |
| `backend/src/models/EI360Telemetry.js` | Criado | Persistência de leituras normalizadas, referências e índices. |
| `backend/src/routes/ei360.js` | Criado | Rotas de consulta do estado e catálogo EI360. |
| `backend/src/server.js` | Modificado | Monta as rotas EI360 na aplicação Express existente. |
| `backend/src/services/ativoService.js` | Modificado | Reconhece o tipo de medidor no fluxo existente de ativos/identificação. |
| `backend/src/services/ei360SecretService.js` | Criado | Criptografa/decriptografa segredos e oferece projeção pública segura. |
| `backend/src/services/ei360TelemetryIngestion.js` | Criado | Orquestra sincronização interna, valida escopo e faz upsert idempotente. |
| `backend/tests/ei360/foundation.test.mjs` | Criado | Testes unitários da fundação e de isolamento/normalização. |
| `docs/ei360/EI360-01-FUNDACAO.md` | Criado | Descreve arquitetura, limites, segurança e próximos passos da fundação. |

**Observação de escopo:** a lista acima é a diferença da EI360-01 a partir do ponto-base informado, não o inventário de todo o trabalho anterior já presente na branch (por exemplo, auditoria e correções de segurança anteriores).

## 3. Arquitetura

### Modelos de dados

- **EI360Connection:** pertence a uma empresa existente (`Empresa`), pode referenciar cliente (`Cliente`) e ativo (`AtivoEquipamento`) existentes, registra provedor, status, escopos/consentimento e sincronização. O segredo fica em `secret_ciphertext`, com `select: false`; as serializações Mongoose removem esse campo e a projeção pública usa lista permitida.
- **EI360Telemetry:** guarda empresa/tenant, ativo e conexão de origem, métrica, valor, unidade, fluxo/direção, horários, fuso e qualidade. Possui índices de consulta e chave composta de idempotência.

Não foram criadas novas coleções de clientes, empresas ou ativos. A telemetria referencia os ativos existentes.

### Serviços, controllers e rotas

- **Serviços:** `ei360SecretService` e `ei360TelemetryIngestion` implementam as responsabilidades de segredo e ingestão. O contrato e o registro estão em `src/ei360`.
- **Controllers:** não foi criado controller EI360 separado. A própria camada de rotas trata os dois endpoints de consulta.
- **Rotas:** `GET /api/ei360/status` e `GET /api/ei360/sources`, montadas pelo servidor existente, protegidas por `protegerBloco('fv.engenharia')` e `exigirOrganizacao`.
- **Limite importante:** essas rotas consultam estado/fontes. Elas não fornecem endpoints para criar conexões nem para iniciar sincronização.

### Integração com cadastros existentes

O escopo de organização usa a empresa já associada à requisição. As conexões apontam para Empresa, opcionalmente Cliente e AtivoEquipamento. A ingestão valida que os ativos referenciados pertencem à empresa da conexão. O modelo existente de ativos aceita `medidor`; não foi criado cadastro de ativo separado. Não há integração nova com entidade Projeto na fundação: eventual vínculo de projeto permanece dependente da modelagem e das regras existentes do produto.

### Isolamento multi-tenant

O tenant/empresa é obtido pelo contexto autenticado do servidor, não aceito do payload do fornecedor. A conexão ativa é procurada dentro desse escopo; os ativos são verificados sob a mesma empresa; os documentos de telemetria recebem o tenant derivado do contexto confiável. Os dois modelos foram adicionados ao mapa central de escopo e possuem campos de empresa. A implementação não representa uma auditoria formal de todos os endpoints do sistema nem substitui testes de integração com autenticação e banco reais.

## 4. Conectores

O registro contempla chaves candidatas para APIs diretas (incluindo Huawei, Growatt, Deye, GoodWe, Sungrow, Solis, SolarEdge, Fronius e Hoymiles), além de Solarman, SolarZ, Tuya/Smart Life, gateway local e importação manual.

O registro sinaliza configuração conforme conectores registrados, mas a fundação não inclui cliente HTTP funcional para os serviços externos. Portanto:

- **Fabricantes:** contrato e pontos de extensão preparados; autenticação, paginação, limites de API, mapeamento real e testes sandbox ainda pendentes.
- **SolarZ:** listada como fonte candidata/alternativa; sem integração efetiva, credenciais ou validação comercial/técnica da cobertura.
- **Tuya/Smart Life:** listada como fonte candidata; ainda sem fluxo de autorização multiusuário, assinatura de requisições, gestão de tokens/refresh e mapeamento de dispositivos.
- **Como adicionar um fabricante:** criar implementação que cumpra a interface de leitura do registro, normalizar dados para o contrato canônico, registrar a chave do provedor, validar escopo/consentimento e acrescentar testes de contrato, erros, idempotência e isolamento. Segredos devem usar o serviço central de criptografia; nunca registrar credenciais ou respostas sensíveis em logs.

Nenhum fornecedor deve ser considerado pronto para produção com base apenas na presença no catálogo.

## 5. Segurança

- **Autenticação e autorização:** as rotas de consulta usam os middlewares já existentes de organização e permissão do bloco FV. A fundação depende do contexto autenticado da aplicação; ela não cria um mecanismo de autenticação próprio.
- **Credenciais:** segredos de conexão são cifrados com o `EncryptionService` existente (AES-256-GCM e `ENCRYPTION_KEY`), com contexto associado ao identificador da conexão. O campo é excluído da seleção padrão e removido das serializações públicas.
- **Isolamento:** buscas e validações de conexão/ativo são limitadas à empresa derivada da requisição/conexão; tenant enviado por fonte externa não é aceito como autoridade.
- **Controles ainda necessários:** validar política de rotação e gestão da chave em cada ambiente; revisar logs e tracing de ponta a ponta quando conectores forem ligados; testar permissões por papéis e tentativas cross-tenant através da API; definir retenção/expurgo e trilha de auditoria para credenciais e telemetria. A suíte atual não comprova segurança operacional completa.

## 6. Testes

Executados em espelho local da branch, porque o checkout Git não pôde ser obtido neste ambiente; os arquivos de código foram lidos da branch e reproduzidos no espelho para execução.

| Verificação | Resultado |
|---|---|
| `npm run test:ei360:foundation` | 7 testes aprovados, 0 falhas. Cobriu contrato/unidades/contexto, rejeição de valores inválidos, registro duplicado/estado de conector, cifra e redação de segredo, isolamento da ingestão, duplicatas e conflitos na mesma remessa, ativo fora da empresa e helpers/registro de tenant. |
| `node --test tests/ativos/ativoSeguranca.test.mjs` | 5 testes aprovados, 0 falhas, como regressão do fluxo de segurança de ativos. |
| `node --check` nos arquivos JS afetados | Sintaxe aprovada nos 11 arquivos JavaScript da alteração. |

### Não executados e limitações

- Suíte completa do backend.
- Testes de integração com MongoDB real, criação/uso dos índices, servidor Express em execução e tokens de autenticação reais.
- Chamadas a APIs de fabricantes, SolarZ ou Tuya; não havia credenciais nem conectores reais.
- Testes de carga, concorrência distribuída e recuperação de jobs.
- Pipeline CI associado ao HEAD final; não há resultado de CI apresentado neste encerramento.

Os testes unitários demonstram propriedades locais do código, mas não substituem validação em ambiente integrado.

## 7. Pendências

- Implementar conectores reais, fluxos de autorização, renovação de tokens e tratamento de limites/indisponibilidade.
- Definir serviço de sincronização (fila/worker/agendamento), retentativas, observabilidade e operação idempotente distribuída.
- Criar fluxos autorizados de cadastro/alteração/revogação de conexões e consentimentos.
- Decidir fonte de medição por caso de uso e reconciliar precisão, fuso, intervalos e semântica de cada fornecedor.
- Projetar armazenamento e ciclo de vida dos documentos de fatura; OCR, interpretação e revisão humana não estão implementados.
- Implementar conciliação entre geração, consumo, injeção e créditos, com regras tarifárias e validação de dados.
- Fazer análise formal de permissões, segregação entre empresas, retenção, auditoria e rotação/backup de chaves.
- Validar eventual vínculo com Projetos e outras entidades de negócio antes de ampliar os modelos.
- Obter credenciais de sandbox e documentação oficial de cada fornecedor, além de verificar requisitos contratuais e de privacidade.

Riscos técnicos incluem diferenças de semântica/unidade entre fabricantes, duplicidade ou atraso de medições, reprocessamento, dependência de disponibilidade e mudanças de API, configuração incorreta de chave criptográfica e falhas de autorização em caminhos ainda não cobertos por testes ponta a ponta.

## 8. Git e ambiente

- **Branch alvo e branch de trabalho:** `feature/ei360`.
- **Commit da implementação EI360-01 anterior a este relatório:** `2569d0e284e7d5484345f74a4cbe1764741098f2`.
- **Este relatório:** será adicionado como commit documental separado na mesma branch. O SHA resultante aparecerá no registro do GitHub após a gravação.
- **Arquivos removidos na diferença EI360-01:** nenhum.
- **Main, merge e deploy:** esta execução não alterou a branch `main`, não fez merge e não realizou deploy. Também não executou migrations nem escreveu em banco de produção.
- **Limite de verificação:** como não houve checkout Git local neste ambiente, a confirmação é baseada nas operações e metadados observados via GitHub para a branch alvo; não foi feita inspeção de estado de working tree local.
