/**
 * modelosIniciais.js — pontos de partida dos templates (2026-12-05).
 *
 * Não são templates ativos: o usuário clica "Criar a partir deste modelo" e o
 * sistema grava uma CÓPIA no banco, que ele edita à vontade. Assim o texto da
 * empresa vive no banco (por organização) e não depende de deploy.
 *
 * `contrato_servico_fv` = Contrato_Padrao_Forte_Solar_V2.docx, com o texto
 * jurídico INALTERADO. Mudanças, todas de preenchimento ou formatação:
 *   • colchetes [___] e dados da CONTRATADA viraram campos {{...}} (sem dado
 *     pessoal ou cadastral no código);
 *   • títulos 9 e 10 perderam a numeração herdada ("— CLÁUSULA 15.1",
 *     "— CLÁUSULA 14"), que não batia com a sequência do documento;
 *   • as instruções "MODELO PARA PREENCHIMENTO/REVISÃO" foram para as notas
 *     internas (não saem no documento do cliente);
 *   • título sem "-PADRÃO"; local, data e assinaturas viraram o bloco do sistema;
 *   • anexos marcáveis na geração: resumo financeiro, projeto, homologação.
 */

/**
 * Padrões do contrato de serviço FV (projeto, homologação e montagem) — iguais
 * para todo cliente; a geração já vem preenchida e quem gera pode ajustar.
 * Textos encaixam nas frases do modelo ("sinal de R$ X {{manual.marco_sinal}}",
 * "Prazo estimado de execução: {{…}}, contado de {{manual.marco_inicio}}").
 */
export const PADROES_CONTRATO_FV = Object.freeze({
  'manual.escopo_servicos': 'elaboração do projeto elétrico, homologação junto à concessionária e montagem (instalação) da usina fotovoltaica',
  'manual.cabos_protecoes': 'inclusos (cabos, proteções, estrutura de fixação e infraestrutura conforme o projeto)',
  'manual.marco_sinal': 'pago no mesmo momento do pagamento dos equipamentos ao fornecedor, qualquer que seja a forma (PIX, transferência, boleto, à vista ou cartão); o saldo é pago na entrega dos equipamentos e na conclusão da instalação',
  'manual.prazo_execucao': 'início da instalação em até 15 (quinze) dias após a chegada dos equipamentos, com duração conforme as condições encontradas no local; a entrada em operação depende da vistoria e da liberação final da concessionária e não é garantida pela FORTE SOLAR',
  'manual.marco_inicio': 'entrega dos equipamentos no local da obra',
  'manual.condicoes_especiais': 'nenhuma',
})

/**
 * Valores padrão de um template: os do próprio template (não vazios) por cima
 * dos padrões do tipo de serviço. Template de outro serviço não herda os de FV.
 */
export function valoresPadraoDe(template) {
  const base = template?.tipo === 'contrato' && (template?.modulo ?? 'fv') === 'fv' ? PADROES_CONTRATO_FV : {}
  const proprios = Object.fromEntries(Object.entries(template?.valores_padrao ?? {})
    .filter(([, v]) => typeof v === 'string' && v.trim()))
  return { ...base, ...proprios }
}

const CONTRATO_SERVICO_FV = Object.freeze({
  chave: 'contrato_servico_fv',
  tipo: 'contrato',
  modulo: 'fv',
  nome: 'Contrato de serviço FV',
  descricao: 'Prestação de serviços de sistema fotovoltaico — equipamentos comprados direto do fornecedor pelo cliente.',
  titulo: 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS',
  notas_internas: [
    'MODELO PARA PREENCHIMENTO. Anexar a proposta aprovada e incorporar o diagrama unifilar específico ao exemplar assinado.',
    'MODELO PARA REVISÃO. Antes de usar, conferir dados cadastrais/bancários, escopo e marcos de pagamento de cada proposta. Recomenda-se revisão por advogado, especialmente das cláusulas de garantia, inadimplência, cancelamento e cobrança de visitas.',
  ].join('\n\n'),
  valores_padrao: { ...PADROES_CONTRATO_FV },
  secoes: [
    { id: 'c01', tipo: 'clausula', titulo: '1. PARTES E CONTRATAÇÃO', texto: [
      'CONTRATADA: {{empresa.razao_social}}, CNPJ {{empresa.cnpj}}, {{empresa.endereco_completo}}, telefone {{empresa.telefone}}, doravante FORTE SOLAR.',
      'CONTRATANTE: {{cliente.nome}}, {{cliente.documento}}, {{cliente.endereco_completo}}, {{cliente.contato}}.',
      'A proposta comercial aprovada, o escopo e o diagrama unifilar específico integram este instrumento. Em caso de divergência, prevalecem, nesta ordem: aditivo assinado, condições comerciais específicas, este contrato e documentos técnicos aprovados.',
    ].join('\n') },
    { id: 'c02', tipo: 'clausula', titulo: '2. OBJETO E LIMITES DO ESCOPO', texto:
      'A FORTE SOLAR executará somente os serviços expressamente descritos na proposta aprovada: {{manual.escopo_servicos}}. O que não estiver descrito como incluído será considerado fora do escopo e poderá ser executado apenas mediante orçamento adicional e aprovação escrita. Não se presume a inclusão de serviços, materiais, adequações ou visitas não discriminados.' },
    { id: 'c03', tipo: 'clausula', titulo: '3. COMPRA DOS EQUIPAMENTOS — VENDA DIRETA', texto:
      'A FORTE SOLAR não vende, revende ou intermedeia a compra e venda dos equipamentos. Atua na consultoria técnica, especificação e indicação de fornecedores. A compra é realizada efetivamente pelo CONTRATANTE, diretamente com o fornecedor escolhido, por contratação própria, com nota fiscal emitida pelo fornecedor em nome do CONTRATANTE e pagamento direto a esse fornecedor. A FORTE SOLAR não recebe o preço dos equipamentos nem emite nota fiscal de venda deles. Preço, faturamento, entrega e obrigações comerciais da compra são tratados diretamente entre CONTRATANTE e fornecedor. A indicação técnica não constitui garantia própria dos equipamentos nem assunção de obrigações comerciais do fornecedor, sem afastar responsabilidades legais da FORTE SOLAR pelos serviços que prestar.' },
    { id: 'c04', tipo: 'clausula', titulo: '4. DIAGRAMA E ESPECIFICAÇÃO TÉCNICA', texto:
      'O diagrama unifilar aprovado integra o contrato e registra, conforme o projeto, marcas/modelos e quantidades de módulos e inversores, cabos, proteções, arranjo e demais dados técnicos. O exemplar assinado deverá conter o diagrama correspondente ao sistema contratado. Dados principais: módulos {{kit.modulos}}; inversores {{kit.inversores}}; potência CC {{kit.potencia_cc_kwp}}; potência CA {{kit.potencia_ca_kw}}; cabos/proteções {{manual.cabos_protecoes}}. Alterações solicitadas pelo CONTRATANTE ou exigidas por condições não informadas poderão alterar preço, materiais e prazo mediante aprovação.' },
    { id: 'c05', tipo: 'clausula', titulo: '5. INSTALAÇÃO APARENTE E SERVIÇOS EXCLUÍDOS', texto:
      'A instalação será aparente, em padrão industrial, utilizando eletrodutos de PVC, conforme projeto e proposta. Não estão incluídos: obras civis; cortes ou rasgos; embutimento de tubos; fechamento/recomposição de paredes; pintura; acabamento; impermeabilização; reparos estéticos; reforços estruturais; adequações do padrão de entrada ou da instalação preexistente; nem outros ajustes não descritos na proposta. Se necessários, tais serviços serão providenciados e custeados pelo CONTRATANTE ou contratados à parte, antes da continuidade dos serviços afetados.' },
    { id: 'c06', tipo: 'clausula', titulo: '6. DEVERES DO CONTRATANTE E CONDIÇÕES DO LOCAL', texto:
      'O CONTRATANTE deverá: (a) fornecer informações e documentos corretos; (b) assegurar acesso ao local e autorizações necessárias; (c) disponibilizar local desimpedido e seguro; (d) informar previamente condições ocultas, restrições e intervenções anteriores; (e) assegurar que telhado, estrutura, padrão elétrico e infraestrutura existentes estejam aptos, salvo avaliação/serviço expressamente contratado; e (f) providenciar internet e energia necessárias aos testes. A FORTE SOLAR poderá interromper a atividade quando identificar risco à segurança, falta de acesso, condição técnica incompatível ou serviço fora do escopo, comunicando a pendência. Custos e prazos decorrentes de tais pendências serão ajustados.' },
    { id: 'c07', tipo: 'clausula', titulo: '7. PREÇO, PAGAMENTO E INADIMPLÊNCIA', texto:
      'Preço dos serviços da FORTE SOLAR: {{servico.valor_total}}. Condições: sinal de {{servico.sinal}} {{manual.marco_sinal}}; parcelas: {{servico.parcelas}}. O preço dos equipamentos não integra este contrato e é pago diretamente ao fornecedor. O início dos serviços depende do pagamento inicial e do cumprimento das condições de início descritas na proposta. Em caso de atraso, incidirão multa de 2% sobre o valor vencido e juros de mora de 1% ao mês, calculados proporcionalmente, sem prejuízo de correção monetária legalmente aplicável. Persistindo o atraso após aviso, a FORTE SOLAR poderá suspender os serviços e reprogramar a agenda; os prazos ficarão prorrogados pelo período da suspensão e da remobilização. A retomada dependerá da regularização dos valores vencidos e da disponibilidade de agenda.' },
    { id: 'c08', tipo: 'clausula', titulo: '8. PRAZOS, AGENDA E IMPEDIMENTOS', texto:
      'Prazo estimado de execução: {{manual.prazo_execucao}}, contado de {{manual.marco_inicio}}. Trata-se de estimativa sujeita à liberação do local, pagamentos, entrega dos equipamentos pelo fornecedor, condições climáticas e de segurança, informações do CONTRATANTE, disponibilidade de equipe e atos de concessionária ou terceiros. Atrasos ou impedimentos alheios ao controle da FORTE SOLAR prorrogam o cronograma pelo período afetado, acrescido do tempo razoável para reorganização da equipe. Visitas improdutivas por falta de acesso, local não preparado, ausência de responsável ou pendência do CONTRATANTE poderão gerar cobrança de deslocamento e remobilização, mediante informação prévia.' },
    { id: 'c09', tipo: 'clausula', titulo: '9. MONITORAMENTO E INTERNET', texto:
      'A configuração do monitoramento depende de rede Wi‑Fi de 2,4 GHz, com sinal mínimo de 50% no local do inversor, acesso à rede e disponibilidade do serviço/aplicativo do fabricante. O CONTRATANTE é responsável por disponibilizar e manter esses requisitos. Se a indisponibilidade do requisito impedir a configuração, a FORTE SOLAR não responderá pela ausência de conexão ou monitoramento. Uma segunda visita para nova tentativa de configuração poderá ser cobrada pelo deslocamento, desde que o custo seja informado previamente e aprovado pelo CONTRATANTE. A configuração não inclui fornecimento de internet, roteador, repetidor ou solução de rede, salvo contratação expressa.' },
    { id: 'c10', tipo: 'clausula', titulo: '10. GARANTIAS E ATENDIMENTO', texto: [
      'A garantia dos equipamentos é concedida pelo fabricante ou, quando este não tiver representação própria no Brasil, pelo importador ou distribuidor responsável, conforme os termos aplicáveis e a legislação. Como a compra é direta entre CONTRATANTE e fornecedor, as solicitações e custos de averiguação, análise, envio, retorno, reparo, troca ou devolução serão de responsabilidade do fabricante, importador/distribuidor ou CONTRATANTE, conforme cobertura, condições de garantia e lei. A FORTE SOLAR não concede garantia própria de fabricação dos equipamentos.',
      'Durante os primeiros 12 (doze) meses contados da conclusão da instalação, a FORTE SOLAR cobrirá visita técnica, desmontagem e remontagem quando necessárias ao atendimento de garantia de equipamento instalado por ela, desde que a solicitação esteja relacionada ao sistema e não decorra de uso inadequado, intervenção de terceiros, dano externo ou serviço fora do escopo. Após esse período, visita técnica, desmontagem e remontagem serão de responsabilidade do CONTRATANTE e poderão ser cobradas mediante orçamento prévio. Esta cláusula não afasta obrigações que a legislação atribua à FORTE SOLAR ou a qualquer fornecedor.',
    ].join('\n') },
    { id: 'c11', tipo: 'clausula', titulo: '11. ENTREGA, TESTES E DESEMPENHO', texto:
      'A conclusão será registrada por checklist, relatório ou termo de entrega, conforme o escopo. A produção de energia depende, entre outros fatores, de irradiação, clima, sombreamento, orientação, condições da rede, disponibilidade dos equipamentos e operação. Não há garantia de geração, economia ou retorno financeiro específico, salvo compromisso expresso e mensurável em documento assinado. A homologação ou conexão depende da concessionária e não está incluída, salvo previsão expressa na proposta.' },
    { id: 'c12', tipo: 'clausula', titulo: '12. ALTERAÇÕES, SERVIÇOS EXTRAS E CANCELAMENTO', texto:
      'Qualquer alteração de escopo, equipamento, local ou condição de execução deverá ser aprovada por escrito e poderá implicar revisão de preço e prazo. Em caso de cancelamento pelo CONTRATANTE, serão apurados os serviços já executados, materiais/serviços especificamente contratados e despesas comprovadamente incorridas, observados os direitos legais aplicáveis. A FORTE SOLAR poderá rescindir ou suspender o contrato em caso de inadimplemento ou falta de cooperação que impeça a execução, mediante comunicação e oportunidade de regularização quando cabível. A compra dos equipamentos será resolvida diretamente entre CONTRATANTE e fornecedor.' },
    { id: 'c13', tipo: 'clausula', titulo: '13. RESPONSABILIDADE, COMUNICAÇÕES E FORO', texto:
      'A FORTE SOLAR responde pelos serviços que efetivamente executar e pelas obrigações legais que lhe sejam atribuídas. Não responde por atos do fornecedor de equipamentos, concessionária, provedor de internet ou terceiros, nem por condições preexistentes, ocultas ou fora do escopo, ressalvadas responsabilidades legais inderrogáveis. As comunicações poderão ocorrer pelos contatos informados no contrato. Aplica-se o foro legalmente competente, respeitadas as regras obrigatórias de proteção do consumidor.' },
    { id: 'c14', tipo: 'clausula', titulo: '14. CONDIÇÕES PARTICULARES', texto:
      'Endereço da obra: {{obra.endereco_completo}}. Escopo contratado: {{manual.escopo_servicos}}. Exclusões/condições especiais: {{manual.condicoes_especiais}}. Prazo e marcos: {{manual.prazo_execucao}}, contado de {{manual.marco_inicio}}. Preço e parcelas: {{servico.valor_total}}; {{servico.parcelas}}. Proposta nº/data: {{proposta.numero}}, de {{proposta.data}}. Diagrama unifilar: {{unifilar.identificacao}}.' },
    { id: 'assinaturas', tipo: 'bloco', bloco: 'assinaturas', titulo: '', texto: '' },
    { id: 'anx_financeiro', tipo: 'anexo', bloco: 'resumo_financeiro', marcado_padrao: false,
      titulo: 'ANEXO — RESUMO FINANCEIRO (ESTIMATIVA)', texto: '' },
    { id: 'anx_projeto', tipo: 'anexo', bloco: 'projeto', marcado_padrao: true,
      titulo: 'ANEXO — PROJETO', texto: '' },
    { id: 'anx_homologacao', tipo: 'anexo', bloco: 'homologacao', marcado_padrao: false,
      titulo: 'ANEXO — DADOS DE HOMOLOGAÇÃO', texto: '' },
  ],
})

export const MODELOS_INICIAIS = Object.freeze([CONTRATO_SERVICO_FV])

/**
 * Modelos do SISTEMA: aparecem na aba Templates, mas não se editam — o
 * documento é montado por código (cálculo financeiro testado). Ver a decisão
 * de 2026-12-05: valores calculados não podem depender de texto editável.
 */
export const MODELOS_SISTEMA = Object.freeze([
  { chave: 'orcamento_fv', tipo: 'orcamento', modulo: 'fv', nome: 'Orçamento / proposta FV',
    descricao: 'Proposta comercial FV com opções, kit, indicadores financeiros e condições. Montada pelo sistema a partir do orçamento; não é editável aqui.' },
])

export function modeloInicial(chave) {
  return MODELOS_INICIAIS.find((m) => m.chave === chave) ?? null
}
