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

**Inventário final:**

| | |
|---|---|
| classes usando token `brand` | 4640 |
| cor do tenant (`--cor-primaria`) | 45 — preservada |
| `slate` restante | 165 (eram 4558) |
| vermelho / âmbar / verde / azul / laranja | 757 / 652 / 599 / 516 / 86 — **estado, preservado** |

A última linha é o ponto: mais de 2600 classes continuam em cor semântica, de
propósito. O trabalho trocou a cor da **interface**, não a cor do **significado**.

## 6. Achados e limitações — leia esta parte

**A conferência visual foi feita, e achou um defeito que build e teste não
achavam.** O app subiu no worktree (frontend na 5174; backend na 5001 com
`USE_MEMORY_STORAGE=true`, sem `.env` e sem tocar o Mongo). A tela de login
estava em degradê **azul→laranja**: a Fase 4 trocou `text-`, `bg-` e `border-`,
mas gradiente usa `from-`/`via-`/`to-`, que eu nunca havia substituído. Eram 12
gradientes em 4 arquivos, corrigidos no commit `6fe4e6c7`.

Isto é a lição do trabalho: a prova de preservação e os 2365 testes garantem que
nada quebrou, mas **não garantem que a tela ficou certa**. Só olhar garante.

Um segundo achado veio da tela de redefinir senha: logo, ícone e botão em
`orange-500` **fixo** — não a cor do tenant, laranja cravado no código. Ao lado
do login, que já estava verde e amarelo, destoava por completo. Virou `sun`,
como o resto. Os outros 73 laranjas ficaram: são badge de atenção, e aviso é
estado, não marca. O mesmo valeu para o ícone de sol da calculadora, que passou
ao amarelo do site — continua sendo sol, agora na paleta certa.

**A conferência cobriu três telas: login, calculadora e redefinir senha.** O
backend é fail-closed e recusa autenticar sem MongoDB — proteção deliberada, que
removeu um bloco demo que concedia sessão de administrador sem banco. Não a
contornei. Tentei fazer o frontend montar o shell com um token local, mas o
`AuthContext` valida o token contra o servidor e descarta o inválido, como deve.

Logo, **as telas internas seguem sem conferência visual**: sidebar, header,
tabelas, wizard FV, catálogo. Elas usam os mesmos tokens já validados em
contraste, e os 2365 testes passam — mas, como os gradientes mostraram, isso não
é o mesmo que ter olhado. Para vê-las é preciso MongoDB, ou você abrindo.

**Ganho de acessibilidade não planejado.** `text-slate-400` dá 2.8:1 sobre
branco e reprovava em AA nos 413 lugares onde estava. Virou `brand-muted`
(4.69:1). A troca foi feita pela identidade e corrigiu isso de passagem.

**Bordas de campo: era pendência, foi resolvida.** O revisor automático do PR
apontou o mesmo que esta seção registrava — a borda do `Input` ficava em cerca
de 1.2:1 contra branco, abaixo do 1.48:1 que o `slate-300` dava antes, e muito
abaixo do mínimo AA de 3:1 para controles de interface.

A saída não exigiu inventar cor, que era o motivo de eu ter deixado isso em
aberto: entre os tokens que o site declara, `muted` dá **4.69:1** sobre branco.
As bordas dos 58 controles de formulário passaram a usá-lo — só os controles;
divisores e cards seguem em `line`, onde o tom claro é o certo.

| borda de campo | contraste | |
|---|---|---|
| antes do trabalho (`slate-300`) | 1.48:1 | reprovava |
| durante o trabalho (`brand-line`) | 1.20:1 | reprovava mais |
| agora (`brand-muted`) | **4.69:1** | **aprova** |

Vale dizer com clareza: **o problema não nasceu aqui**. A borda já reprovava
antes, e este trabalho a piorou antes de corrigi-la. O resultado final é melhor
do que o sistema já teve.

**218 classes `slate` continuam no código**, nos tons sem equivalente declarado
no site (`slate-200`, `400` e `700` como fundo, `300` em texto). Mesma razão.

## 7. Achado fora do escopo: a página `/calculadora`

Encontrada ao procurar uma tela que abrisse sem login. **Nenhum link do sistema
aponta para ela** — não está em menu, sidebar nem botão. Mas não é código morto:

```
/calculadora (pública, sem login)  →  POST /api/calculadora
  →  backend/src/routes/calculadora.js  →  new Lead(...).save()  →  MongoDB
```

`server.js:168` tem uma proteção feita sob medida para ela: corpo de até 10 KB
lido antes do parser de 50 MB, anti-DoS, porque a rota é pública e sem
autenticação — parte do hardening de rotas de cálculo de 13/12/2026.

Ela não aparece na navegação porque não é tela interna: é landing pública para
cliente, como a proposta e a cotação públicas. Antes de qualquer remoção é
preciso saber se o site institucional linka para ela e se ainda chegam leads
pela tabela `leads`. Se as duas respostas forem não, a remoção limpa leva a
página, a rota e o modelo `Lead` — não só o arquivo.

## 8. Pendências

- **Conferência visual das telas internas** — não foi possível aqui; dá para
  fazer no preview da Vercel do PR, com login normal.
- Decisão sobre a `/calculadora` (seção 7).
- Painéis informativos seguem no azul do Tailwind. O site declara um
  `sky` (`#e4f5f8`) que poderia servir de base para uma família "informação"
  institucional — mas faltam tons de borda e texto, e inventá-los é proibido
  pelo pacote. Fica para decisão.
- Nada foi enviado: `git push` segue pendente de sua autorização.
