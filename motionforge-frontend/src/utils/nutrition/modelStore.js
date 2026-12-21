// Food-model files: download once, check the SHA-256 against the manifest, keep in a Cache (works
// offline afterwards). A file whose hash does not match is refused and NOT cached.
// Pure factory (cache / fetch / digest injected) so the check is tested in Node.
//   const store = createModelStore({ cache, fetchFn, digest })
//   const bytes = await store.get({ url, sha256, size }, (loaded, total) => …)
export async function sha256Hex(bytes, digest = (b) => globalThis.crypto.subtle.digest('SHA-256', b)) {
  const h = new Uint8Array(await digest(bytes))
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('')
}

export function createModelStore({ cache, fetchFn = (u) => fetch(u), digest }) {
  async function download(url, onBytes) {
    const res = await fetchFn(url)
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
    const total = Number(res.headers?.get?.('content-length')) || 0
    if (!res.body?.getReader) { const b = new Uint8Array(await res.arrayBuffer()); onBytes(b.length, b.length || total); return b }
    const reader = res.body.getReader()
    const chunks = []
    let got = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value); got += value.length
      onBytes(got, total)
    }
    const out = new Uint8Array(got)
    let o = 0
    for (const c of chunks) { out.set(c, o); o += c.length }
    return out
  }

  return {
    /** Cached bytes, or download + verify + cache. Throws on a hash or size mismatch. */
    async get(file, onBytes = () => {}) {
      const hit = cache && (await cache.match(file.url))
      if (hit) {
        const b = new Uint8Array(await hit.arrayBuffer())
        onBytes(b.length, b.length)
        return b
      }
      const bytes = await download(file.url, (l, t) => onBytes(l, t || file.size))
      if (file.size && bytes.length !== file.size) throw new Error(`${file.url}: size ${bytes.length} ≠ ${file.size} (download incomplete or file changed)`)
      const got = await sha256Hex(bytes, digest)
      if (got !== file.sha256) throw new Error(`${file.url}: SHA-256 mismatch (got ${got.slice(0, 12)}…, expected ${file.sha256.slice(0, 12)}…) — file refused`)
      if (cache) await cache.put(file.url, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length) } }))
      return bytes
    },
    has: async (file) => !!(cache && (await cache.match(file.url))),
  }
}
