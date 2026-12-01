# FRENTE B.1 — AUDITORIA DE CONTRATO UC

**Data:** 2026-10-08  
**Status:** Análise Semântica Completa

---

## 1. ACHADOS DE CÓDIGO

### 1.1 FaturaEnergia (Master)
```javascript
// models/FaturaEnergia.js:33
unidade_consumidora: { type: Mixed, default: {} }

// Com índice em:
faturaEnergiaSchema.index({ 'unidade_consumidora.numero_uc.valor': 1 })
```

**Conclusão:** `unidade_consumidora.numero_uc.valor` é o campo canônico em FaturaEnergia.

---

### 1.2 faturaIntelligenceService.js (Adapter Existente)
```javascript
// services/faturaIntelligenceService.js:40
set('unidade_consumidora.numero_uc', gemini.numeroCliente || gemini.codigoInstalacao)
```

**Problema Identificado:**
- Fallback `numeroCliente || codigoInstalacao` é INCOMPLETO
- **Não inclui** novo ANEEL `numeroUnidadeConsumidora`
- Ordem é questionável (numeroCliente vs codigoInstalacao)

---

### 1.3 neoenergiaParser.js (Parser Legado)
```javascript
// parseUnitData()
codigo_cliente: (extrai)
codigo_instalacao: (extrai)
// NOVO (adicionado em sessão anterior):
numero_unidade_consumidora: novo || codigo_instalacao || codigo_cliente
```

**Ordem Correta Implementada:**
1. ANEEL novo (NÚMERO DA UNIDADE CONSUMIDORA)
2. Legacy instalação (CÓDIGO DA INSTALAÇÃO)
3. Legacy cliente (CÓDIGO DO CLIENTE)

---

### 1.4 Semântica Real dos Campos

| Campo | Significado | Nível | Exemplo |
|-------|-------------|-------|---------|
| `numero_unidade_consumidora` | Identificador nacional ANEEL | **UC real** | `001234567891234` |
| `codigo_instalacao` | Código legacy da distribuidora | UC/Instalação | `12345678` |
| `codigo_cliente` | ID interno do cliente na distrib. | Cliente | `98765` |

**Conclusão:** Semanticamente DIFERENTES.

**Risco:** Usar `codigo_cliente` como fallback para UC é **ERRADO**.
- `codigo_cliente` identifica CLIENTE, não instalação
- Uma UC é de um cliente, mas cliente pode ter múltiplas UCs
- Usar cliente como UC é **incorreto**

---

## 2. DECISÃO ARQUITETURAL

**REVOGADO:** Fallback para `codigo_cliente`

**Novo Contrato:**
```
numero_unidade_consumidora = 
  (ANEEL novo) || 
  (codigo_instalacao) ||
  null
```

**Jamais usar `codigo_cliente` como UC.**

---

## 3. IMPACTO NOS ADAPTERS

### faturaIntelligenceService.js
**Alteração necessária:**
```javascript
// ANTES (ERRADO):
set('unidade_consumidora.numero_uc', gemini.numeroCliente || gemini.codigoInstalacao)

// DEPOIS (CORRETO):
set('unidade_consumidora.numero_uc', gemini.numeroUnidadeConsumidora || gemini.codigoInstalacao)
```

---

## 4. CENÁRIOS DE TESTE (REVISADO)

### T1 — Legacy Instalação (VÁLIDO)
```
Entrada: codigo_instalacao = "12345678"
Esperado: numero_uc = "12345678"
Razão: Código de instalação é proxy válido para UC
```

### T2 — ANEEL Novo (VÁLIDO)
```
Entrada: numero_unidade_consumidora = "001234567891234"
Esperado: numero_uc = "001234567891234"
Razão: ANEEL é canonical
```

### T3 — Híbrido (VÁLIDO)
```
Entrada: ambos presentes
Esperado: ANEEL vence
```

### T4 — Sem UC (NÃO ALTERA)
```
Esperado: null (rejeiçãoValidadora)
```

### T5 — OCR (NÃO ALTERA)
```
Normalização de espaços/zeros preserva valor
```

### T6 — Nacional (NÃO ALTERA)
```
Diferentes layouts de concessionárias
Mesma lógica de precedência
```

### T7 — Migration (NOVO CAMPO)
```
Dados legados (só codigo_instalacao):
{ codigo_instalacao: "12345" }
         ↓ migrate
{ numero_unidade_consumidora: "12345" }
```

### T8 — Backward Compat (NÃO ALTERA)
```
Documentos antigos continuam funcionando
(numero_uc mapeado from codigo_instalacao via adapter)
```

---

## 5. CAMPOS A MANTER PARA BACKWARD COMPATIBILITY

| Campo | Modelo | Mantém? | Razão |
|-------|--------|---------|-------|
| `codigo_cliente` | FaturaEnergia, Cliente | ✓ SIM | Identificação cliente |
| `codigo_instalacao` | ProjetoFV, Cliente | ✓ SIM | Fallback UC legado |
| `numero_cliente` | ProjetoFV | ✓ SIM | Número cliente externo |
| `numero_unidade_consumidora` | ProjetoFV | ✓ NOVO | UC canonical ANEEL |

**Nada é removido. Apenas CANONICAL é definido.**

---

## 6. ORDEM DE IMPLEMENTAÇÃO

1. ✓ ProjetoFV.js: campo `numero_unidade_consumidora` adicionado
2. ✓ neoenergiaParser.js: precedência implementada
3. ✓ faturaController.js: extração integrada
4. **TODO:** faturaIntelligenceService.js: adapter atualizado (corrigir fallback)
5. **TODO:** Tests (8 cenários)
6. **TODO:** Migration script
7. **TODO:** Regressão

---

## 7. CORREÇÃO IMEDIATA NECESSÁRIA

**Arquivo:** `faturaIntelligenceService.js`  
**Linha:** 40  
**Alteração:**
```javascript
// ANTES:
set('unidade_consumidora.numero_uc', gemini.numeroCliente || gemini.codigoInstalacao)

// DEPOIS:
set('unidade_consumidora.numero_uc', 
    gemini.numeroUnidadeConsumidora || gemini.codigoInstalacao)
```

**Razão:** Implementar precedência ANEEL > legacy instalação

---

## 8. RISCOS RESIDUAIS

- [ ] `codigo_cliente` ainda em uso em alguma query legacy (procurar)
- [ ] Historicamente `codigo_cliente` usado como UC em alguma distribuidora (verificar)
- [ ] Migration de dados antigos sem `codigo_instalacao` (orphans)

---

## 9. PRÓXIMOS PASSOS

1. Atualizar `faturaIntelligenceService.js` (linha 40)
2. Criar test fixtures (8 cenários)
3. Escrever tests automatizados
4. Validar backward compatibility
5. Criar migration script
6. Testar em staging
7. Deploy + regressão

