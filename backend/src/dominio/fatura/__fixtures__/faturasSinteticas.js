/**
 * Faturas SINTÉTICAS — layout do texto que o pdf-parse produz das faturas COSERN.
 *
 * Nenhum dado aqui é real: nome, CPF, UC, endereço, medidor, chave de acesso,
 * nota fiscal e valores foram inventados no MESMO FORMATO. A fatura real usada
 * para descobrir o layout nunca entra no repositório (repo público).
 *
 * Armadilhas propositais (não são a UC): código de débito (9 dígitos), medidor
 * (10), chave de acesso (44), nota fiscal.
 */

/** Histórico de 13 pontos, do mais recente para o mais antigo (OUT/26 … OUT/25). */
export const HISTORICO_13 = [
  ['OUT26', 410], ['SET26', 395], ['AGO26', 380], ['JUL26', 360], ['JUN26', 350],
  ['MAI26', 370], ['ABR26', 400], ['MAR26', 420], ['FEV26', 430], ['JAN26', 425],
  ['DEZ25', 415], ['NOV25', 405], ['OUT25', 300],
]
// 12 mais recentes: 4760 / 12 = 396,67 → 397. Com os 13: 5060 / 13 = 389,23 → 389.

const linhasHistorico = HISTORICO_13.map(([m, c]) => `${m} ${c} 30`).join('\n')

/** Formato ATUAL (REN 1.095/2024): "NÚMERO DA UNIDADE CONSUMIDORA" + NNN.NNN.NNN-NN. */
export const FATURA_COSERN_NOVA = `Consumo-TUSD kWh 410,00 0,41234567 169,06 0,00 169,06 17,00 28,74 0,41234567
Consumo-TE kWh 410,00 0,29876543 122,49 0,00 122,49 17,00 20,82 0,29876543
DANFE - DOCUMENTO AUXILIAR DA NOTA FISCAL DE ENERGIA ELÉTRICA ELETRÔNICA
COMPANHIA ENERGÉTICA DO RIO GRANDE DO NORTE
CLASSIFICAÇÃO: B1 RESIDENCIAL -RESIDENCIAL TIPO DE FORNECIMENTO: Conv. Monômia - Trifásico
NOME DO CLIENTE:
FULANO DE TAL TESTE
CPF: 123.4**.***-**
ENDEREÇO:
RUA DOS TESTES 100 BAIRRO FICTICIO
59000-000 CIDADE TESTE RN
NÚMERO DA UNIDADE CONSUMIDORA
001.234.567-89
NOTA FISCAL N° 000123456 - SÉRIE 001 / DATA DE EMISSÃO: 05/11/2026
Consulte pela Chave de Acesso em:
https://dfe-portal.svrs.rs.gov.br/Nf3e/consulta
chave de acesso:
1234 5678 9012 3456 7890 1234 5678 9012 3456 7890 1234
CONSUMO / kWh
CONSUMO FATURADO N°DIAS FAT
${linhasHistorico}
MEDIDOR GRANDEZAS POSTOS LEITURA LEITURA CONST. CONSUMO
HORÁRIOS ANTERIOR ATUAL MEDIDOR kWh
9876543210 Energia Ativa Único 12.345,00 12.755,00 1,00000 410
11/2026 CÓDIGO DÉBITO EM CONTA 987654321 VENCIMENTO 20/11/2026 TOTAL A PAGAR R$ 345,67
PARA CADASTRAR SUA CONTA EM DÉBITO AUTOMÁTICO, UTILIZE O CÓDIGO ACIMA.
`

/** Formato LEGADO: "CÓDIGO DO CLIENTE" + só dígitos, CPF completo (fictício). */
export const FATURA_COSERN_LEGADA = `CLASSIFICAÇÃO: B1 RESIDENCIAL -RESIDENCIAL TIPO DE FORNECIMENTO: Conv. Monômia - Monofásico
NOME DO CLIENTE:
CICLANA DE TESTE
CPF: 111.222.333-44
CÓDIGO DO CLIENTE
7012345678
ENDEREÇO:
AVENIDA EXEMPLO 200
59100-000 CIDADE TESTE RN
CONSUMO / kWh
SET26 210 30
AGO26 1.050 30
JUL26 190 30
`

/**
 * Grupo A (A4 horo-sazonal verde, trifásico) — layout do pdf-parse de uma fatura Cosern de cliente
 * com demanda. TUDO inventado. Armadilhas propositais, todas vividas numa fatura real:
 *  • UC com 4 blocos (N.NNN.NNN.NNN-NN) — contém um falso "CPF" (NNN.NNN.NNN-NN);
 *  • CNPJ do cliente mascarado; o 1º CNPJ do texto é o da distribuidora;
 *  • "-PR" no fim do logradouro (não é UF); UF certa na linha do CEP;
 *  • classe ("INDUSTRIAL") na linha SEGUINTE à da classificação; "Comercial" no rodapé;
 *  • histórico de consumo só em gráfico (nenhum "MAR26 438 30" no texto);
 *  • consumo FATURADO = medido + perda de transformação (2,5 %);
 *  • eixo do gráfico ("75") e leitura do medidor não são demanda/reativo.
 */
export const FATURA_COSERN_A4_VERDE = `Demanda Ativa kW 92,25 40,00000000 3.690,00 100,00 3.690,00 20,00 700,00 30,00000000
Demanda Ativa Ultrap kW 12,25 80,00000000 980,00 40,00 980,00 20,00 190,00 60,00000000
Demanda Reativa Exc. kVAr 0,00 40,00000000 0,00 0,00 0,00 20,00 0,00 30,00000000
Consumo-TUSD NPonta kWh 205,00 2,60000000 533,00 25,00 533,00 20,00 100,00 2,00000000
Consumo-TUSD F.Ponta kWh 20.500,00 0,15000000 3.075,00 140,00 3.075,00 20,00 600,00 0,11000000
BANDEIRA VERDE
Consumo-TE Na Ponta kWh 205,00 0,60000000 123,00 6,00 123,00 20,00 24,00 0,45000000
Consumo-TE F.Ponta kWh 20.500,00 0,37000000 7.585,00 350,00 7.585,00 20,00 1.500,00 0,28000000
Cons.Reat.Exc.NPonta kVARh 0,00 0,38000000 0,00 0,00 0,00 20,00 0,00 0,29000000
Cons.Reat Exc.FPonta kVARh 0,00 0,38000000 0,00 0,00 0,00 20,00 0,00 0,29000000
Ilum. Púb. Municipal 1.000,00
www.neoenergia.com|Ligue grátis 116
DANFE - DOCUMENTO AUXILIAR DA NOTA FISCAL DE ENERGIA ELÉTRICA ELETRÔNICA
COMPANHIA ENERGÉTICA DO RIO GRANDE DO NORTE
RUA MERMOZ, 150, BALDO, NATAL, RIO GRANDE DO NORTE CEP 59025-250
CNPJ 08.324.196/0001-81 | INSCRIÇÃO ESTADUAL 20055199-0
CLASSIFICAÇÃO: A4 Horo-sazonal Verde
INDUSTRIAL -- INDUSTRIAL TIPO DE FORNECIMENTO: Trifásico
NOME DO CLIENTE:
EMPRESA FICTICIA TESTE LTDA
CNPJ: 12.345.***/****-** Inscrição Estadual: 20000****
ENDEREÇO:
RUA DOS TESTES 100 -PR
BAIRRO FICTICIO/AREA URBANA
59000-000 CIDADE TESTE RN
NÚMERO DA UNIDADE CONSUMIDORA
7.654.321.098-76
DATAS DE LEITURAS LEITURA ANTERIOR 30/09/2026 LEITURA ATUAL 31/10/2026 N° DE DIAS 31 PRÓXIMA LEITURA 30/11/2026
NOTA FISCAL N° 123456789 - SÉRIE 000 / DATA DE EMISSÃO: 01/11/2026
Consulte pela Chave de Acesso em:
https://dfe-portal.svrs.rs.gov.br/Nf3e/consulta
chave de acesso:
1234 5678 9012 3456 7890 1234 5678 9012 3456 7890 1234
REF:MÊS/ANO
10/2026 VENCIMENTO
11/11/2026
TOTAL A PAGAR R$
15.000,00
GRANDEZAS CONTRATADAS
Demanda Contratada 80
MEDIDOR GRANDEZAS POSTOS LEITURA LEITURA CONST. CONSUMO
HORÁRIOS ANTERIOR ATUAL MEDIDOR kWh
1111222233 Energia Ativa Ponta 1.000,00 1.200,00 1,00000 200,00
1111222233 Energia Ativa Fora Ponta 100000,00 120000,00 1,00000 20.000,00
1111222233 Demanda Ativa Ponta 0,00 80,00 1,00000 80,00
1111222233 Demanda Ativa Fora Ponta 0,00 90,00 1,00000 90,00
N° MEDIDOR - 1111222233
CICLO - 30/09/2026 a 31/10/2026
DIAS - 31
Consumo Ativo Na Ponta 1.000,00 1.200,00 1,00000 0,00 200,00
Consumo Ativo Fora de Ponta 100.000,00 120.000,00 1,00000 0,00 20.000,00
Demanda Máxima Na Ponta 0,00 80,00 1,00000 0,00 80,00
Demanda Máxima Fora de Ponta 0,00 90,00 1,00000 0,00 90,00
Consumo Reativo Na Ponta 500,00 580,00 1,00000 0,00 80,00
Consumo Reativo Fora de Ponta 50.000,00 59.000,00 1,00000 0,00 9.000,00
Consumo Reativo Excedente Na Ponta 10,00 15,00 1,00000 0,00 5,00
Consumo Reativo Excedente Fora de Ponta 1.000,00 1.700,00 1,00000 0,00 700,00
Demanda Máxima Corrigida Na Ponta 0,00 82,00 1,00000 0,00 82,00
Demanda Máxima Corrigida Fora de Ponta 0,00 92,60 1,00000 0,00 92,60
GRÁFICOS
Consumo Ativo Faturado (Ponta e Fora Ponta) em kWh
35000
28000
0 OUT NOV DEZ JAN FEV MAR ABR MAI JUN JUL AGO SET OUT
75
60
Acrescentar aos Consumos/Demandas Medidos a Perda de
Transformação de: 2,50%
TELEATENDIMENTO: Emergencial 116 | Comercial 0800 084 0808(Ligação gratuita de telefones fixos e móveis)
`
