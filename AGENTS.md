# Instruções do repositório — Forte Solar / Energy Intelligence 360°

## Contexto e divisão de trabalho
Este repositório contém a aplicação principal Forte Solar (React + Vite + Tailwind no frontend; Node.js + Express no backend). O Energy Intelligence 360° (EI360) será desenvolvido como módulo integrado à plataforma, não como aplicação independente.

O Codex é responsável pelo trabalho do EI360 na branch `feature/ei360`. O agente Code mantém os módulos existentes na sua linha de trabalho. Não assumir que branches isolam diretórios de trabalho: não compartilhar o mesmo working tree entre agentes. Não fazer merge na `main` sem revisão e autorização explícita.

## Regras obrigatórias
1. Preservar a arquitetura, contratos e comportamento atuais.
2. Reutilizar cadastros, serviços e modelos existentes; não duplicar clientes, ativos, equipamentos, unidades beneficiárias, catálogo mestre ou regras de negócio.
3. Preservar SSOT de equipamentos e Catálogo Mestre de Materiais.
4. Não alterar FV, EV ou BESS fora do estritamente necessário e previamente documentado.
5. Não expor credenciais, tokens, dados pessoais ou segredos em logs, relatórios, commits ou testes.
6. Auditar implementação real; documentação e comentários não comprovam funcionamento.
7. Toda alteração deve ter testes, tratamento de erros, logs seguros e documentação.
8. Não executar migrações, operações destrutivas, deploy ou alterações em produção sem autorização explícita.
9. Antes de editar, verificar branch, estado do Git e alterações preexistentes. Nunca sobrescrever trabalho alheio.
10. Manter compatibilidade retroativa e demonstrar que módulos existentes não sofreram regressões.

## Política obrigatória de conectores de monitoramento
- A Forte Solar/EI360 é dona do modelo canônico, histórico próprio, cálculos, regras, diagnósticos, alertas e experiência do usuário. Nenhum agregador externo pode ser a fonte de verdade do EI360.
- **Prioridade 1: API oficial do próprio fabricante**, sempre que houver API tecnicamente acessível, autorização contratual/comercial, cobertura suficiente e segurança adequada. Implementar conector direto e deixar de consultar a SolarZ para aquele ativo/fabricante após validar equivalência e estabilidade.
- **Prioridade 2: SolarZ**, como conector alternativo para fabricantes sem API própria acessível, sem autorização/condições viáveis ou cuja integração direta não atenda aos requisitos.
- **Prioridade 3: gateways/medidores locais ou outras fontes autorizadas**, quando necessárias.
- Não desconectar um ativo de uma fonte funcional antes de validar a API direta em piloto: autenticação, dados, granularidade, histórico, latência, limites, estabilidade e reconciliação. Manter fallback/rollback até a aprovação do teste.
- A seleção de fonte deve ser configurável por ativo/fabricante; evitar duplicidade de coleta e registros ao alternar conectores. Preservar origem, timestamp, qualidade e proveniência de cada dado.
- Nunca fazer scraping ou automatizar login humano quando existir API oficial; não presumir acesso gratuito, escopo ou direito de uso. Validar documentação, termos, quotas e consentimento/autorização do cliente.
- Criar adaptadores independentes por fornecedor e normalizar tudo no contrato interno de telemetria; módulos analíticos não podem depender do formato de uma API externa.
- Incluir medidores inteligentes multi-marca como fontes distintas de inversores. Avaliar Tuya/Smart Life com autorização oficial, multi-tenant, OAuth/Device Data Sharing, DPs reais, custos e quotas. Cada cliente autoriza sua própria conta; nunca pedir senha do app nem compartilhar contas.
- Não presumir compatibilidade universal dos dispositivos Smart Life: homologar marca/modelo/firmware e pontos de dados antes de declarar suporte. Separar potência (kW) de energia (kWh), preservar direção do fluxo, timestamps e qualidade.

## Referências preliminares a verificar
- `backend/src/models/AtivoEquipamento.js`
- `backend/src/routes/ativos.js`
- `backend/src/services/ativoSeguranca.js`
- `backend/src/models/UnidadeBeneficiaria.js`
- `backend/src/importadores/billIntakeService.js`
- `backend/src/importadores/billParserDTO.js`
- `backend/src/importadores/universalBillParser.js`
- `backend/src/routes/irradiancia.js`
- `backend/src/server.js`

Esses caminhos são pistas de auditoria, não uma declaração de que os recursos estejam completos ou operacionais. Confirmar os caminhos e o comportamento no código atual.

## Primeira tarefa autorizada: EI360-00
Executar somente auditoria técnica. Não modificar código, criar migrations, alterar banco, criar arquivos no produto, fazer deploy ou commits de implementação. A documentação de auditoria pode ser produzida em `docs/ei360/` na branch dedicada.

Entregar diagnóstico verificável, evidências por caminho/trecho, lacunas, riscos, arquitetura proposta, dependências, testes recomendados e plano de execução. Distinguir claramente: implementado e testado; implementado mas não comprovado; parcial; inexistente.

Ao concluir, parar e aguardar aprovação explícita antes de EI360-01.
