# EI360-05 — Tela de geração

Menu **Monitoramento** (`/monitoramento`), para quem vê o bloco `fv.engenharia`. Mostra a energia que a coleta diária já gravou; não consulta o fabricante.

## O que mostra
- Energia do último dia fechado e do mês, no total, por usina ou por cliente.
- Ao abrir uma linha: energia de cada dia, em barras e em tabela, e a situação de cada inversor.
- Usinas com inversor parado ou sem leitura, com filtro.

`GET /api/ei360/geracao?mes=AAAA-MM`. Sem `mes`, usa o do último dia fechado. Não há número de série que não seja da empresa, nem credencial, na resposta.

## Regras
- **Parado:** dois dias fechados seguidos sem energia, contados até a última coleta que deu certo. Coleta atrasada vira aviso no topo, não parada de todo mundo.
  - *Sem gerar*: o fabricante manda leitura, mas zerada.
  - *Sem dados*: não chega leitura. Pode ser só internet.
- **Sem leitura** (inversor): cadastrado antes da última coleta e nunca lido. Não conta como parado. Série digitada em obra pede para conferir o número; série vinda do fabricante pede para conferir no portal.
- Dia **sem leitura** aparece como traço, nunca como zero. Dia em que nem todos os inversores enviaram sai mais claro.
- Reconectar a conta relê os mesmos dias em outra conexão: a tela usa a maior leitura do dia, não soma as duas.
- Usina = projeto, ou cliente + nome da usina no fabricante. A Growatt não informa a usina: os inversores dela ficam juntos por cliente.
- Inversor de outra marca, nunca lido, não entra.

## Em aberto
- Ainda não conferida com leituras reais: até 25/12/2026 nenhum equipamento estava vinculado.
- Não se sabe se a Deye manda zero ou nada quando o inversor fica sem internet; isso muda só o texto entre "sem gerar" e "sem dados".
- Sem comparação com a geração esperada e sem envio de alerta.
