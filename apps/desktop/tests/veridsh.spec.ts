/** OS registrations belong to the fork. Both apps use the same Desktop plugin profile. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { unpackedDesktopPaths } from '../scripts/desktop-build-paths.mjs'
import { loadDesktopPackageEnvironment, localUnsignedPackageEnvironment, validateDesktopPackageEnvironment } from '../scripts/desktop-package-environment.mjs'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'
import { parseDesktopPackageInvocation } from '../scripts/package-target.ts'
import { validateDesktopTarget } from '../scripts/desktop-distribution.ts'
import { prepareDesktopCli } from '../scripts/prepare-cli.ts'
import { resolveDesktopPaths } from '../src/paths.ts'
import { desktopBrand } from '../src/brand.ts'

describe('veriDSH Desktop', () => {
  it('points a missing macOS configuration at the veriDSH template', () => {
    expect(() => loadDesktopPackageEnvironment('darwin', {}, join(import.meta.dirname, 'absent')))
      .toThrow('.env.macos.veridsh.example')
  })

  it('uses veriDSH for development and packaging without a brand switch', () => {
    expect(() => parseDesktopPackageInvocation(['--veridsh'], 'darwin', 'arm64')).toThrow(/Unknown option/u)
    expect(desktopBrand).toMatchObject({
      appId: 'com.vharness.veridsh',
      developmentName: 'veriDSH Dev', scheme: 'veridsh', command: 'vdsh', resources: 'veridsh',
    })
  })

  it('rejects an upstream ID at the Electron Builder entry before reading release settings', async () => {
    try {
      vi.stubEnv('DSH_DESKTOP_APP_ID', 'com.deepseek.harness')
      await expect(import('../electron-builder.config.mjs')).rejects.toThrow('DSH_DESKTOP_APP_ID=com.vharness.veridsh')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('allows an isolated Windows installer test ID without enabling publishing', () => {
    const appId = 'com.deepseek.harness.installertest.nfixture'
    const config = createElectronBuilderConfig({ DSH_DESKTOP_APP_ID: appId, DSH_DESKTOP_UNSIGNED: '1' }, 'win32', 'x64')
    expect(config).toMatchObject({ appId, productName: 'veriDSH', publish: null })
    expect(config.extraMetadata).not.toHaveProperty('dshMandatoryUpdatePolicy')
  })

  it.each([
    { platform: 'darwin', arch: 'arm64', target: 'mac-arm64', launcher: 'vdsh', executable: 'veriDSH' },
    { platform: 'win32', arch: 'x64', target: 'win-x64', launcher: 'vdsh.cmd', executable: 'veriDSH.exe' },
  ] as const)('shares the profile and installs an independent $target application', ({ platform, arch, target, launcher, executable }) => {
    const invocation = parseDesktopPackageInvocation(['--unsigned'], platform, arch)
    expect(invocation).toMatchObject({ target: { name: target } })
    const env = localUnsignedPackageEnvironment({})
    validateDesktopPackageEnvironment(env, invocation.target, invocation)
    const config = createElectronBuilderConfig(env, platform, arch)
    expect(config).toMatchObject({
      productName: 'veriDSH', appId: 'com.vharness.veridsh', publish: null,
      protocols: [{ name: 'veriDSH', schemes: ['veridsh'] }],
      extraMetadata: { name: 'veridsh', productName: 'veriDSH' },
      artifactName: 'veriDSH-${version}-${os}-${arch}-unsigned.${ext}',
    })
    expect(config.extraMetadata).not.toHaveProperty('dshMandatoryUpdatePolicy')
    const paths = unpackedDesktopPaths(config.directories.output, target, config.productName)
    expect(paths.executable.endsWith(executable)).toBe(true)
    for (const resource of config.extraResources) {
      if (resource.to === 'runtime') continue
      expect(resource.from).toContain(join('resources', 'veridsh'))
      expect(readFileSync(resource.from).length).toBeGreaterThan(0)
    }
    const home = mkdtempSync(join(tmpdir(), 'veridsh-home-'))
    try {
      vi.stubEnv('DSH_HOME', home)
      vi.stubEnv('DSH_DESKTOP_APP_ID', 'com.deepseek.harness')
      const original = resolveDesktopPaths()
      const profile = join(home, 'profiles', 'desktop')
      expect(original).toEqual({ profile, lock: join(profile, 'lock') })
      const upstream = join(home, 'bin', platform === 'win32' ? 'dsh.cmd' : 'dsh')
      const before = 'existing DeepSeek Harness command'
      mkdirSync(join(home, 'bin'))
      writeFileSync(upstream, before)
      prepareDesktopCli(home, platform)
      expect(readFileSync(join(home, 'bin', launcher), 'utf8')).toContain(executable)
      vi.stubEnv('DSH_DESKTOP_APP_ID', config.appId)
      expect(resolveDesktopPaths()).toEqual(original)
      prepareDesktopCli(home, platform)
      expect(readdirSync(join(home, 'bin'))).toHaveLength(2)
      expect(readFileSync(upstream, 'utf8')).toBe(before)
      expect(readFileSync(join(home, 'bin', launcher), 'utf8')).toContain(executable)
    } finally {
      vi.unstubAllEnvs()
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('keeps the native installer artwork sizes for both themes and DPI levels', () => {
    for (const name of ['brand', 'brand-2x', 'brand-dark', 'brand-dark-2x', 'uninstaller-sidebar']) {
      const base = join(import.meta.dirname, '..')
      const original = readFileSync(join(base, 'installer', 'assets', name + '.png'))
      const branded = readFileSync(join(base, 'resources', 'veridsh', 'installer', name + '.png'))
      // PNG signature and IHDR dimensions.
      expect(branded.subarray(0, 24)).toEqual(original.subarray(0, 24))
      expect(branded.equals(original)).toBe(false)
    }
  })

  it('requires a signing identity and produces a Developer ID DMG without an update feed', () => {
    const invocation = parseDesktopPackageInvocation(['--skip-notarization'], 'darwin', 'arm64')
    const env = {
      DSH_DESKTOP_APP_ID: 'com.vharness.veridsh', DSH_DESKTOP_MACOS_SKIP_NOTARIZATION: '1',
      DSH_DESKTOP_MACOS_SIGNING_IDENTITY: 'Example (ABCDEFG123)', DSH_DESKTOP_MACOS_TEAM_ID: 'ABCDEFG123',
      CSC_LINK: import.meta.filename, CSC_KEY_PASSWORD: 'fixture',
    }
    validateDesktopPackageEnvironment(env, invocation.target, invocation)
    expect(() => { validateDesktopPackageEnvironment({ ...env, CSC_LINK: '' }, invocation.target, invocation) }).toThrow(/CSC_LINK/u)
    expect(() => { validateDesktopPackageEnvironment(env, invocation.target, {}) }).toThrow(/APPLE_API_KEY/u)
    const config = createElectronBuilderConfig(env, 'darwin', 'arm64')
    expect(config).toMatchObject({
      productName: 'veriDSH', appId: env.DSH_DESKTOP_APP_ID, publish: null,
      mac: { identity: env.DSH_DESKTOP_MACOS_SIGNING_IDENTITY, forceCodeSigning: true, notarize: false, target: ['dmg'] },
      dmg: { sign: true },
      artifactName: 'veriDSH-${version}-${os}-${arch}-unnotarized.${ext}',
    })
    expect(config.extraMetadata).not.toHaveProperty('dshMandatoryUpdatePolicy')
    expect(config.directories.output).toContain('unnotarized-artifacts')
  })

  it('uses the public GitHub feed for the notarized DMG and ZIP without operator credentials', () => {
    const invocation = parseDesktopPackageInvocation([], 'darwin', 'arm64')
    const env = {
      DSH_DESKTOP_APP_ID: 'com.vharness.veridsh',
      DSH_DESKTOP_MACOS_SIGNING_IDENTITY: 'Example (ABCDEFG123)', DSH_DESKTOP_MACOS_TEAM_ID: 'ABCDEFG123',
      CSC_LINK: import.meta.filename, CSC_KEY_PASSWORD: 'fixture',
      APPLE_API_KEY: import.meta.filename, APPLE_API_KEY_ID: 'fixture', APPLE_API_ISSUER: 'team',
    }
    validateDesktopPackageEnvironment(env, invocation.target, invocation)
    const config = createElectronBuilderConfig(env, 'darwin', 'arm64')
    expect(config).toMatchObject({
      mac: { forceCodeSigning: true, notarize: true, target: ['dmg', 'zip'] },
      publish: [{ provider: 'generic', url: 'https://github.com/vharness/veriDSH/releases/latest/download/', channel: 'stable' }],
      artifactName: 'veriDSH-${version}-${os}-${arch}.${ext}',
    })
    expect(config.extraMetadata).not.toHaveProperty('dshMandatoryUpdatePolicy')
    expect(config.extraMetadata).not.toHaveProperty('dshDesktopUpdateChannel')
    expect(() => { validateDesktopPackageEnvironment({ ...env, APPLE_API_KEY_ID: '' }, invocation.target, invocation) })
      .toThrow(/APPLE_API_KEY_ID/u)
  })

  it('rejects unsupported platforms and signing modes', () => {
    const env = { DSH_DESKTOP_APP_ID: 'com.vharness.veridsh' }
    expect(() => createElectronBuilderConfig(env, 'win32', 'x64')).toThrow(/unsigned/u)
    expect(() => createElectronBuilderConfig({ ...env, DSH_DESKTOP_UNSIGNED: '1' }, 'darwin', 'x64')).toThrow(/mac-arm64/u)
    expect(() => { validateDesktopPackageEnvironment(env, { platform: 'darwin', arch: 'x64' }, { skipNotarization: true }) })
      .toThrow(/mac-arm64/u)
    expect(() => { validateDesktopTarget('win-x64', false) }).toThrow(/--unsigned/u)
    expect(() => { validateDesktopTarget('linux-x64', true) }).toThrow(/mac-arm64 or win-x64/u)
  })
})
