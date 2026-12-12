import { useEffect, useState } from 'react'

export const API_URL = 'https://app.gennode.org'

export type NetworkStats = {
  nodesTotal: number
  nodesOnline: number
  totalPoints: number
  totalUptimeSec: number
}

export type LeaderRow = {
  rank: number
  id: string
  wallet: string | null
  points: number
  uptimeSec: number
  cap: number
  online: boolean
}

export type NetworkState = {
  stats: NetworkStats | null
  top: LeaderRow[]
  error: boolean
}

// One shared poller for every component on the page.
let state: NetworkState = { stats: null, top: [], error: false }
const subs = new Set<(s: NetworkState) => void>()
let timer: number | undefined

async function poll() {
  try {
    const [s, l] = await Promise.all([
      fetch(`${API_URL}/v1/network/stats`).then((r) => (r.ok ? r.json() : Promise.reject(r.status))),
      fetch(`${API_URL}/v1/leaderboard`).then((r) => (r.ok ? r.json() : Promise.reject(r.status))),
    ])
    state = { stats: s as NetworkStats, top: ((l?.nodes ?? []) as LeaderRow[]).slice(0, 5), error: false }
  } catch {
    state = { ...state, error: true }
  }
  subs.forEach((f) => f(state))
}

export function useNetwork(): NetworkState {
  const [s, set] = useState(state)
  useEffect(() => {
    subs.add(set)
    if (subs.size === 1) {
      poll()
      timer = window.setInterval(poll, 30_000)
    }
    return () => {
      subs.delete(set)
      if (subs.size === 0) window.clearInterval(timer)
    }
  }, [])
  return s
}

export function compact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`
  return n.toLocaleString('en-US')
}
