# E1-A — Auditoria de Engenharia: Voc em Baixa Temperatura

**Data:** 2026-09-12 · **Escopo:** auditoria. **Nenhuma alteração de código de produção.**
**Base:** Atlas produção — 54 módulos, dos quais **5 declaram `coef_temp_voc`**.
**Não reabre P0.1, P0.2 nem P0.2-A.**

---

## VEREDITO ANTECIPADO

O fator `1.15` **não corresponde a nenhuma condição climática brasileira**. Ele embute uma temperatura de projeto de **−28,6 °C a −35 °C**, conforme o coeficiente. A menor `tmin` de qualquer UF nas tabelas do próprio sistema é **−8 °C (RS)**; no RN é **+14 °C ou +18 °C** — as duas tabelas discordam.

O comentário que justifica a constante está aritmeticamente errado:

```js
const FATOR_TEMPERATURA_VOC = 1.15   // "Voc cresce ~15% a -10°C (cidades RN, p.ex. Caicó madrugada)"
```

A −10 °C, com α = −0,25 %/°C: `1 + (−0,0025)(−10 − 25) = 1,0875` — **8,75 %, não 15 %**. E nenhuma tabela do sistema atribui −10 °C ao RN.

**Porém a substituição não é gratuita e não é uma troca de uma linha.** Ver §7.

---

## 1. A REGRA ATUAL, LOCALIZADA

### 1.1 Definição e consumidor

```js
// backend/src/services/compatibilidadeFV.js:22
const FATOR_TEMPERATURA_VOC = 1.15   // Voc cresce ~15% a -10°C (cidades RN, p.ex. Caicó madrugada)

// backend/src/services/compatibilidadeFV.js:224  (único uso)
const voc_corrigido    = modulo.voc * FATOR_TEMPERATURA_VOC
const max_modulos_serie = Math.floor(inversor.voc_max_dc / voc_corrigido)
// …:207
const voc_string_corrigido = round(voc_corrigido * melhor.n_serie)
// …:214
if (voc_string_corrigido > inversor.voc_max_dc) → alerta VOC_EXCEDE
```

**Consumidores:** exclusivamente `montarStrings`, alcançado por `POST /api/dimensionamento/strings` (`dimensionamentoController:97`). Nenhum outro módulo importa a constante.

**Travas de teste sobre a constante:**
- `decisoesEletricas.check.js:102,104,106` — exige as três linhas **literalmente**
- `regrasEletricasCanonicas.check.js:277` — exige `FATOR_TEMPERATURA_VOC = 1.15`

> Alterar a constante **reprova dois checks**, que foram escritos para travar as fórmulas palavra por palavra.

### 1.2 Cálculo atual, formalizado

```
Voc_frio_unit   = Voc_STC × 1,15
n_max_serie     = ⌊ Vmax_CC_inversor / Voc_frio_unit ⌋
Voc_frio_string = Voc_STC × 1,15 × n_serie
reprova se        Voc_frio_string > Vmax_CC_inversor
```

**Confirmado no código.** A representação `Voc_frio_atual = Voc_STC × 1.15` do enunciado está correta e é literal — não há nenhum termo adicional, nenhuma dependência de temperatura, coeficiente, UF, NOCT ou irradiância.

| Item | Valor no motor legado |
|---|---|
| Unidade de `Voc` | V (volts), STC |
| Unidade de `coef_temp_voc` | **não usada** — extraída em `extrairSpecsModulo` e **descartada** |
| Temperatura de referência | **inexistente** — não há Tref no cálculo |
| Origem de `tmin` | **inexistente** — `montarStrings` não recebe nem UF nem temperatura |
| Fallbacks | nenhum na constante; ela **é** o fallback universal |

### 1.3 Existem QUATRO regras vivas de Voc frio, não uma

| # | Implementação | Fórmula | Coeficiente | Tmin | Consumidor |
|---|---|---|---|---|---|
| 1 | `compatibilidadeFV:224` | `Voc × 1,15` | **ignorado** | **nenhum** | `/api/dimensionamento/strings` |
| 2 | `engenhariaNormativa.calcularVocMaxString` | `Voc × n × [1 + α(Tmin−25)]`, piso 0,8 | real, via `coefParaFracao` | parâmetro | nova UX, micro, unifilar |
| 3 | `vocPorTemperatura` (3 cópias idênticas) | `Voc × [1 + (coef/100)(Tmin−25)]` | `mod.tempCoefVoc ?? **−0,28**` | parâmetro | `projetoController`, `stringController`, `recomendacaoController` |
| 4 | `cosernTopologiasReferencia:35` | `Voc × mods × **1,05**` | — | — | tabela de referência COSERN |

A regra **2** é a canônica (FV-DOM-025). As regras **1**, **3** e **4** são anteriores e discordam entre si — inclusive no fator implícito: **1,15 · variável · 1,05**.

> **`vocPorTemperatura` está triplicada** em `projetoController:163`, `stringController:8` e `recomendacaoController:5`, com o mesmo default `?? −0,28` e a chave `tempCoefVoc`, que **não existe em nenhum dos 54 módulos** (medido: 0/54). Os três caminhos usam o default em 100% dos casos.

---

## 2. `coef_temp_voc` — AUDITORIA

### 2.1 Medição em produção (sem default algum)

```
chaves presentes no catálogo:  { coef_temp_voc: 5 }
coef_temp_voc_pct_c: 0/54     tempCoefVoc: 0/54     noct / noct_c / temp_noct: 0/54
```

| Módulo | Bruto | Tipo | `coefParaFracao` | Voc STC |
|---|---:|---|---:|---:|
| Ronma RM-585W-182M/144TB | −0.25 | number | −0.0025 | 53,26 V |
| Ronma RM-570W-182M/144TB | −0.25 | number | −0.0025 | 52,77 V |
| Ronma RM-620W-182R/132TB | −0.25 | number | −0.0025 | 49,60 V |
| Sirius SIRIUS-RS6-550MX-E3 | −0.27 | number | −0.0027 | 50,10 V |
| Helius HMF132T12R-595HL | −0.26 | number | −0.0026 | 47,50 V |

### 2.2 Contrato do campo

| Item | Resposta |
|---|---|
| **Unidade armazenada** | **%/°C** — os 5 valores estão em [−0,27; −0,25], faixa típica de %/°C |
| **Sinal** | **negativo**, correto (Voc cai com o aquecimento) — os 5 são negativos |
| **Temperatura de referência** | **STC = 25 °C** (`TEMP_STC_C`), IEC 61215 |
| **Formato** | `%/°C`. **Não** V/°C, **não** fração |
| **Conversão** | `coefParaFracao` (`engenhariaNormativa:124`) — `Math.abs(n) > 0.1 ? n/100 : n`. Heurística que aceita `%/°C` **e** fração/K. **Ponto único de conversão do sistema** |
| **Extração (OCR/IA)** | `datasheetController:126` pede `"coef_temp_voc": <… em %/°C — número negativo>`; `datasheetGeminiUnificado:74` pede `coef_temp_voc_pct_c` — **dois nomes, dois provedores** |
| **`normalizarMulti`** | **não trata** — é o normalizador de *inversor*. Módulo passa por `datasheetController:538` (`r.coef_temp_voc \|\| null`) |
| **SSOT** | `CAMPOS_MODULO.coef_temp_voc = ['coef_temp_voc_pct_c', 'coef_temp_voc']` — resolve os dois |
| **Com valor real** | **5/54** |
| **Null** | **49/54** — e são `null` honestos desde o P0.1 |

### 2.3 Risco latente na heurística de conversão

`coefParaFracao` usa `|n| > 0.1` como fronteira. Um módulo que gravasse o coeficiente em fração com valor `-0,25` (improvável, mas não impedido — `especificacoes` é Mixed, sem validação) seria lido como `-0,0025`, **100× menor**. A regra `COEF_TEMP_VOC_FORA_FAIXA` valida a faixa `[-0,5; -0,15]` em `%/°C` e protege o caso comum; a proteção é da regra de qualidade, não do tipo.

---

## 3. `tmin` — AUDITORIA

### 3.1 Existem TRÊS fontes, e duas tabelas que discordam

| Fonte | Onde | Granularidade | Editável? | RN |
|---|---|---|---|---:|
| **T1** `localizacao.temperatura_min_historica_c` | `ProjetoFV`, por projeto | **por projeto** | **SIM** — `ConfiguradorArranjoFV:1078`, `<input type=number min=-30 max=25>` | — |
| **T2** `TEMPERATURAS_UF` | `engenhariaNormativa:31` | por UF | não | **14 °C** |
| **T3** `CLIMA_PADRAO_UF` | `catalogoEletrico:340` | por UF | não | **18 °C** |

**Precedência declarada (A2, FV-UX-028, `EtapaMppt:195`):** `localizacao` → `calcularTemperaturas(uf)` (T2) → nada, com warning.
**Mas `ConfiguradorArranjoFV:359` usa T3**, e `GerenciadorArranjos:412` passa **`tmin={10}` fixo**.

### 3.2 Divergência medida entre as tabelas

```
RN:  TEMPERATURAS_UF = 14 °C     CLIMA_PADRAO_UF = 18 °C      Δ = 4 °C
SP:  TEMPERATURAS_UF =  2 °C     CLIMA_PADRAO_UF =  4 °C
RS:  TEMPERATURAS_UF = -8 °C     CLIMA_PADRAO_UF = -4 °C      Δ = 4 °C
PR:  TEMPERATURAS_UF = -5 °C     CLIMA_PADRAO_UF =  0 °C      Δ = 5 °C
```

Nenhuma das duas declara fonte primária verificável (`CLIMA_PADRAO_UF` cita "INMET normais 1991-2020"; `TEMPERATURAS_UF` não cita nada). **Qual é a tabela oficial é uma decisão de engenharia pendente** — e precede a decisão sobre o fator.

### 3.3 Unidade e referência

| Item | Resposta |
|---|---|
| Unidade | °C |
| Grandeza | **temperatura AMBIENTE mínima**, não temperatura de célula |
| Referência | mínima histórica do local |
| Uso no Voc frio | aplicada **diretamente** como temperatura de célula |

> **Premissa embutida, correta e que deve ser registrada:** no cálculo de Voc frio, `T_célula = T_ambiente`. Isso é o lado seguro e é o que a NBR 16690 §5.1 pede — a condição crítica de Voc ocorre com o módulo frio e irradiância súbita (amanhecer), antes de a célula aquecer. Note a assimetria deliberada com `calcularVmppMinString`, que **usa** o modelo NOCT (`T_cel = T_amb + (NOCT−20)×1000/800`) porque o Vmpp mínimo ocorre com o módulo **quente**.

> **Não se assume que "a mínima do RN" é a temperatura de projeto.** Confirmado: são grandezas distintas, e o sistema tem T1 (projeto) acima de T2/T3 (UF) na precedência. O que a auditoria mostra é que `montarStrings` não consome **nenhuma** das três.

---

## 4. REGRA FÍSICA PROPOSTA

### 4.1 Fórmula

```
Voc(T) = Voc_STC × [ 1 + α_Voc × (T − T_ref) ]
```

Com a conversão explícita de unidade, já que `coef_temp_voc` está em **%/°C**:

```
α_fração/K = coef_temp_voc[%/°C] / 100          ← coefParaFracao()

Voc(T) = Voc_STC × [ 1 + (coef_temp_voc / 100) × (T − 25) ]
```

**Exemplo numérico completo** — Ronma RM-585W, Voc 53,26 V, coef −0,25 %/°C, T = 14 °C:

```
α       = −0,25 / 100                = −0,0025  /K
ΔT      = 14 − 25                    = −11 K
fator   = 1 + (−0,0025)(−11)         = 1 + 0,0275 = 1,0275
Voc(14) = 53,26 × 1,0275             = 54,72 V
```

### 4.2 Premissas confirmadas

| Item | Confirmação |
|---|---|
| **Sinal** | α < 0. `ΔT < 0` no frio ⇒ `α·ΔT > 0` ⇒ **fator > 1** ✔ |
| **Tref** | 25 °C (`TEMP_STC_C`), IEC 61215 ✔ |
| **Unidade** | entrada em %/°C; conversão obrigatória por `coefParaFracao` ✔ |
| **T < 25 °C** | fator > 1, Voc **sobe** — condição de projeto para Vmax_CC ✔ |
| **T > 25 °C** | fator < 1, Voc **cai** — não é condição crítica para Voc; é para Vmpp mín. ✔ |
| **Linearidade** | modelo linear da IEC 61215. Válido na faixa de operação; erro cresce em extremos (<−25 °C), fora de qualquer UF brasileira ✔ |
| **Piso de segurança** | `Math.max(fator, 0,8)` em `calcularVocMaxString` — só atuaria acima de ~99 °C. Inerte na prática ✔ |

**A fórmula proposta já existe e está em produção:** `calcularVocMaxString` (`engenhariaNormativa:182`), consumida pela nova UX, pelo motor de micro e pelo unifilar. **A proposta não é criar regra nova — é o motor legado passar a compor a primitiva canônica**, exatamente como a FV-DOM-025 fez com os outros três caminhos.

---

## 5. ENGENHARIA REVERSA DO `1.15`

### 5.1 Qual temperatura ele representa

```
1 + α(T − 25) = 1,15   ⟹   T = 25 + 0,15/α       (α em fração/K, negativo)
```

| α (%/°C) | T equivalente |
|---:|---:|
| −0,24 | **−37,5 °C** |
| −0,25 | **−35,0 °C** |
| −0,26 | −32,7 °C |
| −0,27 | **−30,6 °C** |
| −0,28 | **−28,6 °C** |
| −0,30 | −25,0 °C |
| −0,35 | −17,9 °C |

Para os coeficientes **realmente presentes no catálogo** (−0,25 a −0,27), o fator 1,15 equivale a projetar para **−35 °C a −30,6 °C**.

### 5.2 Confronto com as tabelas do próprio sistema

| Referência | Tmin | Fator resultante (α = −0,25) |
|---|---:|---:|
| `1.15` (constante atual) | **−35 °C** (implícito) | 1,1500 |
| RS — a UF mais fria, `TEMPERATURAS_UF` | −8 °C | 1,0825 |
| RN — `TEMPERATURAS_UF` (T2) | 14 °C | **1,0275** |
| RN — `CLIMA_PADRAO_UF` (T3) | 18 °C | **1,0175** |
| −10 °C, alegado no comentário | −10 °C | **1,0875** |

### 5.3 O comentário do código está errado em dois pontos

```js
// "Voc cresce ~15% a -10°C (cidades RN, p.ex. Caicó madrugada)"
```
1. **Aritmética:** a −10 °C o fator é **1,0875 (8,75 %)**, não 1,15.
2. **Premissa climática:** nenhuma tabela do sistema atribui −10 °C ao RN — atribui **+14 °C** ou **+18 °C**. Caicó tem mínimas históricas em torno de 15–18 °C, não negativas.

> **Conclusão da §5:** `1.15` não é aproximação de engenharia calibrada. É um número cuja justificativa documentada não o reproduz. A condição de projeto que o sistema está assumindo hoje, sem saber, é **−35 °C** — clima de planalto continental, não de Nordeste brasileiro.

---

## 6. TESTE COM OS MÓDULOS REAIS

Os 5 módulos que declaram coeficiente. `Voc(1,15)` × `Voc(real)` em três temperaturas.

| Módulo | Voc STC | α (%/°C) | Voc(1,15) | Voc @14 °C (T2) | Δ | Δ% | Voc @18 °C (T3) | Δ | Δ% | Voc @−8 °C (RS) | Δ% |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Ronma RM-585W | 53,26 | −0,25 | 61,25 | 54,72 | −6,52 | **−10,7 %** | 54,19 | −7,06 | −11,5 % | 57,65 | −5,9 % |
| Ronma RM-570W | 52,77 | −0,25 | 60,69 | 54,22 | −6,46 | −10,7 % | 53,69 | −6,99 | −11,5 % | 57,12 | −5,9 % |
| Ronma RM-620W | 49,60 | −0,25 | 57,04 | 50,96 | −6,08 | −10,7 % | 50,47 | −6,57 | −11,5 % | 53,69 | −5,9 % |
| Sirius RS6-550MX | 50,10 | −0,27 | 57,61 | 51,59 | −6,03 | −10,5 % | 51,05 | −6,57 | −11,4 % | 54,56 | −5,3 % |
| Helius HMF132T12R | 47,50 | −0,26 | 54,62 | 48,86 | −5,77 | −10,6 % | 48,36 | −6,26 | −11,5 % | 51,58 | −5,6 % |

**Convergência notável:** os 5 módulos divergem em ~**−10,6 %** no RN a 14 °C e ~**−11,5 %** a 18 °C. A dispersão entre módulos é de 0,2 pp — o erro vem da **temperatura**, não do coeficiente.

### 6.1 Impacto em módulos por string

| Módulo | Vmax 1000 V: 1,15 → real@14 °C | Vmax 600 V: 1,15 → real@14 °C |
|---|---|---|
| Ronma RM-585W | 16 → **18** (+2) | 9 → **10** (+1) |
| Ronma RM-570W | 16 → **18** (+2) | 9 → **11** (+2) |
| Ronma RM-620W | 17 → **19** (+2) | 10 → **11** (+1) |
| Sirius RS6-550MX | 17 → **19** (+2) | 10 → **11** (+1) |
| Helius HMF132T12R | 18 → **20** (+2) | 10 → **12** (+2) |

**+2 módulos por string em 1000 V, em 5 de 5 módulos.** Numa string de 16, são **12,5 % de capacidade CC** que o fator atual descarta — e ele descarta silenciosamente, sem produzir aviso.

---

## 7. O QUE A SUBSTITUIÇÃO CUSTA — e por que não é troca de uma linha

Registrado porque a §6 sozinha faz a mudança parecer óbvia. Ela não é.

### 7.1 A direção do erro é SEGURA hoje

`1.15` **subestima** módulos por string. O erro atual nunca ultrapassa o Vmax do inversor — **erra para o lado seguro**, custando capacidade. Adotar o coeficiente real **aumenta** os módulos por string, aproximando a string do limite de tensão. É consumo deliberado de margem oculta, não correção gratuita. Exige aceitação formal de engenharia.

### 7.2 49 de 54 módulos não têm o coeficiente

Aplicando a disciplina da FV-DOM-029 (ausência é lacuna, não default), o motor legado passaria a **bloquear 49 de 54 módulos** por `coef_temp_voc` ausente. As alternativas são todas ruins isoladamente:

| Alternativa | Consequência |
|---|---|
| bloquear sem coeficiente | 49/54 módulos indisponíveis no motor legado, de um dia para o outro |
| manter 1,15 como fallback | dois regimes convivendo, resultado depende do cadastro — a divergência que a FV-DOM-008 custou caro |
| **cadastrar os 49 antes de trocar** | **único caminho sem regime duplo** — e o campo hoje **não é editável na UI** (D6 do P0.1) |

### 7.3 Exige mudança de contrato do motor

```js
montarStrings({ modulo, inversor, qtd_modulos_total })   // assinatura atual
```

Não recebe UF, `tmin`, nem localização. `dimensionamentoController` também não os recebe no body. Usar a temperatura real exige:
1. `montarStrings` aceitar `tmin` (ou `uf`);
2. `dimensionamentoController` aceitar e repassar a localização;
3. definir a precedência T1 → T2/T3 também neste caminho;
4. **decidir qual tabela de UF é a oficial** (§3.2 — divergem em 4–5 °C).

### 7.4 Dois checks travam a constante

`decisoesEletricas.check.js` e `regrasEletricasCanonicas.check.js` exigem as linhas literalmente. Precisam ser atualizados **no mesmo commit**, com a nova regra travada no lugar da antiga — não apenas afrouxados.

---

## 8. RECOMENDAÇÃO

**Recomendo substituir**, na sequência abaixo. Nenhuma etapa isolada é segura fora dela.

| Passo | Ação | Bloqueia o seguinte? |
|---|---|---|
| **1** | **Decisão de engenharia:** qual tabela de UF é oficial — `TEMPERATURAS_UF` (T2) ou `CLIMA_PADRAO_UF` (T3)? Divergem 4 °C no RN. | **SIM** — sem isso não há Tmin definido |
| **2** | Tornar `coef_temp_voc` editável (D6 / P0-a) e cadastrar os 49 módulos a partir dos datasheets | **SIM** |
| **3** | Estender o contrato de `montarStrings` e do controller para receber `tmin`/`uf`, com a precedência do A2 | não |
| **4** | Trocar a constante pela primitiva canônica `calcularVocMaxString` — **compor, não reimplementar** | não |
| **5** | Atualizar os dois checks para travar a nova regra | não |
| **6** | Unificar as 3 cópias de `vocPorTemperatura` (default `−0,28`, chave `tempCoefVoc` que é 0/54) na mesma primitiva | não |
| **7** | Decidir o fator 1,05 de `cosernTopologiasReferencia` — terceira regra viva | não |

**Enquanto 1 e 2 não estiverem feitos, manter `1.15`** — com o comentário corrigido para dizer a verdade: *é um fator fixo que equivale a −35 °C, conservador, adotado por ausência de coeficiente no catálogo*. Corrigir o comentário é a única ação de código que recomendo antes das decisões acima, e mesmo ela fica para o P0-a.

---

## 9. PENDÊNCIAS DE DECISÃO

| # | Pergunta | Quem decide |
|---|---|---|
| **E1.1** | `TEMPERATURAS_UF` ou `CLIMA_PADRAO_UF` é a tabela oficial? Qual a fonte primária (INMET? norma? medição)? | engenharia |
| **E1.2** | Aceita-se consumir a margem oculta de ~11 % (≈ +2 módulos/string em 1000 V)? | engenharia |
| **E1.3** | Sem `coef_temp_voc`, o módulo bloqueia ou usa fallback declarado? | engenharia |
| **E1.4** | `T_célula = T_ambiente` no Voc frio — confirmar a premissa (assimetria deliberada com Vmpp, que usa NOCT) | engenharia |
| **E1.5** | A `tmin` editável pelo usuário (`min=-30`, `max=25`) deve ter piso por UF, ou segue livre? | engenharia |
| **E1.6** | O fator 1,05 da tabela COSERN é regra ou valor de referência da concessionária? | engenharia |

---

## 10. O QUE NÃO FOI FEITO

Nenhuma alteração em `FATOR_TEMPERATURA_VOC`, `montarStrings`, `vocPorTemperatura`, tabelas de UF, `coefParaFracao`, `calcularVocMaxString`, checks ou dados. Auditoria somente-leitura.

> **Nota sobre o enunciado:** a instrução foi truncada no item 6 (última linha legível: *"Não"*). Os itens 1–6 estão cobertos; o que vinha depois de "Não" não chegou. Se havia item 7+ (critério de aceitação, formato de saída ou restrição adicional), reenvie o trecho.
