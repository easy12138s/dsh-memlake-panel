/**
 * MemLake panel — Client half.
 *
 * Registers a first-level sidebar panel (`sidebar.panellist`) and its central
 * page (`main`, same key). All data comes from the Host half under
 * `/dsh-memlake/api`; the Access Key never reaches the browser.
 */
window.__ModuleLoader__.load({
  id: '@easy12138s/dsh-memlake-panel',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    let ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch {
      ReactDOM = null
    }

    const API = '/dsh-memlake/api'
    const PANEL_ID = 'memlake'
    const PAGE_SIZE = 20
    // MemLake truncates any node that is not the queried root to this length.
    const TRUNCATED_AT = 203

    const TOKEN = {
      bgBase: 'var(--dsw-alias-bg-base)',
      bgLayer1: 'var(--dsw-alias-bg-layer-1)',
      bgLayer2: 'var(--dsw-alias-bg-layer-2)',
      bgOverlay: 'var(--dsw-alias-bg-overlay)',
      borderL1: 'var(--dsw-alias-border-l1)',
      borderL2: 'var(--dsw-alias-border-l2)',
      brand: 'var(--dsw-alias-brand-primary)',
      labelPrimary: 'var(--dsw-alias-label-primary)',
      labelSecondary: 'var(--dsw-alias-label-secondary)',
      error: 'var(--dsw-alias-state-error-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
    }

    const NODE_LABEL = {
      Requirement: '需求',
      CodeSnippet: '代码片段',
      Solution: '方案',
      DesignIntent: '设计意图',
      Pitfall: '踩坑',
      Decision: '决策',
      ProjectProfile: '项目画像',
    }

    const EDGE_LABEL = {
      relates_to: '关联',
      implements: '实现',
      realized_by: '实现方案',
      embodies: '体现意图',
      described_by: '关联踩坑',
      depends_on: '依赖',
      references: '引用',
      traces_to: '追溯到',
      similar_to: '相似',
    }

    const PROPERTY_LABEL = {      version: '版本',
      approach: '做法',
      alternatives: '备选方案',
      rationale: '理由',
      trade_offs: '权衡',
      references: '参考',
      file_path: '文件',
      responsibility: '职责',
      language: '语言',
      signature: '签名',
      name: '名称',
      type: '类型',
      symptom: '症状',
      root_cause: '根因',
      solution: '解决方案',
      severity: '严重度',
    }

    // Where the Host took the endpoint and Access Key from (see /health).
    const SOURCE_LABEL = {
      'dsh-mcp': '复用 DSH 的 MCP 配置',
      'plugin-config': '插件手动配置',
      env: '环境变量',
      default: '内置默认',
      none: '未配置',
    }

    function nodeLabel(type) {
      return NODE_LABEL[type] || (type ? String(type) : '节点')
    }

    function edgeLabel(edge) {
      return EDGE_LABEL[edge] || (edge ? String(edge) : '关联')
    }

    function edgeList(value) {
      if (value === undefined || value === null || value === '') return []
      return [].concat(value).map(String).filter(Boolean)
    }

    function looksTruncated(text) {
      if (typeof text !== 'string') return false
      const trimmed = text.trimEnd()
      return trimmed.endsWith('…') || trimmed.endsWith('...')
    }

    /* ------------------------------------------------------------------ data */

    function pageToken() {
      return typeof window !== 'undefined' && typeof window.__DSH_MEMLAKE_TOKEN__ === 'string'
        ? window.__DSH_MEMLAKE_TOKEN__
        : ''
    }

    async function requestJSON(path) {
      const headers = { Accept: 'application/json' }
      const token = pageToken()
      if (token) headers['X-MemLake-Token'] = token
      const response = await fetch(API + path, {
        credentials: 'same-origin',
        headers: headers,
      })
      const text = await response.text()
      let body
      try {
        body = text ? JSON.parse(text) : {}
      } catch {
        body = { error: text.slice(0, 400) }
      }
      if (!response.ok) throw new Error((body && body.error) || 'HTTP ' + response.status)
      return body
    }

    function describeError(error) {
      const raw = String((error && error.message) || error)
      if (/Failed to fetch|NetworkError|ECONNREFUSED|load failed/i.test(raw)) {
        return { message: '连不上 DSH 的 Host 服务，面板可能已经停止。', raw }
      }
      if (/timed out|timeout/i.test(raw)) {
        return { message: 'MemLake 响应超时，稍后重试即可。', raw }
      }
      if (/无权|未认证|Access Key/i.test(raw)) {
        return { message: 'MemLake 拒绝了这次请求。', raw }
      }
      if (/^MemLake HTTP \d{3}/.test(raw)) {
        return { message: 'MemLake 服务返回了错误，请重试。', raw }
      }
      return { message: raw, raw }
    }

    function propertyOf(node, key) {
      if (!node) return undefined
      if (node[key] !== undefined && node[key] !== null && node[key] !== '') return node[key]
      const properties = node.properties
      if (properties && typeof properties === 'object') {
        const value = properties[key]
        if (value !== undefined && value !== null && value !== '') return value
      }
      return undefined
    }

    function unwrap(item) {
      const node = item && item.node ? item.node : item
      return node || {}
    }

    function stringifyValue(value) {
      if (value === null || value === undefined) return ''
      if (typeof value === 'string') return value
      if (typeof value === 'number' || typeof value === 'boolean') return String(value)
      if (Array.isArray(value)) return value.map(stringifyValue).filter(Boolean).join('、')
      try {
        return JSON.stringify(value)
      } catch {
        return String(value)
      }
    }

    function searchRows(body) {
      const list = body && Array.isArray(body.fused) ? body.fused : []
      return list.map(function (item) {
        const node = unwrap(item)
        return {
          id: String(node.node_id || node.requirement_id || node.id || ''),
          title: String(node.title || '未命名'),
          content: node.content ? String(node.content) : '',
          type: String(node.node_type || node.type || ''),
          module: propertyOf(node, 'module'),
          priority: propertyOf(node, 'priority'),
          key: propertyOf(node, 'requirement_key'),
          filePath: propertyOf(node, 'file_path'),
          score: typeof item.score === 'number' ? item.score : null,
          raw: node,
          tags: Array.isArray(node.tags) ? node.tags : [],
        }
      }).filter(function (row) { return row.id !== '' })
    }

    // Both search tools drop pure-vector hits below `min_score` (default 0.5).
    // CJK queries whose best candidates score just under that cap come back
    // empty, so a zero-result search is retried with lower thresholds.
    const SEARCH_MIN_SCORES = [null, 0.3, 0]

    async function searchWithFallback(buildPath) {
      let rows = []
      let body = null
      let usedThreshold = null
      for (const threshold of SEARCH_MIN_SCORES) {
        body = await requestJSON(buildPath(threshold))
        rows = searchRows(body)
        if (rows.length > 0) { usedThreshold = threshold; break }
      }
      return { rows: rows, body: body, usedThreshold: usedThreshold }
    }

    function browseRows(body, reversed) {
      const list = body && Array.isArray(body.items) ? body.items.slice() : []
      if (reversed) list.reverse()
      return list.map(function (item) {
        return {
          id: String(item.node_id || ''),
          title: String(item.title || '未命名'),
          content: item.content ? String(item.content) : '',
          type: 'Requirement',
          module: item.module,
          priority: item.priority,
          key: item.requirement_key,
          filePath: undefined,
          score: null,
          raw: item,
          tags: Array.isArray(item.tags) ? item.tags : [],
        }
      }).filter(function (row) { return row.id !== '' })
    }

    /* ---------------------------------------------------------------- styles */

    const S = {
      page: {
        height: '100%',
        maxHeight: '100%',
        overflowY: 'auto',
        boxSizing: 'border-box',
        padding: '20px 24px 48px',
        background: TOKEN.bgBase,
        color: TOKEN.labelPrimary,
        fontFamily: 'inherit',
        fontSize: 13,
        lineHeight: 1.6,
      },
      header: { display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 4 },
      title: { fontSize: 18, fontWeight: 600, margin: 0, lineHeight: 1.4 },
      purpose: { fontSize: 12, color: TOKEN.labelSecondary },
      dot: { width: 7, height: 7, borderRadius: '50%', display: 'inline-block' },
      tabs: { display: 'flex', gap: 2, margin: '16px 0 16px', borderBottom: '1px solid ' + TOKEN.borderL1 },
      card: {
        border: '1px solid ' + TOKEN.borderL1,
        borderRadius: 8,
        padding: 16,
        background: TOKEN.bgLayer1,
        marginBottom: 12,
      },
      button: {
        height: 32,
        border: '1px solid ' + TOKEN.borderL2,
        background: TOKEN.bgLayer1,
        color: TOKEN.labelPrimary,
        borderRadius: 6,
        padding: '0 12px',
        fontSize: 12,
        fontFamily: 'inherit',
        cursor: 'pointer',
      },
      buttonQuiet: {
        height: 28,
        border: '1px solid transparent',
        background: 'transparent',
        color: TOKEN.labelSecondary,
        borderRadius: 6,
        padding: '0 8px',
        fontSize: 12,
        fontFamily: 'inherit',
        cursor: 'pointer',
      },
      input: {
        flex: 1,
        minWidth: 180,
        height: 32,
        boxSizing: 'border-box',
        border: '1px solid ' + TOKEN.borderL2,
        background: TOKEN.bgLayer1,
        color: TOKEN.labelPrimary,
        borderRadius: 6,
        padding: '0 10px',
        fontSize: 13,
        fontFamily: 'inherit',
      },
      select: {
        height: 32,
        boxSizing: 'border-box',
        border: '1px solid ' + TOKEN.borderL2,
        background: TOKEN.bgLayer1,
        color: TOKEN.labelPrimary,
        borderRadius: 6,
        padding: '0 8px',
        fontSize: 12,
        fontFamily: 'inherit',
        maxWidth: 320,
      },
      toolbar: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' },
      metaLine: { fontSize: 12, color: TOKEN.labelSecondary, marginBottom: 10 },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 },
      rowButton: {
        border: '1px solid ' + TOKEN.borderL1,
        borderRadius: 6,
        padding: '10px 12px',
        background: TOKEN.bgLayer1,
        marginBottom: 8,
        textAlign: 'left',
        width: '100%',
        boxSizing: 'border-box',
        fontFamily: 'inherit',
        color: 'inherit',
        fontSize: 13,
        cursor: 'pointer',
      },
      rowTitle: { fontSize: 13, fontWeight: 500 },
      chipRow: { marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 4 },
      chip: {
        display: 'inline-block',
        fontSize: 11,
        lineHeight: '18px',
        padding: '0 7px',
        borderRadius: 9,
        border: '1px solid ' + TOKEN.borderL2,
        color: TOKEN.labelSecondary,
      },
      chipBrand: {
        display: 'inline-block',
        fontSize: 11,
        lineHeight: '18px',
        padding: '0 7px',
        borderRadius: 9,
        border: '1px solid ' + TOKEN.brand,
        color: TOKEN.brand,
      },
      muted: { color: TOKEN.labelSecondary, fontSize: 12 },
      preview: {
        marginTop: 6,
        fontSize: 12,
        color: TOKEN.labelSecondary,
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
        whiteSpace: 'normal',
        wordBreak: 'break-word',
      },
      body: {
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        fontSize: 13,
        lineHeight: 1.7,
        margin: 0,
        fontFamily: 'inherit',
      },
      code: {
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        fontSize: 12,
        lineHeight: 1.6,
        background: TOKEN.bgLayer2,
        border: '1px solid ' + TOKEN.borderL1,
        borderRadius: 6,
        padding: 12,
        margin: 0,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      },
      errorBox: {
        border: '1px solid ' + TOKEN.error,
        borderRadius: 6,
        padding: '10px 12px',
        marginBottom: 12,
        fontSize: 12,
      },
      sectionTitle: { fontSize: 12, fontWeight: 600, color: TOKEN.labelSecondary, margin: '16px 0 8px' },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11, color: TOKEN.labelSecondary },
      actions: { display: 'flex', gap: 8, alignItems: 'center' },
      spacer: { flex: 1 },
      notice: {
        border: '1px solid ' + TOKEN.borderL1,
        background: TOKEN.bgLayer2,
        borderRadius: 6,
        padding: '8px 10px',
        fontSize: 11,
        color: TOKEN.labelSecondary,
        marginBottom: 10,
      },
    }

    /* ------------------------------------------------------------- primitives */

    function Tab(props) {
      const active = props.active
      return h('button', {
        type: 'button',
        onClick: props.onClick,
        style: {
          height: 34,
          border: 'none',
          borderBottom: '2px solid ' + (active ? TOKEN.brand : 'transparent'),
          background: 'transparent',
          color: active ? TOKEN.labelPrimary : TOKEN.labelSecondary,
          padding: '0 12px',
          fontSize: 13,
          fontWeight: active ? 600 : 400,
          cursor: 'pointer',
          fontFamily: 'inherit',
        },
      }, props.children)
    }

    function Chip(props) {
      return h('span', { style: props.tone === 'brand' ? S.chipBrand : S.chip }, props.children)
    }

    function ErrorBox(props) {
      const [open, setOpen] = React.useState(false)
      if (!props.error) return null
      const error = props.error
      return h('div', { style: S.errorBox },
        h('div', { style: S.actions },
          h('span', { style: { color: TOKEN.error, flex: 1 } }, error.message),
          props.onRetry ? h('button', { type: 'button', style: S.buttonQuiet, onClick: props.onRetry }, '重试') : null,
          error.raw && error.raw !== error.message
            ? h('button', { type: 'button', style: S.buttonQuiet, onClick: function () { setOpen(!open) } },
                open ? '收起详情' : '详情')
            : null,
        ),
        open && error.raw ? h('div', { style: Object.assign({}, S.mono, { marginTop: 6, whiteSpace: 'pre-wrap' }) }, error.raw) : null,
      )
    }

    function Loading(props) {
      return h('div', { style: { padding: '12px 0', color: TOKEN.labelSecondary, fontSize: 12 } }, props.label || '加载中…')
    }

    function Empty(props) {
      return h('div', { style: { padding: '16px 0', color: TOKEN.labelSecondary, fontSize: 12 } }, props.children)
    }

    function RowButton(props) {
      const attrs = { style: S.rowButton, onClick: props.onClick, title: props.title }
      attrs.role = 'button'
      attrs.tabIndex = 0
      attrs.onKeyDown = function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          props.onClick(event)
        }
      }
      return h('div', attrs, props.children)
    }

    /* ------------------------------------------------------------------ graph */

    /* ---------------------------------------------------------------- board */

    const CARD_W = 190
    const CARD_H = 84
    const GAP_X = 16
    const GAP_Y = 30
    const BOARD_PAD = 32
    const ROW_CAPACITY = 3
    // Neighbours shown before the user asks for the rest.
    const NEIGHBOUR_LIMIT = 12

    /**
     * A node queried as the root of `get_requirement_context` comes back with
     * its full body and its real neighbours — true for code snippets, solutions,
     * intents and pitfalls too, not only for requirements.
     */
    function buildContextGraph(context) {
      const root = (context && context.requirement) || {}
      const related = Array.isArray(context && context.related_nodes) ? context.related_nodes : []
      const nodes = [{
        id: String(root.node_id || 'root'),
        realId: String(root.node_id || ''),
        title: String(root.title || '未命名'),
        type: String(root.type || root.node_type || 'Requirement'),
        depth: 0,
        edges: [],
        rootIsFull: true,
        node: root,
      }]
      for (const item of related) {
        nodes.push({
          id: String(item.node_id || Math.random()),
          realId: String(item.node_id || ''),
          title: String(item.title || '未命名'),
          type: String(item.node_type || item.type || 'other'),
          depth: Number(item.depth) || 1,
          edges: edgeList(item.edge_type),
          rootIsFull: false,
          node: item,
        })
      }
      // Newer MemLake reports server-side truncation on graph-shaped results;
      // older servers omit these keys entirely, so everything stays optional.
      const meta = {
        returned: Number(context && context.returned) || null,
        total: Number(context && context.total) || null,
        hasMore: !!(context && context.has_more === true),
        remaining: Number(context && context.remaining) || null,
        truncatedSections: Array.isArray(context && context.truncated_sections)
          ? context.truncated_sections.map(String)
          : [],
      }
      return { nodes: nodes, rootId: nodes[0].id, kind: 'context', meta: meta }
    }

    /**
     * Fallback when a node cannot be re-queried as a root: show what the search
     * hit carried — its own properties and tags — as satellite cards.
     */
    /** One-line description of a server-side truncation, or '' when complete. */
    function truncationText(meta) {
      if (!meta) return ''
      const parts = []
      if (meta.total !== null && meta.returned !== null && meta.total > meta.returned) {
        parts.push('共 ' + meta.total + ' 个关联节点，本次返回 ' + meta.returned)
      } else if (meta.returned !== null) {
        parts.push('本次返回 ' + meta.returned + ' 个关联节点')
      }
      if (meta.remaining) parts.push('还有 ' + meta.remaining + ' 个未返回')
      else if (meta.hasMore) parts.push('服务端还有更多结果未返回')
      if (meta.truncatedSections && meta.truncatedSections.length > 0) {
        parts.push('被截断的分段：' + meta.truncatedSections.join('、'))
      }
      if (parts.length === 0) return ''
      return parts.join(' · ') + '。需要全量时请提高服务端上限或分页获取。'
    }

    function buildAssetFallbackGraph(row) {
      const raw = row.raw || {}
      const properties = raw.properties && typeof raw.properties === 'object' ? raw.properties : {}
      const nodes = [{
        id: 'root',
        realId: String(raw.node_id || ''),
        title: row.title,
        type: row.type || 'Asset',
        depth: 0,
        edges: [],
        rootIsFull: false,
        node: raw,
      }]
      Object.keys(properties).forEach(function (key) {
        const value = stringifyValue(properties[key])
        if (!value || value.length > 400) return
        nodes.push({
          id: 'prop:' + key,
          realId: '',
          title: PROPERTY_LABEL[key] || key,
          type: '属性',
          depth: 1,
          edges: ['属性'],
          rootIsFull: false,
          node: { title: PROPERTY_LABEL[key] || key, content: value, node_type: '属性' },
        })
      })
      ;(Array.isArray(raw.tags) ? raw.tags : []).forEach(function (tag) {
        nodes.push({
          id: 'tag:' + tag,
          realId: '',
          title: '#' + tag,
          type: '标签',
          depth: 1,
          edges: ['标签'],
          rootIsFull: false,
          node: { title: String(tag), content: '', node_type: '标签' },
        })
      })
      return { nodes: nodes, rootId: 'root', kind: 'asset' }
    }

    /**
     * Hub-and-spoke board: the queried node sits in the middle and its
     * neighbours are stacked in rows above and below it, shallowest rows
     * nearest the hub, so the graph reads top-to-bottom instead of
     * left-to-right.
     */
    function layoutBoard(nodes) {
      const root = nodes.filter(function (node) { return node.depth === 0 })[0] || nodes[0]
      const others = nodes
        .filter(function (node) { return node.id !== root.id })
        .slice()
        .sort(function (a, b) { return (a.depth || 1) - (b.depth || 1) })

      const top = []
      const bottom = []
      others.forEach(function (node, index) {
        if (index % 2 === 0) top.push(node)
        else bottom.push(node)
      })

      const toRows = function (list) {
        const rows = []
        for (let index = 0; index < list.length; index += ROW_CAPACITY) {
          rows.push(list.slice(index, index + ROW_CAPACITY))
        }
        return rows
      }
      const topRows = toRows(top)
      const bottomRows = toRows(bottom)

      let widest = 1
      topRows.concat(bottomRows).forEach(function (row) {
        widest = Math.max(widest, row.length)
      })

      const columns = Math.max(1, widest)
      const width = BOARD_PAD * 2 + columns * CARD_W + Math.max(0, columns - 1) * GAP_X
      const rowSpan = CARD_H + GAP_Y
      const rootY = BOARD_PAD + topRows.length * rowSpan
      const height = rootY + CARD_H + bottomRows.length * rowSpan + BOARD_PAD

      const positions = new Map()
      const centerRow = function (count) {
        const rowWidth = count * CARD_W + Math.max(0, count - 1) * GAP_X
        return (width - rowWidth) / 2
      }

      topRows.forEach(function (row, index) {
        let x = centerRow(row.length)
        const y = rootY - CARD_H - GAP_Y - index * rowSpan
        row.forEach(function (node) {
          positions.set(node.id, { x: x, y: y, side: 'top' })
          x += CARD_W + GAP_X
        })
      })

      bottomRows.forEach(function (row, index) {
        let x = centerRow(row.length)
        const y = rootY + CARD_H + GAP_Y + index * rowSpan
        row.forEach(function (node) {
          positions.set(node.id, { x: x, y: y, side: 'bottom' })
          x += CARD_W + GAP_X
        })
      })

      positions.set(root.id, { x: (width - CARD_W) / 2, y: rootY, side: 'root' })

      return { positions: positions, width: width, height: height, rootId: root.id }
    }

    function previewOf(node) {
      const raw = node.node || {}
      const content = typeof raw.content === 'string' ? raw.content : ''
      const firstLine = content.split(/\r?\n/).filter(function (line) { return line.trim() !== '' })[0] || ''
      if (firstLine) return firstLine.replace(/\s+/g, ' ').slice(0, 46)
      return node.edges.map(edgeLabel).join(' / ')
    }

    /** Small glyph that carries the node type, drawn with theme tokens only. */
    function TypeGlyph(props) {
      const size = props.size || 13
      const stroke = props.color || TOKEN.labelSecondary
      const common = { fill: 'none', stroke: stroke, strokeWidth: 1.3 }
      let shape
      switch (props.type) {
        case 'Requirement':
          shape = h('circle', Object.assign({ cx: 6.5, cy: 6.5, r: 4.6 }, common))
          break
        case 'CodeSnippet':
          shape = h('rect', Object.assign({ x: 2, y: 3.2, width: 9, height: 6.6, rx: 1.5 }, common))
          break
        case 'Solution':
          shape = h('polygon', Object.assign({ points: '6.5,1.6 11.4,6.5 6.5,11.4 1.6,6.5' }, common))
          break
        case 'DesignIntent':
          shape = h('polygon', Object.assign({ points: '6.5,1.8 11.5,10.6 1.5,10.6' }, common))
          break
        case 'Pitfall':
          shape = h('rect', Object.assign({ x: 2.4, y: 2.4, width: 8.2, height: 8.2, rx: 1 }, common))
          break
        case '属性':
          shape = h('circle', Object.assign({ cx: 6.5, cy: 6.5, r: 3.4 }, common))
          break
        case '标签':
          shape = h('rect', Object.assign({ x: 2, y: 4, width: 9, height: 5, rx: 2.5 }, common))
          break
        default:
          shape = h('circle', Object.assign({ cx: 6.5, cy: 6.5, r: 4 }, common))
      }
      return h('svg', { width: size, height: size, viewBox: '0 0 13 13', 'aria-hidden': true, style: { flex: '0 0 auto' } }, shape)
    }

    function NodeCard(props) {
      const node = props.node
      const selected = props.selected
      const hovered = props.hovered
      return h('div', {
        key: node.id,
        role: 'button',
        tabIndex: 0,
        title: node.title,
        onClick: function () { props.onSelect(node.id) },
        onKeyDown: function (event) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            props.onSelect(node.id)
          }
        },
        onMouseEnter: function () { props.onHover(node.id) },
        onMouseLeave: function () { props.onHover('') },
        style: {
          position: 'absolute',
          left: props.x,
          top: props.y,
          width: CARD_W,
          height: CARD_H,
          boxSizing: 'border-box',
          padding: '9px 11px',
          borderRadius: 8,
          border: (selected ? 2 : 1) + 'px solid ' + (selected ? TOKEN.brand : (hovered ? TOKEN.brand : TOKEN.borderL2)),
          background: selected || hovered ? TOKEN.bgLayer2 : TOKEN.bgLayer1,
          color: TOKEN.labelPrimary,
          cursor: 'pointer',
          overflow: 'hidden',
          fontFamily: 'inherit',
          outline: 'none',
          transition: 'background 120ms ease, border-color 120ms ease',
        },
      },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
          h(TypeGlyph, { type: node.type, color: selected ? TOKEN.brand : TOKEN.labelSecondary }),
          h('span', { style: { fontSize: 11, color: selected ? TOKEN.brand : TOKEN.labelSecondary } }, nodeLabel(node.type)),
          node.depth > 0
            ? h('span', { style: { marginLeft: 'auto', fontSize: 10, color: TOKEN.labelSecondary } }, '距离 ' + node.depth)
            : null,
        ),
        h('div', {
          style: {
            marginTop: 4,
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1.35,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          },
        }, node.title),
        h('div', {
          style: {
            marginTop: 3,
            fontSize: 11,
            color: TOKEN.labelSecondary,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          },
        }, previewOf(node)),
      )
    }

    function GraphLegend() {
      const items = ['Requirement', 'CodeSnippet', 'Solution', 'DesignIntent', 'Pitfall']
      return h('div', {
        style: {
          display: 'flex',
          gap: 16,
          flexWrap: 'wrap',
          padding: '9px 16px',
          borderTop: '1px solid ' + TOKEN.borderL1,
          color: TOKEN.labelSecondary,
          fontSize: 11,
        },
      }, items.map(function (type) {
        return h('span', { key: type, style: { display: 'inline-flex', alignItems: 'center', gap: 5 } },
          h(TypeGlyph, { type: type, size: 12 }),
          nodeLabel(type),
        )
      }))
    }

    function GraphBoard(props) {
      const nodes = props.nodes
      const layout = React.useMemo(function () { return layoutBoard(nodes) }, [nodes])
      const [zoom, setZoom] = React.useState(1)
      const [hovered, setHovered] = React.useState('')
      const selected = nodes.filter(function (node) { return node.id === props.selectedId })[0] || null
      const rootPosition = layout.positions.get(layout.rootId) || { x: 0, y: 0 }
      const rootCenterX = rootPosition.x + CARD_W / 2

      const edges = nodes.filter(function (node) { return node.id !== layout.rootId }).map(function (node) {
        const to = layout.positions.get(node.id)
        if (!to) return null
        const targetX = to.x + CARD_W / 2
        const isTop = to.side === 'top'
        const y1 = isTop ? rootPosition.y : rootPosition.y + CARD_H
        const y2 = isTop ? to.y + CARD_H : to.y
        const startBend = isTop ? y1 - 34 : y1 + 34
        const endBend = isTop ? y2 + 34 : y2 - 34
        return {
          node: node,
          d: 'M ' + rootCenterX + ' ' + y1
            + ' C ' + rootCenterX + ' ' + startBend
            + ', ' + targetX + ' ' + endBend
            + ', ' + targetX + ' ' + y2,
          midX: (rootCenterX + targetX) / 2,
          midY: (y1 + y2) / 2,
        }
      }).filter(Boolean)

      const control = {
        border: '1px solid ' + TOKEN.borderL2,
        background: TOKEN.bgLayer1,
        color: TOKEN.labelPrimary,
        borderRadius: 6,
        width: 26,
        height: 24,
        fontSize: 13,
        lineHeight: '22px',
        textAlign: 'center',
        cursor: 'pointer',
        fontFamily: 'inherit',
        padding: 0,
      }

      return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 } },
        h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 14px',
            borderBottom: '1px solid ' + TOKEN.borderL1,
            fontSize: 11,
            color: TOKEN.labelSecondary,
          },
        },
          h('span', null, '关系图 · ' + nodes.length + ' 个节点'),
          h('span', { style: { flex: 1 } }),
          h('button', {
            type: 'button', style: control, title: '缩小',
            onClick: function () { setZoom(function (value) { return Math.max(0.5, Math.round((value - 0.1) * 10) / 10) }) },
          }, '−'),
          h('span', { style: { width: 40, textAlign: 'center' } }, Math.round(zoom * 100) + '%'),
          h('button', {
            type: 'button', style: control, title: '放大',
            onClick: function () { setZoom(function (value) { return Math.min(1.6, Math.round((value + 0.1) * 10) / 10) }) },
          }, '+'),
          props.hiddenCount > 0
            ? h('button', {
                type: 'button',
                style: Object.assign({}, control, { width: 'auto', padding: '0 10px' }),
                onClick: props.onToggleAll,
              }, props.showAll ? '只看前 ' + NEIGHBOUR_LIMIT + ' 个' : '显示更多（还有 ' + props.hiddenCount + ' 个）')
            : null,
        ),
        h('div', {
          style: {
            flex: 1,
            minHeight: 0,
            overflow: 'auto',
            padding: 14,
            boxSizing: 'border-box',
            background: TOKEN.bgBase,
          },
        },
          h('div', { style: { position: 'relative', width: layout.width * zoom, height: layout.height * zoom } },
            h('div', {
              style: {
                position: 'relative',
                width: layout.width,
                height: layout.height,
                transform: 'scale(' + zoom + ')',
                transformOrigin: 'top left',
              },
            },
              h('svg', {
                width: layout.width,
                height: layout.height,
                style: { position: 'absolute', left: 0, top: 0, pointerEvents: 'none' },
                'aria-hidden': true,
              },
                edges.map(function (edge) {
                  const isSelected = selected && selected.id === edge.node.id
                  const dim = selected !== null && !isSelected
                  return h('path', {
                    key: 'edge-' + edge.node.id,
                    d: edge.d,
                    fill: 'none',
                    stroke: isSelected ? TOKEN.brand : TOKEN.borderL2,
                    strokeWidth: isSelected ? 2 : 1.2,
                    strokeOpacity: dim ? 0.45 : 0.9,
                    strokeDasharray: (edge.node.depth || 1) > 1 ? '4 5' : undefined,
                  })
                }),
                edges.map(function (edge) {
                  if (!selected || selected.id !== edge.node.id) return null
                  const label = edge.node.edges.map(edgeLabel).join(' / ')
                  if (!label) return null
                  return h('text', {
                    key: 'edge-label-' + edge.node.id,
                    x: edge.midX + 8,
                    y: edge.midY,
                    textAnchor: 'start',
                    fontSize: 10,
                    fill: TOKEN.brand,
                    stroke: TOKEN.bgBase,
                    strokeWidth: 3,
                    paintOrder: 'stroke',
                  }, label)
                }),
              ),
              nodes.map(function (node) {
                const position = layout.positions.get(node.id)
                if (!position) return null
                return h(NodeCard, {
                  key: node.id,
                  node: node,
                  x: position.x,
                  y: position.y,
                  selected: node.id === props.selectedId,
                  hovered: hovered === node.id,
                  onSelect: props.onSelect,
                  onHover: setHovered,
                })
              }),
            ),
          ),
        ),
        h(GraphLegend),
      )
    }

    function AnalysisResult(props) {
      const analysis = props.analysis
      if (analysis.loading) return h(Loading, { label: '分析中…' })
      if (analysis.error) return h(ErrorBox, { error: analysis.error })

      const data = analysis.data || {}
      if (analysis.kind === 'impact') {
        const groups = [
          ['codes', '代码片段'],
          ['solutions', '方案'],
          ['design_intents', '设计意图'],
          ['pitfalls', '踩坑'],
          ['dependencies', '依赖需求'],
        ]
        const total = groups.reduce(function (sum, group) {
          const list = Array.isArray(data[group[0]]) ? data[group[0]] : []
          return sum + list.length
        }, 0)

        // Newer MemLake caps each section and reports what it dropped.
        const truncatedSections = Array.isArray(data.truncated_sections)
          ? data.truncated_sections.map(String)
          : []
        const remaining = Number(data.remaining) || 0
        const noticeParts = []
        if (remaining > 0) noticeParts.push('还有 ' + remaining + ' 个未返回')
        if (data.has_more === true) noticeParts.push('服务端还有更多结果')
        if (truncatedSections.length > 0) noticeParts.push('被截断的分段：' + truncatedSections.join('、'))
        const notice = noticeParts.length > 0
          ? h('div', { style: S.notice }, noticeParts.join(' · ') + '。需要全量时请提高分段上限。')
          : null

        if (total === 0 && !notice) return h(Empty, null, '没有查到下游影响节点。')
        return h('div', null,
          notice,
          total === 0 ? h(Empty, null, '没有查到下游影响节点。') : null,
          groups.map(function (group) {
            const list = Array.isArray(data[group[0]]) ? data[group[0]] : []
            if (list.length === 0) return null
            return h('div', { key: group[0], style: { marginBottom: 10 } },
              h('div', { style: S.muted }, group[1] + '（' + list.length + '）'),
              list.map(function (item, index) {
                const detail = item && item.properties ? item.properties : {}
                return h('div', {
                  key: String(detail.id || index),
                  style: { fontSize: 12, padding: '2px 0', wordBreak: 'break-word' },
                }, String(detail.title || item.label || '未命名'))
              }),
            )
          }),
        )
      }

      const conflicts = Array.isArray(data.conflicts) ? data.conflicts : []
      if (!data.has_conflict || conflicts.length === 0) return h(Empty, null, '没有查到冲突需求。')
      const suggestion = data.suggestion
      const suggestionText = typeof suggestion === 'string'
        ? suggestion
        : (suggestion ? stringifyValue(suggestion) : '')

      return h('div', null,
        h('div', { style: S.muted }, '发现 ' + conflicts.length + ' 条高相似需求'),
        conflicts.map(function (item, index) {
          const properties = item.properties || {}
          const meta = [
            properties.requirement_key ? String(properties.requirement_key) : '',
            typeof item.score === 'number' ? '相似度 ' + item.score.toFixed(2) : '',
          ].filter(Boolean).join(' · ')
          return h('div', {
            key: String(item.node_id || index),
            style: { padding: '4px 0', borderTop: '1px solid ' + TOKEN.borderL1 },
          },
            h('div', { style: { fontSize: 12, wordBreak: 'break-word' } }, String(item.title || '未命名')),
            meta ? h('div', { style: S.muted }, meta) : null,
          )
        }),
        suggestionText ? h('div', { style: S.notice }, suggestionText) : null,
      )
    }

    function NodeDetail(props) {
      const node = props.node
      if (!node) return h(Empty, null, '在图里点一个节点查看详情。')
      const raw = node.node || {}
      const chips = []
      chips.push(h(Chip, { key: 'type', tone: 'brand' }, nodeLabel(node.type)))
      if (node.depth > 0) chips.push(h(Chip, { key: 'depth' }, '距离 ' + node.depth))
      node.edges.forEach(function (edge) {
        chips.push(h(Chip, { key: 'edge-' + edge }, edgeLabel(edge)))
      })
      if (propertyOf(raw, 'requirement_key')) chips.push(h(Chip, { key: 'rk' }, String(propertyOf(raw, 'requirement_key'))))
      if (propertyOf(raw, 'status')) chips.push(h(Chip, { key: 'st' }, String(propertyOf(raw, 'status'))))

      const properties = raw.properties && typeof raw.properties === 'object' ? raw.properties : {}
      const propertyRows = Object.keys(properties).map(function (key) {
        const value = stringifyValue(properties[key])
        if (!value) return null
        return h('div', { key: key, style: { marginBottom: 10 } },
          h('div', { style: S.muted }, PROPERTY_LABEL[key] || key),
          h('div', { style: { fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, value),
        )
      }).filter(Boolean)

      const tags = Array.isArray(raw.tags) ? raw.tags : []
      const rawContent = typeof raw.content === 'string' ? raw.content : ''
      const fetched = typeof props.text === 'string' && props.text !== '' ? props.text : undefined
      const text = fetched !== undefined ? fetched : rawContent
      const truncated = looksTruncated(text)
      const isPm = props.role === 'pm'
      const canAnalyze = node.type === 'Requirement' && !!node.realId

      let analysisSection = null
      if (canAnalyze) {
        analysisSection = h('div', null,
          h('div', { style: S.sectionTitle }, isPm ? 'PM 分析' : '影响面分析'),
          h('div', { style: S.actions },
            h('button', {
              type: 'button',
              style: S.button,
              onClick: function () { props.onAnalyze('impact') },
            }, '影响面'),
            isPm
              ? h('button', {
                  type: 'button',
                  style: S.button,
                  onClick: function () { props.onAnalyze('conflicts') },
                }, '冲突检查')
              : null,
          ),
          props.analysis ? h(AnalysisResult, { analysis: props.analysis }) : null,
        )
      }

      return h('div', null,
        h('div', { style: { fontSize: 14, fontWeight: 600, marginBottom: 8 } }, String(raw.title || node.title || '未命名')),
        h('div', { style: S.chipRow }, chips),
        propertyOf(raw, 'source_doc')
          ? h('div', { style: Object.assign({}, S.mono, { margin: '10px 0', wordBreak: 'break-all' }) }, String(propertyOf(raw, 'source_doc')))
          : null,
        tags.length > 0
          ? h('div', { style: Object.assign({}, S.chipRow, { marginBottom: 12 }) },
              tags.map(function (tag) { return h(Chip, { key: String(tag) }, '#' + String(tag)) }))
          : null,
        props.loadingFull ? h(Loading, { label: '正在取完整正文…' }) : null,
        truncated && !props.loadingFull && node.realId
          ? h('div', { style: S.notice }, '完整正文获取失败，下面是 MemLake 返回的摘要。')
          : null,
        truncated && !props.loadingFull && !node.realId
          ? h('div', { style: S.notice },
              'MemLake 只返回了这个节点的摘要（前 ' + TRUNCATED_AT + ' 字符）。')
          : null,
        text
          ? h('div', { style: { margin: '4px 0 12px' } }, h('div', { style: S.body }, text))
          : h(Empty, null, '这个节点没有正文。'),
        propertyRows.length > 0 ? h('div', { style: S.sectionTitle }, '结构化属性') : null,
        propertyRows,
        analysisSection,
      )
    }

    function EntityModal(props) {
      const graph = props.graph
      const [selectedId, setSelectedId] = React.useState(graph ? graph.rootId : '')
      const [showAll, setShowAll] = React.useState(false)
      const [fullText, setFullText] = React.useState({})
      const [loadingFull, setLoadingFull] = React.useState('')
      const [analysis, setAnalysis] = React.useState(null)
      const overlayRef = React.useRef(null)
      const closeRef = React.useRef(null)
      const onCloseRef = React.useRef(props.onClose)
      onCloseRef.current = props.onClose

      React.useEffect(function () {
        setSelectedId(graph ? graph.rootId : '')
      }, [graph])

      React.useEffect(function () {
        function onKeyDown(event) {
          if (event.key === 'Escape') onCloseRef.current()
        }
        document.addEventListener('keydown', onKeyDown)
        if (closeRef.current && closeRef.current.focus) closeRef.current.focus()
        return function () { document.removeEventListener('keydown', onKeyDown) }
      }, [])

      const selected = graph
        ? graph.nodes.filter(function (node) { return node.id === selectedId })[0] || null
        : null

      React.useEffect(function () { setAnalysis(null) }, [selectedId])

      // PM-only tooling rides on the same selected node: impact scope for every
      // role, conflict detection only where the key is allowed to ask for it.
      const runAnalysis = React.useCallback(function (kind) {
        if (!selected || !selected.realId) return
        const realId = selected.realId
        setAnalysis({ kind: kind, loading: true, error: null, data: null })
        const path = kind === 'impact'
          ? '/impact/' + realId + '?max_depth=3&max_items=100'
          : '/conflicts/' + realId + '?top_n=10'
        requestJSON(path)
          .then(function (data) {
            setAnalysis({ kind: kind, loading: false, error: null, data: data })
          })
          .catch(function (error) {
            setAnalysis({ kind: kind, loading: false, error: describeError(error), data: null })
          })
      }, [selected])

      // Any node can be re-queried as a root, which returns its whole body: only
      // the root of a context query comes back untruncated. Neighbours arrive
      // capped at TRUNCATED_AT characters.
      React.useEffect(function () {
        if (!selected) return undefined
        const realId = selected.realId
        if (!realId) return undefined
        if (fullText[realId] !== undefined) return undefined
        const rawContent = selected.node && typeof selected.node.content === 'string' ? selected.node.content : ''
        if (selected.depth === 0 && selected.rootIsFull) return undefined
        if (rawContent.length < TRUNCATED_AT) return undefined

        let cancelled = false
        setLoadingFull(realId)
        requestJSON('/requirements/' + realId + '?depth=1')
          .then(function (body) {
            if (cancelled) return
            const text = body && body.requirement && typeof body.requirement.content === 'string'
              ? body.requirement.content
              : ''
            setFullText(function (current) {
              const next = Object.assign({}, current)
              next[realId] = text
              return next
            })
          })
          .catch(function () {
            if (cancelled) return
            setFullText(function (current) {
              const next = Object.assign({}, current)
              next[realId] = ''
              return next
            })
          })
          .then(function () {
            if (!cancelled) setLoadingFull('')
          })
        return function () { cancelled = true }
      }, [selected, fullText])

      if (!graph) return null

      // Show the hub plus the first NEIGHBOUR_LIMIT neighbours; the rest wait
      // behind an explicit "show more" so a 20-node star stays readable.
      const allNodes = graph.nodes
      const rootNode = allNodes.filter(function (node) { return node.depth === 0 })[0] || allNodes[0]
      const neighbours = allNodes.filter(function (node) { return node.id !== rootNode.id })
      const hiddenCount = Math.max(0, neighbours.length - NEIGHBOUR_LIMIT)
      const visibleNodes = hiddenCount === 0 || showAll
        ? allNodes
        : [rootNode].concat(neighbours.slice(0, NEIGHBOUR_LIMIT))

      const toggleAll = function () {
        const next = !showAll
        setShowAll(next)
        if (next || hiddenCount === 0) return
        const keptIds = neighbours.slice(0, NEIGHBOUR_LIMIT).map(function (node) { return node.id })
        if (selectedId !== rootNode.id && keptIds.indexOf(selectedId) === -1) {
          setSelectedId(rootNode.id)
        }
      }

      const content = h('div', {
        ref: overlayRef,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': props.title,
        style: {
          position: 'fixed',
          inset: 0,
          zIndex: 2147483000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          boxSizing: 'border-box',
          background: 'transparent',
        },
        onMouseDown: function (event) {
          if (event.target === overlayRef.current) props.onClose()
        },
      },
        h('div', {
          'aria-hidden': true,
          style: { position: 'absolute', inset: 0, background: TOKEN.labelPrimary, opacity: 0.32 },
        }),
        h('div', {
          style: {
            position: 'relative',
            zIndex: 1,
            width: 'min(1200px, 95vw)',
            height: 'min(860px, 93vh)',
            display: 'flex',
            flexDirection: 'column',
            background: TOKEN.bgOverlay,
            border: '1px solid ' + TOKEN.borderL2,
            borderRadius: 12,
            boxShadow: '0 18px 48px ' + TOKEN.borderL2,
            overflow: 'hidden',
            color: TOKEN.labelPrimary,
            fontFamily: 'inherit',
            fontSize: 13,
          },
        },
          h('div', {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '14px 18px',
              borderBottom: '1px solid ' + TOKEN.borderL1,
            },
          },
            h('div', { style: { flex: 1, minWidth: 0 } },
              h('div', {
                style: { fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              }, String(props.subtitle || '节点关系')),
              h('div', { style: S.muted }, String(props.caption || '')),
            ),
            props.onDepthChange
              ? h('label', {
                  style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: TOKEN.labelSecondary },
                },
                  '关联距离',
                  h('select', {
                    value: String(props.depth || 2),
                    style: Object.assign({}, S.select, { height: 28, fontSize: 12, maxWidth: 74 }),
                    onChange: function (event) { props.onDepthChange(Number(event.target.value)) },
                  }, [1, 2, 3, 4, 5].map(function (value) {
                    return h('option', { key: value, value: String(value) }, String(value))
                  })),
                )
              : null,
            h('button', { ref: closeRef, type: 'button', style: S.button, onClick: props.onClose }, '关闭'),
          ),
          truncationText(graph.meta)
            ? h('div', { style: Object.assign({}, S.notice, { margin: '12px 18px 0' }) }, truncationText(graph.meta))
            : null,
          h('div', { style: { flex: 1, display: 'flex', flexDirection: 'row', minHeight: 0 } },
            h('div', {
              style: {
                flex: 1,
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                background: TOKEN.bgBase,
                borderRight: '1px solid ' + TOKEN.borderL1,
              },
            },
              h(GraphBoard, {
                nodes: visibleNodes,
                selectedId: selectedId,
                onSelect: setSelectedId,
                hiddenCount: hiddenCount,
                showAll: showAll,
                onToggleAll: toggleAll,
              }),
            ),
            h('div', {
              style: {
                width: 400,
                flex: '0 0 400px',
                overflow: 'auto',
                padding: '18px 20px',
                boxSizing: 'border-box',
                background: TOKEN.bgLayer1,
              },
            },
              h(NodeDetail, {
                node: selected,
                role: props.role,
                analysis: analysis,
                onAnalyze: runAnalysis,
                text: selected && selected.realId && fullText[selected.realId] !== undefined
                  ? fullText[selected.realId]
                  : undefined,
                loadingFull: selected ? loadingFull === selected.realId : false,
              }),
            ),
          ),
        ),
      )

      if (ReactDOM && ReactDOM.createPortal) {
        return ReactDOM.createPortal(content, document.body)
      }
      return content
    }

    /* ------------------------------------------------------------------- tabs */

    const TOOL_GRID_COLUMNS = 4
    const TOOL_GRID_ROWS = 2

    function toolSummary(tool) {
      return String(tool.description || '')
        .split(/\r?\n/)
        .map(function (line) { return line.trim() })
        .filter(Boolean)[0] || ''
    }

    function toolTooltip(tool) {
      const parameters = Array.isArray(tool.parameters) ? tool.parameters : []
      const parts = [tool.name]
      if (tool.description) parts.push(String(tool.description))
      if (parameters.length > 0) parts.push('参数：' + parameters.join('、'))
      return parts.join('\n\n')
    }

    function ToolsGrid(props) {
      const [showAll, setShowAll] = React.useState(false)
      const tools = props.tools || []
      if (tools.length === 0) return h(Empty, null, '这个角色没有可用工具。')

      const limit = TOOL_GRID_COLUMNS * TOOL_GRID_ROWS
      const visible = showAll ? tools : tools.slice(0, limit)
      const hidden = Math.max(0, tools.length - limit)

      return h('div', null,
        h('div', {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(' + TOOL_GRID_COLUMNS + ', minmax(0, 1fr))',
            gap: 10,
          },
        }, visible.map(function (tool) {
          const parameters = Array.isArray(tool.parameters) ? tool.parameters : []
          return h('div', {
            key: tool.name,
            title: toolTooltip(tool),
            style: {
              border: '1px solid ' + TOKEN.borderL1,
              borderRadius: 8,
              background: TOKEN.bgLayer1,
              padding: '10px 12px',
              minWidth: 0,
              boxSizing: 'border-box',
            },
          },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
              h('span', {
                style: {
                  flex: 1,
                  minWidth: 0,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: 12,
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              }, tool.name),
              parameters.length > 0
                ? h('span', { style: { flex: '0 0 auto', fontSize: 10, color: TOKEN.labelSecondary } },
                    parameters.length + ' 参数')
                : null,
            ),
            h('div', {
              style: {
                marginTop: 5,
                fontSize: 11,
                lineHeight: 1.5,
                color: TOKEN.labelSecondary,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                wordBreak: 'break-word',
              },
            }, toolSummary(tool) || '（无描述）'),
          )
        })),
        hidden > 0
          ? h('div', { style: Object.assign({}, S.actions, { marginTop: 10 }) },
              h('button', {
                type: 'button',
                style: S.button,
                onClick: function () { setShowAll(!showAll) },
              }, showAll ? '收起' : '展开全部（还有 ' + hidden + ' 个）'),
              h('span', { style: S.muted }, '卡片悬停可看完整描述与参数'),
            )
          : null,
      )
    }

    function OverviewTab(props) {
      const health = props.health
      const projects = props.projects
      const tools = props.tools
      const failed = props.error

      let healthBody
      if (failed) healthBody = h(Empty, null, failed.message)
      else if (!health) healthBody = h(Loading)
      else {
        healthBody = h('div', null,
          h('div', { style: S.actions },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 } },
              h('span', { style: Object.assign({}, S.dot, { background: TOKEN.success }) }),
              '已连接'),
            h('span', { style: S.muted }, '角色 ' + String(health.role || '未知')),
            h('span', { style: S.muted }, '技能 v' + String(health.skillVersion || '—')),
          ),
          h('div', { style: Object.assign({}, S.mono, { marginTop: 8, wordBreak: 'break-all' }) },
            String(health.endpoint || '—')),
          h('div', { style: Object.assign({}, S.mono, { marginTop: 2 }) },
            '技能文档指纹 ' + String(health.skillHash || '—')),
          h('div', { style: Object.assign({}, S.muted, { marginTop: 4 }) },
            'Key 来源：' + (SOURCE_LABEL[health.keySource] || '未知')
            + ' · 端点来源：' + (SOURCE_LABEL[health.endpointSource] || '未知')),
        )
      }

      const systems = Array.isArray(props.systems) ? props.systems : []
      const projectList = Array.isArray(projects) ? projects : []
      const hasSystemMeta = projectList.some(function (project) {
        return Array.isArray(project.systems)
      })

      function projectCard(project) {
        const tags = Array.isArray(project.tags) ? project.tags : []
        return h('div', { key: String(project.project_id || project.name), style: S.card },
          h('div', { style: S.rowTitle }, String(project.name || '未命名项目')),
          project.repo ? h('div', { style: S.muted }, String(project.repo)) : null,
          project.work_dir
            ? h('div', { style: Object.assign({}, S.mono, { marginTop: 4, wordBreak: 'break-all' }) }, String(project.work_dir))
            : null,
          tags.length > 0
            ? h('div', { style: S.chipRow }, tags.map(function (tag) { return h(Chip, { key: String(tag) }, String(tag)) }))
            : null,
          project.description
            ? h('div', { style: Object.assign({}, S.preview, { WebkitLineClamp: 3 }) },
                String(project.description).slice(0, 240) + (String(project.description).length > 240 ? '…' : ''))
            : null,
        )
      }

      // Group projects under the system domains they belong to. A project may
      // belong to several domains, in which case it appears under each; a
      // project with no visible membership lands in its own bucket.
      const groups = []
      const groupBySystem = new Map()
      const unmounted = []
      projectList.forEach(function (project) {
        const memberships = Array.isArray(project.systems) ? project.systems : []
        if (memberships.length === 0) { unmounted.push(project); return }
        memberships.forEach(function (system) {
          const key = String(system.system_id || system.name || '')
          if (!groupBySystem.has(key)) {
            const group = {
              key: key,
              name: String(system.name || system.system_id || '未命名系统域'),
              code: String(system.code || ''),
              projects: [],
            }
            groupBySystem.set(key, group)
            groups.push(group)
          }
          groupBySystem.get(key).projects.push(project)
        })
      })

      function systemCard(group) {
        return h('div', { key: group.key, style: S.card },
          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10, flexWrap: 'wrap' } },
            h('div', { style: { fontSize: 13, fontWeight: 600 } }, group.name),
            h('span', { style: S.muted },
              (group.unmounted ? '未挂载或不可见系统域' : '系统域') + ' · ' + group.projects.length + ' 个项目'),
            group.code ? h(Chip, null, group.code) : null,
          ),
          h('div', { style: S.grid }, group.projects.map(projectCard)),
        )
      }

      let projectsBody
      if (!projects && !failed) projectsBody = h(Loading)
      else if (!projects) projectsBody = h(Empty, null, '项目列表加载失败。')
      else if (projectList.length === 0) projectsBody = h(Empty, null, '这个 Key 没有可见项目。')
      else if (!hasSystemMeta) {
        // An older MemLake without include_system_meta: no per-project membership.
        projectsBody = h('div', { style: S.grid }, projectList.map(projectCard))
      } else {
        projectsBody = h('div', null,
          groups.map(systemCard),
          unmounted.length > 0
            ? systemCard({ key: '__unmounted', name: '未挂载系统域', code: '', projects: unmounted, unmounted: true })
            : null,
        )
      }

      return h('div', null,
        h('div', { style: S.card },
          h('div', { style: { fontSize: 13, fontWeight: 600, marginBottom: 10 } }, '连接状态'),
          healthBody),
        h('div', { style: S.sectionTitle },
          '当前角色可用工具'
            + (Array.isArray(tools) ? '（' + tools.length + '）' : '')
            + (health && health.role ? ' · ' + health.role : '')),
        Array.isArray(tools) ? h(ToolsGrid, { tools: tools }) : h(Loading),
        h('div', { style: S.sectionTitle },
          '系统域' + (systems.length > 0 ? '（' + systems.length + '）' : '')),
        systems.length > 0
          ? h('div', { style: Object.assign({}, S.chipRow, { marginTop: 0 }) },
              systems.map(function (system) {
                return h(Chip, { key: system.system_id },
                  String(system.name || system.system_id) + (system.code ? ' · ' + system.code : ''))
              }))
          : h('div', { style: S.muted }, '这个 Key 没有被限定在某个系统域。'),
        h('div', { style: S.sectionTitle }, '项目' + (projects ? '（' + projectList.length + '）' : '')),
        projectsBody,
      )
    }

    function RequirementsTab(props) {
      const [query, setQuery] = React.useState('')
      const [rows, setRows] = React.useState(null)
      const [total, setTotal] = React.useState(0)
      const [windowStart, setWindowStart] = React.useState(0)
      const [mode, setMode] = React.useState('browse')
      const [desc, setDesc] = React.useState(true)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [searchNote, setSearchNote] = React.useState('')
      const [modal, setModal] = React.useState(null)
      const sequence = React.useRef(0)

      const fetchWindow = React.useCallback(async function (start, order) {
        const clamped = Math.max(0, start)
        let path = '/requirements?limit=' + PAGE_SIZE + '&offset=' + clamped
        if (props.projectId) path += '&project_id=' + encodeURIComponent(props.projectId)
        const body = await requestJSON(path)
        const count = typeof body.total === 'number' ? body.total : 0
        setTotal(count)
        setWindowStart(clamped)
        setRows(browseRows(body, order === 'desc'))
        setMode('browse')
        return count
      }, [props.projectId])

      const browseFirst = React.useCallback(async function (order) {
        const token = ++sequence.current
        setBusy(true); setError(null)
        try {
          if (order === 'asc') {
            await fetchWindow(0, 'asc')
          } else {
            // Newest first: the list is served oldest first, so open on the last
            // window and walk back. The first request only learns the total.
            const probe = await requestJSON(
              '/requirements?limit=' + PAGE_SIZE + '&offset=0'
              + (props.projectId ? '&project_id=' + encodeURIComponent(props.projectId) : ''),
            )
            if (token !== sequence.current) return
            const count = typeof probe.total === 'number' ? probe.total : 0
            if (count > PAGE_SIZE) await fetchWindow(count - PAGE_SIZE, 'desc')
            else {
              setTotal(count)
              setWindowStart(0)
              setRows(browseRows(probe, true))
              setMode('browse')
            }
          }
        } catch (e) {
          if (token !== sequence.current) return
          setError(describeError(e)); setRows(null)
        } finally {
          if (token === sequence.current) setBusy(false)
        }
      }, [fetchWindow, props.projectId])

      const paged = React.useCallback(async function (delta) {
        const token = ++sequence.current
        setBusy(true); setError(null)
        try {
          await fetchWindow(windowStart + delta, desc ? 'desc' : 'asc')
        } catch (e) {
          if (token !== sequence.current) return
          setError(describeError(e))
        } finally {
          if (token === sequence.current) setBusy(false)
        }
      }, [windowStart, desc, fetchWindow])

      const search = React.useCallback(async function () {
        const text = query.trim()
        if (!text || busy) return
        const token = ++sequence.current
        setBusy(true); setError(null); setSearchNote('')
        try {
          const result = await searchWithFallback(function (threshold) {
            let path = '/requirements/search?q=' + encodeURIComponent(text) + '&top_n=20'
            if (props.projectId) path += '&project_id=' + encodeURIComponent(props.projectId)
            if (threshold !== null) path += '&min_score=' + threshold
            return path
          })
          if (token !== sequence.current) return
          setRows(result.rows)
          setTotal(0)
          setMode('search')
          if (result.rows.length > 0 && result.usedThreshold !== null) {
            setSearchNote('默认相似度阈值 0.5 下没有命中，已自动放宽到 min_score=' + result.usedThreshold
              + ' 才找到 ' + result.rows.length + ' 条；相关度偏低，请人工确认。')
          }
        } catch (e) {
          if (token !== sequence.current) return
          setError(describeError(e)); setRows(null)
        } finally {
          if (token === sequence.current) setBusy(false)
        }
      }, [query, busy, props.projectId])

      React.useEffect(function () { browseFirst('desc') }, [browseFirst])

      const openRequirement = React.useCallback(async function (row, depth) {
        const nextDepth = Number(depth) || 2
        setModal({ id: row.id, title: row.title, depth: nextDepth, loading: true, error: null, graph: null })
        try {
          const context = await requestJSON('/requirements/' + row.id + '?depth=' + nextDepth + '&limit=200')
          setModal({
            id: row.id, title: row.title, depth: nextDepth,
            loading: false, error: null, graph: buildContextGraph(context),
          })
        } catch (e) {
          setModal({
            id: row.id, title: row.title, depth: nextDepth,
            loading: false, error: describeError(e), graph: null,
          })
        }
      }, [])

      const scopeLabel = props.projectName || '全部可见项目'
      const canPrev = desc ? windowStart + PAGE_SIZE < total : windowStart > 0
      const canNext = desc ? windowStart > 0 : windowStart + PAGE_SIZE < total

      return h('div', null,
        h('div', { style: S.toolbar },
          h('input', {
            style: S.input,
            value: query,
            placeholder: '搜索需求标题、原文或模块；留空则浏览全部',
            onChange: function (event) { setQuery(event.target.value) },
            onKeyDown: function (event) { if (event.key === 'Enter') search() },
          }),
          h('button', {
            type: 'button',
            style: busy || !query.trim() ? Object.assign({}, S.button, { opacity: 0.55, cursor: 'default' }) : S.button,
            onClick: search,
            disabled: busy || !query.trim(),
          }, '搜索'),
          h('button', { type: 'button', style: S.button, onClick: function () { browseFirst(desc ? 'desc' : 'asc') }, disabled: busy }, '浏览全部'),
          h('button', {
            type: 'button',
            style: S.button,
            onClick: function () {
              const next = !desc
              setDesc(next)
              browseFirst(next ? 'desc' : 'asc')
            },
            disabled: busy,
            title: '切换需求列表的排序方向',
          }, desc ? '倒序 · 新的在前' : '正序 · 旧的在前'),
        ),
        h('div', { style: S.metaLine },
          '范围：' + scopeLabel + ' · '
            + (mode === 'search'
              ? '搜索结果，按相关度排序 · 点击任意一条打开关系图'
              : '第 ' + (windowStart + 1) + '–' + Math.min(windowStart + (rows ? rows.length : 0), total) + ' 条 / 共 ' + total + ' 条 · 点击任意一条打开关系图')),

        error ? h(ErrorBox, { error: error, onRetry: function () { mode === 'search' ? search() : browseFirst(desc ? 'desc' : 'asc') } }) : null,
        searchNote ? h('div', { style: S.notice }, searchNote) : null,

        busy && !rows ? h(Loading) : null,
        !busy && rows && rows.length === 0
          ? h(Empty, null, mode === 'search' ? '没有匹配的需求，换个说法或点「浏览全部」。' : '没有需求。')
          : null,

        rows ? rows.map(function (row) {
          return h(RowButton, {
            key: row.id,
            onClick: function () { openRequirement(row) },
            title: row.content ? row.content.slice(0, 200) : row.title,
          },
            h('div', { style: S.rowTitle }, row.title),
            h('div', { style: S.chipRow },
              row.key ? h(Chip, { key: 'k', tone: 'brand' }, row.key) : null,
              row.module ? h(Chip, { key: 'm' }, row.module) : null,
              row.priority ? h(Chip, { key: 'p' }, row.priority) : null,
              row.score !== null ? h(Chip, { key: 's' }, '相关度 ' + row.score.toFixed(2)) : null,
            ),
            row.content ? h('div', { style: S.preview }, row.content.slice(0, 160)) : null,
          )
        }) : null,

        mode === 'browse' && total > PAGE_SIZE
          ? h('div', { style: Object.assign({}, S.actions, { marginTop: 12 }) },
              h('button', {
                type: 'button', style: S.button, disabled: busy || !canPrev,
                onClick: function () { paged(desc ? PAGE_SIZE : -PAGE_SIZE) },
              }, '上一页'),
              h('span', { style: S.muted },
                (windowStart + 1) + '–' + Math.min(windowStart + (rows ? rows.length : 0), total) + ' / ' + total),
              h('button', {
                type: 'button', style: S.button, disabled: busy || !canNext,
                onClick: function () { paged(desc ? -PAGE_SIZE : PAGE_SIZE) },
              }, '下一页'),
            )
          : null,

        modal ? h(ModalShell, {
          key: modal.id,
          title: modal.title,
          loading: modal.loading,
          error: modal.error,
          graph: modal.graph,
          role: props.role,
          depth: modal.depth || 2,
          onDepthChange: function (nextDepth) {
            openRequirement({ id: modal.id, title: modal.title }, nextDepth)
          },
          onClose: function () { setModal(null) },
        }) : null,
      )
    }

    function ModalShell(props) {
      const shared = {
        title: props.title,
        subtitle: props.title,
        role: props.role,
        depth: props.depth,
        onDepthChange: props.onDepthChange,
        onClose: props.onClose,
      }
      if (props.error) {
        return h(EntityModal, Object.assign({}, shared, {
          caption: '关系图加载失败',
          graph: {
            rootId: 'root',
            nodes: [{
              id: 'root', realId: '', title: props.title, type: 'Requirement',
              depth: 0, edges: [], rootIsFull: false,
              node: { title: props.title, content: '加载失败：' + props.error.message },
            }],
          },
        }))
      }
      if (props.loading || !props.graph) {
        return h(EntityModal, Object.assign({}, shared, {
          caption: '正在加载关系图…',
          graph: {
            rootId: 'root',
            nodes: [{
              id: 'root', realId: '', title: props.title, type: 'Requirement',
              depth: 0, edges: [], rootIsFull: false,
              node: { title: props.title, content: '正在加载…' },
            }],
          },
        }))
      }
      return h(EntityModal, Object.assign({}, shared, {
        caption: props.graph.nodes.length + ' 个节点（' + (props.graph.nodes.length - 1) + ' 个关联）',
        graph: props.graph,
      }))
    }

    function AssetsTab(props) {
      const [query, setQuery] = React.useState('')
      const [rows, setRows] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [modal, setModal] = React.useState(null)
      const [searchNote, setSearchNote] = React.useState('')
      const sequence = React.useRef(0)

      const search = React.useCallback(async function () {
        const text = query.trim()
        if (!text || busy) return
        const token = ++sequence.current
        setBusy(true); setError(null); setSearchNote('')
        try {
          const result = await searchWithFallback(function (threshold) {
            let path = '/assets/search?q=' + encodeURIComponent(text) + '&top_n=20'
            if (props.projectId) path += '&project_id=' + encodeURIComponent(props.projectId)
            if (threshold !== null) path += '&min_score=' + threshold
            return path
          })
          if (token !== sequence.current) return
          setRows(result.rows)
          if (result.rows.length > 0 && result.usedThreshold !== null) {
            setSearchNote('默认相似度阈值 0.5 下没有命中，已自动放宽到 min_score=' + result.usedThreshold
              + ' 才找到 ' + result.rows.length + ' 条；相关度偏低，请人工确认。')
          }
        } catch (e) {
          if (token !== sequence.current) return
          setError(describeError(e)); setRows(null)
        } finally {
          if (token === sequence.current) setBusy(false)
        }
      }, [query, busy, props.projectId])

      const openAsset = React.useCallback(async function (row) {
        const nodeId = row.raw && row.raw.node_id ? String(row.raw.node_id) : ''
        setModal({ key: row.id, row: row, loading: true, error: null, graph: null })
        if (!nodeId) {
          setModal({ key: row.id, row: row, loading: false, error: null, graph: buildAssetFallbackGraph(row) })
          return
        }
        try {
          const context = await requestJSON('/requirements/' + nodeId + '?depth=2')
          const graph = buildContextGraph(context)
          setModal({
            key: row.id,
            row: row,
            loading: false,
            error: null,
            // No neighbours means the graph would be a single card: fall back to
            // the asset's own property cards, which still say something.
            graph: graph.nodes.length > 1 ? graph : buildAssetFallbackGraph(row),
          })
        } catch {
          setModal({ key: row.id, row: row, loading: false, error: null, graph: buildAssetFallbackGraph(row) })
        }
      }, [])

      return h('div', null,
        h('div', { style: S.toolbar },
          h('input', {
            style: S.input,
            value: query,
            placeholder: '检索代码片段、方案、设计意图、踩坑',
            onChange: function (event) { setQuery(event.target.value) },
            onKeyDown: function (event) { if (event.key === 'Enter') search() },
          }),
          h('button', {
            type: 'button',
            style: busy || !query.trim() ? Object.assign({}, S.button, { opacity: 0.55, cursor: 'default' }) : S.button,
            onClick: search,
            disabled: busy || !query.trim(),
          }, '检索'),
        ),
        h('div', { style: S.metaLine }, '范围：' + (props.projectName || '全部可见项目') + ' · 点击任意一条打开节点图'),
        error ? h(ErrorBox, { error: error, onRetry: search }) : null,
        searchNote ? h('div', { style: S.notice }, searchNote) : null,
        busy ? h(Loading) : null,
        !busy && rows && rows.length === 0 ? h(Empty, null, '没有匹配的研发资产。') : null,
        rows ? rows.map(function (row) {
          return h(RowButton, {
            key: row.id,
            onClick: function () { openAsset(row) },
            title: row.content ? row.content.slice(0, 200) : row.title,
          },
            h('div', { style: S.rowTitle }, row.title),
            h('div', { style: S.chipRow },
              row.type ? h(Chip, { key: 't' }, nodeLabel(row.type)) : null,
              row.filePath ? h(Chip, { key: 'f' }, row.filePath) : null,
              row.score !== null ? h(Chip, { key: 's' }, '相关度 ' + row.score.toFixed(2)) : null,
            ),
            row.content ? h('div', { style: S.preview }, row.content.slice(0, 180)) : null,
          )
        }) : null,
        modal
          ? modal.loading || !modal.graph
            ? h(EntityModal, {
                key: modal.key,
                title: modal.row.title,
                subtitle: modal.row.title,
                role: props.role,
                caption: '正在加载关系图…',
                graph: {
                  rootId: 'root',
                  nodes: [{
                    id: 'root', realId: '', title: modal.row.title,
                    type: modal.row.type || 'Asset', depth: 0, edges: [], rootIsFull: false,
                    node: { title: modal.row.title, content: '正在加载…' },
                  }],
                },
                onClose: function () { setModal(null) },
              })
            : h(EntityModal, {
                key: modal.key,
                title: modal.row.title,
                subtitle: modal.row.title,
                role: props.role,
                caption: nodeLabel(modal.row.type) + ' · ' + (modal.graph.nodes.length - 1) + ' 个关联节点',
                graph: modal.graph,
                onClose: function () { setModal(null) },
              })
          : null,
      )
    }

    const skillCache = new Map()

    function SkillTab(props) {
      const role = props.role || ''
      const [file, setFile] = React.useState('SKILL')
      const [doc, setDoc] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)

      const load = React.useCallback(async function (nextFile, force) {
        if (!role) return
        const cacheKey = role + ':' + nextFile
        if (!force && skillCache.has(cacheKey)) {
          setDoc(skillCache.get(cacheKey)); setError(null)
          return
        }
        setBusy(true); setError(null)
        try {
          const body = await requestJSON('/skills/' + role + '?file=' + nextFile)
          skillCache.set(cacheKey, body)
          setDoc(body)
        } catch (e) {
          setError(describeError(e)); setDoc(null)
        } finally { setBusy(false) }
      }, [role])

      React.useEffect(function () { load(file, false) }, [file, load])

      if (!role) {
        return h(Empty, null, '还没有拿到当前 Key 的角色，先在上面点「重新连接」。')
      }

      return h('div', null,
        h('div', { style: S.toolbar },
          h('span', { style: S.muted }, '本 Key 角色'),
          h('strong', { style: { fontSize: 13 } }, role),
          h('span', { style: S.muted }, '（不可切换）'),
          h('select', {
            style: S.select, value: file,
            onChange: function (event) { setFile(event.target.value) },
          },
            h('option', { value: 'SKILL' }, 'SKILL 主文档'),
            h('option', { value: 'REFERENCE' }, 'REFERENCE 参数表')),
          h('button', { type: 'button', style: S.button, onClick: function () { load(file, true) } }, '重新加载'),
        ),
        error ? h(ErrorBox, { error: error, onRetry: function () { load(file, true) } }) : null,
        busy ? h(Loading) : null,
        doc && doc.content ? h('pre', { style: S.code }, String(doc.content)) : null,
      )
    }

    /* -------------------------------------------------------------------- page */

    /**
     * PM-first landing view. A PM works from requirement keys and change
     * impact, not from a project inventory, so the workbench puts the key
     * lookup and the newest requirements first.
     */
    function PmWorkbench(props) {
      const [reqKey, setReqKey] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [modal, setModal] = React.useState(null)
      const [recent, setRecent] = React.useState(null)
      const [total, setTotal] = React.useState(0)

      React.useEffect(function () {
        let cancelled = false
        ;(async function () {
          try {
            const head = await requestJSON('/requirements?limit=6&offset=0')
            if (cancelled) return
            const count = typeof head.total === 'number' ? head.total : 0
            setTotal(count)
            if (count > 6) {
              const tail = await requestJSON('/requirements?limit=6&offset=' + Math.max(0, count - 6))
              if (cancelled) return
              setRecent(browseRows(tail, true))
            } else {
              setRecent(browseRows(head, true))
            }
          } catch (e) {
            if (!cancelled) { setRecent([]); setError(describeError(e)) }
          }
        })()
        return function () { cancelled = true }
      }, [])

      const openById = React.useCallback(async function (id, title, depth) {
        const nextDepth = Number(depth) || 2
        setModal({ id: id, title: title, depth: nextDepth, loading: true, error: null, graph: null })
        try {
          const context = await requestJSON('/requirements/' + id + '?depth=' + nextDepth + '&limit=200')
          setModal({
            id: id, title: title, depth: nextDepth,
            loading: false, error: null, graph: buildContextGraph(context),
          })
        } catch (e) {
          setModal({
            id: id, title: title, depth: nextDepth,
            loading: false, error: describeError(e), graph: null,
          })
        }
      }, [])

      const lookup = React.useCallback(async function () {
        const key = reqKey.trim()
        if (!key || busy) return
        setBusy(true); setError(null)
        try {
          const body = await requestJSON('/requirements?requirement_key=' + encodeURIComponent(key) + '&limit=1')
          const item = body.items && body.items[0]
          if (!item) {
            setError({ message: '没有找到需求号「' + key + '」。主键形如 SYS-1836 / HIS-0001。', raw: '' })
            return
          }
          await openById(item.node_id, item.title)
        } catch (e) {
          setError(describeError(e))
        } finally {
          setBusy(false)
        }
      }, [reqKey, busy, openById])

      const stats = [
        { label: '需求总数', value: total },
        { label: '可见项目', value: (props.projects || []).length },
        { label: '当前角色', value: props.role || '—' },
      ]

      return h('div', null,
        h('div', { style: S.card },
          h('div', { style: { fontSize: 13, fontWeight: 600, marginBottom: 10 } }, '按需求号直查'),
          h('div', { style: S.toolbar },
            h('input', {
              style: S.input,
              value: reqKey,
              placeholder: '输入需求号，例如 SYS-1836',
              onChange: function (event) { setReqKey(event.target.value) },
              onKeyDown: function (event) { if (event.key === 'Enter') lookup() },
            }),
            h('button', {
              type: 'button',
              style: busy || !reqKey.trim() ? Object.assign({}, S.button, { opacity: 0.55, cursor: 'default' }) : S.button,
              onClick: lookup,
              disabled: busy || !reqKey.trim(),
            }, busy ? '查询中…' : '打开需求'),
          ),
          h('div', { style: S.muted },
            '打开后可看关系图、影响面，以及 PM 专属的冲突检查。发布与修改需求请在对话里交给 Agent 完成（走审批流）。'),
          error ? h(ErrorBox, { error: error, onRetry: function () { lookup() } }) : null,
        ),

        h('div', { style: { display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' } },
          stats.map(function (stat) {
            return h('div', {
              key: stat.label,
              style: Object.assign({}, S.card, { marginBottom: 0, minWidth: 140, flex: '0 0 auto' }),
            },
              h('div', { style: S.muted }, stat.label),
              h('div', { style: { fontSize: 20, fontWeight: 600, lineHeight: 1.4 } }, String(stat.value)),
            )
          }),
        ),

        h('div', { style: S.sectionTitle }, '最近需求'),
        recent === null ? h(Loading) : null,
        recent && recent.length === 0 ? h(Empty, null, '没有可显示的需求。') : null,
        recent ? recent.map(function (row) {
          return h(RowButton, {
            key: row.id,
            onClick: function () { openById(row.id, row.title) },
            title: row.title,
          },
            h('div', { style: S.rowTitle }, row.title),
            h('div', { style: S.chipRow },
              row.key ? h(Chip, { key: 'k', tone: 'brand' }, row.key) : null,
              row.module ? h(Chip, { key: 'm' }, row.module) : null,
              row.priority ? h(Chip, { key: 'p' }, row.priority) : null,
            ),
          )
        }) : [],
        recent && recent.length > 0
          ? h('div', { style: Object.assign({}, S.muted, { marginTop: 8 }) },
              '只展示最新 6 条；完整列表见「需求」页签。')
          : null,

        modal ? h(ModalShell, {
          key: modal.id,
          title: modal.title,
          loading: modal.loading,
          error: modal.error,
          graph: modal.graph,
          role: props.role,
          depth: modal.depth || 2,
          onDepthChange: function (nextDepth) {
            openById(modal.id, modal.title, nextDepth)
          },
          onClose: function () { setModal(null) },
        }) : null,
      )
    }

    function MemLakePanel() {
      const [tab, setTab] = React.useState('overview')
      const [health, setHealth] = React.useState(null)
      const [projects, setProjects] = React.useState(null)
      const [systems, setSystems] = React.useState([])
      const [projectId, setProjectId] = React.useState('')
      const [connError, setConnError] = React.useState(null)
      const [tools, setTools] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const scrollRef = React.useRef(null)
      const landed = React.useRef(false)

      const connect = React.useCallback(async function () {
        setBusy(true); setConnError(null)
        const results = await Promise.allSettled([
          requestJSON('/health'),
          requestJSON('/projects'),
          requestJSON('/tools'),
        ])
        const healthResult = results[0]
        const projectsResult = results[1]
        const toolsResult = results[2]
        if (healthResult.status === 'fulfilled') setHealth(healthResult.value)
        else { setHealth(null); setConnError(describeError(healthResult.reason)) }
        if (projectsResult.status === 'fulfilled') {
          setProjects(Array.isArray(projectsResult.value.projects) ? projectsResult.value.projects : [])
          setSystems(Array.isArray(projectsResult.value.systems) ? projectsResult.value.systems : [])
        } else {
          setProjects(null)
          setSystems([])
          if (healthResult.status === 'fulfilled') setConnError(describeError(projectsResult.reason))
        }
        if (toolsResult.status === 'fulfilled') {
          setTools(Array.isArray(toolsResult.value.tools) ? toolsResult.value.tools : [])
        } else {
          setTools(null)
        }
        setBusy(false)
      }, [])

      React.useEffect(function () { connect() }, [connect])

      // Land on the view the role actually works from: a PM starts at the
      // workbench, a developer at the project overview.
      React.useEffect(function () {
        if (!health || landed.current) return
        landed.current = true
        setTab(health.role === 'pm' ? 'pm' : 'overview')
      }, [health])

      React.useEffect(function () {
        if (scrollRef.current) scrollRef.current.scrollTop = 0
      }, [tab])

      const role = health && health.role
      const isPm = role === 'pm'
      const tabs = isPm
        ? [['pm', 'PM 工作台'], ['requirements', '需求'], ['assets', '研发资产'], ['skill', '技能文档'], ['overview', '概览']]
        : [['overview', '概览'], ['requirements', '需求'], ['assets', '研发资产'], ['skill', '技能文档']]

      const projectName = (function () {
        if (!projectId) return ''
        const found = (projects || []).filter(function (project) { return project.project_id === projectId })[0]
        return found ? String(found.name || '') : ''
      })()

      return h('div', { style: S.page, ref: scrollRef },
        h('div', { style: S.header },
          h('h2', { style: S.title }, 'MemLake'),
          h('span', { style: S.purpose },
            isPm ? 'PM 工作台 · 需求、影响面与冲突' : '团队知识图谱 · 只读'),
          role
            ? h('span', {
                style: {
                  fontSize: 11,
                  lineHeight: '18px',
                  padding: '0 8px',
                  borderRadius: 9,
                  border: '1px solid ' + TOKEN.borderL2,
                  color: TOKEN.labelSecondary,
                },
              }, '角色 ' + role)
            : null,
          h('div', { style: S.spacer }),
          h('button', {
            type: 'button',
            style: busy ? Object.assign({}, S.button, { opacity: 0.55 }) : S.button,
            onClick: connect,
            disabled: busy,
          }, '重新连接'),
        ),

        h('div', { style: S.tabs },
          tabs.map(function (item) {
            return h(Tab, {
              key: item[0],
              active: tab === item[0],
              onClick: function () { setTab(item[0]) },
            }, item[1])
          }),
        ),

        connError ? h(ErrorBox, { error: connError, onRetry: connect }) : null,

        // Every tab stays mounted so searches, selections and scroll survive a
        // tab switch; only visibility changes.
        isPm
          ? h('div', { style: tab === 'pm' ? undefined : { display: 'none' } },
              h(PmWorkbench, { role: role, projects: projects }))
          : null,
        h('div', { style: tab === 'overview' ? undefined : { display: 'none' } },
          h(OverviewTab, { health: health, projects: projects, systems: systems, tools: tools, error: connError })),
        h('div', { style: tab === 'requirements' ? undefined : { display: 'none' } },
          h('div', { style: S.toolbar },
            h('span', { style: S.muted }, '项目范围'),
            h('select', {
              style: S.select, value: projectId,
              onChange: function (event) { setProjectId(event.target.value) },
            },
              h('option', { value: '' }, '全部可见项目'),
              (projects || []).map(function (project) {
                return h('option', { key: String(project.project_id), value: String(project.project_id) },
                  String(project.name || project.project_id))
              }),
            ),
          ),
          h(RequirementsTab, { projectId: projectId, projectName: projectName, role: role })),
        h('div', { style: tab === 'assets' ? undefined : { display: 'none' } },
          h('div', { style: S.toolbar },
            h('span', { style: S.muted }, '项目范围'),
            h('select', {
              style: S.select, value: projectId,
              onChange: function (event) { setProjectId(event.target.value) },
            },
              h('option', { value: '' }, '全部可见项目'),
              (projects || []).map(function (project) {
                return h('option', { key: String(project.project_id), value: String(project.project_id) },
                  String(project.name || project.project_id))
              }),
            ),
          ),
          h(AssetsTab, { projectId: projectId, projectName: projectName, role: role })),
        h('div', { style: tab === 'skill' ? undefined : { display: 'none' } },
          h(SkillTab, { role: role })),
      )
    }

    function PanelIcon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 18
      const color = props && props.active ? TOKEN.brand : 'currentColor'
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true,
        style: { display: 'block', color: color },
      },
        h('ellipse', { cx: 12, cy: 6, rx: 8, ry: 3.2, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
        h('path', { d: 'M4 6v6c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2V6', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
        h('path', { d: 'M4 12v6c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2v-6', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 40, label: 'MemLake' }, PanelIcon)
        })
        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: PANEL_ID }, MemLakePanel)
        })
      },
    }
  },
})
