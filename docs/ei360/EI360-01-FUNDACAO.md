# EI360-01 — Fundação e Integração

**Branch:** feature/ei360  
**Status:** fundação de backend implementada; integrações reais não configuradas.

## Objetivo e limites

O EI360 é servido pela aplicação Forte Solar em /api/ei360. A fundação reutiliza Empresa como tenant, Cliente e AtivoEquipamento como entidades existentes e o EncryptionService atual. Não cria cadastros paralelos de empresa, cliente ou equipamento.

Esta fase implementa contrato de telemetria, catálogo/registro extensível de conectores, persistência de conexões e leituras, serviço de ingestão tenant-scoped e endpoints informativos. Não conecta fabricante, SolarZ ou Tuya sem credenciais e homologação. Não modifica a lógica FV, EV ou BESS; acrescenta apenas o tipo medidor ao mesmo cadastro existente de AtivoEquipamento e código QR MED para novos ativos desse tipo.

## Componentes

### API nativa e autorização

- GET /api/ei360/status informa estado da fundação e conectores configurados.
- GET /api/ei360/sources lista fornecedores candidatos e papel/prioridade.
- server.js monta o router com proteção do bloco fv.engenharia e exigirOrganizacao.
- A lista mostra conectores como não configurados até que uma implementação seja registrada. A rota não declara integração operacional por existir no catálogo.

### Modelos

- EI360Connection referencia empresa_id, Cliente opcional e AtivoEquipamento opcional. Armazena fornecedor, consentimento/estado, scopes e sincronização; credenciais ficam em secret_ciphertext, com select:false e removidas de toJSON/toObject.
- EI360Telemetry referencia empresa_id, AtivoEquipamento e conexão. Guarda métrica, tipo de leitura, valor/unidade, direção do fluxo, timestamps de medição/coleta, timezone de origem, intervalo, qualidade, versão do conector e ID externo.
- EI360Connection e EI360Telemetry estão classificadas em TENANCY.ESCOPO_TENANT; as consultas do serviço ainda filtram explicitamente empresa_id.
- Índice único por tenant/conexão/ID de origem/métrica/instante suporta ingestão idempotente. Índices adicionais atendem consultas por ativo e métrica em linha temporal.
- Não armazena payload bruto do fornecedor. O contrato guarda apenas dados normalizados e proveniência mínima.

Os modelos apontam para Empresa, Cliente e AtivoEquipamento existentes; não duplicam seus cadastros. O medidor usa AtivoEquipamento.tipo = medidor, sem um novo catálogo de dispositivos.

### Contrato canônico e conectores

backend/src/ei360/telemetryContract.js valida métricas, unidade, tipo de leitura, valor, intervalo temporal, qualidade e identidade de origem. Distingue potência instantânea de energia acumulada ou de intervalo, além de importação e exportação. Tenant, provider e conexão são injetados pelo backend e não aceitos do payload do conector.

backend/src/ei360/connectorRegistry.js fornece registry com validação da interface fetchTelemetry e catálogo de candidatos: APIs diretas de fabricantes, Solarman, SolarZ, Tuya, gateway local e importação suplementar. As prioridades seguem a decisão do projeto: API oficial direta; SolarZ como fallback; medidores/gateway como fontes próprias. Não há adaptador de fabricante/Tuya/SolarZ registrado nesta entrega.

### Serviço de ingestão

backend/src/services/ei360TelemetryIngestion.js:
1. busca conexão ativa pelo par _id + empresa_id;
2. resolve conector pelo provider;
3. descriptografa credenciais somente no backend e as passa ao adaptador;
4. normaliza cada leitura injetando empresa, conexão e provider do registro autenticado;
5. valida que todos os AtivoEquipamento referenciados pertencem ao mesmo empresa_id;
6. grava por upsert idempotente e atualiza estado/instante da coleta.

O serviço é injetável para testes. Ainda não é chamado por job, scheduler, rota de conexão nem integração externa; não existem credenciais de piloto ligadas.

### Segurança multi-tenant e credenciais

- /api/ei360 exige sessão/RBAC e tenant no JWT pelo middleware já existente.
- Conexão sempre tem empresa_id obrigatório.
- Busca de conexão e busca de ativos são filtradas por empresa_id; conexão e ativo de outra empresa não podem alimentar a ingestão.
- O contrato ignora empresa_id/provider/connection_id enviados pela fonte e usa valores do contexto do servidor.
- Tokens e segredos são cifrados com AES-256-GCM via EncryptionService e ENCRYPTION_KEY, usando ID da conexão como contexto. O helper público expõe uma allowlist sem ciphertext/credenciais.
- O segredo não é registrado em logs. Não há tela/API de consentimento, armazenamento OAuth real nem rotação/revogação automática nesta fase.

## Testes

Teste focal: backend/tests/ei360/foundation.test.mjs  
Comando: cd backend && npm run test:ei360:foundation

Cobertura: contrato e unidades; rejeição de valores/intervalos inválidos; tenant controlado pelo backend; registry e status de fontes; cifra/contexto e ausência de segredo na visão pública; ingestão com filtro de tenant e recusa de ativo fora do escopo.

## O que está operacional

- Rotas informativas protegidas do módulo nativo.
- Contrato de dados e normalização canônica.
- Registry extensível e catálogo de provedores não configurados.
- Modelos de conexão e telemetria com escopo de tenant e índices de idempotência.
- Serviço de ingestão injetável, incluindo validação de posse do ativo e gravação idempotente.
- Cifra/decifra server-side para credenciais, sem resposta pública do segredo.
- Cadastro de medidor reutilizando AtivoEquipamento.

## Dependências ainda pendentes

- Credenciais e contratos de API de cada fabricante e SolarZ; dados/consentimento multi-cliente da Tuya; região, plano, quotas e limites.
- Inventário de fabricante/modelo/firmware dos ativos e medidores reais, mapeamento entre IDs externos e AtivoEquipamento.
- Job/fila de polling, retries com backoff, limites de quota, observabilidade e política de retenção.
- CRUD seguro de conexões e fluxo oficial de OAuth/consentimento/revogação.
- Homologação de precisão, granularidade, timezone, contador acumulado, reset/rollover e dados históricos.
- Storage e pipeline OCR; ledger de créditos; motor de conciliação; dashboards, alertas e interface frontend.
- Estratégia operacional de criação de índices em ambiente controlado. Nenhum índice foi aplicado manualmente e nenhuma migration foi executada.

## Próximos passos para EI360-02

1. Inventariar ativos e medidores do piloto usando o cadastro existente; confirmar diagrama elétrico, cliente/UC e autorização do titular.
2. Obter documentação, acesso e limites comerciais do fabricante/API oficial e da SolarZ; validar Tuya para OAuth/Device Data Sharing multi-cliente.
3. Escolher um fabricante e um medidor reais para piloto e registrar contrato de payload/DP, unidades, timezone e critérios de qualidade.
4. Criar fluxo autorizado de conexão e revogação com segredos cifrados e permissão mínima.
5. Implementar primeiro adaptador oficial aprovado; usar mocks contratuais nos testes e manter SolarZ como fallback somente quando permitido.
6. Ligar o serviço de ingestão a uma fila/job com deduplicação, retry, telemetria operacional e testes cross-tenant de integração.
7. Comparar leituras com portal e medição/fatura de referência antes de declarar suporte ou ativar coleta contínua.

Não iniciar OCR, ledger, conciliação ou dashboards antes de fechar esses critérios e aprovar a entrega EI360-01.
