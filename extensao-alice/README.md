# Alice — extensão do navegador (Chrome e Edge)

Preenche o **Passo 1** do formulário de acesso (GD) no portal da concessionária com a folha de homologação do Forte Solar.

**O que faz (Fase 1):** botão "Alice → portal Cosern" no Forte Solar leva a folha ao portal; no portal, o painel
**Preencher Passo 1** digita o que a folha tem, deixa o que o portal traz sozinho (endereço, classe, carga,
coordenadas…), e mostra o que faltou, o que não conseguiu e o que o portal mostra diferente.

**Equipamentos (Fase 2, 22/12/2026):** lança todas as linhas — novo, existente mantido e existente desinstalado
(este com quantidade 0) — criando cada linha pelo botão *Adicionar* da linha anterior. Conexão e proteções vão
para cada linha. Fica com o operador: existente "a confirmar", fase A/B/C do micro e o botão *Manual* para
equipamento fora da lista do portal.

**O que NUNCA faz:** clicar em *Validar Dados* (cria pedido real na concessionária), avançar de passo, aceitar a
atestação, guardar senha ou resolver captcha. Esses passos são do operador.

**Dados do cliente:** ficam só em memória do navegador (`storage.session`) e expiram em 2 h ou ao fechar o navegador.

## Instalar (modo desenvolvedor)
1. Chrome: `chrome://extensions` · Edge: `edge://extensions`.
2. Ligue **Modo do desenvolvedor** → **Carregar sem compactação** → escolha esta pasta `extensao-alice`.
3. Entre no Forte Solar, abra um projeto e use o botão no canto inferior direito.

## Testes
`node extensao-alice/tests/motor.check.cjs` (formulário simulado, dados fictícios).

## Ainda não validado contra o portal real
O motor foi testado num formulário simulado no estilo JSF. Falta rodar no portal da Cosern com um projeto real
(sem validar). Pontos a observar: grupos de rádio (tipo de geração/fonte), módulo fora da lista (linha manual),
e-mail do solicitante (a 2ª tentativa vem em `alternativas`, mas a troca ainda é manual).
