import { useState } from 'react'
import { Copy, ExternalLink, Download } from 'lucide-react'
import Button from '../../ui/Button'
import { gerarPdfHomologacao } from '../../../utils/gerarPdfHomologacao'
import { useEmpresa } from '../../../contexts/EmpresaContext'
import { documentoDeResponsabilidade } from '@fortesolar/fv-shared/projeto/responsabilidade-tecnica'

const API_URL = '' /* URL relativa forçada — Vercel proxy → Railway */

const CREAS_POR_ESTADO = {
  'SP': 'https://www.creasp.org.br',
  'RJ': 'https://www.crea-rj.org.br',
  'MG': 'https://www.crea-mg.org.br',
  'RN': 'https://www.crarn.org.br',
  'CE': 'https://www.cearea.org.br',
  'BA': 'https://www.crea-ba.org.br',
  'PE': 'https://crea-pe.org.br',
  'RS': 'https://www.crea-rs.org.br',
}

/** RT de Configurações; fora do EmpresaProvider (testes, telas isoladas) é null. */
function useRTOpcional() {
  try { return useEmpresa()?.empresa?.responsavelTecnico ?? null } catch { return null }
}

export default function DadosART({ projetoId, projeto, estado }) {
  const [dados, setDados] = useState(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState(false)
  // O documento segue o registro do RT de Configurações: TRT (CFT) ou ART (CREA).
  const docPadrao = documentoDeResponsabilidade(useRTOpcional())
  const [docRT, setDocRT] = useState(docPadrao)

  async function obterDados() {
    setCarregando(true)
    setErro('')

    try {
      const res = await fetch(`${API_URL}/api/projetos-fv/${projetoId}/homologacao/art`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projeto }),
      })

      if (!res.ok) {
        throw new Error(`Erro ao obter dados da ${docRT.sigla}`)
      }

      const resposta = await res.json()
      setDados(resposta.dados)
      if (resposta.documento?.sigla) setDocRT(resposta.documento)
    } catch (err) {
      setErro(`Erro: ${err.message}`)
    } finally {
      setCarregando(false)
    }
  }

  function baixarPDF() {
    const linhas = [`DADOS PARA PREENCHIMENTO DA ${docRT.sigla}`, '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', '']
    for (const [chave, valor] of Object.entries(dados)) {
      if (Array.isArray(valor)) {
        linhas.push(chave.replace(/_/g, ' ').toUpperCase() + ':')
        for (const item of valor) linhas.push(`  • ${item}`)
      } else {
        linhas.push(`${chave.replace(/_/g, ' ').toUpperCase()}: ${valor}`)
      }
      linhas.push('')
    }
    linhas.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
    linhas.push(`A ${docRT.sigla} deve ser registrada no ${docRT.conselho} antes do início da instalação.`)
    const doc = gerarPdfHomologacao({ tipo: 'art', dados: {}, texto: linhas.join('\n') })
    doc.save(`dados-${docRT.sigla.toLowerCase().replace('/', '-')}-${projetoId}.pdf`)
  }

  function copiarTodosDados() {
    const texto = Object.entries(dados)
      .map(([chave, valor]) => {
        if (Array.isArray(valor)) {
          return `${chave}: ${valor.join(', ')}`
        }
        return `${chave}: ${valor}`
      })
      .join('\n')

    navigator.clipboard.writeText(texto)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2000)
  }

  const urlConselho = docRT.conselho === 'CREA' ? (CREAS_POR_ESTADO[estado] || docRT.url) : (docRT.url || 'https://www.cft.org.br')

  return (
    <div className="space-y-4">
      {!dados ? (
        <div className="bg-purple-50 border border-purple-200 rounded-lg p-6 space-y-4">
          <p className="text-sm text-brand-ink">
            Obtenha todos os dados necessários para preenchimento da {docRT.sigla} ({docRT.nome})
            no {docRT.conselho}. A {docRT.sigla} deve ser registrada ANTES de iniciar a instalação.
          </p>
          <Button
            onClick={obterDados}
            disabled={carregando}
            className="w-full"
          >
            {carregando ? 'Carregando...' : `Obter Dados para ${docRT.sigla}`}
          </Button>
        </div>
      ) : (
        <>
          {/* Campos do documento de responsabilidade */}
          <div className="border border-brand-line rounded-lg bg-white p-6 space-y-4">
            <h4 className="font-semibold text-brand-ink mb-4">Informações para Preenchimento da {docRT.sigla}</h4>

            {Object.entries(dados).map(([chave, valor]) => (
              <div key={chave} className="border-b border-brand-line pb-3 last:border-0">
                <p className="text-xs font-semibold text-brand-muted uppercase tracking-wide">
                  {chave.replace(/_/g, ' ')}
                </p>
                {Array.isArray(valor) ? (
                  <div className="mt-1 space-y-1">
                    {valor.map((item, idx) => (
                      <p key={idx} className="text-sm text-brand-ink">
                        • {item}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm font-medium text-brand-ink mt-1">{valor}</p>
                )}
              </div>
            ))}
          </div>

          {/* Botões de Ação */}
          <div className="flex gap-3">
            <Button
              onClick={copiarTodosDados}
              variante="secundario"
              icone={Copy}
              className="flex-1"
            >
              {copiado ? '✓ Copiado!' : 'Copiar Dados'}
            </Button>
            <Button
              onClick={baixarPDF}
              icone={Download}
              className="flex-1"
            >
              Baixar PDF
            </Button>
            <Button
              as="a"
              href={urlConselho}
              target="_blank"
              rel="noopener noreferrer"
              icone={ExternalLink}
              className="flex-1"
            >
              {docRT.conselho === 'CREA' ? `CREA ${estado ?? ''}` : docRT.conselho}
            </Button>
          </div>

          {/* Botão para Obter Novamente */}
          <button
            onClick={() => setDados(null)}
            className="w-full px-4 py-2 text-purple-600 hover:bg-purple-50 rounded-lg font-medium text-sm border border-purple-200"
          >
            ↻ Recarregar Dados
          </button>

          {/* Instruções */}
          <div className="p-4 bg-purple-50 border border-purple-200 rounded-lg space-y-3 text-xs text-purple-800">
            <p>
              <strong>Como registrar a {docRT.sigla}:</strong>
            </p>
            <ol className="list-decimal list-inside space-y-1">
              <li>Acesse o {docRT.sistema}</li>
              <li>Faça login com seu cadastro profissional</li>
              <li>Selecione "Nova {docRT.sigla}" ou "Registrar Atividade"</li>
              <li>Preencha com os dados acima</li>
              <li>Imprima e arquive o comprovante</li>
              <li>Envie à concessionária junto com os demais documentos</li>
            </ol>
          </div>
        </>
      )}

      {erro && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-800">
          ✗ {erro}
        </div>
      )}
    </div>
  )
}
