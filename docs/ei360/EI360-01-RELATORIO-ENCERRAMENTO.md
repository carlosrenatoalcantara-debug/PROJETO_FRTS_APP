# EI360-01 — Relatório de Encerramento

**Data:** 13/12/2026  
**Repositório:** `carlosrenatoalcantara-debug/PROJETO_FRTS_APP`  
**Branch de trabalho:** `feature/ei360`

## 1. Resumo

### Revisão técnica final da EI360-01

- A matriz RBAC não tem bloco EI360 próprio. Mantida a proteção `fv.engenharia`: para as rotas atualmente existentes (somente GET informativo), perfis de engenharia/técnico/administração, diretor, comercial e visualizador conservam os níveis já definidos no catálogo; financeiro permanece sem acesso. GET exige apenas `visualizar`. Um bloco EI360 separado exigiria nova política e migração de permissões; não foi introduzido nesta revisão.
- `EI360Connection` já permite várias conexões por empresa/cliente/ativo e fornecedor: não há índice único de conta/provedor. Uma conexão com `ativo_id` nulo pode servir múltiplos ativos; cada leitura identifica seu ativo por `ativo_id`. A associação direta conexão-cliente/ativo é opcional e singular, usada como escopo/metadado.
- O vínculo de projeto deve continuar vindo do cadastro existente: `AtivoEquipamento.projeto_id` referencia `ProjetoFV`; `EI360Telemetry.ativo_id` aponta ao ativo. Para histórico por projeto, resolver primeiro os ativos por `empresa_id + projeto_id` e então consultar a telemetria por tenant e IDs dos ativos. Não foi duplicado `projeto_id` em conexão/telemetria.
- As rotas atuais não implementam CRUD de conexão nem consulta histórica; os testes de integração exercitam persistência Mongoose/serviço nessas operações e a rota Express real para auth/RBAC. Criar endpoints de conexão, sincronização ou histórico permanece decisão de etapa posterior.
- Ajustes aplicados: chave criptográfica EI360 validada como 64 hexadecimais (32 bytes) antes do uso; índices EI360 alinhados a consultas com tenant e removidos índices de campo redundantes; suíte de integração Express + MongoDB efêmero adicionada.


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
| `backend/package.json` | Modificado | Comandos de teste da fundação e da suíte de integração com MongoDB efêmero. |
| `backend/src/dominio/tenancy/index.js` | Modificado | Inclui os modelos EI360 no registro central de escopo de tenant. |
| `backend/src/ei360/connectorRegistry.js` | Criado | Catálogo e registro de conectores/provedores. |
| `backend/src/ei360/telemetryContract.js` | Criado | Contrato canônico, validação e normalização de telemetria. |
| `backend/src/models/AtivoEquipamento.js` | Modificado | Acrescenta o tipo de equipamento medidor ao modelo existente. |
| `backend/src/models/EI360Connection.js` | Criado e ajustado nesta revisão | Persistência multi-conexão; índices compostos por tenant/provedor/estado e tenant/cliente ou ativo. Sem unicidade que impeça fontes alternativas. |
| `backend/src/models/EI360Telemetry.js` | Criado e ajustado nesta revisão | Persistência de leituras; índices compostos tenant-scoped para idempotência e linha histórica, sem índices escalares redundantes. |
| `backend/src/routes/ei360.js` | Criado | Rotas de consulta do estado e catálogo EI360. |
| `backend/src/server.js` | Modificado | Monta as rotas EI360 na aplicação Express existente. |
| `backend/src/services/ativoService.js` | Modificado | Reconhece o tipo de medidor no fluxo existente de ativos/identificação. |
| `backend/src/services/ei360SecretService.js` | Criado e ajustado nesta revisão | Cifra/decripta segredos, projeção pública segura e validação fail-closed da chave hexadecimal de 32 bytes. |
| `backend/src/services/ei360TelemetryIngestion.js` | Criado | Orquestra sincronização interna, valida escopo e faz upsert idempotente. |
| `backend/tests/ei360/foundation.test.mjs` | Criado e ajustado nesta revisão | Testes unitários da fundação, isolamento, normalização e formato da chave de criptografia. |
| `backend/tests/ei360/integration.test.mjs` | Criado nesta revisão | Testes com Express e MongoDB Memory Server: auth/RBAC, múltiplas conexões, isolamento tenant, ingestão, deduplicação, histórico por ativo/projeto e ativo fora de escopo. |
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

### Autorização revisada

A tabela `CATALOGO_BLOCOS` em `backend/src/services/rbacBlocos.js` define `fv.engenharia` como “Engenharia e operação”, com níveis nenhum/visualizar/editar. Perfis padrão conferidos: engenheiro e técnico têm editar; diretor, comercial e visualizador têm visualizar; financeiro tem nenhum; administrador administra. `protegerBloco` é fail-closed, mapeia GET/HEAD para visualizar e usa ajustes individuais persistidos (`User.permissoes_blocos`) sobre os padrões. A montagem atual em `server.js` exige esse bloco e `exigirOrganizacao`. A permissão é adequada para as rotas informativas presentes e compatível com os papéis que já podem visualizar engenharia. Operações de criação/alteração de conexões não existem hoje; se forem propostas, exigirão `editar` explicitamente. Uma permissão EI360 separada deverá ser introduzida somente com decisão de produto e defaults compatíveis para evitar revogação surpresa.

## 5. Segurança

- **Autenticação e autorização:** as rotas de consulta usam os middlewares já existentes de organização e permissão do bloco FV. A fundação depende do contexto autenticado da aplicação; ela não cria um mecanismo de autenticação próprio.
- **Credenciais:** segredos de conexão são cifrados com o `EncryptionService` existente (AES-256-GCM e `ENCRYPTION_KEY`), com contexto associado ao identificador da conexão. A revisão valida que a variável tenha exatamente 64 caracteres hexadecimais antes de cifrar/decriptar; chave ausente/malformada falha fechado. O campo é excluído da seleção padrão e removido das serializações públicas.
- **Isolamento:** buscas e validações de conexão/ativo são limitadas à empresa derivada da requisição/conexão; tenant enviado por fonte externa não é aceito como autoridade.
- **Controles ainda necessários:** validar política de rotação e gestão da chave em cada ambiente; revisar logs e tracing de ponta a ponta quando conectores forem ligados; testar permissões por papéis e tentativas cross-tenant através da API; definir retenção/expurgo e trilha de auditoria para credenciais e telemetria. A suíte atual não comprova segurança operacional completa.

## 6. Testes

### Execução de validação final (13/12/2026)

Não foi possível executar a suíte corrente no checkout real da branch:

- O único checkout Git local encontrado está em `feat/integracao-ae`, HEAD `c3e3086d61da3d6a1e969a4dbb34406eee49e964`, e contém um diretório não commitado `sprint-p0a-source-of-truth`. Ele foi preservado sem alterações.
- `git fetch --no-tags origin feature/ei360` falhou com `Could not resolve host: github.com`.
- Portanto, não foi seguro trocar de branch ou rodar `npm ci` no checkout disponível. O lockfile atual da branch foi lido via GitHub; versões travadas relevantes: Express 4.22.2, Mongoose 9.7.3, MongoDB Memory Server 11.2.0 e jsonwebtoken 9.0.3. As versões instaladas no checkout incompatível coincidem nesses quatro pacotes, mas esse checkout não contém a revisão EI360-01 atual e não foi usado para alegar aprovação.

| Comando/verificação | Resultado observado |
|---|---|
| `npm run test:ei360:foundation` | Rodado no espelho parcial local: 7 passaram, 0 falharam. O teste executado não continha a nova verificação de formato da chave que está no HEAD atual; resultado não valida a suíte corrente. |
| `node --test tests/ativos/ativoSeguranca.test.mjs` | Rodado no espelho parcial: 5 passaram, 0 falharam. Não é resultado de checkout da branch atual. |
| `npm run test:ei360:integration` | Não executou casos. O espelho não tinha `mongoose` instalado (`ERR_MODULE_NOT_FOUND`) e encerrou na resolução do módulo. |
| `node --check` em arquivos EI360 | Sintaxe aprovada para os blobs atuais da branch obtidos via GitHub: `ei360SecretService.js`, `EI360Connection.js`, `EI360Telemetry.js`, `foundation.test.mjs` e `integration.test.mjs`. |
| JSON do manifesto | `backend/package.json` e `backend/package-lock.json` foram lidos; o lock inclui MongoDB Memory Server e as versões listadas acima. Nenhuma instalação/restauração foi feita. |

### Cobertura integrada que continua pendente

A suíte `backend/tests/ei360/integration.test.mjs` foi preparada com Express, MongoDB Memory Server, modelos reais e serviço de ingestão. O código inclui verificações de autenticação/RBAC, conexão multiempresa, isolamento entre duas empresas, ingestão, deduplicação, consulta histórica e rejeição de ativo fora do escopo. Contudo, **nenhum desses casos foi executado nesta validação**.

Assim, não há confirmação runtime de inicialização do Express/MongoDB Memory Server, criação dos índices com `syncIndexes()`, nem de isolamento multiempresa em Mongo real. Os resultados 7/7 e 5/5 acima são de um espelho anterior e são informativos apenas como referência, não como aprovação da branch atual. A etapa de validação final permanece bloqueada até haver checkout atualizado de `feature/ei360` e dependências restauradas conforme o lockfile.

## 7. Pendências

- Implementar conectores reais, fluxos de autorização, renovação de tokens e tratamento de limites/indisponibilidade.
- Definir serviço de sincronização (fila/worker/agendamento), retentativas, observabilidade e operação idempotente distribuída.
- Criar fluxos autorizados de cadastro/alteração/revogação de conexões e consentimentos.
- Decidir fonte de medição por caso de uso e reconciliar precisão, fuso, intervalos e semântica de cada fornecedor.
- Projetar armazenamento e ciclo de vida dos documentos de fatura; OCR, interpretação e revisão humana não estão implementados.
- Implementar conciliação entre geração, consumo, injeção e créditos, com regras tarifárias e validação de dados.
- Fazer análise formal de permissões, segregação entre empresas, retenção, auditoria e rotação/backup de chaves. A chave atual não implementa rotação de ciphertext; o campo de versão não resolve essa operação por si só.
- Manter o vínculo de projeto via `AtivoEquipamento.projeto_id`; validar a semântica dos projetos e dos escopos de cliente/ativo na futura API sem duplicar relação.
- Obter credenciais de sandbox e documentação oficial de cada fornecedor, além de verificar requisitos contratuais e de privacidade.

Riscos técnicos incluem diferenças de semântica/unidade entre fabricantes, duplicidade ou atraso de medições, reprocessamento, dependência de disponibilidade e mudanças de API, configuração incorreta de chave criptográfica e falhas de autorização em caminhos ainda não cobertos por testes ponta a ponta.

## 8. Git e ambiente

- **Branch alvo e branch de trabalho:** `feature/ei360`.
- **Commit da implementação EI360-01 original:** `2569d0e284e7d5484345f74a4cbe1764741098f2`.
- **Commits desta revisão técnica:** alteração limitada a testes, índices EI360, validação de configuração de chave e documentação, todos feitos em `feature/ei360`.
- **HEAD de código anterior à última atualização documental:** `90bc34b4f1169db242b07ff10fc04d5298275727` (revisão e testes preparados). O relatório atualizado é um commit documental separado na mesma branch.
- **Arquivos removidos na diferença EI360-01:** nenhum.
- **Main, merge e deploy:** esta execução não alterou a branch `main`, não fez merge e não realizou deploy. Também não executou migrations nem escreveu em banco de produção.
- **Limite de verificação:** como não houve checkout Git local neste ambiente, a confirmação é baseada nas operações e metadados observados via GitHub para a branch alvo; não foi feita inspeção de estado de working tree local.

## Adendo — Validação final executada em ambiente local

Este adendo substitui o estado pendente registrado anteriormente nesta seção.

- Data/hora informada pelo executor local: 2026-12-13 10:49:33 -03:00.
- Branch testada: `feature/ei360`.
- Commit de código testado: `3fcef0b75caed8f4a1e11262fa17030eb6974b92`.
- Dependências restauradas com `npm ci` a partir de `backend/package-lock.json`; o npm informou 263 pacotes adicionados.
- Versões confirmadas: Express 4.22.2, jsonwebtoken 9.0.3, MongoDB Memory Server 11.2.0 e Mongoose 9.7.3.
- O npm avisou que os scripts de instalação de `mongodb-memory-server` e `tesseract.js` não estavam aprovados por `allowScripts`. Apesar do aviso, os comandos de teste terminaram com código de sucesso; a suíte de integração iniciou o MongoDB Memory Server e foi aprovada.

| Suíte/verificação | Executados | Aprovados | Reprovados |
|---|---:|---:|---:|
| `npm run test:ei360:foundation` | 8 | 8 | 0 |
| `npm run test:ei360:integration` | 6 | 6 | 0 |
| `node --test tests/ativos/ativoSeguranca.test.mjs` | 5 | 5 | 0 |
| **Total de testes** | **19** | **19** | **0** |

- Sintaxe: aprovada em 13 arquivos JavaScript/ESM.
- Integração Express e MongoDB Memory Server: executada nesta validação.
- Índices criados e verificados no banco efêmero:
  - Conexões: `ei360_tenant_provider_status`, `ei360_tenant_client_provider_status`, `ei360_tenant_asset_provider_status`.
  - Telemetria: `ei360_reading_idempotency` (único), `ei360_asset_timeline`, `ei360_tenant_metric_timeline`.
- Os testes de integração passaram para autenticação/RBAC, conexões em duas empresas, isolamento multi-tenant, ingestão, deduplicação, consulta histórica ligada a projeto por meio do ativo e rejeição de ativo de outra empresa. A suíte de fundação passou para proteção de credenciais e normalização.
- Falhas de teste: nenhuma.
- A única interrupção anterior foi causada pelo Windows PowerShell 5.1 tratando um aviso de stderr do npm como erro do PowerShell. A captura foi ajustada no script de validação; não foi necessária correção de código da EI360-01.
- Limites: validação feita em checkout independente e banco efêmero. Não houve acesso a banco real, migrations, deploy ou merge.
- O relatório foi atualizado em commit separado após os testes. A branch `feature/ei360` contém a atualização; o SHA final do relatório está registrado no histórico da branch.

