import { parseAbi, type Address } from "viem";

// Uniswap V3 contracts on the Sepolia testnet.
// Source: https://developers.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments
export const QUOTER: Address = "0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3";
export const SWAP_ROUTER: Address = "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E";
export const WETH: Address = "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14";

export type Token = {
  symbol: string;
  decimals: number;
  /** The ERC-20 address Uniswap routes through. For ETH this is WETH. */
  address: Address;
  /** True for ETH itself, which is not an ERC-20 and needs no approval. */
  isNative: boolean;
};

export const TOKENS: Token[] = [
  { symbol: "ETH", decimals: 18, address: WETH, isNative: true },
  {
    symbol: "USDC",
    decimals: 6,
    address: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
    isNative: false,
  },
  {
    symbol: "UNI",
    decimals: 18,
    address: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
    isNative: false,
  },
];

// Each pool charges a fixed fee. The same pair can have a pool per fee tier
// (0.01%, 0.05%, 0.3%, 1%), so we ask for a quote from each and use the best.
export const FEE_TIERS = [100, 500, 3000, 10000] as const;

// We accept up to 0.5% less than the quoted amount before the swap reverts.
export const SLIPPAGE_BPS = 50n;

// ---------------------------------------------------------------------------
// ABIs
//
// An ABI is the "menu" of a contract: the functions the app is allowed to call,
// what each one takes in, and what it gives back. Only the functions this app
// uses are listed. Each `struct` line describes a bundle of inputs that is
// passed to a function as one argument.
// ---------------------------------------------------------------------------

// QUOTER: "how much tokenOut would I get for amountIn of tokenIn?"
//   in:  tokenIn, tokenOut   the two token addresses
//        amountIn            how much we are selling
//        fee                 which pool to ask (100, 500, 3000 or 10000)
//        sqrtPriceLimitX96   price limit; 0 means none
//   out: amountOut           how much we would receive (the only value we use)
export const quoterAbi = parseAbi([
  "struct QuoteParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }",
  "function quoteExactInputSingle(QuoteParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);

// ROUTER: does the actual trade.
//
// exactInputSingle: "sell exactly amountIn of tokenIn for tokenOut"
//   in:  tokenIn, tokenOut   the two token addresses
//        fee                 which pool to trade in
//        recipient           who receives the tokenOut
//        amountIn            how much we are selling
//        amountOutMinimum    cancel the swap if we would get less than this
//        sqrtPriceLimitX96   price limit; 0 means none
//   out: amountOut           how much was received
//
// unwrapWETH9: turn the router's WETH back into ETH and send it to `recipient`.
//
// multicall: run several router calls in one transaction (all or nothing).
export const routerAbi = parseAbi([
  "struct SwapParams { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }",
  "function exactInputSingle(SwapParams params) payable returns (uint256 amountOut)",
  "function unwrapWETH9(uint256 amountMinimum, address recipient) payable",
  "function multicall(bytes[] data) payable returns (bytes[] results)",
]);

// ERC-20: the three functions every token contract has that we need.
//   balanceOf   how many tokens `owner` holds
//   allowance   how many of `owner`'s tokens `spender` may take
//   approve     let `spender` take up to `amount` of my tokens
export const erc20Abi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);
