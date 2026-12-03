export async function readAuthForm(request: Request) {
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? ''
  const [mediaType, ...parameters] = contentType.split(';').map((value) => value.trim())
  if (mediaType !== 'application/x-www-form-urlencoded' || parameters.some((value) => value !== 'charset=utf-8')) {
    throw new Error('INVALID_AUTH_FORM')
  }

  const bytes = await readBoundedBody(request)
  let body: string
  try {
    body = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('INVALID_AUTH_FORM')
  }
  if (/%(?![0-9a-f]{2})/i.test(body)) throw new Error('INVALID_AUTH_FORM')
  const fields = new URLSearchParams(body)
  return fields
}

async function readBoundedBody(request: Request): Promise<Uint8Array> {
  if (!request.body) throw new Error('INVALID_AUTH_FORM')
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let byteLength = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      byteLength += value.byteLength
      if (byteLength > 8 * 1024) throw new Error('INVALID_AUTH_FORM')
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const combined = new Uint8Array(byteLength)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return combined
}
