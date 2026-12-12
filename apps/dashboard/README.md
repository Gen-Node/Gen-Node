# @gennode/dashboard

The Gennode operator dashboard at **[app.gennode.org](https://app.gennode.org)** — **Vite + React 18 + TypeScript**, wallet connect via any injected browser wallet (MetaMask first, EIP-6963 + `window.ethereum`, no SDK).

## Develop
```bash
npm install
npm run dev        # Vite dev server (API calls hit location.origin — run the gateway for live data)
npm run build      # -> dist/
```

## Serving model
In production the dashboard is **not** served by Vite: [`apps/gateway/server.mjs`](../gateway) serves the built `dist/` at `/` with SPA fallback. To see it end-to-end, run `npm run build` here, then start the gateway.

## What it does
- **Connect a wallet** (MetaMask or any browser wallet). Node links from the desktop app (`/?link=CODE`) are approved explicitly with a button. No browser wallet: `npx @gennode/node wallet 0x…`.
- **Your nodes** — points, uptime, rank, capacity and specs via `GET /v1/nodes/by-wallet`.
- **Approve wallet-link codes** from the desktop app / CLI: opening `/?link=<code>` posts to `/v1/node/link-approve` and attaches your wallet to that node.
- **Leaderboard and live network stats** (`/v1/leaderboard`, `/v1/network/stats`), refreshed every 30s.

> One device = one node = one wallet.
