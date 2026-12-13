
# EI360-00 — Auditoria Técnica e Arquitetural

**Data:** 2026-12-13  
**Branch:** feature/ei360  
**Issue:** [#4](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/issues/4)  
**Escopo:** auditoria estática; sem implementação, migrations, deploy, merge ou acesso a produção.

## 1. Resumo executivo

A base contém cadastro de empresas, clientes, ativos, beneficiários e faturas, além de helpers de tenancy. Não foi localizada cadeia EI360 funcional para ingestão de telemetria de inversores/medidores, normalização temporal e conciliação auditável de energia/créditos.

Achados principais:

- O modelo de ativos guarda fabricante/modelo e credenciais, mas não inclui tipo medidor nem histórico temporal de leituras.
- **Risco alto de segredo (P1):** os endpoints gerais de criar/listar/ler/atualizar ativos podem persistir ou devolver conectividade.senha_wifi em claro; o endpoint de comissionamento por QR cifra e mascara esse campo. O código prova comportamento da API, mas não prova exposição de valores reais em produção.
- O fluxo de faturas é dividido: PDFs sem texto extraível não têm OCR garantido; o parser “universal” documenta fallback OCR que não é chamado no caminho examinado; intake service não está montado no servidor.
- Beneficiárias armazenam rateio e vigência, mas isso não é ledger de créditos. Não foi encontrada conciliação entre geração, consumo, injeção e compensação.
- APIs diretas de fabricantes, SolarZ e integração Tuya multi-cliente são opções/decisões documentadas, não conectores comprovados no código.
- Rotas principais de ativos e fatura inteligente aplicam tenant; o mount da rota legada de fatura não mostra middleware de organização e requer revisão/teste.

**Direção recomendada:** inventariar equipamentos reais e validar direitos/quotas de API e topologia elétrica. Depois, construir adaptadores por fonte, modelo canônico com proveniência e unidade, medições temporais e ledger explicável. Corrigir exposição de segredos antes de inserir credenciais.

## 2. Escopo e método

Lidos integralmente:

- [AGENTS.md](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/AGENTS.md)
- [README ei360](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/docs/ei360/README.md)
- [Decisão Smart Life/Tuya](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/docs/ei360/DECISAO-MEDIDORES-SMART-LIFE-TUYA.md)
- [Decisão SolarZ](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/docs/ei360/DECISAO-SOLARZ-CONECTOR.md)

Inspecionei arquivos no branch remoto feature/ei360 por GitHub. O clone local falhou por erro de resolução DNS para github.com. Não foi possível confirmar o estado local do Git, HEAD integral, instalar dependências ou executar testes. O commit visível nos documentos era c45f168bcc78e516a9e2eba43887a8f03c93a536, sem confirmação de que seja o HEAD integral atual. Nenhum banco, produção, segredo ou dispositivo foi acessado. Testes: **não executados**, não aprovados.

“Não localizado” significa que o componente não foi encontrado nos caminhos/código examinados, não prova inexistência em sistemas externos.

## 3. Matriz de status

| Área | Status | Constatação |
|---|---|---|
| Branch e Git | Parcial | Branch remota identificada; clone falhou, sem confirmação do estado local |
| Tenancy | Parcial | Middleware/helpers existentes; rotas principais aplicam escopo; rota legada requer revisão |
| Cadastro de inversor | Parcial | Cadastro de ativo existe, sem conector/telemetria comprovados |
| APIs de fabricantes | Não comprovadas | Nenhum cliente operacional encontrado nos caminhos auditados |
| SolarZ | Fallback documentado | Código de integração não comprovado; API real precisa validação |
| Smart Life/Tuya multi-cliente | Hipótese | Sem OAuth/token/DP/ingestão comprovados no código |
| Medidores diversos | Ausente na cadeia examinada | Tipo e série temporal de medidor não encontrados |
| OCR/faturas | Parcial | Imagem tem caminhos de visão; PDF escaneado sem fallback consistente |
| Conciliação/créditos | Não localizada | Sem ledger energético e sem série canônica observada |
| Segredos | P1 / alto | CRUD geral expõe valor sem máscara; armazenamento depende do caminho de escrita |
| Testes | Não executados | Sem checkout local reproduzível |

## 4. Evidências e análise

### 4.1 Tenancy e segurança

O servidor monta ativos com RBAC e exigirOrganizacao. Faturas inteligentes também têm escopo organizacional. Middleware deriva empresa do contexto autenticado e falha se estiver ausente. Controllers de ativos, faturas inteligentes e beneficiários usam helpers de tenancy.

A rota legada /api/fatura é montada com permissão CADASTRO, sem exigirOrganizacao visível naquele ponto. Isso não prova vulnerabilidade, pois o controller pode aplicar filtros próprios. É uma lacuna que exige revisar acessos e testar tenant A contra tenant B. A rota de debug de fatura que devolve texto extraído também precisa de controle e proteção.

Evidências:
- [server.js — mounts](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/server.js#L258)
- [RBAC middleware](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/middleware/rbacMiddleware.js)
- [Tenancy helpers](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/dominio/tenancy/index.js)
- [Beneficiárias controller](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/controllers/beneficiariasController.js)

AtivoEquipamento guarda empresa, fabricante/modelo, conectividade com senha Wi-Fi e campos de portal/logger/usuário/senha. Um endpoint específico de monitoramento cifra usuário/senha. Contudo, leitura e atualização do ativo retornam o documento completo; atualização copia conectividade diretamente. Assim, senha Wi-Fi pode passar por escrita sem cifragem e sair na resposta. O helper de descriptografia aceita legado em texto claro, exigindo compatibilidade cuidadosa. Isso é risco no código, não confirmação de exposição de credenciais reais.

- [Modelo AtivoEquipamento](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/models/AtivoEquipamento.js#L49)
- [Leitura do ativo](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/controllers/ativosController.js#L79)
- [Credenciais de monitoramento](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/controllers/ativosController.js#L237)
- [Atualização do ativo](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/controllers/ativosController.js#L422)
- [Cifragem de ativos](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/services/ativoSeguranca.js)
- [Serviço de encryption](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/security/encryption.js)

**P0:** revisar allowlist, proteção em todos os writes, respostas/logs e compatibilidade dos dados legados antes de cadastrar segredos de integrações. Segredos devem ficar server-side, vinculados a tenant e provedor, com revogação/rotação e nunca ser devolvidos ao frontend.

### 4.2 APIs diretas dos fabricantes e SolarZ

Nenhum conector operacional de APIs de inversor ou SolarZ foi comprovado nos caminhos auditados. Catálogo e campos de portal são cadastro, não telemetria. A decisão documental favorece API oficial direta e mantém SolarZ como fallback até comparação de cobertura.

| Fonte | Documentação pública localizada | Pendências |
|---|---|---|
| SolarEdge | [Portal developer](https://developer.solaredge.com/) descreve API e OAuth 2.0 | Escopos, quota, cobertura e autorização da empresa |
| Solis | [SolisCloud guide](https://developer.soliscloud.com/guide/) documenta integração e onboarding | Aprovação comercial, região, preço e limites |
| Deye | [Deye Developer](https://developer.deyecloud.com/) | Acesso, modelos e quotas |
| GoodWe | [OpenAPI](https://openapi.goodwe.com/) e [documentação](https://community.goodwe.com/static/images/2024-08-20597794.pdf) apontam acesso organizacional SEMS e possível licença de terceiros | Licença, precisão e histórico |
| Sungrow | [iSolarCloud Developer](https://developer-api.isolarcloud.com/) | Aprovação, plano e API key |
| Huawei | [Manual OpenAPI de 2019](https://docs.rs/crate/huawei_client/latest/source/docs/Communicate%20with%20FusionSolar%20through%20an%20openAPI%20account.pdf) é histórico | Revalidar limites/documentação atuais |
| Growatt | [Termos oficiais](https://server.growatt.com/userTerms/termsOfUse_en.html) mencionam plataformas parceiras autorizadas | Processo e dados API atuais não confirmados |
| Fronius, Hoymiles, Solarman, Kehua | Verificação insuficiente nesta auditoria | Identificar modelos e documentação oficial; Solarman é ecossistema/logger, não fabricante |

As referências comprovam documentação pública, não acesso contratual da Forte Solar. Quotas e preços variam e devem ser validados com os modelos/contas do piloto.

SolarZ documenta usuário de API próprio, permissões comparáveis a colaborador e revogação: [artigo de ajuda](https://monitoramento.ajuda.solarz.com.br/monitoramento/como-utilizar-a-funcionalidade-usuario-de-api-na-s). A entrada de usinas pode depender das credenciais do portal: [acesso inicial](https://monitoramento.ajuda.solarz.com.br/monitoramento/iniciando-o-acesso-ao-solarz). Ainda precisam ser validados schema, métricas, histórico, quotas, custos, SLA, retenção e paridade por conta real. Não confundir API de monitoramento com API comercial/CRM.

**Recomendação:** adaptador por família, todos emitindo contrato comum com fonte, ID externo, timestamp/intervalo, unidade, timezone, qualidade e versão de normalização. Fallback selecionado por ativo e deduplicado para não somar leituras sobrepostas.

### 4.3 Tuya e medidores inteligentes

A decisão Smart Life/Tuya propõe piloto monofásico e não presume DPs universais. Não foram encontrados modelo OAuth/token por cliente, renovação/revogação, mapeamento DP por modelo/firmware, polling ou armazenamento de medidas. Tipo medidor não aparece no enum de ativo.

Tuya publica [Authorization Code](https://developer.tuya.com/en/docs/iot/authorization-code-page-usage?id=Kdkyz44dz6a7r) e requisitos de [Cloud API Key](https://developer.tuya.com/en/docs/developer/apply-cloud-api-key?id=Kff30z8sv62ah). Isso não prova agregação SaaS de contas pessoais independentes no fluxo pretendido.

Recomenda-se separar medidor de inversor e relacionar tenant, cliente/UC, instalação, posição elétrica e vigência. Capacidades devem declarar fase, importação/exportação, potência, energia acumulada, resolução, modelo/firmware e timezone. Validar DP, escala/unidade, consentimento e revogação, perda de conectividade, rollover/reset e comparação com instrumento de referência. Não escolher o piloto sem modelo exato e confirmação da fronteira elétrica.

### 4.4 OCR e interpretação de faturas

Há dois caminhos:
- O legado usa Gemini Vision e fallback Claude Vision para imagens; PDF segue extração textual e regras. O frontend pode enviar chave Gemini. Rota de debug pode retornar texto extraído.
- O fluxo inteligente recebe até 25 MB em memória e extrai texto de PDF; PDF sem texto extraível falha. O serviço aceita JSON previamente extraído por Gemini, mas não faz a chamada ao modelo.
- O parser universal documenta OCR fallback, mas o caminho examinado chama PDFParse e falha sem texto. Tesseract no código para leitura de etiqueta não prova OCR de fatura.
- Intake service não foi encontrado montado no servidor e usa operações síncronas.
- Fatura conserva fatos/revisão e hash/nome opcionais; não foi observada versão explícita do parser ou documento original.

Referências:
- [Mount de rotas](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/server.js#L343)
- [Fluxo inteligente](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/routes/faturasInteligente.js#L25)
- [Parser universal](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/importadores/universalBillParser.js#L37)
- [Serviço de inteligência](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/services/faturaIntelligenceService.js)
- [Modelo FaturaEnergia](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/models/FaturaEnergia.js)
- [Controller legado](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/controllers/faturaController.js)

Comentário do parser menciona completar meses ausentes por média. Esse valor deve ser rotulado como estimativa e separado da observação real. Recomenda-se pipeline assíncrono, hash, OCR explícito para escaneados, confiança por campo, revisão humana, versão de parser/modelo e storage privado com retenção. Texto integral não deve aparecer em debug de produção.

### 4.5 Conciliação energética

Beneficiárias contêm UC, modalidade, percentual/prioridade e vigência. Faturas contêm consumo e histórico de campos. Não foi localizado ledger de créditos por competência nem série canônica de geração AC, consumo local, importação/exportação, injeção atribuída ou créditos gerados, alocados, consumidos e expirados. Rateio previsto não comprova compensação feita.

Não inferir injeção como geração menos consumo sem validar fronteira dos sensores, intervalos sincronizados, sinal, perdas e cargas não medidas.

Modelo conceitual recomendado:
1. Medição temporal com tenant/dispositivo/métrica/valor/unidade/intervalo UTC/timezone/fonte/qualidade/ID externo.
2. Fato de fatura com competência, UC, consumo, injeção, compensação e proveniência por campo.
3. Política de rateio versionada com vigência, prioridade e aprovação.
4. Ledger idempotente para crédito, alocação, consumo, expiração, ajuste e estorno. Saldo resulta dos lançamentos.
5. Execução de conciliação versionada, reproduzível e explicável.
6. Fila de exceções/revisão humana.

## 5. Arquitetura recomendada

Fabricantes / SolarZ / Tuya / faturas → conectores isolados por fonte → ingestão assíncrona e idempotente → normalização/validação → medições com provenance → fatos de fatura e ledger → conciliação versionada → exceções/revisão humana → APIs tenant-scoped.

Derivar tenant da sessão, nunca do payload. Cifrar segredos server-side e não serializá-los. Preservar origem ao corrigir dados. Separar observações, estimativas e correções. Usar UTC com fuso e competência de origem. Adaptadores devem declarar capacidades, quotas e semântica.

## 6. Riscos

| Prioridade | Risco | Tratamento |
|---|---|---|
| P1 / alto | Senha Wi-Fi pode ser escrita/lida em claro pelos endpoints gerais de ativos | Restringir escrita, mascarar respostas, revisar legado e testar antes de novas credenciais |
| P1 | Isolamento incerto na rota legada de fatura/debug | Revisar consultas e testar entre tenants |
| P1 | Créditos/saldos não reproduzíveis | Ledger e conciliação por competência com provenance |
| P1 | APIs com licença, quota ou dados insuficientes | Validar autorização, custo, escopo e histórico |
| P1 | Tuya multi-cliente não comprovado | Validar consentimento e revogação oficiais |
| P2 | PDF escaneado sem OCR confiável | Pipeline explícito e revisão humana |
| P2 | Estimativas confundidas com observações | Rotular e preservar método/origem |
| P2 | Duplicidade/conflito entre fontes | Idempotência, prioridade e sobreposição |

## 7. PET revisado e estimativas

Dias-pessoa de engenharia, sem espera por fabricantes/homologação; incerteza alta até inventário.

| Fase proposta | Entrega/aceite | DP |
|---|---|---:|
| EI360-01 Inventário/contratos | Modelos, portais, topologia, autorização e quotas | 3–5 |
| EI360-02 Segurança/tenancy | Segredos, rota legada, isolamento e testes | 4–7 |
| EI360-03 Modelo/ingestão | Medição canônica, conexões, fila, idempotência | 6–10 |
| EI360-04 Inversor piloto | Um adaptador oficial homologado | 5–10 |
| EI360-05 SolarZ fallback | API, permissões, custos, histórico e paridade | 4–8 |
| EI360-06 Medidor/Tuya | Consentimento, DP por modelo e validação física | 6–12 |
| EI360-07 Faturas/OCR | PDF escaneado, confiança, revisão e proteção documental | 6–10 |
| EI360-08 Ledger/conciliação | Lançamentos, expiração, algoritmo versionado | 8–14 |
| EI360-09 Operação | Alertas, runbooks, retenção, carga e rollout | 4–8 |

**Total indicativo: 46–84 dias-pessoa** (9–17 semanas de uma pessoa), antes de prazos externos. Reestimar após EI360-01. Aceite futuro deve cobrir isolamento cross-tenant, ausência de segredos em respostas/logs, replay sem duplicidade, provenance completa, OCR incerto sujeito a revisão, ledger reproduzível e comparação contra portal/distribuidora com tolerâncias acordadas.

## 8. Pendências

1. Inventário do piloto: fabricante, modelo, logger, firmware, portal, cliente e histórico.
2. Contratos, permissões, custos, quotas e retenção de cada API.
3. Modelo exato do medidor e fronteira elétrica.
4. Confirmação Tuya de fluxo SaaS multi-cliente, consentimento e revogação.
5. Schema, plano, custo, histórico e paridade da API SolarZ.
6. Fonte autoritativa para divergências entre inversor, medidor, SolarZ e distribuidora.
7. Regras de compensação/rateio, arredondamento e vigência.
8. Retenção de documentos/segredos, acesso de suporte e tolerâncias.
9. Tratar o risco de credenciais antes de ativar integrações.

## 9. Conclusão e estado

Cadastro, tenancy e workflow de faturas podem ser reutilizados com revisão; EI360 ainda precisa do domínio de conexões, telemetria temporal, proveniência e ledger. SolarZ é fallback documentado, não integração validada. Tuya é candidata, sem fluxo multi-cliente comprovado. O achado de segredo é classificado como alto (P1): há comportamento inseguro comprovado na API, mas não evidência de exposição de senhas reais nem de acesso cross-tenant.

Esta entrega altera somente documentação no branch dedicado. Não houve alteração funcional, migration, deploy, merge ou operação em produção. Testes não foram executados devido à falta de checkout local. **Auditoria concluída; aguardando aprovação explícita.**


## 10. Esclarecimento do achado de senha Wi-Fi

Este complemento especifica origem, armazenamento, exposição e fronteira de tenant do achado. Não inclui nem reproduz valores de senha.

### Arquivos, funções e endpoints

O comportamento está em backend/src/controllers/ativosController.js e as rotas são declaradas em backend/src/routes/ativos.js. O grupo é montado em backend/src/server.js sob protegerBloco('fv.engenharia') e exigirOrganizacao.

| Endpoint/função | Comportamento observado |
|---|---|
| POST /api/ativos/scan — scanEtiqueta | Recebe texto de QR no corpo ou foto da etiqueta via OCR. O parser pode devolver wifi_senha em campos e o texto normalizado em texto_bruto. Não persiste no banco nesse endpoint. |
| POST /api/ativos — criarAtivo | Copia o corpo para o modelo e salva; se o corpo contiver conectividade.senha_wifi, este caminho não chama criptografar. A resposta retorna o documento inteiro. |
| GET /api/ativos/:id — buscarAtivo | Busca com aplicarEscopo, mas responde o ativo integral, incluindo conectividade. |
| GET /api/ativos/projeto/:id — listarAtivosProjeto | Também devolve documentos integrais e, portanto, pode incluir o campo. |
| PUT /api/ativos/:id — atualizarAtivo | Atribui conectividade diretamente, salva e responde com ativo.toObject(); não cifra nem mascara o campo. |
| POST /api/ativos/qr/:qr/comissionar — comissionarPorQr | Recebe wifi_senha, cifra com criptografar antes de persistir e mascara o segredo na resposta/histórico. |
| GET /api/ativos/qr/:qr — consultarPorQr | Projeta campos permitidos e devolve apenas senha_definida booleana. |

### Origem e significado do campo

O código não identifica a senha como senha do roteador do cliente. A função scanEtiqueta e o serviço etiquetaParser extraem SSID/senha do texto do QR ou OCR de uma etiqueta de equipamento, com rótulos genéricos como PWD, PASSWORD, WIFIKEY e KEY. O nome do modelo é conectividade.senha_wifi. Isso sugere credencial Wi-Fi anunciada pelo equipamento/etiqueta (por exemplo, ponto de acesso local do inversor ou logger), mas o código não consegue provar fabricante, dispositivo nem finalidade concreta. O endpoint geral também aceita payload fornecido pelo chamador; portanto, a origem efetiva depende do dado enviado.

### Banco e forma de armazenamento

Sim: AtivoEquipamento define conectividade.senha_wifi como String persistida no documento MongoDB. Em criarAtivo e atualizarAtivo a atribuição direta não chama criptografar; esses caminhos podem gravar plaintext. O comissionamento por QR é diferente: chama criptografar com AES-256-GCM do EncryptionService e prefixo ENCv1:. O helper de descriptografia conserva compatibilidade com registros legados em texto claro. Não foi consultada a base de dados, portanto não se sabe se há valores reais, quantos registros seriam afetados, nem a forma efetiva dos registros já armazenados.

### Respostas, logs, frontend e arquivos

- **Respostas API:** comprovado no código. criarAtivo retorna doc.toObject(); buscarAtivo e listarAtivosProjeto devolvem os documentos; atualizarAtivo retorna ativo.toObject(). Assim, se o campo estiver presente em claro no documento, ele é transmitido sem máscara. A rota scanEtiqueta também retorna campos extraídos e texto_bruto normalizado; um QR/etiqueta que contenha senha pode expô-la na resposta de análise mesmo sem salvamento.
- **Logs backend:** não encontrei caminho de log que registre explicitamente o corpo ou o valor da senha. O logger global registra método/caminho; auditLogger registra metadados da requisição, sem body/resposta. Logo, logging da senha não está comprovado.
- **Frontend:** a auditoria confirmou que o backend envia o campo nos endpoints gerais. Não confirmou, por inspeção integral de todas as telas, se o frontend o renderiza, conserva em storage ou grava em logs. Qualquer consumidor desses endpoints recebe o dado no payload.
- **Arquivos:** scanEtiqueta processa upload em memória e não o persiste nesse caminho. Não foi comprovado arquivo gerado com a senha. Um documento ativo armazenado no MongoDB é a persistência relevante demonstrada pelo modelo/controller.

### Acesso entre usuários e empresas

O grupo /api/ativos é protegido por permissão do bloco engenharia e exigirOrganizacao. Buscar, listar e atualizar aplicam aplicarEscopo; criar aplica carimbarTenant. Portanto, **não há evidência nos caminhos examinados de que um usuário de outra empresa consiga cruzar o tenant**, desde que o middleware/helper e os dados de tenant estejam corretos. Não foram executados testes cross-tenant nem consultada a base. Dentro da empresa, todo usuário autorizado pelo guard de engenharia que consiga chamar os endpoints pode receber a senha nos payloads. A separação real de papéis dentro desse bloco não foi testada.

### Classificação calibrada

**Gravidade: alta (P1) para confidencialidade, como comportamento inseguro comprovado no código.** A API tem caminhos que aceitam/persistem ou devolvem o campo sem cifra/máscara; a rota scan também pode devolver o segredo reconhecido. **Não é comprovada exposição de valores reais, exploração por usuário não autorizado ou acesso cross-tenant.** A gravidade operacional deve ser confirmada após inventário dos registros e validação dos papéis e dados em ambiente autorizado. A classificação anterior P0 foi excessiva para o que se comprovou e fica substituída por P1/alto.

## 11. Status do monitoramento de inversores

Monitoramento deve ser tratado como **funcionalidade planejada/em andamento parcial e ainda não implementada integralmente**, não como regressão ou falha de funcionalidade existente. Há estruturas iniciais no código:
- registry de monitoramento no modelo AtivoEquipamento para portal, plant_id, gateway/logger, URL e credenciais;
- endpoints para salvar/consultar esse registry, com credenciais de monitoramento cifradas e respostas sem o segredo;
- medições de campo manuais embutidas em ativo;
- comentários de rota que indicam expressamente ausência de APIs externas/telemetria.

Essas estruturas guardam cadastro e medições manuais; não provam coleta automática de fabricante, SolarZ ou Tuya, sincronização temporal de geração, jobs/retries, histórico de leituras de inversor ou alerta operacional. A ausência desses componentes é lacuna de escopo planejado do EI360, não regressão de comportamento previamente disponível.

Evidências adicionais:
- [rotas/ativos.js — scan, monitoramento e medições manuais](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/routes/ativos.js)
- [ativosController.js — scan e comissionamento](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/controllers/ativosController.js#L149)
- [AtivoEquipamento.js — registry reservado e credenciais](https://github.com/carlosrenatoalcantara-debug/PROJETO_FRTS_APP/blob/feature/ei360/backend/src/models/AtivoEquipamento.js#L86)


## 12. Acompanhamento após a auditoria — correção do achado P1

**Atualização posterior à inspeção estática de 2026-12-13.** Em commits subsequentes nesta branch, o tratamento da senha Wi-Fi foi corrigido:

- proteção idempotente para cifrar a senha antes da persistência;
- middleware pre-save no modelo AtivoEquipamento para cobrir saves de outras rotinas e recifrar valores legados quando salvos;
- sanitização das respostas de criação, leitura, listagem e atualização;
- remoção do valor e do texto bruto do retorno de OCR; a resposta conserva apenas um indicador booleano de reconhecimento;
- teste focal para cifra/round-trip, redação de valores legado e cifrado, retorno do OCR e wiring dos caminhos/tenant.

**Verificação executada:** cinco testes focados passaram usando um espelho local isolado dos arquivos atuais da branch; node --check passou para controller e modelo. Isso não equivale a testes de integração com Express/MongoDB nem valida o estado dos dados existentes. Não houve conexão ao banco ou migração nesta etapa; uma migração anterior é mencionada em documentação da branch, mas o estado atual dos registros não foi revalidado. Não foram encontrados workflow runs de CI associados ao último commit verificado.

Assim, a avaliação de risco P1 nas seções anteriores descreve o achado original; após a correção, os caminhos de código verificados não devem mais devolver a senha em claro. Permanece pendente validar integração em runtime e a situação dos registros legados no banco autorizado.
