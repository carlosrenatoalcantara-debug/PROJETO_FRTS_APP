# EI360-04 — Vincular equipamentos das contas aos clientes

Usinas instaladas antes do sistema existem na conta do fabricante, mas não têm equipamento cadastrado aqui. Esta tela (Configurações → Monitoramento) liga cada inversor da conta a um cliente, sem digitar número de série.

## Como funciona
- `GET /api/ei360/equipamentos` lista os geradores das contas conectadas, os clientes (só id, nome e cidade) e uma sugestão. A lista vale 10 minutos na memória do servidor; `?atualizar=1` consulta de novo.
- `POST /api/ei360/equipamentos/vincular` recebe `[{ provider, serie, cliente_id }]`. A série precisa estar na conta da empresa e o cliente ser dela.
- As duas rotas exigem `configuracoes` nível `administrar`.

## Regras
- A tela mostra uma linha por usina; o cliente escolhido vale para todos os inversores dela.
- O vínculo é um `AtivoEquipamento` **sem projeto**, com `chave_origem` iniciada por `ei360:`. Só ele dispensa `projeto_id`, e exige `cliente_id`. Não aparece nas telas de obra, que filtram por projeto.
- Vincular de novo troca o cliente e registra no histórico. Equipamento de projeto mantém o cliente do projeto.
- Série lida em obra que já estava vinculada: as leituras passam ao equipamento do projeto e o vínculo é apagado.
- A primeira coleta depois de vincular busca 30 dias, inclusive dos que já estavam vinculados.
- Sugestão pelo nome da usina, sem acento nem palavra comum. Só vem marcada quando os dois nomes têm as mesmas palavras (duas ou mais) e nenhum outro cliente empata.

## Limites
- A API da Growatt não informa a usina: não há sugestão. Conferir a série em oss.growatt.com → Device List.
- Não há "desvincular": o erro de cliente se corrige trocando o cliente.
- Tipos não atendidos (híbridos e Growatt `min`) não aparecem na lista.
