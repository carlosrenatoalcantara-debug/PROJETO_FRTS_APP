# FV-COM-001 — Fluxo comercial em página única

Decidido com o operador em 2026-11-28. Substitui as abas Equipamentos,
Cotações/Opções e Orçamentos por UMA página, na ordem em que o operador trabalha.

## Trânsito do projeto (como o operador descreveu)

1. **Cadastro** — pela conta de energia. Campo sem dado fica em branco, não é
   obrigatório; o operador completa depois.
2. **Orçamento** (página única, por opção)
   1. **Necessidade** — consumo da conta + *consumo a atender* (ex.: conta 400,
      cliente pede 1000 por ar-condicionado/chuveiro/carro). Daí sai a potência
      necessária (kWp).
   2. **Equipamentos** — na ordem: topologia (string/micro) → inversor
      (marca → modelo) → módulos (marca → modelo → quantidade) → estrutura.
      MPPT e strings logo abaixo.
   3. **Preço** — o operador digita o valor do kit (cotação do distribuidor); o
      sistema soma o que está em Configurações (mão de obra, material, impostos,
      extra de estrutura, % Forte Solar) e grava o orçamento.
   4. **Nova opção** — repete o rito (topologia, inversor, módulos, estrutura,
      preço) num projeto-opção irmão, herdando cadastro e necessidade.
3. **Proposta** — a partir das opções salvas; modelo simplificado ou completo;
   antes de gerar, simulação de financiamento ou de cartão.
4. **Aprovação** — envio ao cliente (link, e-mail, WhatsApp, com os dados do
   cadastro) e espera do aceite.
5. **Aceite** de uma opção abre três linhas paralelas:
   **Financeiro** (custos do projeto: quem paga o quê, Forte Solar × cliente —
   paga homologação, equipamento, tudo) ∥ **Homologação** ∥ **Engenharia**.

## Onde cada dado mora (sem campo novo no schema)

| Dado | Fonte |
|---|---|
| Consumo da conta | `fatura_extracao.consumo_mensal_kwh` |
| Consumo a atender | `Cotacao.premissas.consumo_kwh_mes` (a cotação vira "a necessidade"; criada pelo sistema) |
| Tarifa | `fatura_extracao.valor_kwh` → `Cotacao.premissas.tarifa_kwh` |
| HSP | `localizacao.irradiancia_kwh_kwp_dia` / consulta NASA → `Cotacao.premissas.hsp_kwh_m2_dia` |
| Inflação energética | `EmpresaConfig.fv_padroes.comercial.inflacao_energia_aa_pct` → `Cotacao.premissas` |
| Política de preço | `EmpresaConfig.fv_padroes.comercial` (Mixed já existente) → motor `fv-shared/financeiro/precificacaoOpcao` |
| Itens do orçamento | gerados do preço; `Orcamento.itens` |

A cotação deixa de ser digitada: o sistema a cria a partir da necessidade e o
orçamento aponta para ela (regra M-1 mantida). Cotações e orçamentos antigos
permanecem no banco; nada é apagado. As rotas antigas (`/cotacao`,
`/orcamentos`, `/equipamentos`, `/dimensionamento`) abrem a página nova.

## Fases

| Fase | Entrega | Modelo |
|---|---|---|
| F1a | Navegação: Cadastro · Orçamento · Proposta · Aprovação; página única com Necessidade → Equipamentos (ordem nova) → MPPT | Sonnet |
| F1b | Necessidade: consumo a atender + cotação automática | Sonnet |
| F2 | Configurações → política comercial no banco (inflação, mão de obra, material, impostos, extra estrutura, %) | Sonnet |
| F1c | Seção Preço: kit + política → itens → salvar orçamento | Opus (dinheiro) |
| F1d | Nova opção no fim, herdando a necessidade | Sonnet |
| F3 | Proposta: modelo simplificado/completo + financiamento/cartão | Opus |
| F4 | Aprovação: envio por e-mail/WhatsApp, aceite ⇒ aprova o orçamento da opção | Opus (regra de domínio) |
| F5 | Pós-aceite: Financeiro de custos ∥ Homologação ∥ Engenharia | Opus |
