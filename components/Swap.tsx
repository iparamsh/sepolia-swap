"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { encodeFunctionData, formatUnits, parseUnits } from "viem";
import { sepolia } from "wagmi/chains";
import {
  useBalance,
  useConnect,
  useConnection,
  useConnectors,
  useDisconnect,
  usePublicClient,
  useReadContract,
  useSwitchChain,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";
import {
  FEE_TIERS,
  QUOTER,
  SLIPPAGE_BPS,
  SWAP_ROUTER,
  TOKENS,
  erc20Abi,
  quoterAbi,
  routerAbi,
  type Token,
} from "@/lib/uniswap";

export function Swap() {
  const { address, chainId, isConnected } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();
  const publicClient = usePublicClient({ chainId: sepolia.id });
  const queryClient = useQueryClient();

  const [tokenIn, setTokenIn] = useState<Token>(TOKENS[0]);
  const [tokenOut, setTokenOut] = useState<Token>(TOKENS[1]);
  const [input, setInput] = useState("");

  // Wait until typing pauses before asking the chain for a quote.
  const debouncedInput = useDebounced(input, 300);
  const amountIn = toUnits(debouncedInput, tokenIn.decimals);

  // 1. QUOTE: ask Uniswap's Quoter how much we'd get, in every fee tier,
  //    and keep the best answer. This is a free read; nothing is sent on-chain.
  const quote = useQuery({
    queryKey: ["quote", tokenIn.symbol, tokenOut.symbol, amountIn.toString()],
    enabled: !!publicClient && amountIn > 0n,
    refetchInterval: 15_000,
    queryFn: async () => {
      const results = await Promise.all(
        FEE_TIERS.map((fee) =>
          publicClient!
            .simulateContract({
              address: QUOTER,
              abi: quoterAbi,
              functionName: "quoteExactInputSingle",
              args: [
                {
                  tokenIn: tokenIn.address,
                  tokenOut: tokenOut.address,
                  amountIn,
                  fee,
                  sqrtPriceLimitX96: 0n,
                },
              ],
            })
            .then((r) => ({ fee, amountOut: r.result[0] }))
            .catch(() => null), // no pool (or no liquidity) in this fee tier
        ),
      );
      const best = results
        .filter((r) => r !== null)
        .sort((a, b) => (b.amountOut > a.amountOut ? 1 : -1))[0];
      if (!best) throw new Error("No Uniswap pool has liquidity for this pair.");
      return best;
    },
  });

  // Balances: ETH comes from the account itself, ERC-20s from the token contract.
  const ethBalance = useBalance({ address, chainId: sepolia.id });
  const erc20Balance = useReadContract({
    address: tokenIn.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address && [address],
    chainId: sepolia.id,
    query: { enabled: !!address && !tokenIn.isNative },
  });
  const balance = tokenIn.isNative ? ethBalance.data?.value : erc20Balance.data;

  // 2. APPROVE: an ERC-20 can only be pulled from your wallet by a contract
  //    you have approved. ETH is sent with the transaction, so it needs none.
  const allowance = useReadContract({
    address: tokenIn.address,
    abi: erc20Abi,
    functionName: "allowance",
    args: address && [address, SWAP_ROUTER],
    chainId: sepolia.id,
    query: { enabled: !!address && !tokenIn.isNative },
  });
  const needsApproval =
    !tokenIn.isNative && amountIn > 0n && (allowance.data ?? 0n) < amountIn;

  const write = useWriteContract();
  const receipt = useWaitForTransactionReceipt({ hash: write.data });

  // Once a transaction is mined, refresh balances, allowance and the quote.
  useEffect(() => {
    if (receipt.isSuccess) queryClient.invalidateQueries();
  }, [receipt.isSuccess, queryClient]);

  function approve() {
    write.mutate({
      address: tokenIn.address,
      abi: erc20Abi,
      functionName: "approve",
      args: [SWAP_ROUTER, amountIn],
      chainId: sepolia.id,
    });
  }

  // 3. SWAP: call the Router. `amountOutMinimum` protects against the price
  //    moving between the quote and the moment the transaction is mined.
  function swap() {
    if (!address || !quote.data) return;
    const minOut = (quote.data.amountOut * (10_000n - SLIPPAGE_BPS)) / 10_000n;
    const params = {
      tokenIn: tokenIn.address,
      tokenOut: tokenOut.address,
      fee: quote.data.fee,
      recipient: address,
      amountIn,
      amountOutMinimum: minOut,
      sqrtPriceLimitX96: 0n,
    };

    if (tokenOut.isNative) {
      // Pools pay out WETH, not ETH. So: swap with the router as recipient,
      // then have it unwrap the WETH and send ETH to us, in one transaction.
      write.mutate({
        address: SWAP_ROUTER,
        abi: routerAbi,
        functionName: "multicall",
        chainId: sepolia.id,
        args: [
          [
            encodeFunctionData({
              abi: routerAbi,
              functionName: "exactInputSingle",
              args: [{ ...params, recipient: SWAP_ROUTER }],
            }),
            encodeFunctionData({
              abi: routerAbi,
              functionName: "unwrapWETH9",
              args: [minOut, address],
            }),
          ],
        ],
      });
    } else {
      write.mutate({
        address: SWAP_ROUTER,
        abi: routerAbi,
        functionName: "exactInputSingle",
        args: [params],
        chainId: sepolia.id,
        // When paying with ETH, attach it; the router wraps it into WETH.
        value: tokenIn.isNative ? amountIn : undefined,
      });
    }
  }

  function flip() {
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    setInput("");
    write.reset();
  }

  function pick(side: "in" | "out", symbol: string) {
    const token = TOKENS.find((t) => t.symbol === symbol)!;
    const other = side === "in" ? tokenOut : tokenIn;
    if (token.symbol === other.symbol) return flip();
    if (side === "in") setTokenIn(token);
    else setTokenOut(token);
    write.reset();
  }

  const busy = write.isPending || receipt.isLoading;
  const insufficient = balance !== undefined && amountIn > balance;
  const wrongChain = isConnected && chainId !== sepolia.id;
  const error = write.error ?? receipt.error ?? connect.error;

  let action: { label: string; onClick?: () => void };
  if (!isConnected) {
    action = {
      label: connect.isPending ? "Connecting…" : "Connect wallet",
      onClick: () => connectors[0] && connect.mutate({ connector: connectors[0] }),
    };
  } else if (wrongChain) {
    action = {
      label: "Switch to Sepolia",
      onClick: () => switchChain.mutate({ chainId: sepolia.id }),
    };
  } else if (amountIn === 0n) {
    action = { label: "Enter an amount" };
  } else if (insufficient) {
    action = { label: `Not enough ${tokenIn.symbol}` };
  } else if (busy) {
    action = { label: write.isPending ? "Confirm in wallet…" : "Waiting for confirmation…" };
  } else if (!quote.data) {
    action = { label: quote.isError ? "No route" : "Fetching quote…" };
  } else if (needsApproval) {
    action = { label: `Approve ${tokenIn.symbol}`, onClick: approve };
  } else {
    action = { label: "Swap", onClick: swap };
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-lg font-semibold">Swap on Sepolia</h1>
        {isConnected && address && (
          <button
            onClick={() => disconnect.mutate()}
            className="rounded-full bg-zinc-100 px-3 py-1 font-mono text-xs hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"
            title="Disconnect"
          >
            {address.slice(0, 6)}…{address.slice(-4)}
          </button>
        )}
      </div>

      <Field label="You pay">
        <input
          inputMode="decimal"
          placeholder="0"
          value={input}
          onChange={(e) => {
            if (/^\d*\.?\d*$/.test(e.target.value)) setInput(e.target.value);
          }}
          className="min-w-0 flex-1 bg-transparent text-2xl outline-none"
        />
        <TokenSelect value={tokenIn.symbol} onChange={(s) => pick("in", s)} />
      </Field>
      <p className="mt-1 h-4 px-1 text-xs text-zinc-500">
        {balance !== undefined &&
          `Balance: ${trim(formatUnits(balance, tokenIn.decimals))} ${tokenIn.symbol}`}
      </p>

      <div className="my-1 flex justify-center">
        <button
          onClick={flip}
          aria-label="Switch tokens"
          className="rounded-full border border-zinc-200 px-2 py-1 text-sm hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800"
        >
          ↓↑
        </button>
      </div>

      <Field label="You receive (estimated)">
        <span className="min-w-0 flex-1 truncate text-2xl">
          {amountIn > 0n && quote.data
            ? trim(formatUnits(quote.data.amountOut, tokenOut.decimals))
            : "0"}
        </span>
        <TokenSelect value={tokenOut.symbol} onChange={(s) => pick("out", s)} />
      </Field>
      <p className="mt-1 h-4 px-1 text-xs text-zinc-500">
        {amountIn > 0n && quote.data && `Pool fee ${quote.data.fee / 10_000}% · max slippage 0.5%`}
        {amountIn > 0n && quote.isError && quote.error.message}
      </p>

      <button
        onClick={action.onClick}
        disabled={!action.onClick}
        className="mt-4 w-full rounded-xl bg-pink-600 py-3 font-semibold text-white hover:bg-pink-700 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-800"
      >
        {action.label}
      </button>

      {receipt.isSuccess && write.data && (
        <p className="mt-3 text-sm text-green-600">
          Confirmed.{" "}
          <a
            className="underline"
            href={`https://sepolia.etherscan.io/tx/${write.data}`}
            target="_blank"
            rel="noreferrer"
          >
            View on Etherscan
          </a>
        </p>
      )}
      {error && (error.name as string) === "ProviderNotFoundError" ? (
        // No wallet extension in this browser, so there is nothing to connect to.
        <p className="mt-3 text-sm text-amber-600">
          No wallet found in this browser.{" "}
          <a
            className="underline"
            href="https://metamask.io/download"
            target="_blank"
            rel="noreferrer"
          >
            Install MetaMask
          </a>
          , then reload this page.
        </p>
      ) : (
        error && (
          <p className="mt-3 break-words text-sm text-red-600">
            {"shortMessage" in error ? error.shortMessage : error.message}
          </p>
        )
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-zinc-100 p-3 dark:bg-zinc-900">
      <p className="mb-1 text-xs text-zinc-500">{label}</p>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

function TokenSelect({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium dark:border-zinc-700 dark:bg-zinc-800"
    >
      {TOKENS.map((t) => (
        <option key={t.symbol}>{t.symbol}</option>
      ))}
    </select>
  );
}

/** "1.5" with 6 decimals becomes 1500000n. Returns 0n for unfinished input. */
function toUnits(value: string, decimals: number): bigint {
  try {
    return parseUnits(value, decimals);
  } catch {
    return 0n;
  }
}

/** Show at most 6 decimal places. */
function trim(value: string): string {
  const [whole, frac] = value.split(".");
  if (!frac) return whole;
  const cut = frac.slice(0, 6).replace(/0+$/, "");
  return cut ? `${whole}.${cut}` : whole;
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}
