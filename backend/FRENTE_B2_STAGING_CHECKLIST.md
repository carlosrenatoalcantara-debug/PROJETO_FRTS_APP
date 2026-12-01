# FRENTE B.2 — STAGING CHECKLIST

**Data Planejada:** 2026-10-09  
**Status:** PRONTO PARA STAGING (Awaiting MongoDB)

---

## ✓ PRÉ-REQUISITOS

- [ ] MongoDB staging conectável
- [ ] Credenciais separadas (não em código)
- [ ] Backup do banco staging antes de migration
- [ ] Acesso read/write confirmado

---

## ✓ FASE 1: DRY-RUN

### Comandos

```bash
cd backend
export MONGODB_URI="mongodb://staging-user:pass@staging-mongo:27017/fortesolar-staging"
node scripts/migrate-numero-unidade-consumidora.js --dry-run
```

### Esperado

Relatório com contagens:
```
Total analisado:           ~5000 (ajustar per seu banco)
Já canônicos:              ~200
Candidatos migração:       ~4700
Ambíguos (só cliente):     ~50
Sem fonte confiável:       ~50
Erros:                     0
Modificados:               0 (DRY-RUN)
```

### Validação

- [ ] Contagens coerentes (candidatos >= 10)
- [ ] Erros = 0
- [ ] Amostras revisáveis
- [ ] Nenhuma escrita foi feita

### Sign-off

```
Responsável: [Nome]
Data: [Data]
Assinatura: ________________
```

---

## ✓ FASE 2: APROVAÇÃO MANUAL

### Revisar

- [ ] Relatório dry-run acima
- [ ] Amostras de cada categoria
- [ ] Regras de classificação:
  - [ ] ja_canonicos → preservar (não alterar)
  - [ ] candidatos → preencher numero_uc_novo = codigo_instalacao
  - [ ] ambíguos → saltar (nunca usar cliente)
  - [ ] sem_fonte → saltar (nada a fazer)

### Decisão

```
Aprovado por: [Nome]
Data: [Data]
Motivo: ____________________________
Assinatura: ________________
```

---

## ✓ FASE 3: EXECUÇÃO STAGING

### Comando

```bash
export MONGODB_URI="mongodb://staging-user:pass@staging-mongo:27017/fortesolar-staging"
node scripts/migrate-numero-unidade-consumidora.js --staging --confirm
```

### Monitorar

- [ ] Começou a processar
- [ ] Nenhum erro interrompe
- [ ] Log de documentos modificados
- [ ] Tempo de execução razoável (~5-15 min para 4700 docs)

### Após Conclusão

- [ ] Total de modificados registrado
- [ ] Log completo capturado
- [ ] Erros = 0

---

## ✓ FASE 4: VERIFICAÇÃO PÓS-MIGRATION

### Dry-run Novo (Idempotência)

```bash
node scripts/migrate-numero-unidade-consumidora.js --dry-run
```

### Esperado

```
Candidatos migração:       0        # ← ZERO (já foram migrados)
Erros:                     0
Modificados:               0 (DRY-RUN)
```

### Validação Adicional

```bash
# Amostra MongoDB: verificar que somente numero_uc foi populado
db.projetos_fv.findOne({ numero_unidade_consumidora: { $ne: null } })
# Resultado esperado: campo novo populado, outros campos intactos
```

---

## ✓ FASE 5: REGRESSÃO

### Testes B.1 (UC Contract)

```bash
node tests/unidadeConsumidora.cjs
# Esperado: 8/8 PASS
```

### Testes Regressão (Parser/Controller/Service)

```bash
npm test
# Esperado: zero regressões novas
```

### Validação Manual

- [ ] Parser ancora neoenergiaParser extrai novo ANEEL ok
- [ ] Controller faturaController extrai e passa adiante ok
- [ ] Service faturaIntelligenceService hydra canonical field ok
- [ ] ProjetoFV.js schema aceita o novo campo ok

---

## ✓ FASE 6: ENTREGÁVEL FINAL

### Arquivo a Atualizar

`backend/FRENTE_B_VALIDACAO_COMPLETA.md`

### Seção a Adicionar

```markdown
## FRENTE B.2 — MIGRATION STAGING ✓ EXECUTADA

### Ambiente
- Banco: fortesolar-staging
- Data execução: YYYY-MM-DD HH:MM:SS
- Operador: [Nome]

### Dry-run Inicial
- Total analisado: NNNN
- Já canônicos: NN
- Candidatos: NNNN
- Ambíguos: NN
- Sem fonte: NN

### Migration Real
- Documentos modificados: NNNN
- Erros: 0
- Tempo: N minutos

### Idempotência
- Dry-run pós-migration: 0 candidatos restantes ✓
- Zero re-escrita: ✓

### Regressão
- 8/8 testes B.1: PASS ✓
- Parser/Controller/Service: PASS ✓
- Zero novos erros: ✓

### Confirmação
Produção NÃO foi modificada. ✓ Pronto para deploy.
```

---

## ✓ TROUBLESHOOTING

### "Cannot find module ProjetoFV"

**Solução:** 
```bash
cd backend
npm install  # ou yarn install
```

### "MONGODB_URI not set"

**Solução:**
```bash
export MONGODB_URI="mongodb://staging-mongo:27017/fortesolar-staging"
node scripts/...
```

### "Connection timeout"

**Solução:** Verificar conectividade staging
```bash
ping staging-mongo  # ou IP
telnet staging-mongo 27017
```

### "Zero documentos processados"

**Solução:** Validar que staging tem dados
```bash
db.projetos_fv.countDocuments()  # Deve ser > 0
```

---

## ✓ ROLLBACK (Se Necessário)

Se migration falhar:

1. Restaurar backup staging
2. Investigar erro no log
3. Corrigir script (se aplicável)
4. Reexecutar dry-run
5. Reexecutar migration

**Script já é idempotente**, então:
- Pode rodar múltiplas vezes
- Não duplica migrações
- Safe to retry após correções

---

## ✓ SIGN-OFF FINAL

```
Staging Migration Status: [ ] READY | [ ] IN PROGRESS | [ ] COMPLETE

Aprovado por DevOps: ________________  Data: __________
Aprovado por QA: ________________     Data: __________
Aprovado por Produto: ________________ Data: __________
```

---

**Próximo Passo:** Deploy em Produção (após staging PASS)

