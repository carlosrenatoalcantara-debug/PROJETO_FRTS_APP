import mongoose from 'mongoose'
import dns from 'dns'

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/forte_solar'
const USE_MEMORY_STORAGE = process.env.USE_MEMORY_STORAGE === 'true'
const SKIP_MONGODB_RETRIES = process.env.SKIP_MONGODB_RETRIES === 'true'

// Override opcional dos resolvers DNS. Necessário em ambientes (ex.: esta máquina de
// dev/homolog) onde o resolver do SO não consegue fazer a busca SRV de `mongodb+srv://`
// e retorna `querySrv ECONNREFUSED`, derrubando a conexão Atlas para o fallback local.
// No-op quando MONGODB_DNS_SERVERS não está definido → produção permanece intocada.
const DNS_SERVERS = (process.env.MONGODB_DNS_SERVERS || '')
  .split(',').map(s => s.trim()).filter(Boolean)
if (DNS_SERVERS.length) {
  try {
    dns.setServers(DNS_SERVERS)
    console.log(`🌐 Resolvers DNS sobrescritos para conexão Atlas: ${DNS_SERVERS.join(', ')}`)
  } catch (e) {
    console.warn('⚠️ Falha ao aplicar MONGODB_DNS_SERVERS:', e.message)
  }
}

const OPCOES = {
  serverSelectionTimeoutMS: 5000,  // Reduzido de 10s
  socketTimeoutMS: 30000,           // Reduzido de 45s
  connectTimeoutMS: 5000,           // Reduzido de 10s
  retryWrites: false,
  // Era 1: TODAS as consultas de todos os usuários esperavam numa fila única
  // (medido 16/12: 5 pedidos juntos de 2 s levavam 9-10 s). 10 conexões ficam
  // muito abaixo do teto do Atlas M0 (500) e o driver só as abre sob demanda.
  maxPoolSize: Number(process.env.MONGODB_MAX_POOL) || 10,
}

/**
 * Conectar ao MongoDB com suporte a fallback para memory storage
 */
export async function conectarBD(tentativas = 1, intervaloMs = 2000) {
  /**
   * FV-INFRA-059 — um ambiente que se declara `staging` não conecta em produção.
   *
   * A auditoria desta sprint encontrou o caminho: `backend/.env` carrega
   * `MONGODB_URI` do Atlas de PRODUÇÃO, e `dotenv/config` a injeta no boot. Sem
   * exportar uma URI por cima, um backend de staging escreveria na base real.
   * `exigirBancoDeQa` (FV-INFRA-058) já protegia os scripts de seed; faltava o
   * boot do servidor.
   *
   * A guarda só age quando o ambiente SE DECLARA staging — produção e
   * desenvolvimento seguem exatamente como antes.
   */
  if ((process.env.APP_AMBIENTE || '').trim().toLowerCase() === 'staging') {
    const { avaliarUriQa, mascararUri } = await import('./bancoQa.js')
    const uri = process.env.MONGODB_URI || ''
    const r = avaliarUriQa(uri)
    if (!r.permitida) {
      console.error('\n⛔ STAGING BLOQUEADO — a URI do banco não é de QA.')
      console.error(`   ${r.motivo}`)
      console.error(`   URI recebida: ${mascararUri(uri)}`)
      console.error('   Exporte MONGODB_URI de QA, ou QA_URI_REMOTA_AUTORIZADA=sim se for mesmo de teste.\n')
      throw new Error('BANCO_DE_PRODUCAO: staging recusado por isolamento (FV-INFRA-059)')
    }
  }

  // Se USE_MEMORY_STORAGE estiver ativado, pular MongoDB completamente
  if (USE_MEMORY_STORAGE) {
    console.log('🗄️ Modo Memory Storage ativado - Pulando MongoDB')
    return false
  }

  // Se SKIP_MONGODB_RETRIES estiver ativado, fazer apenas 1 tentativa rápida
  const numTentativas = SKIP_MONGODB_RETRIES ? 1 : tentativas

  for (let i = 1; i <= numTentativas; i++) {
    try {
      console.log(`🔄 Conectando ao MongoDB... (tentativa ${i}/${numTentativas})`)
      await mongoose.connect(MONGODB_URI, OPCOES)
      console.log('✅ MongoDB conectado com sucesso!')
      // 2026-12-01: Baseline revogável — troca o índice único antigo pelo
      // parcial (só vigentes). Em segundo plano; falha só registra.
      import('../models/Baseline.js')
        .then(({ migrarIndicesBaseline }) => migrarIndicesBaseline())
        .catch((e) => console.error('⚠️ Baseline: migração não carregou:', e.message))
      // LGPD 2026-12-20: e-mail de cliente único por empresa, não no sistema todo.
      import('../models/Cliente.js')
        .then(({ migrarIndicesCliente }) => migrarIndicesCliente())
        .catch((e) => console.error('⚠️ Cliente: migração não carregou:', e.message))
      return true
    } catch (erro) {
      if (i === 1) {
        console.warn(`⚠️ MongoDB indisponível: ${erro.message.split('\n')[0]}`)
      } else {
        console.error(`❌ Tentativa ${i}/${numTentativas} falhou`)
      }

      if (i < numTentativas) {
        console.log(`   ⏳ Aguardando ${intervaloMs / 1000}s...`)
        await new Promise(r => setTimeout(r, intervaloMs))
      }
    }
  }

  console.error('❌ MongoDB não disponível - Usando Memory Storage como fallback')
  console.log('   💾 Todos os dados serão salvos em memory-storage.json')
  console.log('   ℹ️  Para usar MongoDB, configure MONGODB_URI e rode este comando:')
  console.log('      USE_MEMORY_STORAGE=false npm run dev')
  return false
}

export function desconectarBD() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.disconnect()
  }
  return Promise.resolve()
}

export default mongoose
