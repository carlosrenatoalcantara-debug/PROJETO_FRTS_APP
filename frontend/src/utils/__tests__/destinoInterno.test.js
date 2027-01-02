import { describe, it, expect } from 'vitest'
import { destinoInterno } from '../destinoInterno'

describe('destinoInterno', () => {
  it.each(['/clientes?x=1', '/fv/projetos/1/orcamento#kit', '/busca?q=%2F%2Fsite', '/loginx'])('aceita %s', (v) => {
    expect(destinoInterno(v)).toBe(v)
  })
  it.each([
    null, '', 'clientes', 'https://site.example', 'javascript:alert(1)', '//site.example',
    '/\\site.example', '/\\/site.example', '/\t/site.example', '/\n/site.example', '/..//site.example',
    '/x/..//site.example', '/login', '/login?volta=/x', '/x/../login',
  ])('recusa %j', (v) => {
    expect(destinoInterno(v)).toBeNull()
  })
})
