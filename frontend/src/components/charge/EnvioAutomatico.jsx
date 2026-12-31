import { useCallback, useEffect, useState } from 'react'
import { confirmarNaPagina } from '../ui/confirmarNaPagina'
import { chargeApi } from '../../services/chargeApi'
import { mesBr } from './formato'

/** Aviso ao síndico no dia 10. Nasce desligado em cada condomínio. */
export default function EnvioAutomatico() {
  const [itens, setItens] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const carregar = useCallback(async () => { try { setItens(await chargeApi.envios()) } catch (e) { setErro(e.message); setItens([]) } }, [])
  useEffect(() => { carregar() }, [carregar])

  async function mudar(i) {
    if (!i.ativo && !(await confirmarNaPagina(`No dia 10, quem tem acesso a ${i.nome} recebe um e-mail com o valor do mês fechado e o endereço para entrar.`, { titulo: 'Ligar o envio automático?', botao: 'Ligar envio' }))) return
    setErro(''); setOcupado(true)
    try { await chargeApi.ligarEnvio(i.local_id, !i.ativo); await carregar() } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  if (!itens) return <p className="text-sm text-slate-600">Carregando…</p>
  return (
    <div className="space-y-3 text-sm text-slate-700">
      <p>Só vai o mês que você já fechou. Se faltar fechar, você recebe um lembrete nos dias 8 e 10. Mês fechado depois do dia 10 sai na manhã seguinte, até o dia 28.</p>
      <ul className="divide-y divide-slate-200">
        {itens.map((i) => (
          <li key={i.local_id} className="py-2">
            <label className="flex items-center gap-2 font-medium text-slate-900"><input type="checkbox" checked={i.ativo} disabled={ocupado} onChange={() => mudar(i)} />{i.nome}</label>
            <p className="pl-6">{i.recebem.length ? `Recebem: ${i.recebem.join(', ')}.` : 'Ninguém recebe ainda: falta criar o acesso ou o síndico criar a senha.'}</p>
            {i.ultimo && <p className={`pl-6 ${i.ultimo.falhas ? 'text-amber-800' : 'text-slate-600'}`}>{mesBr(i.ultimo.mes)}: {i.ultimo.enviados} enviado(s){i.ultimo.falhas ? `, ${i.ultimo.falhas} sem confirmação de envio` : ''}.</p>}
          </li>
        ))}
      </ul>
      {erro && <p role="alert" className="text-red-600">{erro}</p>}
    </div>
  )
}
