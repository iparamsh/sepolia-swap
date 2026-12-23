# 🦄 Sepolia Swap

A minimal token swap app built on **Uniswap V3**. Pick two tokens, type an amount, and trade straight from your own wallet.

It runs on the **Sepolia testnet**, so it uses free test tokens and no real money.

<p align="center">
  <img src="docs/screenshot.png" alt="The swap screen: a You pay box, a You receive box and a Connect wallet button" width="520">
</p>

## ✨ What it does

- 🔄 Swaps between **ETH**, **USDC** and **UNI**
- 💬 Shows a **live quote** from Uniswap, refreshed every 15 seconds
- 🏆 Checks all four Uniswap fee tiers and uses the **best price**
- 🛡️ Protects each swap with a **0.5% slippage limit**
- 👛 Connects to browser wallets such as **MetaMask**
- 🔗 Links to the finished transaction on **Etherscan**

## 🧭 How it works

There is no backend and no custom smart contract. The page talks to the blockchain directly: it **reads** through a public node and **writes** through your wallet.

```mermaid
flowchart LR
    You["🧑 You"] --> App["🖥️ Swap app<br/>(in your browser)"]
    App -->|"reads: quotes, balances<br/>free, no wallet needed"| Node["🌐 Public Sepolia node"]
    App -->|"writes: approve, swap<br/>you confirm, costs gas"| Wallet["👛 Your wallet"]
    Node --> Uni["🦄 Uniswap V3 contracts"]
    Wallet --> Uni
```

### The three steps of a swap

```mermaid
sequenceDiagram
    actor You as 🧑 You
    participant App as 🖥️ App
    participant Wallet as 👛 Wallet
    participant Uni as 🦄 Uniswap

    Note over You,Uni: 1. Quote (free)
    You->>App: Type 0.01 ETH
    App->>Uni: How much USDC is that?
    Uni-->>App: Best price across 4 pools

    Note over You,Uni: 2. Approve (skipped when paying with ETH)
    App->>Wallet: Allow Uniswap to take this token?
    You-->>Wallet: Confirm ✅

    Note over You,Uni: 3. Swap
    You->>App: Click Swap
    App->>Wallet: Sign this trade
    You-->>Wallet: Confirm ✅
    Wallet->>Uni: Tokens in
    Uni-->>Wallet: Tokens out 🎉
```

| Step | What happens | Contract call |
|---|---|---|
| **1. Quote** | Ask each fee tier's pool what it would pay, keep the best answer | `QuoterV2.quoteExactInputSingle` |
| **2. Approve** | Let the router take exactly the amount being sold | `ERC20.approve` |
| **3. Swap** | Trade, and cancel if the result is more than 0.5% below the quote | `SwapRouter02.exactInputSingle` |

### ETH needs special handling

Uniswap pools only hold ERC-20 tokens, and ETH is not one. Pools use **WETH** (wrapped ETH) instead, so the app picks one of three paths:

```mermaid
flowchart TD
    S["Swap"] --> A{"Receiving ETH?"}
    A -- No --> B{"Paying with ETH?"}
    B -- Yes --> P1["💎 ETH → token<br/>send ETH with the call,<br/>the router wraps it"]
    B -- No --> P2["🪙 token → token<br/>one plain swap"]
    A -- Yes --> P3["🎁 token → ETH<br/>swap + unwrap,<br/>bundled in one transaction"]
```

### One button, always the next step

```mermaid
flowchart LR
    A["Connect wallet"] --> B["Switch to Sepolia"] --> C["Enter an amount"] --> D["Approve"] --> E["Swap"] --> F["✅ Confirmed"]
```

## 🚀 Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/iparamsh/sepolia-swap.git
cd sepolia-swap
npm install
npm run dev
```

Open http://localhost:3000. Quotes work right away; to swap you also need:

1. A browser wallet such as [MetaMask](https://metamask.io/download), switched to the **Sepolia** network
2. Free test ETH from a Sepolia faucet

> [!NOTE]
> Prices on Sepolia are not realistic. Test pools are filled with arbitrary amounts, so a quote like "0.01 ETH = 465 USDC" is normal there.

## 🗂️ Project structure

```text
├── app/
│   ├── layout.tsx       Page shell
│   ├── page.tsx         Renders the swap screen
│   └── providers.tsx    Wallet + data-cache providers
├── components/
│   └── Swap.tsx         The UI and the quote / approve / swap logic
└── lib/
    ├── uniswap.ts       Contract addresses, token list, ABIs
    └── wagmi.ts         Network, wallet connector, RPC node
```

## 📜 Contracts used (Sepolia)

| Contract | Address |
|---|---|
| QuoterV2 | [`0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3`](https://sepolia.etherscan.io/address/0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3) |
| SwapRouter02 | [`0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E`](https://sepolia.etherscan.io/address/0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E) |
| WETH | [`0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14`](https://sepolia.etherscan.io/address/0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14) |
| USDC | [`0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238`](https://sepolia.etherscan.io/address/0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238) |
| UNI | [`0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984`](https://sepolia.etherscan.io/address/0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984) |

Addresses from the [Uniswap V3 deployments page](https://developers.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments).

## 🧰 Built with

| Tool | Role |
|---|---|
| [Next.js](https://nextjs.org) + [React](https://react.dev) | The web app |
| [wagmi](https://wagmi.sh) | Wallet connection and React hooks for the chain |
| [viem](https://viem.sh) | Encoding contract calls and token-amount maths |
| [TanStack Query](https://tanstack.com/query) | Caching and refreshing on-chain reads |
| [Tailwind CSS](https://tailwindcss.com) | Styling |

## ⚠️ Limitations

> [!WARNING]
> This is a learning project for a testnet. Do not point it at a real network without fixing the items below.

- **No deadline** on swaps, so a stuck transaction could execute later than intended
- **Single pool only**: pairs without a direct pool show "No route"
- **Fixed 0.5% slippage**, not adjustable
- **Browser-extension wallets only**, no WalletConnect or mobile wallets
- **Sepolia only**: another network needs new addresses in `lib/uniswap.ts`
