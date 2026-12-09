/**
 * MemLake panel — Host half.
 *
 * Speaks the MemLake MCP server over streamable HTTP, keeps the Access Key on
 * this side only, and exposes a small whitelist of read-only endpoints under
 * `/dsh-memlake/api` for the browser half. No arbitrary tool pass-through.
 */

import { randomUUID } from 'node:crypto'

const DEFAULTS = {
  endpoint: 'http://[::1]:8000/mcp',
  accessKey: '',
  timeoutMs: 20_000,
}

const API_PREFIX = '/dsh-memlake/api'
const PROTOCOL_VERSION = '2025-06-18'

let nextRequestId = 1

function decodeMessages(text) {
  const trimmed = (text ?? '').trim()
  if (!trimmed) return []
  if (trimmed.startsWith('{')) {
    try {
      return [JSON.parse(trimmed)]
    } catch {
      /* fall through to SSE decoding */
    }
  }
  const messages = []
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    const payload = line.slice(5).trim()
    if (!payload) continue
    try {
      messages.push(JSON.parse(payload))
    } catch {
      /* ignore malformed frames */
    }
  }
  return messages
}

/**
 * A session id can expire while this Host process keeps running — MemLake
 * restarts (an upgrade, a redeploy) drop every session with it. The server then
 * rejects the next request on that id with 404 and a JSON-RPC -32600 carrying
 * "Session not found", which must be treated as "re-initialize", not as a
 * failure of the user's request.
 */
function isSessionLostText(status, text) {
  if (status !== 404 && status !== 400 && status !== 410) return false
  return /session\s+(not\s+found|expired|invalid|terminated|closed)|unknown\s+session/i.test(String(text ?? ''))
}

function normalizeToolResult(result) {
  const blocks = Array.isArray(result?.content) ? result.content : []
  const text = blocks
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
  let value = text
  try {
    value = JSON.parse(text)
  } catch {
    /* the tool returned plain text */
  }
  if (result?.isError) {
    const message = typeof value === 'string' ? value : (value?.error ?? JSON.stringify(value))
    throw new Error(message || 'MemLake tool call failed')
  }
  return value
}

class MemLakeClient {
  constructor(endpoint, accessKey, timeoutMs) {
    this.endpoint = endpoint
    this.accessKey = accessKey
    this.timeoutMs = timeoutMs
    this.sessionId = undefined
    this.initializing = undefined
    this.role = ''
    this.roleCheckedAt = 0
  }

  requestHeaders() {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    }
    if (this.accessKey) headers['X-MCP-Key'] = this.accessKey
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId
    return headers
  }

  async post(payload) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: this.requestHeaders(),
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      const session = response.headers.get('mcp-session-id')
      if (session) this.sessionId = session
      const text = await response.text()
      if (!response.ok) {
        const error = new Error(`MemLake HTTP ${response.status}: ${text.slice(0, 300)}`)
        error.status = response.status
        // The server drops sessions on restart or after an idle timeout; it then
        // answers the next call on that session with 404 "Session not found".
        // Flag it so the caller can re-initialize instead of surfacing a 502.
        error.sessionLost = isSessionLostText(response.status, text)
        throw error
      }
      const messages = decodeMessages(text)
      if (payload.id === undefined) return messages[0]
      return (
        messages.find((message) => message.id === payload.id) ??
        messages.find((message) => message.error !== undefined) ??
        messages[0]
      )
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error(`MemLake request timed out after ${this.timeoutMs}ms`)
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  async ensureSession() {
    if (this.sessionId) return
    if (!this.initializing) {
      this.initializing = (async () => {
        const reply = await this.post({
          jsonrpc: '2.0',
          id: nextRequestId++,
          method: 'initialize',
          params: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: 'dsh-memlake-panel', version: '0.1.0' },
          },
        })
        if (reply?.error) throw new Error(reply.error.message || 'MemLake initialize failed')
        // A notification carries no id; a server may answer 202 with no body.
        await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }).catch(() => undefined)
      })().finally(() => {
        this.initializing = undefined
      })
    }
    await this.initializing
  }

  /**
   * One request, retried exactly once when the failure was a lost session
   * (HTTP-level 404 or a -32600/-32001 JSON-RPC error). Everything else — an
   * auth rejection, a timeout, a real tool error — propagates untouched.
   */
  async send(payload) {
    try {
      const reply = await this.post(payload)
      if (reply?.error && isSessionLostText(200, reply.error.message)) {
        const error = new Error(reply.error.message || 'session lost')
        error.sessionLost = true
        throw error
      }
      return reply
    } catch (error) {
      if (!error?.sessionLost) throw error
      this.sessionId = undefined
      await this.ensureSession()
      return await this.post({ ...payload, id: nextRequestId++ })
    }
  }

  async callTool(name, args) {
    await this.ensureSession()
    const payload = {
      jsonrpc: '2.0',
      id: nextRequestId++,
      method: 'tools/call',
      params: { name, arguments: args ?? {} },
    }
    const reply = await this.send(payload)
    if (reply?.error) throw new Error(reply.error.message || `${name} failed`)
    return normalizeToolResult(reply?.result)
  }

  /**
   * The role belongs to the Access Key, and only the key's own role may read its
   * skill document — which makes `get_skill` a cheap identity probe. Cache it so
   * every gated route does not pay an extra round trip.
   */
  async currentRole() {
    if (this.role && Date.now() - this.roleCheckedAt < 300_000) return this.role
    const skill = await this.callTool('get_skill', {})
    this.role = skill && skill.role ? String(skill.role) : ''
    this.roleCheckedAt = Date.now()
    return this.role
  }

  /** Tools the server exposes to this key — it filters the list by role. */
  async listTools() {
    await this.ensureSession()
    const payload = { jsonrpc: '2.0', id: nextRequestId++, method: 'tools/list' }
    const reply = await this.send(payload)
    if (reply?.error) throw new Error(reply.error.message || 'tools/list failed')
    const tools = Array.isArray(reply?.result?.tools) ? reply.result.tools : []
    return tools
      .map((tool) => {
        const schema = tool && tool.inputSchema && typeof tool.inputSchema === 'object'
          ? tool.inputSchema
          : {}
        const properties = schema.properties && typeof schema.properties === 'object'
          ? Object.keys(schema.properties)
          : []
        return {
          name: String((tool && tool.name) || ''),
          description: String((tool && tool.description) || ''),
          parameters: properties,
          required: Array.isArray(schema.required) ? schema.required.map(String) : [],
        }
      })
      .filter((tool) => tool.name !== '')
  }
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

function toPositiveInt(value, fallback, max) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.min(Math.floor(parsed), max)
}

function pickDefined(source) {
  const out = {}
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === null || value === '') continue
    out[key] = value
  }
  return out
}

function createApiHandler(client, meta) {
  return async function handleApi(request, peer) {
    // Access control, strongest signal first:
    //   1. an owner peer (the authenticated local owner),
    //   2. the page token injected into the Web index,
    //   3. a same-origin browser fetch (Chromium sends Sec-Fetch-Site; curl and
    //      other local processes do not). This keeps the panel usable when the
    //      page token is unavailable, while still rejecting a plain local client.
    if (!meta.allowAnonymous) {
      const isOwner = !!(peer && peer.principal && peer.principal.kind === 'owner')
      const provided = request.headers.get('x-memlake-token') || ''
      const sameOrigin = request.headers.get('sec-fetch-site') === 'same-origin'
      if (!isOwner && provided !== meta.token && !sameOrigin) {
        return jsonResponse({
          error: 'Forbidden: an owner peer, the page token, or a same-origin browser request is required.',
          hint: 'Open the panel from the DSH Web page, or set allowAnonymous: true on the plugin row.',
        }, 403)
      }
    }

    const url = new URL(request.url, 'http://localhost')
    const path = url.pathname.slice(API_PREFIX.length).replace(/\/+$/, '') || '/'
    const method = request.method
    const params = url.searchParams

    try {
      if (method === 'GET' && path === '/health') {
        const skill = await client.callTool('get_skill', {})
        return jsonResponse({
          ok: true,
          endpoint: meta.endpoint,
          endpointSource: meta.endpointSource,
          keySource: meta.keySource,
          role: skill?.role ?? null,
          skillVersion: skill?.version ?? null,
          skillHash: skill?.sha256 ?? null,
        })
      }

      if (method === 'GET' && path === '/projects') {
        // include_scope_meta: the caller's visible system domains.
        // include_system_meta: each project's system membership (system_project).
        const value = await client.callTool('get_project_info', {
          action: 'list',
          include_scope_meta: true,
          include_system_meta: true,
        })
        const scope = value?.scope ?? null
        const rawSystems = Array.isArray(scope?.visible_systems) ? scope.visible_systems : []
        const projects = Array.isArray(value?.projects) ? value.projects : []
        return jsonResponse({
          projects: projects.map((project) => {
            const ids = Array.isArray(project.system_ids) ? project.system_ids : []
            const names = Array.isArray(project.system_names) ? project.system_names : []
            const codes = Array.isArray(project.system_codes) ? project.system_codes : []
            return Object.assign({}, project, {
              systems: ids.map((id, index) => ({
                system_id: String(id ?? ''),
                name: names[index] ? String(names[index]) : '',
                code: codes[index] ? String(codes[index]) : '',
              })),
            })
          }),
          scope,
          systems: rawSystems.map((system) => ({
            system_id: String(system.system_id ?? ''),
            name: system.name ? String(system.name) : '',
            code: system.code ? String(system.code) : '',
          })),
          systemScopeType: scope?.system_scope_type ?? null,
        })
      }

      // Tools the connected key may call: the server filters them by role, so
      // this is the authoritative "what can I do" list for the panel's overview.
      if (method === 'GET' && path === '/tools') {
        const role = await client.currentRole()
        const tools = await client.listTools()
        return jsonResponse({ role, total: tools.length, tools })
      }

      if (method === 'GET' && path === '/requirements') {
        const args = pickDefined({
          module: params.get('module') ?? undefined,
          source_doc_prefix: params.get('source_doc_prefix') ?? undefined,
          requirement_key: params.get('requirement_key') ?? undefined,
          project_id: params.get('project_id') ?? undefined,
          system_id: params.get('system_id') ?? undefined,
          limit: toPositiveInt(params.get('limit'), 50, 200),
          offset: Math.max(0, Number(params.get('offset') ?? 0) || 0),
        })
        const value = await client.callTool('list_requirements', args)
        return jsonResponse(value ?? {})
      }

      // Resource-backed routes answer GET only, so searches carry their query in
      // the URL instead of a request body.
      if (method === 'GET' && path === '/requirements/search') {
        const query = params.get('q')
        if (!query || query.trim() === '') {
          return jsonResponse({ error: 'A non-empty `q` is required.' }, 400)
        }
        const value = await client.callTool(
          'search_similar_requirements',
          pickDefined({
            query,
            project_id: params.get('project_id') ?? undefined,
            system_id: params.get('system_id') ?? undefined,
            top_n: toPositiveInt(params.get('top_n'), 20, 50),
            // `all` is the server default (AND over every term); `any` is the
            // broad recall mode that rescues CJK queries the tokenizer splits
            // differently from the index.
            match_mode: params.get('mode') === 'any' ? 'any' : undefined,
            min_score: params.get('min_score') !== null && params.get('min_score') !== ''
              ? Number(params.get('min_score'))
              : undefined,
          }),
        )
        return jsonResponse(value ?? {})
      }

      const requirementMatch = /^\/requirements\/([0-9a-fA-F-]{36})$/.exec(path)
      if (method === 'GET' && requirementMatch) {
        const value = await client.callTool('get_requirement_context', {
          requirement_id: requirementMatch[1],
          depth: toPositiveInt(params.get('depth'), 2, 5),
          // Server cap is 200; asking for the maximum keeps the graph complete
          // and lets has_more/total report real truncation.
          limit: toPositiveInt(params.get('limit'), 200, 200),
        })
        return jsonResponse(value ?? {})
      }

      const impactMatch = /^\/impact\/([0-9a-fA-F-]{36})$/.exec(path)
      if (method === 'GET' && impactMatch) {
        const value = await client.callTool('analyze_impact_scope', {
          requirement_id: impactMatch[1],
          max_depth: toPositiveInt(params.get('max_depth'), 5, 5),
          max_items_per_section: toPositiveInt(params.get('max_items'), 100, 200),
        })
        return jsonResponse(value ?? {})
      }

      const conflictsMatch = /^\/conflicts\/([0-9a-fA-F-]{36})$/.exec(path)
      if (method === 'GET' && conflictsMatch) {
        // Conflict detection is a PM-only tool: gate it here as well, so the rule
        // does not depend on the browser hiding the button.
        const role = await client.currentRole()
        if (role !== 'pm') {
          return jsonResponse({
            error: '冲突检查仅对 pm 角色开放（当前角色 ' + (role || '未知') + '）。',
          }, 403)
        }
        const value = await client.callTool('check_requirement_conflicts', {
          requirement_id: conflictsMatch[1],
          top_n: toPositiveInt(params.get('top_n'), 10, 20),
        })
        return jsonResponse(value ?? {})
      }

      if (method === 'GET' && path === '/assets/search') {
        const query = params.get('q')
        if (!query || query.trim() === '') {
          return jsonResponse({ error: 'A non-empty `q` is required.' }, 400)
        }
        const value = await client.callTool(
          'search_code_snippets',
          pickDefined({
            query,
            project_id: params.get('project_id') ?? undefined,
            system_id: params.get('system_id') ?? undefined,
            top_n: toPositiveInt(params.get('top_n'), 20, 50),
            match_mode: params.get('mode') === 'any' ? 'any' : undefined,
            min_score: params.get('min_score') !== null && params.get('min_score') !== ''
              ? Number(params.get('min_score'))
              : undefined,
          }),
        )
        return jsonResponse(value ?? {})
      }

      const skillMatch = /^\/skills\/([A-Za-z]+)$/.exec(path)
      if (method === 'GET' && skillMatch) {
        const file = params.get('file') === 'REFERENCE' ? 'REFERENCE' : 'SKILL'
        const value = await client.callTool('get_skill', { role: skillMatch[1], file })
        return jsonResponse(value ?? {})
      }

      return jsonResponse({ error: `Unknown endpoint: ${method} ${path}` }, 404)
    } catch (error) {
      return jsonResponse({ error: String(error?.message ?? error) }, 502)
    }
  }
}

/**
 * Connection precedence:
 *   1. this plugin row's own `endpoint` / `accessKey` (manual override)
 *   2. the DSH MCP row that already carries MemLake (`mcp-mem-lake`)
 *   3. DSH_MEMLAKE_ENDPOINT / DSH_MEMLAKE_ACCESS_KEY
 *   4. built-in defaults
 * Reusing the MCP row keeps the Access Key in one place, so rotating it for the
 * agent rotates it for the panel too.
 */
function readDshMcpConnection(ctx) {
  const editor = ctx.get('configEditor')
  if (!editor || typeof editor.configuration !== 'function') return null
  let rows = []
  try {
    rows = editor.configuration() || []
  } catch {
    return null
  }
  for (const row of rows) {
    const entry = row && row.entry ? row.entry : null
    if (!entry) continue
    const id = String(entry.id || '')
    const patchId = String(entry.patchId || '')
    const name = String(entry.name || '')
    const isMemLakeRow = patchId === 'mcp-mem-lake'
      || id === 'mcp-mem-lake'
      || id.endsWith(':mcp-mem-lake')
      || (name === '@deepseek-ai/dsh-mcp-client' && /mem-?lake/i.test(id + patchId))
    if (!isMemLakeRow) continue

    const candidates = [row.override, entry.config, row.inherited]
    for (const candidate of candidates) {
      if (!candidate || typeof candidate !== 'object') continue
      const url = typeof candidate.url === 'string' ? candidate.url : ''
      const headers = candidate.headers && typeof candidate.headers === 'object' ? candidate.headers : {}
      const key = headers['X-MCP-Key'] || headers['x-mcp-key'] || ''
      if (url || key) return { endpoint: url, accessKey: String(key || '') }
    }
  }
  return null
}

function resolveConnection(ctx, config) {
  const manualEndpoint = typeof config?.endpoint === 'string' ? config.endpoint.trim() : ''
  const manualKey = typeof config?.accessKey === 'string' ? config.accessKey.trim() : ''
  const dsh = readDshMcpConnection(ctx)
  const envEndpoint = typeof process.env.DSH_MEMLAKE_ENDPOINT === 'string'
    ? process.env.DSH_MEMLAKE_ENDPOINT.trim()
    : ''
  const envKey = typeof process.env.DSH_MEMLAKE_ACCESS_KEY === 'string'
    ? process.env.DSH_MEMLAKE_ACCESS_KEY.trim()
    : ''

  const endpoint = manualEndpoint || (dsh && dsh.endpoint) || envEndpoint || DEFAULTS.endpoint
  const accessKey = manualKey || (dsh && dsh.accessKey) || envKey || DEFAULTS.accessKey
  const endpointSource = manualEndpoint
    ? 'plugin-config'
    : (dsh && dsh.endpoint ? 'dsh-mcp' : (envEndpoint ? 'env' : 'default'))
  const keySource = manualKey
    ? 'plugin-config'
    : (dsh && dsh.accessKey ? 'dsh-mcp' : (envKey ? 'env' : 'none'))

  return { endpoint, accessKey, endpointSource, keySource }
}

export const inject = ['webServer']

export function apply(ctx, config) {
  const timeoutMs = Number(config?.timeoutMs ?? DEFAULTS.timeoutMs) || DEFAULTS.timeoutMs
  const connection = resolveConnection(ctx, config)
  const client = new MemLakeClient(connection.endpoint, connection.accessKey, timeoutMs)

  // Per-process page token, injected into the Web index for the browser half.
  connection.allowAnonymous = config?.allowAnonymous === true
  connection.token = randomUUID()

  ctx.effect(
    () => ctx.webServer.tapIndex((html) => {
      const token = JSON.stringify(connection.token)
      const script = '<script>window.__DSH_MEMLAKE_TOKEN__=' + token + '</script>'
      return html.includes('</head>') ? html.replace('</head>', script + '</head>') : html + script
    }),
    'dsh-memlake-panel page token',
  )

  ctx.effect(
    () => ctx.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      resource: createApiHandler(client, connection),
    }),
    'dsh-memlake-panel routes',
  )
}
