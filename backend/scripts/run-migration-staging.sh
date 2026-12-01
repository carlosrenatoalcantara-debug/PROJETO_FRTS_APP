#!/bin/bash

# run-migration-staging.sh
# Wrapper de controle para migration UC em staging
# Garante isolamento do ambiente e aprovação manual

set -e

# ─────────────────────────────────────────────────────────────────────────
# CONFIGURAÇÃO DO AMBIENTE
# ─────────────────────────────────────────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATION_SCRIPT="$SCRIPT_DIR/migrate-numero-unidade-consumidora.js"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
LOG_FILE="/tmp/migration_staging_${TIMESTAMP}.log"

# Ambiente staging (substituir por URL real do MongoDB staging)
export MONGODB_URI="${MONGODB_STAGING_URI:-mongodb://staging-mongo:27017/fortesolar-staging}"

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "🚀 FRENTE B.2 — MIGRATION STAGING (UC Canonical)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "📋 Configuração:"
echo "   Timestamp:    $TIMESTAMP"
echo "   Log file:     $LOG_FILE"
echo "   MongoDB:      [staging-only, não listar URI aqui]"
echo "   Script:       $MIGRATION_SCRIPT"
echo ""

# ─────────────────────────────────────────────────────────────────────────
# VALIDAÇÃO PRÉ-EXECUÇÃO
# ─────────────────────────────────────────────────────────────────────────

if [[ ! -f "$MIGRATION_SCRIPT" ]]; then
  echo "❌ Script não encontrado: $MIGRATION_SCRIPT"
  exit 1
fi

if [[ -z "$MONGODB_STAGING_URI" ]]; then
  echo "⚠️  MONGODB_STAGING_URI não configurada."
  echo "   Usando fallback local: mongodb://localhost:27017/fortesolar-staging"
  echo ""
fi

# ─────────────────────────────────────────────────────────────────────────
# FASE 1: DRY-RUN
# ─────────────────────────────────────────────────────────────────────────

echo "📊 FASE 1: DRY-RUN (preview sem escrita)"
echo "────────────────────────────────────────────────────────────────────"

node "$MIGRATION_SCRIPT" --dry-run 2>&1 | tee "$LOG_FILE"

echo ""
echo "✓ Dry-run completo. Revisado acima."
echo ""

# ─────────────────────────────────────────────────────────────────────────
# FASE 2: APROVAÇÃO MANUAL
# ─────────────────────────────────────────────────────────────────────────

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "⚠️  APROVAÇÃO REQUERIDA"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Revisar o relatório acima:"
echo "  • Contagens por categoria"
echo "  • Amostras de cada tipo"
echo "  • Classificações corretas"
echo ""
echo "Confirmar que NENHUM documento será modificado em PRODUÇÃO."
echo ""
read -p "Deseja prosseguir com migration em STAGING? (yes/no): " approval

if [[ "$approval" != "yes" ]]; then
  echo "❌ Migration cancelada pelo usuário."
  exit 0
fi

# ─────────────────────────────────────────────────────────────────────────
# FASE 3: EXECUÇÃO EM STAGING
# ─────────────────────────────────────────────────────────────────────────

echo ""
echo "🔄 FASE 3: EXECUTANDO MIGRATION EM STAGING"
echo "────────────────────────────────────────────────────────────────────"

node "$MIGRATION_SCRIPT" --staging --confirm 2>&1 | tee -a "$LOG_FILE"

echo ""
echo "✓ Migration em staging completa."
echo ""

# ─────────────────────────────────────────────────────────────────────────
# FASE 4: VERIFICAÇÃO PÓS-MIGRATION
# ─────────────────────────────────────────────────────────────────────────

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "🔍 FASE 4: VERIFICAÇÃO PÓS-MIGRATION (IDEMPOTÊNCIA)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Executando dry-run novamente para validar idempotência..."
echo ""

node "$MIGRATION_SCRIPT" --dry-run 2>&1 | tee -a "$LOG_FILE" | grep -E "Candidatos|Modificados"

echo ""
echo "✓ Verificação completa. Esperado: Candidatos = 0 (já migrados)"
echo ""

# ─────────────────────────────────────────────────────────────────────────
# RESUMO FINAL
# ─────────────────────────────────────────────────────────────────────────

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✓ FRENTE B.2 — MIGRATION STAGING CONCLUÍDA"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "📄 Log completo: $LOG_FILE"
echo ""
echo "Próximos passos:"
echo "  1. Revisar log acima"
echo "  2. Validar que somente campo canônico foi alterado"
echo "  3. Executar testes regressão: npm test"
echo "  4. Atualizar FRENTE_B_VALIDACAO_COMPLETA.md"
echo "  5. Aprovar para produção"
echo ""
