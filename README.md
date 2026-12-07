# dsh-memlake-panel

A read-only [MemLake](https://github.com/) panel for **DeepSeek Harness**: browse
the team knowledge graph as a first-class sidebar panel instead of asking the
agent tool by tool.

The Host half talks MCP to MemLake and keeps the Access Key on the server side;
the browser half only ever sees `/dsh-memlake/api`.

## Features

- **Overview** — connection state (role, skill version, key source), the system
  domains your key can see, each domain's projects, and the exact tool catalog
  your role may call (`tools/list`, filtered by MemLake itself).
- **需求 Requirements** — newest-first browsing with paging, full-text search,
  and requirement-key lookup (`SYS-1836`).
- **Entity dialog** — click a row to open a hub-and-spoke graph: the node in the
  middle, neighbours above and below, relation labels on the selected edge.
  Choosing a node re-queries it as a root, so you get its **complete body**, not
  the 203-character summary MemLake returns for neighbours.
- **关联距离 1–5** — query depth is selectable; distance 3 and 4 neighbours are
  reachable (MemLake caps depth at 5).
- **PM analysis** — with a `pm` key: 影响面 (`analyze_impact_scope`) and 冲突检查
  (`check_requirement_conflicts`). With a `dev` key you get 影响面分析 only.
- **PM 工作台** — PM keys land on a workbench with requirement-key lookup, counts
  and the newest requirements.
- **技能文档** — read the connected role's own SKILL / REFERENCE.

Everything is read-only: publishing requirements or submitting artifacts stays
with the agent and the MemLake approval flow.

## Requirements

- DeepSeek Harness with the Web GUI (this plugin registers a sidebar panel).
- A MemLake MCP server reachable from the Host.
- An `mcp-mem-lake` row in your profile, for example:

```yaml
- insert:
    - id: mcp-mem-lake
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: mem-lake
        transport: streamable-http
        url: 'http://[::1]:8000/mcp'
        headers:
          X-MCP-Key: !!js process.env.MEMLAKE_ACCESS_KEY
```

## Install

This repository is **not published to npm**. Install it from a checkout:

```bash
git clone https://github.com/easy12138s/dsh-memlake-panel.git
```

Then either

- **Plugins → Add plugin** → choose the cloned directory, or
- let the agent run `plugin_manager` `install_bundle` with the directory path.

The bundle adds one loader row (`dsh-memlake-panel`) and one sidebar entry,
**MemLake**, beside Plugins and Automation tasks.

## Configuration

**Zero configuration by default.** The panel reuses the DSH `mcp-mem-lake` row:
`endpoint` and `accessKey` resolve as

1. this plugin row's own `endpoint` / `accessKey` (manual override)
2. the live `mcp-mem-lake` row from `configEditor` (`url` and `headers['X-MCP-Key']`)
3. `DSH_MEMLAKE_ENDPOINT` / `DSH_MEMLAKE_ACCESS_KEY`
4. built-in defaults

So rotating the key for the agent rotates it for the panel too — leave both
fields empty and change only the MCP row.

| Field | Default | Meaning |
|---|---|---|
| `endpoint` | `''` | Empty = reuse the MCP row |
| `accessKey` | `''` | Empty = reuse the MCP row |
| `timeoutMs` | `20000` | Per-request timeout |
| `allowAnonymous` | `false` | Disable the token/owner check on the panel's routes |

The overview's connection card tells you which source is in use
(`复用 DSH 的 MCP 配置` / `插件手动配置` / `环境变量` / `内置默认`).

### Security

By default (`allowAnonymous: true`) the panel's routes answer any request that
can reach the DSH port. That is the right default for the usual single-user
loopback setup — keep DSH bound to `127.0.0.1` and never expose the port with
`--host`.

Set `allowAnonymous: false` to require one of:

1. the authenticated **owner peer**;
2. the **page token** injected into the Web index
   (`window.__DSH_MEMLAKE_TOKEN__` → `X-MemLake-Token`);
3. a **same-origin browser request** (`Sec-Fetch-Site: same-origin`).

Beware: some desktop builds of the Web GUI send none of these, and the panel
would then answer `Forbidden`. Verify your client before locking it down.

## Roles

The panel follows whatever role the connected key carries:

| | `pm` | `dev` / `admin` |
|---|---|---|
| Landing tab | PM 工作台 | 概览 |
| Tabs | PM 工作台 · 需求 · 研发资产 · 技能文档 · 概览 | 概览 · 需求 · 研发资产 · 技能文档 |
| Dialog analysis | PM 分析（影响面 + 冲突检查） | 影响面分析 |

## Compatibility

The panel is written against both the legacy and the compact (2026-12) MemLake
responses:

- **Optional keys may be absent.** Missing `project` / `decision` / `created`
  and friends are read as "not provided", never as an error; `false`, `0` and
  computed diagnostic fields are still honoured.
- **No `fields` argument is sent**, so the default response shape is unchanged;
  callers that pass `fields` on their own still get the trimmed payload.
- **Truncation is surfaced.** The panel asks for the server maximum (200 context
  nodes, 100 items per impact section); when a result still carries `has_more` /
  `truncated_sections` / `remaining`, the dialog shows what was dropped instead
  of pretending the result is complete.
- **PM keys can search assets** once `search_code_snippets` is exposed to them, so
  the 研发资产 tab works for both `pm` and `dev`.
- **Read-only keys** (`read_only: true`) simply get fewer tools; the panel only
  reads, so it is unaffected apart from the tool catalog it displays.

### Search recall

Both search tools drop pure-vector hits below `min_score` (default `0.5`). A
short CJK query can have its best candidates at 0.45–0.49 and therefore return
nothing. When a search comes back empty the panel retries at `0.3` and then `0`,
and shows a notice naming the threshold that finally matched. Splitting the query
into space-separated words is the cheapest manual workaround. Advanced callers
can drive the Host route directly: `/requirements/search?q=…&mode=any&min_score=0.3`.

## Limitations

- **Read-only.** No publish/submit/update tools are exposed.
- **One identity.** The role comes from the key; you cannot switch roles in the
  panel.
- **Neighbour bodies are truncated by MemLake** (~203 chars) unless the node is
  the query root; the dialog re-queries on demand to work around it.
- **Assets have no relation edges from search** — the dialog queries them as a
  root to obtain real neighbours.
- **Vector lag.** Newly written nodes may be missing from search until embeddings
  are generated.
- Skill documents render as preformatted text, not formatted Markdown.

## Development

Plain JavaScript, no build step: `index.js` (Host) and `client.js` (browser,
loaded through `window.__ModuleLoader__`). After editing `index.js`, toggle the
plugin row; after editing `client.js`, refresh the page.

## License

MIT — see [LICENSE](LICENSE).
