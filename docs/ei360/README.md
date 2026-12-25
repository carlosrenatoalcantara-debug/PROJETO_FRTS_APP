# Energy Intelligence 360° (EI360) — Documento-base do projeto

**Produto:** Forte Solar  
**Repositório:** `carlosrenatoalcantara-debug/PROJETO_FRTS_APP`  
**Branch de trabalho:** `feature/ei360`  
**Status inicial:** auditoria EI360-00 pendente  
**Regra de liberação:** nenhuma implementação funcional antes da aprovação do relatório EI360-00.

## 1. Visão do produto
Construir um módulo de inteligência energética integrado à Forte Solar para acompanhar ativos de geração, interpretar faturas, conciliar energia e créditos, auditar resultados, otimizar rateios e apoiar manutenção. Deve atender usinas e carteiras de unidades consumidoras, com rastreabilidade técnica e financeira.

## 2. Princípios de arquitetura e governança
- EI360 é módulo da Forte Solar, não um produto/app paralelo.
- Reutilizar a Single Source of Truth (SSOT) de equipamentos e o Catálogo Mestre de Materiais.
- Reutilizar clientes, empresas/tenants, projetos, ativos e unidades beneficiárias existentes.
- Não criar segundo cadastro de ativos nem segundo cadastro de beneficiárias.
- Separar domínio, integração com fabricantes, ingestão de documentos, ledger de créditos, auditoria e apresentação.
- APIs e modelos devem respeitar autorização por empresa/tenant e RBAC existentes.
- Dados e eventos devem ser rastreáveis, idempotentes e auditáveis.
- Segredos e credenciais devem ser criptografados em repouso, mascarados na interface e nunca registrados em logs.
- Processos longos (telemetria, OCR, coleta) devem ser assíncronos, resilientes e observáveis.
- Nenhuma alteração de produção, migração destrutiva ou deploy sem autorização.

## 3. Estratégia obrigatória de fontes de monitoramento
A Forte Solar/EI360 será responsável pelo modelo canônico, armazenamento histórico próprio, processamento, cálculos, diagnósticos, alertas e relatórios. SolarZ e fabricantes são fornecedores de telemetria, não donos da inteligência nem fonte de verdade do produto.

Ordem de preferência:
1. **API oficial do fabricante:** primeira opção quando tecnicamente acessível, autorizada, estável e suficiente. Ao validar a integração direta de um fabricante, os ativos atendidos passam a consultar diretamente essa API, sem depender da SolarZ.
2. **SolarZ:** alternativa para fabricantes sem API própria acessível, sem autorização/condições viáveis ou cuja API direta não atenda aos requisitos.
3. **APIs de medidores inteligentes e plataformas IoT (ex.: Tuya/Smart Life):** para consumo, potência e grandezas elétricas, desde que o modelo exponha os pontos de dados necessários e haja autorização do titular.
4. **Gateway/medidor local ou outra fonte autorizada:** alternativa complementar quando necessária.

Regras de transição:
- Não desconectar a SolarZ antes de validar a API direta com piloto e reconciliação dos dados.
- Comparar autenticação, cobertura, granularidade, histórico, latência, limites, alarmes, estabilidade e qualidade.
- Manter fallback/rollback durante homologação; a troca deve ser configurável por ativo/fabricante.
- Evitar coleta duplicada, duplicação de eventos e lacunas históricas na mudança de fonte.
- Registrar origem, fornecedor, timestamp de coleta e medição, qualidade, versão do conector e trilha de sincronização.
- Não fazer scraping nem automatizar login humano; validar documentação, termos, quotas, permissões e autorização do cliente.
- Implementar adaptadores desacoplados e normalizar dados no contrato interno do EI360. O restante da plataforma não pode depender de payloads proprietários.
- Medidores inteligentes devem ser tratados como fontes de medição independentes dos inversores. Suportar múltiplas contas Smart Life/Tuya, cada uma vinculada ao cliente/tenant e aos dispositivos autorizados, sem compartilhar senha pessoal.
- Para Tuya, avaliar Cloud Development/Smart Home, vinculação de conta Smart Life e Device Data Sharing/OAuth conforme o fluxo aprovado para integração multi-cliente. Validar região/data center, plano/serviços, quotas, permissões, termos e revogação de consentimento. Não assumir que a vinculação QR de uma conta de desenvolvedor é automaticamente adequada para SaaS multi-tenant.

## 4. Inventário preliminar — confirmar no código
Os seguintes componentes foram identificados em inspeção preliminar e devem ser reavaliados:
- `AtivoEquipamento.js`: entidade de ativo/equipamento, vínculos e dados de conectividade/monitoramento.
- `routes/ativos.js`: rotas de cadastro/consulta associadas a ativos.
- `ativoSeguranca.js`: utilitários de segurança que aparentam usar AES-256-GCM e prefixo versionado `ENCv1:`; confirmar escopo e cobertura. Não presumir que usuário/senha de portais estejam protegidos.
- `UnidadeBeneficiaria.js`: entidade existente com modalidade e parâmetros de rateio; reutilizar e auditar.
- `billIntakeService.js`, `billParserDTO.js`, `universalBillParser.js`: fluxo de ingestão/interpretação de faturas; confirmar limitações reais e fallback OCR.
- `server.js`: conferir montagem efetiva das rotas e eventuais imports lazy/comentados.
- `routes/irradiancia.js`: integração NASA POWER já identificada; avaliar reutilização quando aplicável.

A auditoria deve verificar também schema/migrations, controllers, serviços, jobs, filas, armazenamento, frontend, testes, autenticação, autorização, observabilidade e deploy. Não tomar comentários/documentação como prova de implementação.

## 5. Escopo funcional pretendido

### EI360-01 — Fundação e integração
Navegação e permissões; contratos API; integração com entidades existentes; persistência e histórico; arquitetura de eventos/jobs. Sem duplicar cadastros.

### EI360-02 — Monitoramento multimarca
- Construir arquitetura de conectores desacoplados e um contrato canônico de telemetria para inversores e medidores inteligentes.
- Criar capacidade de integração de medidores de energia multi-marca. Incluir Tuya/Smart Life como candidato prioritário, sem presumir compatibilidade universal: auditar marca/modelo, firmware, DPs expostos, leitura de energia acumulada, potência instantânea, tensão, corrente, sentido do fluxo, granularidade e histórico.
- Cada conta Smart Life deve ser autorizada individualmente pelo cliente e associada ao tenant, cliente, unidade consumidora e medidor correspondente. Prever revogação, renovação de tokens, isolamento entre clientes e exclusão segura de vínculos.
- A ingestão deve distinguir telemetria instantânea, acumuladores de energia e histórico; armazenar timestamp do dispositivo e timestamp de coleta, unidade, sentido, qualidade e origem. Tratar rollover/reset de contador, falta de comunicação, leituras repetidas e lacunas.
- Medidores e inversores devem ser conciliados no mesmo intervalo temporal, mas permanecer como fontes físicas distintas.
- Priorizar APIs oficiais diretas dos fabricantes, marca por marca, quando acessíveis e autorizadas.
- Usar SolarZ como alternativa para fabricantes sem integração direta viável; não a tornar dependência obrigatória.
- Auditar compatibilidade e viabilidade de Huawei, Growatt, Solarman, Deye, GoodWe, Sungrow, Solis, Hoymiles, Fronius, SolarEdge e outros fabricantes efetivamente encontrados na base de ativos.
- Para cada fabricante, documentar API oficial, autenticação, escopo, termos, quotas, endpoints, granularidade, histórico, latência, alarmes, limitações e custo.
- Normalizar potência, energia, estado, alarmes e timestamps. Incluir estado offline, lacunas, retries, deduplicação e proveniência.
- Validar cada integração em piloto autorizado antes de trocar a fonte em produção. Não inventar API nem simular integração como se fosse real.

### EI360-03 — Desempenho e diagnóstico
Comparar geração medida com referência tecnicamente adequada; identificar queda de desempenho, indisponibilidade, perdas e anomalias; diagnóstico explicável e score com metodologia documentada. IA deve apoiar, não substituir regras determinísticas nem ocultar incerteza.

### EI360-04 — Faturas e OCR
Recuperar e fortalecer o Bill Intake existente. Extrair distribuidora, unidade consumidora, titular (com proteção de dados), período, consumo, energia injetada, compensação, saldo de créditos, tarifa, componentes tarifários, tributos, CIP e demais campos disponíveis. Tratar PDF textual e digitalizado com OCR efetivo, confiança por campo e revisão humana. Considerar perfis de Neoenergia Cosern, Neoenergia PE/Coelba e Enel conforme documentos reais. Preservar original, versão do parser e trilha de correções.

### EI360-05 — Coleta automatizada de faturas
Investigar canais oficiais, APIs e integrações autorizadas, e-mail encaminhado e importação assistida. Não automatizar acesso que viole termos, CAPTCHA ou controles de segurança; nunca solicitar ou armazenar senha em texto puro.

### EI360-06 — Ledger de créditos
Modelar créditos como lançamentos rastreáveis por unidade, origem, competência, quantidade, utilização, saldo e vencimento, com reconciliação e histórico. Regras regulatórias devem ser versionadas e ter fonte, vigência e hipótese de aplicação documentadas. Considerar Lei 14.300 e regulamentação ANEEL aplicável sem codificar interpretação não validada.

### EI360-07 — Auditoria energética e financeira
Conciliar geração, injeção, compensação e fatura; detectar divergências, perdas e inconsistências; produzir ocorrências, evidências e relatórios.

### EI360-08 — Otimização do rateio
Reutilizar `UnidadeBeneficiaria` e regras existentes. Simular distribuição e cenários de 3, 6 e 12 meses; motor determinístico, explicável, com restrições, aprovação humana e registro da versão aplicada. Não alterar rateio real sem aprovação.

### EI360-09 — Dashboard e alertas
Visão consolidada de ativos, geração, disponibilidade, faturas, créditos, divergências, rateios e alertas; filtros por empresa, carteira, projeto e unidade conforme permissões.

### EI360-10 — Manutenção e relatórios
Ordens de serviço, ocorrências, manutenção preventiva, histórico, contratos e relatórios técnicos/gerenciais. Reutilizar CRM/OS se já existir.

## 6. PET — EI360-00: auditoria técnica (única etapa autorizada agora)

### Objetivo
Estabelecer a verdade técnica do repositório e recomendar a arquitetura incremental do EI360, sem alterar o produto.

### Tarefas
1. Confirmar branch, commit base, estado do Git, estrutura real e instruções locais.
2. Mapear frontend, backend, modelos, rotas, serviços, jobs, filas, integrações, armazenamento e autenticação.
3. Mapear empresas/tenants, RBAC e isolamento de dados.
4. Auditar ativo/equipamento e monitoramento: cadastro versus conector efetivo, credenciais, APIs, telemetria, frequência, persistência e histórico.
5. Auditar segurança: criptografia, rotação, mascaramento, exposição em logs, autorização e escopo por tenant.
6. Auditar faturas: endpoints efetivamente montados, parser, DTO, PDF textual, PDF imagem, OCR, armazenamento, histórico e tratamento de falhas.
7. Auditar unidades beneficiárias e rateio: regras, validações, histórico, cálculo e pontos de extensão.
8. Auditar NASA POWER e outros dados de referência já disponíveis.
9. Auditar a estratégia de telemetria por fabricante: inventariar marcas presentes nos ativos, localizar APIs oficiais e documentações, verificar acesso/termos/quotas e comparar com a SolarZ. Não presumir que uma API exista ou seja gratuita.
10. Auditar integração de medidores inteligentes/IoT: inventariar marcas e modelos usados pelos clientes, investigar Tuya/Smart Life Cloud Development, OAuth/Device Data Sharing, serviços e custos, permissões multi-conta, região, DPs elétricos disponíveis e possibilidade de histórico. Validar se o fluxo é compatível com SaaS multi-tenant e LGPD.
11. Verificar testes existentes e executar apenas testes seguros, sem escrita em produção.
12. Identificar duplicidades, débitos técnicos, riscos de regressão e dependências externas.
13. Propor arquitetura alvo, sequência de entregas, contratos API, entidades/eventos necessários e critérios de aceitação.
14. Produzir relatório com evidências verificáveis e recomendações priorizadas.

### Restrições
- Não modificar código de aplicação.
- Não criar ou executar migrations.
- Não gravar ou alterar dados em banco.
- Não alterar secrets, variáveis, infraestrutura ou configurações de produção.
- Não fazer deploy, merge ou commit de implementação.
- Não testar credenciais reais nem realizar chamadas que possam alterar equipamentos/portais.
- Documentação da auditoria pode ser criada somente em `docs/ei360/` na branch `feature/ei360`.

### Entregáveis
- `docs/ei360/EI360-00-AUDITORIA.md`
- Mapa de componentes e dependências.
- Matriz de status: comprovado; parcial; não comprovado; inexistente.
- Matriz de riscos e impacto.
- Matriz por fabricante de inversor: API oficial, viabilidade direta, decisão (direta/SolarZ/pendente), dados cobertos, limitações e evidências.
- Matriz de medidores inteligentes: marca/modelo, plataforma, protocolo/API, DPs, leituras disponíveis, frequência, histórico, autorização multi-cliente, custos e viabilidade.
- Arquitetura recomendada e decisões pendentes.
- PET revisado para EI360-01 a EI360-10, com dependências e critérios de aceite.
- Relação de testes executados, resultados e limitações.

### Critério de conclusão
A auditoria só termina quando cada conclusão relevante tiver evidência no repositório ou for explicitamente classificada como hipótese/lacuna. O relatório deve separar fatos, inferências e recomendações.

**Ao concluir EI360-00, interromper o trabalho e aguardar autorização do responsável. Não iniciar EI360-01 por iniciativa própria.**
