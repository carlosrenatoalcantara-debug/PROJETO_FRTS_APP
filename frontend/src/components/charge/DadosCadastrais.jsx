import Copiar from './Copiar'
import { documentoBr, mesBr, numero, rotuloCodigo } from './formato'

function Grupo({ titulo, dados }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-slate-900">{titulo}</h3>
      <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {dados.map(([rotulo, valor]) => (valor
          ? <div key={rotulo} className={rotulo === 'Endereço' ? 'sm:col-span-full' : 'min-w-0'}><Copiar rotulo={rotulo} valor={valor} /></div>
          : <div key={rotulo}><p className="text-xs text-slate-500">{rotulo}</p><p className="text-sm text-amber-800">Falta preencher</p></div>))}
      </div>
    </div>
  )
}
const igual = (a, b) => { const k = (s) => String(s ?? '').normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase(); return k(a) === k(b) }

/** Cadastro completo do condomínio, só leitura, com cada dado pronto para copiar. */
export default function DadosCadastrais({ local, mes }) {
  const r = local.recebimento ?? {}
  const c = local.contato ?? {}
  const v = [...local.vigencias].filter((x) => x.desde <= mes).sort((a, b) => b.desde.localeCompare(a.desde))[0]
  const pct = (x) => `${numero(x, 2).replace(/,?0+$/, '')}%`
  // Pix ou conta bancária: um dos dois basta, o outro não é falta.
  const destino = [['Chave Pix', r.pix], ['Banco', r.banco], ['Agência', r.agencia], ['Conta', r.conta]].filter(([, x]) => x)
  return (
    <div className="space-y-5">
      <Grupo titulo="Condomínio" dados={[['Nome', local.nome], ['CNPJ do condomínio', documentoBr(local.documento)], ['Endereço', local.endereco], ['Síndico', c.nome], ['Telefone do síndico', c.telefone], ['E-mail do síndico', c.email]]} />
      <Grupo titulo="Conta de luz" dados={[['Concessionária', local.distribuidora], ['Unidade consumidora', local.uc], [rotuloCodigo(local.distribuidora), local.codigo_cliente], ['Titular da conta', local.titular_nome], ['CPF ou CNPJ do titular', documentoBr(local.titular_documento)], ['Classificação', local.classificacao], ['Tipo de fornecimento', local.fornecimento]]} />
      {local.titular_nome && !igual(local.titular_nome, local.nome) && <p className="text-sm text-amber-800">A conta de luz está em nome de {local.titular_nome}. Confira a quem a restituição deve ser paga.</p>}
      <Grupo titulo="Restituição" dados={[['Favorecido', r.favorecido], ['CPF ou CNPJ do favorecido', documentoBr(r.documento)], ...(destino.length ? destino : [['Pix ou conta bancária', '']])]} />
      <Grupo titulo={v ? `Percentuais desde ${mesBr(v.desde)}` : 'Percentuais'} dados={[['Simples', v && pct(v.aliquota_pct)], ['Comissão do gestor', v && pct(v.gestao_pct)]]} />
      <Grupo titulo="Carregadores" dados={(local.carregadores ?? []).map((x) => [x.nome, x.estacao || 'A instalar'])} />
    </div>
  )
}
