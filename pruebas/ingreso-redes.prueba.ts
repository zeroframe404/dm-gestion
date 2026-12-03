// La identidad del navegador de la ventana de ingreso a Facebook y TikTok (src/main/redes/agenteDeUsuario.ts).
// Facebook rechaza con «4xx Client Error» un User-Agent con letras fuera de ASCII, y el de Electron lleva
// el nombre del programa, «DM Gestión».
import assert from 'node:assert/strict'
import test from 'node:test'
import { agenteDeUsuarioSoloAscii } from '../src/main/redes/agenteDeUsuario'

const DE_ELECTRON =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) DM Gestión/18.1.8 Chrome/148.0.0.0 Electron/43.4.1 Safari/537.36'

test('ingreso a redes: la tilde de «Gestión» se saca del User-Agent', () => {
  assert.equal(
    agenteDeUsuarioSoloAscii(DE_ELECTRON),
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) DM Gestion/18.1.8 Chrome/148.0.0.0 Electron/43.4.1 Safari/537.36',
  )
})

test('ingreso a redes: el de la beta también queda en ASCII', () => {
  const beta = DE_ELECTRON.replace('DM Gestión/18.1.8', 'DM Gestión (Beta)/18.1.9-beta.2')
  const limpio = agenteDeUsuarioSoloAscii(beta)
  assert.match(limpio, /DM Gestion \(Beta\)\/18\.1\.9-beta\.2 Chrome/)
  assert.match(limpio, /^[\x20-\x7e]+$/)
})

test('ingreso a redes: un User-Agent que ya es ASCII no cambia', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36'
  assert.equal(agenteDeUsuarioSoloAscii(chrome), chrome)
})

test('ingreso a redes: lo que no es letra con tilde se descarta sin dejar espacios dobles', () => {
  assert.equal(agenteDeUsuarioSoloAscii('Año ✓ Niño/1.0  Chrome/1'), 'Ano Nino/1.0 Chrome/1')
})
