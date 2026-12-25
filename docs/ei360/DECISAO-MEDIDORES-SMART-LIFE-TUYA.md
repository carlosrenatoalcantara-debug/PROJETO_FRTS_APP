# Decisão arquitetural — medidores inteligentes e Smart Life/Tuya

**Projeto:** Energy Intelligence 360° (EI360)  
**Status:** escopo aprovado para auditoria e desenho; integração ainda não implementada nem homologada.  
**Data:** 12/12/2026

## 1. Objetivo

O EI360 deve integrar não apenas telemetria de inversores, mas também medidores inteligentes de energia de diferentes marcas e plataformas. A medição de geração e a medição de consumo são fontes distintas e complementares.

A integração deve permitir que cada cliente conecte, mediante autorização própria, sua conta Smart Life/Tuya e disponibilize ao EI360 somente os medidores e dados necessários. Cada cliente mantém sua conta e suas credenciais; a Forte Solar não deve solicitar nem armazenar a senha pessoal do aplicativo.

## 2. Tuya / Smart Life — hipótese técnica

A Tuya oferece Cloud Development/OpenAPI para consultar dados de dispositivos associados a contas Tuya/Smart Life. A documentação oficial descreve:
- Projeto Cloud com método Smart Home, serviços de nuvem autorizados e data center compatível com a região da conta.
- Vinculação de conta Smart Life/Tuya ao projeto, incluindo fluxo de QR Code em determinados cenários.
- Configuração de OAuth 2.0 para autorização de conta e troca de código de autorização por token.
- Device Data Sharing com autorização OAuth 2.0 e possibilidade de o titular administrar/revogar o compartilhamento.

Referências oficiais consultadas:
- OAuth 2.0 Authorization Flow: https://developer.tuya.com/en/docs/iot/authorization-code-page-usage?id=Kdkyz44dz6a7r
- Request Tuya Cloud API Key: https://developer.tuya.com/en/docs/developer/apply-cloud-api-key?id=Kff30z8sv62ah
- Smart Home Quick Start: https://developer.tuya.com/en/docs/iot/smart-home-quick-start
- Device Data Sharing: https://developer.tuya.com/en/docs/iot/device_data_sharing_usage
- Cloud Development: https://developer.tuya.com/en/cloud-development

**Importante:** a vinculação QR de uma conta ao projeto de desenvolvimento não deve ser confundida com um fluxo SaaS multi-tenant pronto para produção. A auditoria deve determinar qual modalidade oficial (OAuth/Device Data Sharing ou outra aprovada pela Tuya) permite que diversos clientes autorizem individualmente suas contas. Confirmar termos comerciais, serviços/planos, custos, quotas, região/data center, limites de contas e permissões antes de implementar.

## 3. Compatibilidade não presumida

Smart Life é uma plataforma/app com dispositivos de diversos fabricantes. Não significa que todos os medidores tenham a mesma API ou exponham os mesmos dados.

Para cada marca/modelo/firmware, testar:
- Energia acumulada importada e exportada, se disponível.
- Potência ativa instantânea e sinal/direção do fluxo.
- Tensão, corrente e fator de potência, quando expostos.
- Fases/canais medidos.
- Unidade e escala dos valores.
- Intervalo de atualização e latência.
- Histórico disponível na nuvem versus somente estado atual.
- Continuidade de leitura, resets/rollover do acumulador e comportamento offline.

O EI360 não deve declarar um medidor compatível até comprovar quais pontos de dados (DPs) ele realmente fornece. Se só houver potência instantânea, não inventar kWh histórico; integrar amostragem própria com qualidade e limitações claramente identificadas.

## 4. Arquitetura multi-cliente

- Criar um conector Tuya desacoplado do domínio energético.
- Cada autorização deve pertencer a um tenant/cliente e ter identificador de titular, escopo, data, estado e trilha de auditoria.
- Tokens e segredos ficam exclusivamente no backend, criptografados e com rotação/renovação segura.
- Suportar revogação pelo cliente e detecção de autorização expirada.
- Isolar rigorosamente dispositivos e dados por tenant.
- Permitir seleção explícita dos dispositivos/medidores que o cliente autoriza compartilhar.
- Não usar scraping, automação de login, senha pessoal nem contas compartilhadas.
- Respeitar quotas, backoff, rate limits e política de retenção da Tuya.
- Preservar proveniência: plataforma, conta autorizada, device ID interno protegido, modelo, DP, timestamp da medição, timestamp de coleta, unidade, qualidade e versão do conector.
- Implementar adaptador para Tuya sem tornar Tuya requisito de todo medidor: outros conectores (API de fabricante, Modbus, MQTT/gateway local) devem poder alimentar o mesmo modelo canônico.

## 5. Modelo canônico de medição

Separar pelo menos:
- **PowerReading:** potência instantânea, com sinal/direção e fase/canal.
- **EnergyRegister:** acumulador de energia importada/exportada, com valor e unidade.
- **EnergyInterval:** energia calculada em intervalo, indicando se é medida diretamente ou derivada de amostragem.
- **DeviceHealth:** online/offline, última comunicação e qualidade.
- **SourceProvenance:** conector, dispositivo, tenant, timestamps e trilha de sincronização.

Não confundir potência (kW) com energia (kWh). Tratar timezone, intervalo de integração, resets, rollover, dados repetidos e lacunas. Manter o dado bruto recebido e a versão normalizada, respeitando privacidade e retenção.

## 6. Caso de uso de referência — unidade geradora da Dinailce

Registrar como caso piloto de modelagem, ainda sujeito à confirmação do diagrama elétrico e do papel de cada medidor:
- Inversor Kehua SPI15K: fonte de geração fotovoltaica.
- Dois medidores monofásicos Smart Life: pontos de medição de consumo a identificar.
- Unidade geradora residencial e unidade beneficiária/inquilina: relacionar as contas e unidades já cadastradas na Forte Solar, sem duplicar cadastros.
- Conta/fatura da concessionária: referência oficial para energia injetada, energia compensada, saldo de créditos e valores faturados, conforme campos disponíveis.

O EI360 deverá produzir, quando os pontos de medição permitirem:
1. Geração do inversor.
2. Consumo da residência da titular.
3. Consumo de outras cargas medidas separadamente.
4. Autoconsumo local, calculado apenas com medições sincronizadas e limites elétricos conhecidos.
5. Energia exportada/injetada, preferencialmente confirmada por medidor bidirecional ou registro da concessionária.
6. Energia/créditos destinados e efetivamente compensados na unidade beneficiária, conciliados com faturas.
7. Diferenças, perdas e dados não conciliados.

**Cuidado conceitual:** a energia compensada na unidade beneficiária é compensação remota/crédito de energia, não autoconsumo físico instantâneo da unidade geradora. Não chamar de “autoconsumo remoto” no balanço físico. Separar autoconsumo local, injeção na rede, créditos alocados e compensação efetiva.

Não calcular injeção simplesmente subtraindo dois medidores de consumo da geração, sem validar a topologia elétrica e a fronteira de medição. O resultado depende da posição dos medidores, circuitos cobertos, simultaneidade e presença de cargas não medidas. A fatura e/ou medição bidirecional da concessionária devem ser usadas para conciliação.

## 7. Critérios de aceite da futura integração

1. Um cliente autoriza a própria conta por fluxo oficial e revogável.
2. O EI360 lista somente dispositivos autorizados daquele cliente.
3. Pelo menos um modelo real de medidor é homologado com DPs e unidades documentados.
4. Leituras de potência e energia são distinguidas e validadas.
5. O backend coleta e armazena dados com timestamps, qualidade e proveniência.
6. Falhas, expiração de token, rate limit e revogação são tratados sem vazamento de dados.
7. Isolamento multi-tenant é testado.
8. Leituras do medidor são conciliadas com uma referência independente (medidor físico/fatura) dentro de tolerância definida.
9. Caso Dinailce só é ativado após confirmar diagrama, função de cada medidor e autorização da titular.
10. Nenhum deploy, migração de produção ou conexão real ocorre sem aprovação específica.

## 8. Próxima etapa

Na EI360-00, auditar a viabilidade comercial/técnica da Tuya multi-tenant e identificar os modelos reais de medidores utilizados pelos clientes. Depois da aprovação da auditoria, implementar o conector como parte de EI360-02, junto com a camada canônica de medidores inteligentes. Não antecipar implementação funcional nesta fase.
