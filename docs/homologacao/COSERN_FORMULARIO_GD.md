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

## Teste real passo 1 → 2 (13/12/2026, motivo 2, um cliente; nada enviado além de "Validar Dados")

Fluxo: motivo → código da UC + CPF/CNPJ (o portal consulta ao sair do campo) → preencher → *Validar Dados* →
**Passo 2** ("Dados validados com sucesso!"). O passo 2 mostra só o cálculo de rede e tem **Voltar e alterar**
(mantém quase tudo — ver "Voltar e alterar corrompe" abaixo) e **Próximo passo** (não clicado).

**Regras que o portal impôs**
- **E-mail do solicitante** (representante legal) tem de ser o da **conta logada no portal** (ou o do titular da UC).
  Mensagem literal: *"O e-mail do usuário logado deve corresponder ao e-mail do titular da UC ou ao e-mail do
  representante legal da solicitação."* Com o e-mail da empresa no cadastro (outro endereço) a validação falha.
- **UC não encontrada**: *"Código do Cliente não localizado em nosso sistema."* (a consulta não registra nada).
- Ao consultar UC + CPF/CNPJ o portal **preenche e trava** classe, CNAE, titular, endereço, subgrupo, nível de tensão
  e **preenche** (editáveis) e-mail do titular, telefone, **carga instalada real da UC**, fases e tensão.
  A carga real veio 20 kW; a tabela do padrão sugeria 75 kW (máximo da categoria): em UC existente não se sugere carga.
- **Confira o titular**: um projeto tinha UC + CNPJ que o portal resolveu para OUTRA empresa e cidade. Antes de
  preencher o resto, comparar nome/CEP que o portal trouxe com o cadastro do cliente e parar se divergir.
- Máscara do celular: `(84) 996597242` (DDD + 9 dígitos, sem hífen). Digitar só dígitos corta o último.
- Declarações: marquei as duas obrigatórias (`preenchimentoObrigatorio1` e `2`); não se sabe qual delas o portal exige.
- `demandaContratada` ("Demanda máxima") é obrigatório e **travado** (Grupo A); ignorar em baixa tensão.

**Catálogo de equipamentos do portal** (determina se o projeto passa)
- O modelo tem de existir na lista do portal; o cadastro nosso nem sempre existe lá (ex.: um módulo de 620 W de
  um fabricante só tem modelos de 200 a 545 W no portal).
- **Fabricantes repetidos com o mesmo nome e listas de modelos diferentes** (ex.: três entradas "KEHUA"); o modelo
  pode estar só na segunda. O robô deve percorrer **todas** as opções com o mesmo nome até achar o modelo.
- Nome do fabricante difere do nosso ("Osda" → "NINGBO OSDA SOLAR CO., LTD" ou "OSDA (Ningbo Osda Solar Co.,Ltd.)").
- Ao escolher o modelo, o portal calcula potência unitária, quantidade total e potência total; no inversor também
  traz o tipo de conexão.

**Resultado do passo 2 comparado ao nosso cálculo**
- Potência disponibilizada: igual à nossa (38,15 kW).
- **Potência de geração**: o portal mostrou a soma dos **módulos** (21,8 kW), não a dos inversores (36 kW CA) que a
  nossa "Análise de acesso" usa. Provável regra: o menor entre módulos e inversores. Um só caso; confirmar antes de mudar.

## Passos 3 a 5 e armadilhas (14/12/2026, mesmo cliente; nada baixado nem anexado)

**"Validar Dados" CRIA um pedido real.** Já na primeira validação o portal mostra *"Não se esqueça! O número para
acompanhamento desta solicitação é NNNNNNNNNN"*. Todo teste deixa um protocolo que precisa ser **cancelado à mão**.
Registrar o protocolo e a data de cada teste; o robô só valida com dados que serão enviados de verdade.

**"Voltar e alterar" corrompe campos ao recarregar o pedido salvo** — reconferir tudo antes de validar de novo:
- **Coordenadas** voltam com valores diferentes dos digitados (o portal repõe as **oficiais da UC**, que são a
  referência das equipes da Cosern). **Não sobrescrever**: aceitar as coordenadas do portal.
- Fabricante/modelo do inversor podem voltar trocados e as proteções CA/CC vazias (erro *"Corrente Proteção CA (A)
  do(s) Inversor(es): campo obrigatório"*). Reentrar tipo e corrente de proteção CA e CC e a quantidade.
- Disjuntor e bitola do ramal também podem voltar com outro valor.

**Potência disponibilizada sai do disjuntor digitado.** Com 63 A o cálculo deu 38,15 kW e o passo 2 recusou um
inversor de 40 kW (*"A soma da Potência Total dos Inversor(es)… é maior a Potência Disponibilizada"*). Com o padrão
T10 (disjuntor 80 A) deu 48,44 kW e passou. Conferir o padrão de entrada da UC antes de validar.

**Catálogo de inversores — a lista de modelos muda por entrada de fabricante.** Quatro entradas de Kehua com listas
diferentes; o SPI36K-B ficou na lista de uma delas e o SPI40K-B X2 na entrada "KEHUA TECH". Ao trocar de entrada
o modelo some: esperar o recarregamento (≈3 s) e **ler de volta** o modelo escolhido; ao trocar modelo o portal
zera conexão, proteções e quantidade (reentrar).

**Passo 3 — Revisão.** Mostra o mesmo formulário (campos travados) com o protocolo no topo. Só tem *Voltar e alterar* e
*Próximo Passo*.

**Passo 4 — Download.** Quatro documentos já preenchidos com os dados do formulário: Memorial Descritivo, Formulário
de Solicitação (para assinatura), Diagrama Unifilar Básico e Dados para Geradora Solar Fotovoltaica. Botões *Anterior*
e *Próximo Passo*.

**Antes do passo 5 há uma atestação** em nome do usuário logado (*"Atesto nesta data … a conclusão do preenchimento
do formulário realizado em …"*) com *Continuar* e *Cancelar*. É uma declaração formal: só um humano aceita, e só com
os dados definitivos (não com equipamento substituído). O passo 5 (Anexos) não foi aberto.

**Para o robô (resumo)**
1. Não digitar o que o portal traz da UC (endereço, classe, coordenadas, carga, fases, tensão).
2. Solicitante: e-mail da conta logada.
3. Reler tudo após qualquer "Voltar e alterar".
4. Nunca aceitar a atestação sem confirmação humana.

## Validação da Alice no portal real (22/12/2026; formulário novo, sem Validar Dados, nenhum protocolo criado)

Motor injetado na página com a folha de um projeto real (motivo 2, micro). A UC foi achada e o titular
bateu; 32 campos preenchidos. Abrir "Nova Solicitação" **não** cria protocolo; sair da página sem validar
também não.

**Estrutura confirmada**
- Linhas de equipamento: prefixo `j_idtNNN:<linha>:` — o NÚMERO da linha é estável (`:0:`, `:1:`…); cada linha
  tem **Adicionar** (nova linha, só no formulário), **Remover** e **Manual** (fabricante/modelo digitados, para
  equipamento fora da lista).
- Linhas de inversor/micro só existem com as caixas **Possui Inversor** (`haveraInversor`) e **Possui Micro
  Inversor** (`haveraMicroInversor`) marcadas. Também há **Instalada em lâmina d'água** (`flagLaminaDagua`).
- Micro: **fase** é `A`, `B` ou `C` (não "Monofásica"). A folha ainda não diz a fase: o operador escolhe.
- Fabricante repetido pode ter o **mesmo value** (DEYE ×2): escolher pelo índice da opção, não pelo value.
- Calculados pelo portal (travados): potência unitária, quantidade e potência totais de módulos/inversores/micros.
- Máscaras: CPF `000.000.000-00`, celular e telefone `(DD) 9 dígitos` (digitar só dígitos funcionou).
- Tarifa branca vem **travada** e desmarcada em BT.
- Coordenadas: listas de inteiros (graus −60…60, minutos e segundos 0…60); com UC existente vêm travadas.
- E-mail do solicitante (`emailSol`): editável e vazio no formulário novo; travado depois da 1ª validação.
- Lista de Compensação: botão próprio; linhas por **Manual/Adicionar** ou **Upload do arquivo**.
  Levantada em 22/12/2026 (motivo 2, sem validar):
  - botão `btnCompensacao` só libera com modalidade ≠ Compensação Local **e** UC carregada; aviso do
    portal: "número de UCs que recebem créditos deve ser maior do que zero" (`quantidadeUC`, conta sozinho
    a cada linha adicionada);
  - diálogo: `tipoCompensacao` (Porcentagem | Prioridade, ajax redesenha as grades), `inserirListaCompManualmente`
    (Manual), `inserirListaCompAdd` (Desfazer), `addListaComp` (Adicionar), upload CSV, `enviarCompensacao`
    (Salvar, só grava a lista no formulário), `btnFecharComp` (Fechar);
  - linha da **geradora** (`gridGeradora:0`): CPF/CNPJ e UC vêm do formulário; Porcentagem → percentual
    digitável (`gridGeradora:0:j_idt736`, máx. 5); Prioridade → fixa em 1;
  - linha de **beneficiária** n (`gridBeneficiarias:<n>:`): CPF/CNPJ (`j_idt747`, máx. 18), UC (`j_idt749`,
    máx. 15), percentual (`j_idt751`, máx. 5) ou, em Prioridade, `prioridadeValor` (2, 3…); Deletar
    (`listaCompDelete`). Cada campo dispara ajax ao mudar;
  - Prioridade tem ainda a coluna "UC para Armazenamento do Saldo Excedente" (rádio, uma linha).
  - Os `j_idtNNN` podem mudar entre versões do portal: casar pelo sufixo e pela coluna.
- Grupo A tem ainda: `demandaGeracao`, transformador `potenciaTrafo` (75 / 112,5 / 225 / Outro),
  `instalacao` (posto/cabine/subestação), `ligacao` (16 tipos) e `impedancia`. Declarações opcionais 1–3.
- Abrir um protocolo pela lista (olho) volta sempre ao Passo 1. Status intermediários existem
  (`formularioBasico`, `validarDados`, `revisao`, `download`, `upload` — "Pendente de envio"); o Passo 5
  só se vê num pedido real.

**Catálogo:** o módulo de 620 W do caso não tinha fabricante na lista; o micro Deye de 2,25 kW não estava em
nenhuma das duas entradas DEYE (só modelos de 500 W a 1,8 kW). Os dois vão pelo **Manual**.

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
