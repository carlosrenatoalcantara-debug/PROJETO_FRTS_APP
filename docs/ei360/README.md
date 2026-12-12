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

## 3. Inventário preliminar — confirmar no código
Os seguintes componentes foram identificados em inspeção preliminar e devem ser reavaliados:
- `AtivoEquipamento.js`: entidade de ativo/equipamento, vínculos e dados de conectividade/monitoramento.
- `routes/ativos.js`: rotas de cadastro/consulta associadas a ativos.
- `ativoSeguranca.js`: utilitários de segurança que aparentam usar AES-256-GCM e prefixo versionado `ENCv1:`; confirmar escopo e cobertura. Não presumir que usuário/senha de portais estejam protegidos.
- `UnidadeBeneficiaria.js`: entidade existente com modalidade e parâmetros de rateio; reutilizar e auditar.
- `billIntakeService.js`, `billParserDTO.js`, `universalBillParser.js`: fluxo de ingestão/interpretação de faturas; confirmar limitações reais e fallback OCR.
- `server.js`: conferir montagem efetiva das rotas e eventuais imports lazy/comentados.
- `routes/irradiancia.js`: integração NASA POWER já identificada; avaliar reutilização quando aplicável.

A auditoria deve verificar também schema/migrations, controllers, serviços, jobs, filas, armazenamento, frontend, testes, autenticação, autorização, observabilidade e deploy. Não tomar comentários/documentação como prova de implementação.

## 4. Escopo funcional pretendido

### EI360-01 — Fundação e integração
Navegação e permissões; contratos API; integração com entidades existentes; persistência e histórico; arquitetura de eventos/jobs. Sem duplicar cadastros.

### EI360-02 — Monitoramento multimarca
Camada de conectores desacoplada; avaliar compatibilidade e viabilidade de Huawei, Growatt, Solarman, Deye, GoodWe, Sungrow, Solis, Hoymiles, Fronius e SolarEdge. Priorizar um conector real após análise de APIs, autenticação, termos e disponibilidade. Normalizar telemetria, potência, energia, estado, alarmes e timestamps. Incluir estado offline, lacunas, retries e deduplicação. Não inventar API nem simular integração como se fosse real.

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

## 5. PET — EI360-00: auditoria técnica (única etapa autorizada agora)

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
9. Verificar testes existentes e executar apenas testes seguros, sem escrita em produção.
10. Identificar duplicidades, débitos técnicos, riscos de regressão e dependências externas.
11. Propor arquitetura alvo, sequência de entregas, contratos API, entidades/eventos necessários e critérios de aceitação.
12. Produzir relatório com evidências verificáveis e recomendações priorizadas.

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
- Arquitetura recomendada e decisões pendentes.
- PET revisado para EI360-01 a EI360-10, com dependências e critérios de aceite.
- Relação de testes executados, resultados e limitações.

### Critério de conclusão
A auditoria só termina quando cada conclusão relevante tiver evidência no repositório ou for explicitamente classificada como hipótese/lacuna. O relatório deve separar fatos, inferências e recomendações.

**Ao concluir EI360-00, interromper o trabalho e aguardar autorização do responsável. Não iniciar EI360-01 por iniciativa própria.**
