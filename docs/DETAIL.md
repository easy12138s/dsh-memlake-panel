# MemLake panel

A read-only first-level panel for the MemLake team knowledge graph.

## What it does

The bundle has two halves:

- **Host half** (`index.js`) speaks the MemLake MCP server over streamable HTTP
  and keeps the Access Key on the Host side. It exposes a fixed whitelist of
  read-only endpoints under `/dsh-memlake/api`; there is no arbitrary tool
  pass-through.
- **Client half** (`client.js`) registers a `MemLake` entry in
  `sidebar.panellist` and its page in `main` under the same key, so the panel
  opens in the center column beside Plugins and Automation tasks.

## Pages

| Tab | Data source (MCP tool) |
| --- | --- |
| 概览 Overview | `get_skill` (role, skill version), `get_project_info` with `include_scope_meta` (visible system domains and their projects), and the role's own tool list from MCP `tools/list` |
| 需求 Requirements | Browses `list_requirements` by page, or searches `search_similar_requirements`; clicking a row opens a dialog with an entity graph of `get_requirement_context` |
| 研发资产 Assets | `search_code_snippets` across CodeSnippet, Solution, DesignIntent and Pitfall; clicking a row opens the same dialog for that asset |
| 技能文档 Skills | `get_skill` for the current key's own role, both `SKILL` and `REFERENCE` |

## Entity dialog

Clicking a requirement or an asset opens a dialog:

- **Left**: a hub-and-spoke entity board. The clicked node sits in the middle and
  its neighbours are stacked in rows above and below it — shallowest rows nearest
  the hub, deeper rows further out — so the graph itself reads vertically. Every
  node is a card showing its type glyph and name, the title over two lines, and a
  one-line content preview. Cards are real HTML, so they are large click targets
  with hover and focus states; rows hold up to three cards and wrap into further
  rows. Relation labels appear only on the selected card's edges.
- **Right**: the details of whichever card is selected — title, type, relation,
  distance, requirement key, status, source document, tags, full body, and the
  structured `properties` of that node. This pane scrolls on its own.
- The board opens at 100% zoom (no auto-fit) and has − / + controls from 50% to
  160%.
- The dialog header carries a **关联距离 1–5** selector (default 2) that re-queries
  `get_requirement_context` at the chosen depth, so distance-3 and distance-4
  neighbours are reachable. MemLake itself caps `depth` at 5.
- Only the hub and the first 12 neighbours are drawn; a `显示更多` control reveals
  the rest and `只看前 12 个` collapses them again, falling back to the hub when
  the selected card would be hidden.
- The root card is selected when the dialog opens; `关闭`, `Esc`, or a click on
  the scrim closes it.

Requirements and assets both use `get_requirement_context` with the clicked node
as the root, so both sides show real knowledge-graph edges. When a node has no
neighbours the dialog falls back to that asset's own property and tag cards,
which are labelled 属性 and 标签 and are not knowledge-graph relations.

Node type is carried by a glyph, not colour: circle 需求, rounded rectangle
代码片段, diamond 方案, triangle 设计意图, square 踩坑.

## Ordering

The requirement list opens newest-first. `list_requirements` has no ordering
parameter, so the panel asks for the last page (`total - limit`) and walks
backwards, reversing each page locally. The toggle switches to oldest-first.

## Content length

MemLake returns a node's full body only when that node is the root of the query:
neighbours come back truncated to about 203 characters ending in `…`. Passing
the same id back as `requirement_id` makes it the root, so the dialog re-queries
every selected node that arrives near that limit — for requirements, code
snippets, solutions, design intents and pitfalls alike — and replaces the summary
with the full body. A node without a real id (an asset's property or tag card)
has no such query and keeps its short text.

The project selector inside the 需求 and 研发资产 tabs narrows browses and
searches to one project, and the result header always names the active scope.
All tabs stay mounted, so a search, an open detail and the scroll position
survive a tab switch.

## Roles

The panel reads its role from the connected Access Key and shapes itself around
it. The two roles land on different views:

| | `pm` | `dev` / `admin` |
| --- | --- | --- |
| Landing tab | **PM 工作台** | 概览 |
| Tab order | PM 工作台 · 需求 · 研发资产 · 技能文档 · 概览 | 概览 · 需求 · 研发资产 · 技能文档 |
| Subtitle | PM 工作台 · 需求、影响面与冲突 | 团队知识图谱 · 只读 |

**PM 工作台** is the PM-first view: a requirement-key lookup (`SYS-1836` →
`list_requirements(requirement_key=…)`), a three-figure summary (requirement
count, visible projects, current role), and the six newest requirements. Opening
any of them shows the same entity dialog.

The overview's **当前角色可用工具** section is built from MCP `tools/list`, which
the MemLake server filters by role — `dev` gets 11 tools, `pm` gets its own larger
set. Tools render as compact cards in a four-column grid: each card carries the
tool name, its parameter count and a two-line description; the full description
and parameter names appear as the card's tooltip. Only two rows (eight cards) are
shown until `展开全部` is used, so a long role tool list does not bury the page.
The list therefore follows whatever key is connected, with no per-role
hardcoding in the panel.

In the dialog the analysis section follows the role:

- `pm` — **PM 分析** with 影响面 (`analyze_impact_scope`) and 冲突检查
  (`check_requirement_conflicts`).
- `dev` / `admin` — **影响面分析** with 影响面 only. No PM wording and no conflict
  button appear.

The host also refuses `/dsh-memlake/api/conflicts/...` with `403` unless the
connected key is `pm`, so the rule does not depend on the browser hiding a
button.

PM write tools (`publish_requirement`, `publish_requirements`,
`validate_requirements`, `update_requirement_relations`, `update_requirements`,
`bind_requirement_to_project`, `update_node`) are deliberately not exposed: they
change the graph through the approval flow and belong to the agent, not a
read-only panel.

## Security

The routes are open to the local machine by default (`allowAnonymous: true`),
which keeps a fresh install working across clients — including desktop builds
whose fetches carry neither the injected page token nor `Sec-Fetch-Site`. Keep
DSH bound to the loopback address.

Setting `allowAnonymous: false` requires one of: the authenticated owner peer,
the page token injected into the Web index (`X-MemLake-Token`), or a same-origin
browser request. Anything else — a local script or another process — gets `403`.
Confirm your client sends at least one signal, or the panel itself will be
refused.

## System domains

`get_project_info` is called with both `include_scope_meta` (the caller's visible
domains) and `include_system_meta` (each project's membership, read from
`system_project`). The overview then nests projects under the domains they
belong to:

- a project mounted on several visible domains appears under each of them, and
  is counted in each;
- a project with no membership, or whose domains sit outside the caller's
  `system_scope`, falls into a `未挂载系统域` bucket instead of silently
  disappearing;
- a server without `include_system_meta` is detected by the absence of
  `system_ids`, and the overview falls back to a flat project grid.

## Configuration

The panel reuses the DSH MCP connection by default, so the Access Key lives in
one place. Resolution order for both `endpoint` and `accessKey`:

1. this plugin row's `endpoint` / `accessKey` (manual override)
2. the live `mcp-mem-lake` row from `configEditor` (`url` and
   `headers['X-MCP-Key']`)
3. `DSH_MEMLAKE_ENDPOINT` / `DSH_MEMLAKE_ACCESS_KEY`
4. built-in defaults

Leave `endpoint` and `accessKey` empty in the row to inherit the MCP connection;
fill either one to override just that field. The overview tab's connection card
reports which source is in use (`复用 DSH 的 MCP 配置` / `插件手动配置` /
`环境变量` / `内置默认`). `timeoutMs` defaults to 20000.

Rotating the key therefore only needs the `mcp-mem-lake` row to change; reload
the panel row (toggle it) to pick the new value up.

## Compatibility with newer MemLake builds

- Optional keys may be **absent** rather than `null` (`project`, `decision`,
  `created`, …). The panel treats absence as "not provided"; it never indexes
  those keys directly.
- The panel sends **no `fields` argument**, so the default shape is unchanged.
- `get_requirement_context` and `analyze_impact_scope` cap their results. The
  panel asks for the server maximum (`limit=200`, `max_items_per_section=100`);
  when `has_more`, `truncated_sections` or `remaining` still arrive, the dialog
  renders a notice naming what was dropped.
- PM keys gain `search_code_snippets`, so 研发资产 works for `pm` as well.
- A `read_only` key simply returns a smaller tool list; the panel only reads.

### Search recall

`search_similar_requirements` and `search_code_snippets` filter pure-vector hits
by `min_score` (default 0.5). Short CJK queries may have every candidate at
0.45–0.49, so the default search looks broken while the data is present. The
panel retries an empty search at `min_score` 0.3 and then 0, and surfaces which
threshold matched. `match_mode=any` on its own does not help here (measured).

## Limitations

- **Read-only.** Writing (`submit_dev_artifacts`, `update_node`,
  `bind_requirement_to_project`) is deliberately not exposed; those go through
  the approval flow and belong to the agent tools.
- **One identity, not switchable.** The panel uses the one Access Key in its
  configuration; MemLake refuses to serve another role's skill document
  (`无权读取其他角色技能`), so the role shown on the overview and Skills tabs is
  fixed by that key.
- **GET-only routes.** Resource-backed routes answer `GET` only, so searches
  carry their query in the URL rather than a request body.
- **No server-side search parallelism.** Each tab issues one MCP call per
  request; results are bounded by the tool's own `top_n` and `limit` caps.
- **Vector lag.** Newly submitted artifacts may be missing from search results
  until MemLake finishes generating embeddings; use a requirement's linked nodes
  to confirm a write instead.
- **Skill documents render as preformatted text**, not formatted Markdown.
- **The API routes are not behind the Web page's login** (see Security): they are
  served by `webServer.register` and rely on the owner peer, the injected page
  token, or the same-origin browser signal. Keep DSH bound to the loopback
  address and do not expose the port with `--host`.
- **Client changes need a page reload.** The browser keeps the module it already
  evaluated; refresh the page after editing `client.js`. Host changes need the
  plugin row toggled off and on (entry id `include:dsh-memlake-panel`).
