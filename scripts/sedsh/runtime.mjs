import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const dist = fileURLToPath(new URL('../../vendor/vharness-dist/', import.meta.url))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const pin = '890990af71cd2aa65c2843f2053b780d6135b5a022e27340abd786ed75599db6'
const kernel = 'sdk/dsh/vh_dsh_wasm.wasm'

// Pin the entire layout before using its paths as build destinations.
export function verifyRuntime() {
  const lock = readFileSync(join(dist, 'runtime.json'))
  if (sha(lock) !== pin) throw new Error('Unexpected veriDSH runtime inventory')
  const { adapters, sha256 } = JSON.parse(lock)
  const allowed = new Set(['runtime.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md', kernel, 'sdk/dsh/wasm-manifest.json'])
  for (const [path, name] of Object.entries(adapters)) {
    if (!/^(?:vendor\/(?:cordis|loader)|packages\/[a-z-]+\/[a-z-]+)\/src\/(?:verified\/|shared\/)?[a-z0-9-]+$/.test(path)
      || !path.endsWith('/' + name)) throw new Error('Invalid adapter target ' + path)
    allowed.add('adapters/' + name + '.min.js')
    allowed.add('adapters/' + name + '.min.d.ts')
  }
  const dirs = new Set(['adapters', 'sdk', 'sdk/dsh'])
  if (!lstatSync(dist).isDirectory() || existsSync(join(dist, '../vharness'))) throw new Error('Unexpected SDK checkout')
  for (const entry of readdirSync(dist, { recursive: true })) {
    const path = entry.replaceAll('\\', '/')
    const info = lstatSync(join(dist, entry))
    if (info.isDirectory() && dirs.has(path)) continue
    if (!info.isFile() || !allowed.delete(path)) throw new Error('Unexpected runtime file ' + path)
    if (path === 'runtime.json') continue
    const data = readFileSync(join(dist, entry))
    if (sha(data) !== sha256[path]) throw new Error('Runtime digest mismatch in ' + path)
    if (data.includes('sourceMappingURL') || data.includes('sourcesContent')) throw new Error('Embedded source map in ' + path)
  }
  if (allowed.size) throw new Error('Missing runtime files ' + [...allowed].join(', '))
  return adapters
}

export const manifest = Object.freeze(JSON.parse(readFileSync(join(dist, 'sdk/dsh/wasm-manifest.json'))))

export function verifiedBytes(file = join(dist, kernel)) {
  const bytes = readFileSync(file)
  if (manifest.format !== 1 || manifest.endpoint !== 'vh_dsh' || bytes.length !== manifest.bytes || sha(bytes) !== manifest.sha256) {
    throw new Error('veriDSH Wasm digest mismatch')
  }
  const module = new WebAssembly.Module(bytes)
  if (WebAssembly.Module.imports(module).length) throw new Error('Unexpected Wasm imports')
  const names = WebAssembly.Module.exports(module).filter(e => e.kind === 'function').map(e => e.name)
  for (const name of ['input_clear', 'input_byte', 'execute', 'output_byte']) {
    if (!names.includes('vh_dsh_' + name)) throw new Error('Missing ABI function ' + name)
  }
  return bytes
}
