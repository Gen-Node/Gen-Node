import { useCallback, useEffect, useState } from 'react'

/*
 * Minimal browser-wallet connect (MetaMask first; any EIP-1193 wallet works).
 * Temporary replacement for Privy until launch. No SDK: EIP-6963 discovery + window.ethereum fallback.
 */

type Eip1193 = {
  request: (a: { method: string; params?: unknown[] }) => Promise<unknown>
  on?: (ev: string, fn: (...a: any[]) => void) => void
  removeListener?: (ev: string, fn: (...a: any[]) => void) => void
}
type Announced = { info: { rdns: string; name: string }; provider: Eip1193 }

const announced: Announced[] = []
if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', (e: Event) => {
    const d = (e as CustomEvent<Announced>).detail
    if (d && !announced.some((a) => a.info.rdns === d.info.rdns)) announced.push(d)
  })
  window.dispatchEvent(new Event('eip6963:requestProvider'))
}

function pick(): { provider: Eip1193; name: string } | null {
  const mm = announced.find((a) => a.info.rdns === 'io.metamask')
  if (mm) return { provider: mm.provider, name: mm.info.name }
  if (announced[0]) return { provider: announced[0].provider, name: announced[0].info.name }
  const eth = (window as unknown as { ethereum?: Eip1193 & { isMetaMask?: boolean } }).ethereum
  return eth ? { provider: eth, name: eth.isMetaMask ? 'MetaMask' : 'Browser wallet' } : null
}

const REMEMBER = 'gn_wallet_connected'
export const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
export const metamaskDeepLink = () =>
  `https://metamask.app.link/dapp/${location.host}${location.pathname}${location.search}`

export function useWallet() {
  const [address, setAddress] = useState('')
  const [hasWallet, setHasWallet] = useState(false)
  const [walletName, setWalletName] = useState('MetaMask')
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    // give EIP-6963 wallets a moment to announce themselves
    const t = window.setTimeout(async () => {
      const w = pick()
      setHasWallet(!!w)
      if (!w) return
      setWalletName(w.name)
      const onAccounts = (acc: string[]) => setAddress((acc?.[0] || '').toLowerCase())
      w.provider.on?.('accountsChanged', onAccounts)
      if (localStorage.getItem(REMEMBER) === '1') {
        try {
          onAccounts((await w.provider.request({ method: 'eth_accounts' })) as string[])
        } catch {
          /* ignore */
        }
      }
    }, 150)
    return () => clearTimeout(t)
  }, [])

  const connect = useCallback(async () => {
    const w = pick()
    if (!w) return
    setError('')
    setConnecting(true)
    try {
      const acc = (await w.provider.request({ method: 'eth_requestAccounts' })) as string[]
      setAddress((acc?.[0] || '').toLowerCase())
      localStorage.setItem(REMEMBER, '1')
    } catch (e) {
      const code = (e as { code?: number })?.code
      setError(code === 4001 ? 'Connection request was rejected in the wallet.' : 'Could not connect the wallet.')
    } finally {
      setConnecting(false)
    }
  }, [])

  const disconnect = useCallback(async () => {
    localStorage.removeItem(REMEMBER)
    setAddress('')
    try {
      await pick()?.provider.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] })
    } catch {
      /* not every wallet supports revoking; forgetting locally is enough */
    }
  }, [])

  return { address, hasWallet, walletName, connecting, error, connect, disconnect }
}
