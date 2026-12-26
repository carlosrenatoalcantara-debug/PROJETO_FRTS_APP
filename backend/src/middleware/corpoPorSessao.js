/**
 * corpoPorSessao.js — 2026-12-26 (auditoria, etapa 3)
 *
 * O parser de 50 MB rodava ANTES de saber quem chama: qualquer anônimo podia
 * fazer o servidor guardar 50 MB em memória por requisição. Agora só quem tem
 * sessão válida (`req.auth`, posto por `decodificarUsuario`, que lê apenas o
 * cabeçalho) manda corpo grande; os demais têm 1 MB.
 *
 * Corpo grande sem sessão responde 401, não 413: o caso comum é o access token
 * de 15 min ter vencido durante o preenchimento, e é o 401 que faz o frontend
 * renovar a sessão e repetir o envio.
 */
import express from 'express'

const MB = 1024 * 1024
export const LIMITE_ANONIMO = 1 * MB
export const LIMITE_COM_SESSAO = 50 * MB

export function corpoPorSessao() {
  const parsers = (limit) => [express.json({ limit }), express.urlencoded({ limit, extended: true })]
  const comSessao = parsers(LIMITE_COM_SESSAO)
  const anonimo = parsers(LIMITE_ANONIMO)
  const rodar = ([json, form], req, res, next) => json(req, res, (e) => (e ? next(e) : form(req, res, next)))

  return (req, res, next) => {
    if (req.auth?.id) return rodar(comSessao, req, res, next)
    const tipo = String(req.headers['content-type'] || '')
    const nossoCorpo = /json|x-www-form-urlencoded/i.test(tipo)   // multipart é do multer, na rota
    if (nossoCorpo && Number(req.headers['content-length'] || 0) > LIMITE_ANONIMO) {
      // Descarta sem guardar e só então responde: cortar a conexão no meio do
      // envio viraria erro de rede no navegador, que não veria o 401.
      req.on('end', () => {
        if (!res.headersSent) res.status(401).json({ erro: 'Entre no sistema para enviar arquivos.', codigo: 'NAO_AUTENTICADO' })
      })
      req.resume()
      return undefined
    }
    return rodar(anonimo, req, res, next)
  }
}
