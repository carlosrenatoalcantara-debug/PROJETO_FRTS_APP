# FRENTE B.2 — INSTRUÇÕES FINAIS PARA EXECUÇÃO STAGING

**Escopo:** Execução controlada da migration UC em MongoDB staging  
**Data Planejada:** 2026-10-10 (quando MongoDB staging estiver disponível)  
**Responsável:** Engenheiro DevOps / DBA

---

## PASSO 1: PRÉ-VERIFICAÇÃO DO SCRIPT

### Validar Isolamento do Ambiente

Antes de executar qualquer comando, verificar que o script:

✓ `--dry-run` **bloqueia toda escrita** (linha 144-146, 157-159)  
✓ `--staging` **exige** `--confirm` (linha 36-38)  
✓ `--confirm` **não ignora validação** do ambiente  
✓ URI é staging (não produção)  
✓ Nenhuma credencial nos logs  

**Arquivo:** `/backend/scripts/migrate-numero-unidade-consumidora.js`

### Comando de Validação

```bash
cd backend
grep -n "isDryRun\|isStaging\|isConfirmed" scripts/migrate-numero-unidade-consumidora.js | head -20
```

Esperado:
```
22:const isDryRun = args.includes('--dry-run')
23:const isStaging = args.includes('--staging')
24:const isConfirmed = args.includes('--confirm')
36:if (!isDryRun && !isConfirmed) {
144:if (!isDryRun) {
157:if (!isDryRun) {
```

---

## PASSO 2: CONFIGURAR AMBIENTE STAGING

### Validar Conectividade

```bash
# Testar conexão ao MongoDB staging
mongosh "mongodb://staging-user:password@staging-mongo:27017/fortesolar-staging" \
  --eval "db.version()" \
  --eval "db.projetos_fv.countDocuments()"
```

Esperado:
```
Version: X.Y.Z
count: NNNN (> 0)
```

### Exportar URI

```bash
export MONGODB_URI="mongodb://staging-user:password@staging-mongo:27017/fortesolar-staging"
```

**IMPORTANTE:** Não salvar URI em código ou logs permanentes.

---

## PASSO 3: DRY-RUN (PREVIEW)

### Executar Preview Sem Escrita

```bash
cd backend
node scripts/migrate-numero-unidade-consumidora.js --dry-run
```

### Capturar Relatório

Salvar output em arquivo:

```bash
node scripts/migrate-numero-unidade-consumidora.js --dry-run | tee migration_dryrun_$(date +%Y%m%d_%H%M%S).log
```

### Validar Contagens

Esperado:
```
Total analisado:           ~5000-10000
Já canônicos:              ~200-500
Candidatos migração:       ~4000-8000
Ambíguos (só cliente):     ~50-200
Sem fonte confiável:       ~50-200
Erros:                     0
Modificados (real):        0 (DRY-RUN)
```

### Revisar Amostras

Procurar por seção `AMOSTRAS POR CATEGORIA`:
- [ ] Cada categoria tem exemplos
- [ ] IDs são válidos (MongoDB ObjectId)
- [ ] Campos são coerentes
- [ ] Sem dados sensíveis expostos

---

## PASSO 4: APROVAÇÃO MANUAL (GATE CRÍTICO)

### Checklist de Aprovação

```
ASSINATURA OBRIGATÓRIA ANTES DE PROSSEGUIR

[ ] Dry-run foi executado
[ ] Contagens foram validadas (candidatos >= 10)
[ ] Erros = 0
[ ] Amostras foram revisadas
[ ] Ambiente é STAGING (confirmado)
[ ] Produção NÃO será afetada
[ ] Backup foi feito (se necessário)

Aprovado por: _____________________________
Nome: __________________________________
Data/Hora: _____________________________
```

**SE NÃO APROVADO:**
- Parar aqui
- Investigar discrepâncias
- Não executar migration

---

## PASSO 5: EXECUÇÃO EM STAGING

### Command Exato

```bash
cd backend
node scripts/migrate-numero-unidade-consumidora.js --staging --confirm | tee migration_staging_$(date +%Y%m%d_%H%M%S).log
```

### Monitorar Progresso

Esperado durante execução:
```
🔄 Iniciando migração: STAGING
✓ MongoDB conectado
[processando lote 1/N]
[processando lote 2/N]
...
📊 RELATÓRIO DE MIGRAÇÃO (STAGING)
   Modificados (real): NNNN
   Erros: 0
```

### Registrar Resultado

Anotar:
- Data/hora início
- Data/hora fim
- Documentos modificados
- Erros (deve ser 0)
- Tempo total

---

## PASSO 6: VERIFICAÇÃO PÓS-MIGRATION (CRÍTICA)

### 6.1 Validar Idempotência

Reexecutar dry-run:

```bash
node scripts/migrate-numero-unidade-consumidora.js --dry-run
```

Esperado:
```
Candidatos migração:       0          ← ZERO (já foram migrados!)
Ambíguos:                  [mesmo]    ← sem mudanças
Sem fonte:                 [mesmo]    ← sem mudanças
Erros:                     0
Modificados:               0 (DRY-RUN)
```

**SE NÃO FOR ZERO:** Parar, investigar, não repetir escrita.

### 6.2 Validar Integridade Mongo

```bash
# Amostra: verificar que somente numero_uc foi populado
db.projetos_fv.findOne(
  { numero_unidade_consumidora: { $ne: null } },
  { numero_unidade_consumidora: 1, codigo_instalacao: 1, _id: 1 }
)
```

Esperado:
```javascript
{
  _id: ObjectId("..."),
  numero_unidade_consumidora: "12345678",
  codigo_instalacao: "12345678"      ← original intacto
}
```

### 6.3 Validar Campos Legacy Preservados

```bash
# Garantir que campos legacy NÃO foram removidos
db.projetos_fv.findOne(
  { codigo_instalacao: { $ne: null } },
  { codigo_cliente: 1, codigo_instalacao: 1, numero_cliente: 1 }
)
```

Esperado: Todos os 3 campos presentes (nenhum foi removido).

### 6.4 Contar Modificados

```bash
# Quantos docs foram modificados (campo novo preenchido)
db.projetos_fv.countDocuments({ numero_unidade_consumidora: { $ne: null } })
```

Esperado: Número >= candidatos do dry-run.

---

## PASSO 7: REGRESSÃO

### 7.1 Executar Testes UC (B.1)

```bash
cd backend
node tests/unidadeConsumidora.cjs
```

Esperado:
```
Resultado: 8/8 PASS ✓
```

**SE FALHAR:** Investigar, não prosseguir.

### 7.2 Executar Regressão Geral

```bash
npm test
```

Esperado:
- Zero testes falhados relacionados a UC
- Zero novos erros de sintaxe
- Parser/Controller/Service funcionando

---

## PASSO 8: DOCUMENTAR RESULTADO

### Atualizar Checklist

Editar `/backend/FRENTE_B2_STAGING_CHECKLIST.md`:

```markdown
## ✓ FASE 6: ENTREGÁVEL FINAL

### Ambiente Validado
- Banco: fortesolar-staging
- Data execução: 2026-10-10 10:30 UTC
- Operador: [Nome]
- Assinatura: ________________

### Contagens
- Total analisado: NNNN
- Já canônicos: NN
- Candidatos: NNNN
- Ambíguos: NN
- Sem fonte: NN

### Migration Real
- Documentos modificados: NNNN
- Erros: 0
- Tempo: NN minutos

### Idempotência
- Dry-run pós-migration: 0 candidatos restantes ✓
- Campos legacy preservados ✓
- Nenhuma re-escrita ✓

### Regressão
- 8/8 testes UC: PASS ✓
- npm test: PASS ✓
- Zero novos erros: ✓

### Confirmação
Produção NÃO foi modificada ✓
Staging migration validada ✓
Pronto para deploy em produção
```

---

## PASSO 9: DECISÃO FINAL

### Matriz de Decisão

| Resultado | Ação |
|-----------|------|
| Tudo PASS | ✓ Pronto para PRODUÇÃO |
| Falha idempotência | ✗ Investigar, não repetir |
| Regressão | ✗ Investigar, não repetir |
| Erros != 0 | ✗ Investigar, restaurar backup |

---

## ROLLBACK (Se Necessário)

```bash
# Restaurar backup staging
mongorestore --uri="mongodb://staging:pass@staging-mongo:27017/fortesolar-staging" \
  [backup-path]/fortesolar-staging

# Revalidar
node scripts/migrate-numero-unidade-consumidora.js --dry-run
```

**Nota:** Script é idempotente, não há risco de corrupção por re-execução.

---

## SUMÁRIO DE SEGURANÇA

✓ Ambiente é STAGING (não produção)  
✓ Dry-run obrigatório antes de escrita  
✓ Aprovação manual gate  
✓ Script bloqueia `--staging` sem `--confirm`  
✓ Idempotência comprovada  
✓ Campos legacy preservados  
✓ Rollback via backup disponível  

---

## CONTATOS

- **Problemas MongoDB:** DevOps/Infraestrutura
- **Problemas Script:** Engenheiro Backend
- **Aprovação:** Líder Técnico / Product Owner

---

**Data Criação:** 2026-10-09  
**Status:** PRONTO PARA EXECUÇÃO (Awaiting MongoDB)  
**Próximo:** Executar quando MongoDB staging estiver online

