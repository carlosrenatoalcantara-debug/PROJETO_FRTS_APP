# Alice — extensão do navegador (Chrome e Edge)

Preenche o **Passo 1** do formulário de acesso (GD) no portal da concessionária com a folha de homologação do Forte Solar.

**O que faz (Fase 1):** botão "Alice → portal Cosern" no Forte Solar leva a folha ao portal; no portal, o painel
**Preencher Passo 1** digita o que a folha tem, deixa o que o portal traz sozinho (endereço, classe, carga,
coordenadas…), e mostra o que faltou, o que não conseguiu e o que o portal mostra diferente.

**Documentos do Passo 4 (22/12/2026):** no Passo 4 (Download), o botão *Salvar documentos na pasta* baixa os
PDFs do portal e grava em `<pasta escolhida>\<ano do protocolo>\<TITULAR> - <conta contrato>\Cosern\Cosern - <protocolo>\`,
com o nome que a Cosern dá (`mem_`, `form_`, `DUB_`, `DadosGeradoraSolarFotovoltaica_`). Na primeira vez o
operador escolhe a pasta `OneDrive › Forte Solar › 3 - Projetos`; depois o navegador só pede "Permitir". Pasta de
cliente que já existe com a conta contrato no nome é reusada; arquivo existente nunca é sobrescrito. Só Chrome/Edge
(o navegador embutido do app Claude não tem gravação em pasta).

**Equipamentos (Fase 2, 22/12/2026):** lança todas as linhas — novo, existente mantido e existente desinstalado
(este com quantidade 0) — criando cada linha pelo botão *Adicionar* da linha anterior. Conexão e proteções vão
para cada linha. Fica com o operador: existente "a confirmar", fase do micro em UC mono/bifásica e o botão
*Manual* para equipamento fora da lista do portal.

**Regras do portal real (22/12/2026):** em UC trifásica, o micro monofásico vai em uma linha por fase (A, B, C)
com a mesma quantidade — o portal exige potência igual por fase; 5 micros viram 2/2/2 e o painel avisa. A
Alice troca o *Tipo de conexão* antes de escolher a fase (só assim a lista carrega). Demanda máxima = soma das
potências dos inversores e micros; declaração ABNT sempre marcada. E-mail do solicitante recusado: no próximo
*Preencher* troca para a alternativa da folha (conta da empresa); esgotou, pede o operador. Depois do
*Validar* (que recarrega e zera as fases), basta clicar *Preencher* de novo.

**O que NUNCA faz:** clicar em *Validar Dados* (cria pedido real na concessionária), avançar de passo, aceitar a
atestação, guardar senha ou resolver captcha. Esses passos são do operador.

**Dados do cliente:** ficam só em memória do navegador (`storage.session`) e expiram em 2 h ou ao fechar o navegador.

## Sem instalar: favorito (padrão desde 22/12/2026)

No cartão *Alice IA* da Homologação, arraste o botão **Alice IA** para a barra de favoritos (uma vez).
*Enviar ao portal Cosern* abre o portal numa aba ligada à do Forte Solar; no portal, clique no favorito: ele
carrega `frontend/public/alice/alice.js` (o mesmo `src/`, gerado por `node extensao-alice/gerar-favorito.cjs`)
e pede a folha à aba do Forte Solar por `postMessage`, só entre as duas origens. Mudou `src/`? Gere de novo
(o teste `tests/favorito.check.cjs` acusa a diferença).

## Conferência dos passos 2 a 4 (só leitura)

- **Passo 2:** potência disponibilizada, geração, classificação e garantia do portal × folha.
- **Passo 3 (Revisão):** compara a UC (ou o CPF/CNPJ, na ligação nova) e os campos com a folha. Só aqui, com o
  cliente conferido, aparece *Gravar protocolo no projeto* (favorito); nunca troca um protocolo já gravado.
- **Passo 4:** aponta documento que falta.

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
