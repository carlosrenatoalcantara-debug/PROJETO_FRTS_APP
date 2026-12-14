# Identidade visual Forte Solar — relatório de execução

Branch `feat/identidade-visual`, worktree isolado, a partir de `main` (`8abdb3fb`).
**Sem push, sem merge, sem deploy. Produção intocada.**

---

## 1. Auditoria da identidade (Fase 0)

A paleta não foi inferida de captura de tela: o site institucional declara as
cores como variáveis CSS no próprio `:root`. Os valores abaixo são os do site,
com os nomes que ele usa.

| token | valor | papel no site |
|---|---|---|
| `deep` | `#24533f` | verde escuro — topo, títulos |
| `forest` / `forestHover` | `#397b62` / `#326c56` | verde de ação |
| `leaf` | `#8fbd68` | verde claro de apoio |
| `sun` / `sunHover` | `#f4bb19` / `#dba716` | amarelo do botão principal |
| `sunInk` | `#294c38` | texto sobre o amarelo |
| `ink` / `muted` | `#263c32` / `#687a70` | texto e texto secundário |
| `line` | `#e4ece6` | divisores |
| `cream` / `sky` / `subtle` | `#fbfcf8` / `#e4f5f8` / `#e5f3e9` | superfícies |

Tipografia do site: Inter / system-ui — **a mesma já em uso no frontend**, então
não houve troca de fonte.

Um único valor não copia o site: `muted` foi escurecido 2%, de `#687a70` para
`#66786e`. O original dá 4.42:1 sobre o creme e reprova em WCAG AA; a interface
de trabalho tem muito mais texto pequeno que uma landing page. Mesmo tom a olho
nu, agora em 4.55:1.

## 2. Diagnóstico do frontend (Fase 1)

Medição do uso real de cor, não impressão:

| | ocorrências |
|---|---|
| `primary-*` (token de marca existente) | 32 |
| `var(--cor-primaria)` | 18 |
| `blue-*` | 580 |
| `slate-*` | 4558 |
| `#hex` literal | 251 (quase todos nos diagramas) |

**A conclusão que isso impõe:** a interface não consumia o token de marca. Quem
dominava a tela era o azul e o cinza padrão do Tailwind. Trocar a cor do tenant
não mudaria quase nada — o problema não era o valor do token, era que as telas
não o usavam.

### A distinção que organiza tudo (opção C)

O sistema é multi-tenant: `EmpresaContext` injeta a cor de cada empresa em
runtime, e é ela que vai para PDF e e-mail. Por isso há dois papéis, e eles não
podem se confundir:

```
brand    identidade do produto, fixa     → navegação, superfícies, ações, foco
primary  cor da empresa, em runtime      → intocada; PDF, e-mail, acento
```

## 3. O que foi feito

| commit | conteúdo |
|---|---|
| `34194995` | tokens `brand` no Tailwind e no `index.css`; sidebar e header |
| `a492a080` | foco, botões de ação e neutros principais — 194 arquivos |
| `547cc761` | neutros restantes — 180 arquivos |

**Foco.** Estava em oito cores diferentes (blue, emerald, indigo, primary,
orange, amber, slate) conforme quem escreveu a tela. Foco é affordance do
produto, não semântica nem cor de empresa: 123 anéis unificados. Os dois
vermelhos ficaram — marcam campo com erro.

**Ações.** `bg-blue-600`/`hover:bg-blue-700` → `brand`: botões, FAB, confirmar,
abas e pills de seleção. As 27 ocorrências foram revisadas uma a uma.

**Neutros.** Cinza azulado do Tailwind → neutro esverdeado do site, 1:1.

## 4. O que NÃO virou marca, de propósito

Isto é decisão de projeto, não trabalho pendente:

- **Painéis informativos e badges de estado** — `bg-blue-50` + `border-blue-200`
  + `text-blue-700/800`, e os badges de `aprovar`, `processando` e de
  arrastar-e-soltar. Pintá-los de verde faria o sistema dizer "sucesso" onde ele
  diz "informação". Estado semântico fica separado do acento.
- **Diagramas de unifilar** — os 251 valores fixos, onde a cor tem significado
  elétrico.
- **Barra de gráfico em `ComparacaoBESS`** — visualização de dados, não ação.
- **Cores do funil no CRM** — FV e EV precisam continuar distinguíveis entre si.
- **Geradores de PDF, templates de e-mail e o backend** — seguem na cor da
  empresa. Diff verificado: **zero linhas**.

## 5. Evidências

```
build                       OK
testes                      2365/2365 · 208 suítes
baseline de main limpo      2365/2365 · 208 suítes
```

O baseline foi medido no mesmo worktree, sem as mudanças — o número anterior
que eu tinha (2360) era de outro branch e não servia para comparar.

**Preservação, verificada e não presumida.** Em cada grupo, normalizei toda
classe de cor nas linhas removidas e adicionadas do diff e comparei os dois
conjuntos:

| grupo | linhas − | linhas + | divergências |
|---|---|---|---|
| grupos 1–3 | 2780 | 2780 | **0** |
| grupo 4 | 1371 | 1371 | **0** |

Zero divergências significa que cada linha alterada difere *exclusivamente* pela
cor: nenhum texto, rótulo, atributo, id, callback, condição, rota ou chamada de
API mudou.

**Contraste — 11 pares reais, todos aprovados em AA:**

| par | razão |
|---|---|
| texto forte em página / card | 11.48 / 11.83 |
| texto secundário em página / card | 4.55 / 4.69 |
| título | 8.55 |
| rótulo sobre botão de ação | 5.02 |
| rótulo sobre o amarelo | 5.48 |
| sidebar: item inativo / ativo | 5.36 / 4.87 |
| chip sobre superfície sutil | 7.69 |
| anel de foco sobre fundo | 4.87 |

**Multi-tenant preservado no bundle:** 32 `--cor-primaria`, 19 `setProperty`,
laranja padrão presente. `EmpresaContext` sem uma linha alterada.

## 6. Achados e limitações — leia esta parte

**Não há captura do sistema rodando.** `preview_start` não lê o `launch.json`
deste worktree, só o do projeto principal, que serviria o código errado, e subir
dev server por outro caminho não é permitido aqui. A evidência visual que
apresentei antes é a prévia das três opções, que é um mock — não uma captura do
app. Build, testes e as medições acima são evidência real; a aparência final na
tela, não. **Vale uma passada visual sua antes de qualquer merge.**

**Ganho de acessibilidade não planejado.** `text-slate-400` dá 2.8:1 sobre
branco e reprovava em AA nos 413 lugares onde estava. Virou `brand-muted`
(4.69:1). A troca foi feita pela identidade e corrigiu isso de passagem.

**Bordas de campo não atingem 3:1 — nem antes, nem depois.** `border-slate-300`
dava ~1.5:1 e `brand-line` dá ~1.2:1 sobre branco; o mínimo AA para componente
de interface é 3:1. Ou seja, a borda dos campos já reprovava antes deste
trabalho e segue reprovando, um pouco mais fraca. Não inventei um tom mais
escuro porque o site não declara nenhum, e o pacote proíbe criar cor. **Isto
precisa de decisão sua:** ou o site ganha um token de borda forte, ou os campos
passam a se apoiar em fundo em vez de borda.

**218 classes `slate` continuam no código**, nos tons sem equivalente declarado
no site (`slate-200`, `400` e `700` como fundo, `300` em texto). Mesma razão.

## 7. Pendências

- Passada visual nas telas principais, por você.
- Decisão sobre a borda de campo (item acima).
- Eventual token de borda forte no site, se a decisão for essa.
- Nada foi enviado: `git push` segue pendente de sua autorização.
