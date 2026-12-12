# Decisão arquitetural preliminar — SolarZ como camada de integração de monitoramento

**Projeto:** Energy Intelligence 360° (EI360)  
**Status:** proposta técnica para validação durante EI360-00  
**Data:** 12/12/2026

## 1. Decisão proposta

Avaliar a SolarZ como primeiro agregador/conector de telemetria multimarca do EI360, aproveitando sua cobertura declarada de mais de 100 fabricantes e sua Open API oficial.

A SolarZ deve ser tratada como uma fonte externa de dados e um adaptador de integração, não como banco mestre nem como dependência exclusiva da plataforma Forte Solar.

## 2. Evidências públicas encontradas

- A SolarZ declara integração com mais de 100 fabricantes e cita marcas como Growatt, Huawei, Solis, Deye, Fronius, WEG, GoodWe, Sofar, Sungrow, Solarman, Intelbras, entre outras.
- A central de ajuda descreve cadastro de credenciais de portais e importação das usinas; alguns portais exigem API própria.
- A documentação oficial da Open API informa autenticação Basic Auth com usuário específico de API (prefixo oa_), criado no painel SolarZ. A senha é exibida uma única vez.
- A Open API possui endpoints documentados para listagem de usinas, geração por período, produção mensal, performance, potência, status, relatórios/faturas e unidades com créditos.
- A documentação prevê limites de requisições e respostas 429/Retry-After. A integração deve implementar throttling, retries com backoff e respeito ao Retry-After.
- A SolarZ informa que a licença gratuita de uma usina permite acompanhamento básico da geração; recursos avançados, relatórios e outras funções dependem de licença Premium. Confirmar por escrito quais endpoints e volumes de API estão disponíveis no plano da Forte Solar.

## 3. Arquitetura recomendada

Criar um adaptador desacoplado, por exemplo SolarZMonitoringConnector, atrás de uma interface interna comum de conectores de monitoramento.

Fluxo:
1. SolarZ Open API autentica por usuário de API dedicado.
2. EI360 importa/lista usinas autorizadas e faz o mapeamento para os ativos já existentes na Forte Solar.
3. Coleta dados por janelas temporais e sincronização incremental.
4. Normaliza os dados para o modelo canônico de telemetria EI360.
5. Persiste os dados no banco da Forte Solar, com origem, timestamp, unidade, qualidade, versão do conector e trilha de sincronização.
6. Os módulos de diagnóstico, alertas e dashboard consomem o modelo canônico, nunca dependem diretamente do formato SolarZ.

## 4. Segurança e conformidade

- Não armazenar nem utilizar login/senha pessoal da conta SolarZ para integração automatizada.
- Criar usuário exclusivo de API e conceder somente privilégios necessários.
- Guardar segredo no mecanismo seguro já existente; nunca expor no frontend ou logs.
- Avaliar allowlist de IP; confirmar se o ambiente de hospedagem possui IP de saída estável antes de habilitá-la.
- Obter confirmação da SolarZ sobre autorização de uso da Open API para alimentar uma aplicação própria Forte Solar, incluindo dados de clientes/terceiros, limites, cache, retenção, redistribuição e uso comercial.
- Respeitar escopo do integrador e permissões por usina. Não importar usinas sem autorização do titular/cliente.
- Não fazer scraping de interface nem automatizar login humano.
- Manter conectores diretos de fabricantes quando tecnicamente e contratualmente viáveis, para reduzir dependência e permitir fallback.

## 5. Limitações a validar antes de estimar prazo

1. Quais dados exatos cada endpoint fornece: energia diária/mensal, potência instantânea, curva, alarmes, estado do inversor, strings/MPPT, tensão/corrente e granularidade.
2. Frequência e latência de atualização dos dados.
3. Cobertura real por fabricante/portal e diferenças por versão/região.
4. Quais endpoints funcionam com licença gratuita versus Premium.
5. Limites por segundo/dia/mês e quotas por integrador.
6. Política de API, autorização de integração em produto de terceiros e direitos de armazenamento/uso dos dados.
7. Tratamento de dados históricos, falhas, correções e lacunas.

## 6. Alteração sugerida no plano

- EI360-00: auditar a Open API, termos, permissões, limites e cobertura; criar matriz de capacidades por endpoint/fabricante.
- EI360-02: priorizar SolarZ como primeiro conector multimarca, se aprovado técnica e contratualmente. Implementar o adaptador e validar com uma usina de teste autorizada.
- EI360-02 também deve manter a interface de conectores para APIs diretas dos fabricantes, quando necessário.
- Não iniciar implementação nem inserir credenciais reais antes da conclusão da auditoria e autorização do responsável.

## 7. Fontes públicas

- SolarZ — cobertura de fabricantes: https://lp.solarz.com.br/conv-monitoramento-b
- SolarZ — instruções de integração e importação de usinas: https://monitoramento.ajuda.solarz.com.br/monitoramento/importacao-e-configuracoes-de-usinas
- SolarZ — usuário de API e Open API: https://monitoramento.ajuda.solarz.com.br/monitoramento/como-utilizar-a-funcionalidade-usuario-de-api-na-s
- SolarZ — especificação OpenAPI: https://app.solarz.com.br/v3/api-docs/seller-open-api
- SolarZ — termos gerais: https://app.solarz.com.br/termos/TERMOSCONDIESEPOLITICADEPRIVACIDADE.docx.html

**Conclusão:** SolarZ pode reduzir significativamente o esforço inicial de integração multimarca. A adoção deve ser condicionada à validação dos dados expostos, licenças, quotas e autorização contratual. A Forte Solar mantém o banco mestre, o modelo de dados, o motor de análise e a experiência do usuário.
