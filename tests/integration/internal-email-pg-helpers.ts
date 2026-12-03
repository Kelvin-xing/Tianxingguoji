import { spawn } from 'node:child_process'
import { Client } from 'pg'
import { ONE_ROLE_CANONICAL_ROLE } from '../../scripts/db/generate-one-role-baseline.ts'
import { createOneRoleBaselineClientConfig, inspectOneRoleBaselineDatabase, type OneRoleBaselineTarget } from '../../scripts/db/run-one-role-baseline.ts'
export async function inspectWithNewClient(target: OneRoleBaselineTarget) {
  const client = new Client(createOneRoleBaselineClientConfig(target))
  try { await client.connect(); return await inspectOneRoleBaselineDatabase(client) }
  finally { await client.end().catch(() => undefined) }
}

export function localTarget(port: number, password: string): OneRoleBaselineTarget {
  return Object.freeze({ connectionString: `postgresql://${ONE_ROLE_CANONICAL_ROLE}:${password}@127.0.0.1:${port}/tianxing`, host: '127.0.0.1', port, database: 'tianxing', user: ONE_ROLE_CANONICAL_ROLE, ssl: false })
}

export async function waitForPostgres(containerName: string): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const probe = await runDocker(['exec', containerName, 'pg_isready', '--host=127.0.0.1', '--username=postgres', '--dbname=postgres'], 'postgres_readiness', undefined, process.env, true)
    if (probe.exitCode === 0) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('postgres_readiness_timeout')
}

export function readLoopbackPort(output: string): number {
  const port = Number(/^127\.0\.0\.1:([0-9]+)\s*$/.exec(output)?.[1])
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) throw new Error('postgres_port_invalid')
  return port
}

export async function runDocker(arguments_: readonly string[], stage: string, input?: string, environment: NodeJS.ProcessEnv = process.env, allowFailure = false): Promise<{ exitCode: number; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', arguments_, { cwd: process.cwd(), env: environment, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''; let stderr = ''
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => { stdout += chunk }); child.stderr.on('data', (chunk: string) => { stderr += chunk })
    child.once('error', () => reject(new Error(stage)))
    child.once('close', (code) => { const exitCode = code ?? 1; if (exitCode !== 0 && !allowFailure) reject(new Error(`${stage}:${stderr.slice(0, 300)}`)); else resolve({ exitCode, stdout }) })
    child.stdin.end(input)
  })
}
