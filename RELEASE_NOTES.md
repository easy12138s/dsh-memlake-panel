# v0.1.0 — first public release

A read-only MemLake panel for DeepSeek Harness: browse the team knowledge graph
as a first-class sidebar panel instead of driving the agent tool by tool.

## Highlights

- **Overview** — connection state (role, skill version, endpoint/key source), the
  system domains your key can see with each domain's projects, and the exact
  tool catalog your role may call (`tools/list`, filtered server-side by MemLake).
- **Requirements** — newest-first paging, full-text search, and requirement-key
  lookup (`SYS-1836`).
- **Entity dialog** — hub-and-spoke cards: the node in the middle, neighbours
  above and below, relation labels on the selected edge, 1–5 distance selector.
  Selecting a node re-queries it as a root, so you get its **complete body**
  instead of the ~203-character summary MemLake returns for neighbours.
- **PM tooling** — a PM workbench (key lookup, counts, newest requirements) plus
  **影响面** (`analyze_impact_scope`) and **冲突检查**
  (`check_requirement_conflicts`) in the dialog. Non-PM keys get 影响面分析 only,
  and the host refuses `/dsh-memlake/api/conflicts/...` with `403`.
- **Role-aware shell** — the panel follows the key's role: `pm` lands on the
  workbench, `dev` lands on the overview; tabs and analysis sections differ.
- **Zero configuration** — the Access Key is reused from the profile's
  `mcp-mem-lake` row (`configEditor`), so rotating it for the agent rotates it
  for the panel. `endpoint` / `accessKey` can still be overridden per row.

## Install

```bash
git clone https://github.com/easy12138s/dsh-memlake-panel.git
```

Then **Plugins → Add plugin** and pick the cloned directory, or let the agent run
`plugin_manager` `install_bundle` with that path.

Requires DeepSeek Harness with the Web GUI and an `mcp-mem-lake` row in the
profile.

## Known limitations

- **Read-only.** Publishing requirements and submitting artifacts stay with the
  agent and MemLake's approval flow.
- **Routes are open to the local machine by default** (`allowAnonymous: true`).
  Keep DSH bound to `127.0.0.1`; setting it to `false` requires an owner peer, the
  injected page token, or a same-origin browser request — some desktop clients
  send none of these.
- **Neighbour bodies are truncated by MemLake** unless the node is the query
  root; the dialog re-queries on demand to work around that.
- **Skill documents** render as preformatted text, not formatted Markdown.
- The UI is Chinese-first (locale metadata is bilingual).

## License

MIT.
