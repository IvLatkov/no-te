import { createInterface, emitKeypressEvents } from 'node:readline'
import { connectorLogin } from './browserLogin.js'
import { realpath } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'
import { loadConfig, saveConfig, repositoryBinding, configPath } from './config.js'
import { createAuth, credentialStore, memoryStore, supabaseClient } from './auth.js'
import { createService } from './service.js'
import { createAccountService } from './account.js'
import { createServer } from './server.js'
import { checkDatabase, fail, safeError } from './errors.js'

async function prompt(label, hidden = false) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) fail('TERMINAL_REQUIRED', 'Login and configuration require your interactive terminal. Never provide credentials in arguments or chat.')
  if (!hidden) {
    const input = createInterface({ input: process.stdin, output: process.stderr })
    try { return await new Promise(resolve => input.question(label, answer => resolve(answer.trim()))) } finally { input.close() }
  }
  process.stderr.write(label)
  emitKeypressEvents(process.stdin)
  process.stdin.setRawMode(true)
  process.stdin.resume()
  return new Promise((resolve, reject) => {
    let value = ''
    const cleanup = () => { process.stdin.off('keypress', keypress); process.stdin.setRawMode(false); process.stdin.pause(); process.stderr.write('\n') }
    const keypress = (str, key) => {
      if (key?.ctrl && key.name === 'c') { cleanup(); reject(new Error('Cancelled')); return }
      if (key?.name === 'return') { cleanup(); resolve(value); return }
      if (key?.name === 'backspace') value = [...value].slice(0, -1).join('')
      else if (str && !key?.ctrl && [...str].every(character => character.charCodeAt(0) >= 32)) value += str
    }
    process.stdin.on('keypress', keypress)
  })
}

async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (!['configure', 'configure-documents', 'login', 'logout', 'serve', 'check'].includes(command)) fail('USAGE', 'Usage: node connector/cli.js configure [--account]|configure-documents [--repo PATH]|login [--session-only]|logout|serve|check [--repo PATH|--account]')
  const sessionOnly = command === 'login' && args.length === 1 && args[0] === '--session-only'
  const accountMode = ['configure', 'serve', 'check'].includes(command) && args.length === 1 && args[0] === '--account'
  const repositoryArgs = ['serve', 'check', 'configure-documents'].includes(command) && args.length === 2 && args[0] === '--repo'
  if (args.length && !sessionOnly && !repositoryArgs && !accountMode) fail('USAGE', 'Unexpected arguments. Credentials must only be entered at interactive prompts.')
  if (command === 'configure') {
    const url = await prompt('Supabase HTTPS project URL: ')
    const publishableKey = await prompt('Supabase publishable key (never a secret key): ')
    // Keep existing mappings only after validating the existing configuration.
    const previous = existsSync(configPath) ? await loadConfig() : undefined
    if (previous && (previous.url !== url || previous.publishableKey !== publishableKey)) fail('CONFIGURATION', 'Existing configuration uses a different Supabase project. Review it privately before replacing it.')
    if (accountMode) {
      await saveConfig({ url, publishableKey, mappings: previous?.mappings || [] })
      process.stderr.write(`Account configuration saved outside Git: ${configPath}\n`)
      return
    }
    const repository = await realpath(await prompt('Absolute local repository path: '))
    const projectId = await prompt('Permitted No-Te project UUID: ')
    const oldMapping = previous?.mappings.find(mapping => mapping.repository.toLowerCase() === repository.toLowerCase())
    const mappings = (previous?.mappings || []).filter(mapping => mapping.repository.toLowerCase() !== repository.toLowerCase())
    await saveConfig({ url, publishableKey, mappings: [...mappings, { ...(oldMapping?.projectId === projectId ? oldMapping : {}), repository, projectId }] })
    process.stderr.write(`Private configuration saved outside Git: ${configPath}\n`)
    return
  }
  const config = await loadConfig()
  let ephemeral
  if (process.env.NO_TE_MCP_SESSION) {
    try { ephemeral = z.object({ access_token: z.string(), refresh_token: z.string() }).strict().parse(JSON.parse(process.env.NO_TE_MCP_SESSION)) } catch { fail('LOGIN_REQUIRED', 'Invalid in-memory session. Restart interactive session-only login.') }
    delete process.env.NO_TE_MCP_SESSION
  }
  const store = sessionOnly || ephemeral ? memoryStore(ephemeral) : await credentialStore(config)
  const client = supabaseClient(config)
  const auth = createAuth(client, store)
  if (command === 'login') {
    const session = await connectorLogin(client, config, prompt)
    try {
      const identity = await client.auth.getUser(session.access_token)
      if (identity.error || !identity.data?.user?.email_confirmed_at || identity.data.user.id !== session.user?.id)
        fail('IDENTITY_FAILED', 'Could not verify a confirmed account. No session was saved.')
      await store.write({ access_token: session.access_token, refresh_token: session.refresh_token })
      await auth.ensure()
    } catch (error) {
      await client.auth.signOut({ scope: 'local' }).catch(() => {})
      throw error
    }
    process.stderr.write('Authenticated identity verified.\n')
    if (sessionOnly) {
      if (process.platform !== 'win32') fail('SESSION_PLATFORM', 'Session-only terminal wrapper currently supports Windows.')
      process.stderr.write('Session-only PowerShell: run Codex CLI here after the manual MCP setup. Credentials remain in process memory/environment, never files. Exit this shell to sign out. Existing VS Code GUI processes do not inherit this session.\n')
      const env = { ...process.env, NO_TE_MCP_SESSION: JSON.stringify(await store.read()) }
      try {
        await new Promise((resolve, reject) => {
          const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile'], { stdio: 'inherit', env, shell: false })
          child.once('error', reject)
          child.once('exit', resolve)
        })
      } finally { delete env.NO_TE_MCP_SESSION; await auth.logout() }
    }
    return
  }
  if (command === 'logout') { await auth.logout(); process.stderr.write('Local credentials cleared; logout completed.\n'); return }
  const binding = accountMode ? null : await repositoryBinding(config, repositoryArgs ? args[1] : process.cwd())
  const service = accountMode
    ? createAccountService(auth, config)
    : createService(auth, binding.projectId, { documentationPolicy: binding.documentationPolicy })
  if (command === 'configure-documents') {
    await service.listProjects()
    const user = await auth.ensure()
    const names = (await prompt('Existing category document titles or UUIDs (comma-separated): ')).split(',').map(value => value.trim())
    if (names.length < 1 || names.length > 10 || names.some(value => !value)) fail('CONFIGURATION', 'Provide between one and ten existing document titles or UUIDs.')
    const selected = []
    for (const name of names) {
      let query = client.from('notes').select('id,title').eq('project_id', binding.projectId).eq('user_id', user.id)
      query = z.uuid().safeParse(name).success ? query.eq('id', name) : query.ilike('title', name.replace(/[\\%_]/g, '\\$&'))
      const { data, error } = await query.limit(2)
      checkDatabase(error, 'documentation policy')
      if (!data || data.length !== 1) fail('CONFIGURATION', 'A category document is missing or ambiguous. Use list_documentation/read_documentation to choose existing stable IDs, then rerun this command. No configuration was changed and no documents were created.')
      selected.push(data[0])
    }
    const noteIds = selected.map(note => note.id)
    if (new Set(noteIds).size !== noteIds.length) fail('CONFIGURATION', 'Each category must refer to a different existing document. No configuration was changed.')
    const mappings = []
    for (const mapping of config.mappings) {
      const canonical = await realpath(mapping.repository)
      const same = process.platform === 'win32' ? canonical.toLowerCase() === binding.repository.toLowerCase() : canonical === binding.repository
      mappings.push(same ? { ...mapping, documentationPolicy: { mode: 'existing', noteIds } } : mapping)
    }
    await saveConfig({ ...config, mappings })
    process.stderr.write(`Existing-document policy saved for ${noteIds.length} categories. Remote documents were only read; none were changed or created. Restart the existing MCP connection.\n`)
    return
  }
  if (command === 'check') {
    await service.listProjects()
    process.stderr.write(accountMode
      ? 'Authenticated account and owned-project discovery verified.\n'
      : 'Authenticated identity and permitted project read verified. Completion RPC has not been executed or verified against production.\n')
    return
  }
  serveStdio(() => createServer(service, { scope: accountMode ? 'account' : 'repository' }), { onerror: () => process.stderr.write('No-Te MCP protocol error.\n') })
}

main().catch(error => {
  const safe = safeError(error)
  process.stderr.write(`${safe.code}: ${safe.message}\n`)
  process.exitCode = 1
})
