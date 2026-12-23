# Alice IA na loja do Edge (Edge Add-ons)

Objetivo: instalar com um clique, por link, sem modo desenvolvedor. Publicação **oculta** (só quem tem o
link encontra). A Microsoft revisa cada versão (costuma levar alguns dias úteis).

## O que já está pronto

| Item | Onde |
|---|---|
| Pacote (.zip) | `powershell -File extensao-alice\empacotar.ps1` → `extensao-alice\dist\alice-ia-<versão>.zip` (cópia no OneDrive, pasta *Alice IA - extensao*) |
| Ícones do pacote | `extensao-alice\icones\alice-16/32/48/128.png` |
| Logo da loja (300×300) | `extensao-alice\icones\loja-300.png` |
| Política de privacidade | `https://projeto-frts-app.vercel.app/alice-privacidade.html` (no ar depois do push e do deploy) |

O pacote foi validado pelo empacotador do próprio Edge (`msedge --pack-extension`).

## Passo a passo (feito pelo responsável da Forte Solar)

1. **Conta de desenvolvedor** (uma vez, gratuita): <https://partner.microsoft.com/dashboard/microsoftedge>
   → *Registrar* com a conta Microsoft da empresa. Tipo de conta: **Empresa** (nome *Forte Solar*).
2. **Nova extensão** → *Create new extension* → envie o `.zip`.
3. **Availability (Disponibilidade)**
   - Visibility: **Hidden** (oculta; só pelo link).
   - Markets: **Brazil**.
4. **Properties (Propriedades)**
   - Category: **Productivity**.
   - Privacy policy: *Yes, it collects personal information* → URL da política acima.
   - Website: `https://projeto-frts-app.vercel.app`
   - Support contact: e-mail da equipe de homologação.
   - Mature content: No.
5. **Store listings (Listagem)** — idioma **Português (Brasil)**
   - Display name: `Alice IA - Forte Solar`
   - Short description:
     `Preenche o pedido de acesso de geração distribuída no portal da Cosern com a folha do Forte Solar.`
   - Description:
     > Ferramenta interna da Forte Solar para a equipe de homologação. No sistema Forte Solar, a Alice lê a
     > folha de homologação do projeto aberto e, no portal da Cosern, preenche o formulário de solicitação
     > de acesso: dados da unidade consumidora, equipamentos (módulos, inversores e microinversores, com a
     > divisão por fase), proteções e a lista de compensação. Também salva os documentos gerados pelo
     > portal na pasta do cliente.
     >
     > A Alice nunca valida, avança ou envia o pedido: quem confere e confirma é o usuário. Não guarda
     > senha, não envia dados a terceiros e apaga a folha ao fechar o navegador. Exige login no sistema
     > Forte Solar e no portal da Cosern.
   - Logo: `loja-300.png`.
   - Screenshots: opcionais. Se a loja pedir, gerar com **dados fictícios** (nunca de cliente real).
6. **Notes for certification (notas para a revisão)**, em inglês:
   > Internal tool for Forte Solar's homologation team. It only runs on our system
   > (projeto-frts-app.vercel.app) and on the utility's grid-access portal (gdneoenergiacosern.neoenergia.com),
   > both behind login. It reads the project sheet with the user's own session and fills form fields on the
   > portal; it never submits. No remote code, no analytics. Test accounts can be provided on request.
   Não colocar senha nestas notas; se a Microsoft pedir conta de teste, criar uma conta de teste só para isso.
7. **Publish** → aguardar a aprovação. O link fica `https://microsoftedge.microsoft.com/addons/detail/<id>`.
8. Colar o link em `LOJA_ALICE_URL` (frontend, `AliceCartao.jsx`): o cartão da Homologação passa a mostrar
   **Instalar no Edge**.

## Nova versão

1. Subir `version` no `manifest.json` (ex.: 0.2.0 → 0.2.1).
2. `powershell -File extensao-alice\empacotar.ps1`.
3. Partner Center → a extensão → *Update* → enviar o novo `.zip` → *Publish*. Quem já instalou recebe sozinho.

## Atenção

- O rosto da Alice é caricatura de uma pessoa real: confirmar o consentimento dela antes de publicar.
- A loja não aceita código baixado de fora do pacote: tudo que a Alice roda está em `src/`.
