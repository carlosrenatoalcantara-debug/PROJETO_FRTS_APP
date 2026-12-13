# Cosern (Neoenergia) — Solicitação de Acesso MMGD · passo 1 do portal

Levantado em 2026-12-05 no portal `gdneoenergiacosern.neoenergia.com/pages/NformularioBasico.jsf`
(só leitura: rótulos e opções; nada preenchido nem enviado). O portal tem 5 passos:
Formulário → Validação de Dados → Revisão → Download → Anexos. Os documentos para
assinatura do cliente (formulário, memorial) saem do passo 4. O passo 1 pede módulos e
inversores depois de marcar o tipo de geração (ver "Correção de 13/12/2026" abaixo).

Uso: a "Folha de homologação" da Formalização mostra estes campos na ordem do portal,
cada um com botão **Copiar**. Para distribuidora sem portal, o sistema continua gerando
os próprios formulário, memorial e unifilar.

Legenda da origem: ✅ já existe no sistema · ⚠️ existe com outro formato · ❌ não existe (cadastrar).

## Correção de 13/12/2026 — equipamentos e motivos (conferido no portal, nada enviado)

**O passo 1 PEDE equipamentos**, mas só depois de marcar *Tipo de geração = conversor/inversor*,
*não despachável* e *solar* (a seção "Dados da Solicitação" aparece). O levantamento de 05/12
foi feito antes de marcar essas opções e por isso não os viu.

| Seção | Campos do portal |
|---|---|
| Módulos | fabricante, modelo, **potência unitária (kWp)**, quantidade; **quantidade de módulos**, **potência total (kWp)**, **área (m²)**; checkbox "instalada em lâmina d'água" |
| Possui inversor | fabricante, modelo, tipo de conexão (mono/bi/tri), proteção CA (tipo + A), proteção CC (tipo + A), **potência unitária**, quantidade; **quantidade de inversores**, **potência total dos inversores (kW)** |
| Possui micro inversor | os mesmos, mais **fase** (obrigatória); **quantidade** e **potência total dos micro inversores (kW)** |

Potência unitária, quantidade total e potência total são calculadas pelo portal (campos travados);
a folha os mostra para a Alice conferir. Tipos de proteção: Disjuntor, Fusível, Integrada ao inversor, String Box.

**O que cada motivo mostra no passo 1** (campo travado = o portal preenche pelo código da UC):

| Motivo | Seções visíveis | Diferenças |
|---|---|---|
| 1 Ligação nova | tela completa + Lista de Compensação | extras: *Ligação convencional conectada (antes da GD / junto da GD)* e *Nº do pedido de ligação nova\**; carga, fases e tensão travadas |
| 2 Modificação contratual c/ conexão | tela completa + Lista de Compensação | *Código da unidade consumidora\**; carga/fases/tensão editáveis |
| 3 Modificação do projeto | tela completa, **sem** Lista de Compensação | modalidade e fonte travadas |
| 4 Desconexão | identificação, modalidade/subgrupo (travados), solicitante | sem geração, sem UC, sem declarações, sem e-mail de fatura; celular opcional |
| 5 Alteração de modalidade | identificação, modalidade (editável), 1 declaração, solicitante, e-mail de fatura | sem geração, sem dados da UC |
| 6 Lista de compensação | idem 5, modalidade travada | a lista em si **não** aparece no passo 1 (provável passo seguinte, não visto) |
| 7 E-mail fatura/documentos | idem 5, modalidade travada | |

Ainda sem campo na folha: *Ligação convencional conectada*, *Nº do pedido de ligação nova*,
"instalada em lâmina d'água", fase/tipo de conexão e proteções **por linha** de inversor
(a folha tem uma proteção só, para o conjunto).

## Identificação da Unidade Consumidora
| Campo do portal | Obrig. | Origem no sistema |
|---|---|---|
| Motivo da solicitação (1. Ligação nova – conexão MMGD … 7.) | * | ⚠️ derivar: projeto novo = 1; ampliação = 3 |
| CPF/CNPJ (tipo + número) | * | ✅ cliente / fatura (`cpf_cnpj`) |
| Classe (Residencial, Industrial, Comercial, Rural, Poder Público…) | | ✅ fatura (`subgrupo`/`classificacao`) |
| Código da atividade · Descrição da atividade | | ❌ (CNAE — só PJ) |
| Nome do titular da conta contrato | * | ✅ fatura (`nome`) |
| E-mail do titular | * | ✅ cliente (`email`) |
| CEP · Logradouro · Número · Bairro · Cidade · Complemento | * | ⚠️ endereço é um texto só; portal pede separado |
| Celular do titular · Telefone | * / | ✅ cliente (`telefone`) |
| Subgrupo tarifário | | ✅ fatura (`classificacao`, ex.: B1) |
| Modalidade (Compensação local, Autoconsumo remoto, Geração compartilhada, Múltiplas UCs) | * | ⚠️ derivar das beneficiárias (sem beneficiária = compensação local) |
| Data da implantação da unidade geradora | | ❌ |
| Lista de compensação | | ✅ beneficiárias do projeto |

## Coordenadas (SIRGAS2000, graus/minutos/segundos)
| Latitude e longitude: graus, minutos, segundos | * | ⚠️ sistema guarda decimal → converter para G/M/S |

## Dados de Geração
| Tipo de geração: conversor eletrônico/inversor | * | ✅ fixo para FV |
| Tipo de fonte: não despachável | * | ✅ fixo para FV |
| Fonte: solar | * | ✅ fixo para FV |
| CEG, nome da usina, ato de outorga (tipo, número, ano) | | só usina com outorga — normalmente vazio |

## Dados da Unidade Consumidora
| Carga instalada (kW) | * | ❌ |
| Nível de tensão (baixa/média/alta) | * | ✅ grupo tarifário (B = baixa) |
| Tipo de conexão | * | ✅ fatura (`tipo_ligacao`) |
| Tensão de atendimento | * | ✅ fatura (`tensao_v`) / rede local 220/380 |
| Fator de potência da carga | * | ❌ (padrão usual 0,92 — confirmar com a Alice) |
| Tipo de ramal de entrada (aéreo/subterrâneo) | * | ❌ |
| Isolação do ramal (XLPE/HEPR cobre, PVC cobre) | * | ❌ |
| Bitola do ramal de entrada (mm²) | * | ❌ |
| Corrente do disjuntor de entrada (A) | * | ❌ (o sistema tem o disjuntor CA da usina, não o do padrão) |
| Tarifa branca · Carga perturbadora | | ❌ (checkbox) |

## Solicitações, declarações e solicitante
| 4 declarações (prazo de vistoria, orçamento de conexão, conformidade, meio eletrônico) | | decisão por projeto |
| Solicitante: nome/procurador, telefone, e-mail | * | ✅ empresa / RT |
| Canais extras (WhatsApp, SMS, telefone) | | empresa |
| E-mail da fatura eletrônica · e-mail dos demonstrativos | * / | ✅ cliente (`email`) |

## Lacunas a cadastrar no projeto (padrão de entrada)
carga instalada, fator de potência, tipo/isolação/bitola do ramal de entrada, corrente do
disjuntor de entrada, data de implantação, CNAE (PJ), endereço em partes (logradouro,
número, bairro, complemento).
