import { useEffect, useRef, useState } from 'react'
import { isMobile, metamaskDeepLink, useWallet } from './wallet'

type NodeRow = {
  nodeId: string
  points: number
  uptimeSec: number
  cap: number
  online: boolean
  rank: number
  specs?: { cpus?: number; gpu?: string | null; memGB?: number }
}
type Stats = { nodesOnline: number; nodesTotal: number; totalPoints: number }
type LeaderRow = { rank: number; id: string; wallet: string | null; points: number; uptimeSec: number; cap: number; online: boolean }

function fmtDur(sec: number) {
  sec = Math.round(sec || 0)
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`
}
const short = (a: string) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '')

export default function App() {
  const { address, hasWallet, walletName, connecting, error, connect, disconnect } = useWallet()
  const [nodes, setNodes] = useState<NodeRow[]>([])
  const [total, setTotal] = useState(0)
  const [stats, setStats] = useState<Stats | null>(null)
  const [leaders, setLeaders] = useState<LeaderRow[]>([])
  const [linkMsg, setLinkMsg] = useState('')
  const [linkCode, setLinkCode] = useState(() => new URLSearchParams(location.search).get('link') || '')
  const [linking, setLinking] = useState(false)
  const timer = useRef<number | null>(null)

  const api = location.origin

  async function loadNodes(addr: string) {
    try {
      const j = await (await fetch(api + '/v1/nodes/by-wallet?wallet=' + addr)).json()
      if (j.nodes) {
        setNodes(j.nodes)
        setTotal(j.totalPoints || 0)
      }
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    const load = () => {
      fetch(api + '/v1/network/stats')
        .then((r) => r.json())
        .then(setStats)
        .catch(() => {})
      fetch(api + '/v1/leaderboard')
        .then((r) => r.json())
        .then((j) => setLeaders(j.nodes || []))
        .catch(() => {})
    }
    load()
    const t = window.setInterval(load, 30000)
    return () => clearInterval(t)
  }, [api])

  useEffect(() => {
    if (!address) return
    loadNodes(address)
    if (timer.current) clearInterval(timer.current)
    timer.current = window.setInterval(() => loadNodes(address), 30000)

    return () => {
      if (timer.current) clearInterval(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address])

  // the desktop app opens /?link=CODE — the wallet owner approves it explicitly (no auto-approve)
  async function approveLink() {
    if (!address || !linkCode) return
    setLinking(true)
    try {
      const j = await (
        await fetch(api + '/v1/node/link-approve', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: linkCode, address }),
        })
      ).json()
      if (j.ok) {
        setLinkMsg('✓ Node linked to ' + short(address) + ' — return to the Gennode app.')
        loadNodes(address)
      } else {
        setLinkMsg('Could not link the node: ' + (j.error || 'unknown') + '. Start the link again from the app.')
      }
    } catch {
      setLinkMsg('Could not reach the network. Try again.')
    } finally {
      setLinking(false)
      setLinkCode('')
      history.replaceState(null, '', location.pathname)
    }
  }

  const connectButton = hasWallet ? (
    <button className="primary big" onClick={connect} disabled={connecting}>
      {connecting ? 'Check your wallet…' : 'Connect ' + walletName}
    </button>
  ) : isMobile() ? (
    <a className="btn primary big" href={metamaskDeepLink()}>
      Open in MetaMask app
    </a>
  ) : (
    <a className="btn primary big" href="https://metamask.io/download/" target="_blank" rel="noreferrer">
      Install MetaMask
    </a>
  )

  return (
    <div className="app">
      <header>
        <span className="brand">🧬 GENNODE</span>
        <span className="spacer" />
        {address ? (
          <span className="row">
            <span className="pill">{short(address)}</span>
            <button className="ghost" onClick={disconnect}>
              Disconnect
            </button>
          </span>
        ) : hasWallet ? (
          <button className="primary" onClick={connect} disabled={connecting}>
            Connect wallet
          </button>
        ) : null}
      </header>

      <h1>Your node dashboard</h1>
      <p className="muted">
        Connect your wallet (MetaMask or any browser wallet) to see your nodes and points. Your node's rewards link to this address.
      </p>

      {linkMsg && <div className="card accent">{linkMsg}</div>}

      {linkCode && (
        <div className="card accent center">
          <h3>Link your node</h3>
          {address ? (
            <>
              <p className="muted">
                The Gennode app asked to link a node to <b className="mono">{short(address)}</b>. Rewards for that node go
                to this wallet.
              </p>
              <button className="primary big" onClick={approveLink} disabled={linking}>
                {linking ? 'Linking…' : 'Link node to this wallet'}
              </button>
            </>
          ) : (
            <>
              <p className="muted">Connect your wallet to finish linking the node you started in the Gennode app.</p>
              {connectButton}
            </>
          )}
        </div>
      )}

      {!address ? (
        <div className="card center">
          <p className="muted">Connect to see your node and points.</p>
          {connectButton}
          {error && <p className="muted small">{error}</p>}
          <p className="muted small">
            No browser wallet? Link from the terminal instead: <code>npx @gennode/node wallet 0xYOUR_ADDRESS</code>
          </p>
        </div>
      ) : (
        <div className="card">
          <h3>Your node{nodes.length === 1 ? '' : 's'}</h3>
          {nodes.length === 0 ? (
            <p className="muted">
              No node linked to this wallet yet. Run the app, click <b>Connect wallet</b>, and it appears here.
            </p>
          ) : (
            nodes.map((n) => (
              <div key={n.nodeId} className="noderow">
                <div className="nrhead">
                  <span className="mono">{n.nodeId}</span>
                  <span className={n.online ? 'on' : 'off'}>{n.online ? '● online' : '○ offline'}</span>
                </div>
                <div className="stats">
                  <div>
                    <b>{n.points.toLocaleString()}</b>
                    <span>points</span>
                  </div>
                  <div>
                    <b>{fmtDur(n.uptimeSec)}</b>
                    <span>uptime</span>
                  </div>
                  <div>
                    <b>#{n.rank}</b>
                    <span>rank</span>
                  </div>
                  <div>
                    <b>×{n.cap}</b>
                    <span>cap</span>
                  </div>
                </div>
                {n.specs && (
                  <div className="muted small">
                    {(n.specs.cpus ?? '?') + '-core · ' + (n.specs.gpu || 'no GPU') + ' · ' + (n.specs.memGB ?? '?') + 'GB'}
                  </div>
                )}
              </div>
            ))
          )}
          {total > 0 && <p className="muted">Total: {total.toLocaleString()} points</p>}
        </div>
      )}

      <div className="card">
        <h3>Network</h3>
        <div className="stats">
          <div>
            <b>{stats ? stats.nodesOnline : '—'}</b>
            <span>online</span>
          </div>
          <div>
            <b>{stats ? stats.nodesTotal : '—'}</b>
            <span>nodes</span>
          </div>
          <div>
            <b>{stats ? stats.totalPoints.toLocaleString() : '—'}</b>
            <span>points</span>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Leaderboard — top nodes</h3>
        {leaders.length === 0 ? (
          <p className="muted">
            No nodes yet. Be the first — <code>npx @gennode/node</code>.
          </p>
        ) : (
          <table className="lb">
            <thead>
              <tr>
                <th>#</th>
                <th>Node</th>
                <th>Wallet</th>
                <th>Points</th>
                <th>Uptime</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {leaders.map((l) => (
                <tr key={l.id}>
                  <td>{l.rank}</td>
                  <td className="mono">{l.id}</td>
                  <td className="mono muted">{l.wallet || '—'}</td>
                  <td>{l.points.toLocaleString()}</td>
                  <td>{fmtDur(l.uptimeSec)}</td>
                  <td>{l.online ? <span className="on">●</span> : <span className="off">○</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <footer>
        Run a node: <code>npx @gennode/node</code> · <a href="https://gennode.org">gennode.org</a> ·{' '}
        <a href="https://docs.gennode.org">docs</a>
      </footer>
    </div>
  )
}
