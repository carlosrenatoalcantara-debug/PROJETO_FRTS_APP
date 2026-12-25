# Decisão arquitetural — APIs diretas de fabricantes como prioridade; SolarZ como alternativa

**Projeto:** Energy Intelligence 360° (EI360)  
**Status:** diretriz arquitetural aprovada pelo responsável do projeto para orientar a auditoria; viabilidade técnica e contratual de cada integração ainda precisa ser comprovada.  
**Data:** 12/12/2026

## 1. Decisão
A Forte Solar/EI360 deve priorizar a integração direta com a API oficial do fabricante do inversor sempre que houver acesso tecnicamente viável, autorização de uso e cobertura adequada.

Quando a API direta não existir, não estiver acessível/autorizada, for insuficiente ou não atender aos requisitos operacionais, utilizar a SolarZ como conector alternativo. Outros gateways e medidores autorizados poderão complementar a telemetria.

**Consequência:** quando uma API direta for homologada para determinado fabricante/ativo, a coleta desse ativo deixa de depender da SolarZ. A transição não é automática nem deve ocorrer antes de piloto, reconciliação e aprovação.

## 2. Papel da Forte Solar
A SolarZ e as APIs dos fabricantes são fontes de telemetria. A Forte Solar mantém:
- Modelo canônico de ativos e telemetria.
- Banco e histórico próprios do EI360.
- Normalização, validação e qualidade dos dados.
- Cálculos de geração, consumo, injeção e autoconsumo.
- Conciliação com faturas, créditos e rateios.
- Diagnósticos, alertas, auditorias e relatórios.
- Experiência do usuário e inteligência energética.

Nenhum módulo analítico deve depender diretamente de payload, nomenclatura ou disponibilidade exclusiva de um fornecedor.

## 3. Ordem de preferência das fontes
1. **API oficial do fabricante:** primeira opção, desde que tecnicamente acessível, contratualmente autorizada, estável e suficiente.
2. **SolarZ Open API:** alternativa para fabricantes sem integração direta viável ou quando a API direta não atender aos requisitos.
3. **Gateway/medidor local ou outra fonte autorizada:** complemento ou alternativa para lacunas específicas.

A decisão é por fabricante e pode ser por ativo quando houver diferenças de modelo, firmware, região, conta/portal ou permissões.

## 4. Critérios para homologar API direta
Avaliar e registrar, por fabricante e família de produto:
- Existência e documentação oficial da API/SDK.
- Modelo de acesso: integrador, proprietário, parceiro ou aprovação comercial.
- Termos de uso, permissão para integração em plataforma própria e uso de dados de clientes.
- Autenticação, autorização, rotação de tokens e escopo mínimo.
- Dados disponíveis: energia total/diária, potência instantânea, curva temporal, estado, alarmes, tensão/corrente, strings/MPPT, temperatura e demais campos efetivamente expostos.
- Granularidade, frequência de atualização, latência e profundidade histórica.
- Quotas, limites, custos, estabilidade, paginação e comportamento de erros.
- Identificação inequívoca da usina, datalogger, inversor e dispositivo.
- Capacidade de coleta incremental, reconciliação, deduplicação e recuperação de lacunas.
- Segurança, privacidade, isolamento por cliente e armazenamento permitido.

Não presumir que API pública exista, que o acesso seja gratuito ou que a API permita uso comercial/por integrador. Não fazer scraping nem automatizar login humano.

## 5. Estratégia de transição SolarZ → API direta
1. Manter SolarZ como fonte ativa durante a construção e validação do conector direto.
2. Executar piloto em ativo autorizado, coletando ambas as fontes em paralelo apenas durante a janela de homologação, se termos e quotas permitirem.
3. Comparar leituras equivalentes, timestamps, unidades, granularidade, lacunas, alarmes e histórico.
4. Documentar diferenças e definir regras de precedência/qualidade.
5. Homologar critérios mínimos de completude, precisão operacional, estabilidade e recuperação.
6. Trocar a fonte por configuração versionada do ativo/fabricante, com trilha auditável.
7. Manter plano de rollback para SolarZ ou outra fonte viável.
8. Evitar consultas duplicadas após homologação, salvo período controlado de auditoria ou contingência.

Não apagar nem sobrescrever o histórico canônico já coletado. Toda medição deve preservar origem e proveniência.

## 6. Arquitetura de conectores
Criar interface comum de telemetria e adaptadores independentes, por exemplo:
- `HuaweiDirectConnector`
- `GrowattDirectConnector`
- `SungrowDirectConnector`
- `GoodWeDirectConnector`
- `DeyeDirectConnector`
- `SolisDirectConnector`
- `SolarEdgeDirectConnector`
- `SolarZConnector`

Os nomes são exemplos de organização, não afirmação de que APIs ou acessos estejam disponíveis. Implementar somente após auditoria documental e prova técnica.

O roteador de fontes seleciona o conector habilitado por ativo/fabricante. Os adaptadores entregam dados ao mesmo pipeline de validação, normalização, persistência e auditoria. O dashboard e os motores de cálculo consomem somente o modelo canônico do EI360.

## 7. SolarZ — papel residual e validações
A SolarZ continua valiosa para acelerar cobertura multimarca e servir de fallback. Antes de uso, confirmar:
- Endpoints disponíveis na conta/licença do integrador.
- Dados e granularidade realmente expostos.
- Limites e quotas, inclusive 429/Retry-After.
- Permissão para alimentar plataforma própria Forte Solar, dados de clientes/terceiros, cache, retenção e uso comercial.
- Autorização do titular/cliente para vincular a usina.
- Segurança e política de credenciais de API.

A documentação pública consultada indica usuário de API dedicado e Open API; não usar login/senha pessoal nem armazenar segredo no frontend ou logs.

## 8. Auditoria e próximos passos
- **EI360-00:** inventariar fabricantes/modelos presentes na base de ativos; pesquisar documentação oficial e avaliar API direta, acesso, termos, quotas e cobertura. Comparar com SolarZ e registrar uma decisão por fabricante.
- **EI360-02:** implementar primeiro os conectores diretos com melhor viabilidade e impacto; usar SolarZ para os demais. Homologar cada fonte antes de produção.
- A implementação permanece sujeita à conclusão e aprovação da auditoria EI360-00.

## 9. Referências SolarZ
- Cobertura de fabricantes: https://lp.solarz.com.br/conv-monitoramento-b
- Importação e configuração de usinas: https://monitoramento.ajuda.solarz.com.br/monitoramento/importacao-e-configuracoes-de-usinas
- Usuário de API e Open API: https://monitoramento.ajuda.solarz.com.br/monitoramento/como-utilizar-a-funcionalidade-usuario-de-api-na-s
- Especificação OpenAPI: https://app.solarz.com.br/v3/api-docs/seller-open-api
- Termos gerais: https://app.solarz.com.br/termos/TERMOSCONDIESEPOLITICADEPRIVACIDADE.docx.html

**Conclusão:** API oficial direta do fabricante é a primeira escolha; SolarZ é alternativa estratégica, não dependência central. A inteligência energética e o histórico analítico pertencem à Forte Solar.
