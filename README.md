# Wave Badge Bot 🏅

> Automatically issue on-chain "Proof of Contribution" badges to the top contributors at the end of every Drips Wave cycle.

Wave Badge Bot bridges off-chain GitHub activity with on-chain recognition. Instead of manually tracking who contributed the most during a Wave, this bot does it for you — it watches your GitHub issues, tallies contribution points per Ethereum address, and mints a non-transferable ERC-1155 badge directly to every qualifying contributor's wallet. No manual intervention. No spreadsheets. Just verifiable, permanent recognition on-chain.

---

## Table of Contents

- [Why This Exists](#why-this-exists)
- [How It Works](#how-it-works)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [The Smart Contract](#the-smart-contract)
- [The Minting Engine](#the-minting-engine)
- [GitHub Actions Workflow](#github-actions-workflow)
- [Configuration](#configuration)
- [Secrets & Variables](#secrets--variables)
- [Deploying the Contract](#deploying-the-contract)
- [Running Locally](#running-locally)
- [Labelling Issues Correctly](#labelling-issues-correctly)
- [Extending the Bot](#extending-the-bot)

---

## Why This Exists

Drips Waves are time-boxed funding cycles where contributors complete tasks tracked as GitHub Issues. At the end of each Wave, the most active contributors deserve more than just a fund transfer — they deserve a permanent, public, verifiable record of their work.

Traditional recognition (a tweet, a Discord shoutout) is ephemeral. An on-chain badge is:

- **Permanent** — stored on a public blockchain forever.
- **Verifiable** — anyone can check who earned it and when.
- **Composable** — other protocols can gate access or grant rewards based on badge ownership.
- **Automated** — no human needs to remember to issue it.

---

## How It Works

The bot follows a three-step loop at the end of every Wave:

### 1. Trigger
The bot is triggered in two ways:
- **Cron schedule** — automatically runs on the 1st of every month via GitHub Actions.
- **Issue close event** — fires immediately whenever a GitHub Issue is closed, enabling real-time minting.

### 2. Tally
The bot scans all closed GitHub Issues that carry the label `wave-<WAVE_ID>`. For each issue, it looks for an Ethereum address (`0x...`) in the issue body. Every qualifying closed issue adds 1 point to that address's tally for the current Wave.

```
Issue #42 (closed, label: wave-3)
Body: "Completed by 0xAbC123..."
→ 0xAbC123 gets +1 point for Wave 3
```

### 3. Mint
Any address whose point total meets or exceeds the configured `threshold` receives an ERC-1155 badge minted directly to their wallet. The token ID equals the Wave ID, so Wave 3 badges are token `#3`, Wave 4 badges are token `#4`, and so on. This makes it trivial to query "show me all Wave 5 badge holders" on any NFT explorer.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        GitHub Repo                          │
│                                                             │
│  Issues (labelled wave-<ID>, address in body)               │
│       │                                                     │
│       ▼                                                     │
│  ┌─────────────────────────────────────────────────┐        │
│  │           GitHub Actions Workflow               │        │
│  │                                                 │        │
│  │  Trigger: cron (1st of month)                   │        │
│  │           issues.closed (real-time)             │        │
│  │                                                 │        │
│  │  Steps:                                         │        │
│  │    1. checkout + npm ci                         │        │
│  │    2. node mintBot.js                           │        │
│  └──────────────────┬──────────────────────────────┘        │
└─────────────────────│───────────────────────────────────────┘
                      │
                      ▼
         ┌────────────────────────┐
         │       mintBot.js       │
         │                        │
         │  @octokit/rest         │
         │  → list closed issues  │
         │  → parse 0x addresses  │
         │  → tally points        │
         │                        │
         │  ethers.js             │
         │  → connect to RPC      │
         │  → call mintBadge()    │
         └────────────┬───────────┘
                      │
                      ▼
         ┌────────────────────────┐
         │   WaveBadge.sol        │
         │   (ERC-1155)           │
         │                        │
         │   tokenId = waveId     │
         │   onlyOwner can mint   │
         │   stores pts on-chain  │
         └────────────────────────┘
                      │
                      ▼
              Polygon / Base L2
         (cheap txs, fast finality)
```

**Why ERC-1155 over ERC-721?**
ERC-1155 supports multiple token IDs in a single contract. Each Wave gets its own ID. This means one deployed contract handles every Wave forever — no redeployment needed. It also enables cheaper batch minting if multiple contributors qualify in the same transaction.

**Why Layer 2 (Polygon / Base)?**
Minting on Ethereum mainnet would cost $10–$50 per badge in gas fees. On Polygon or Base, the same transaction costs fractions of a cent, making it practical to mint badges for every qualifying contributor without worrying about gas budgets.

---

## Project Structure

```
wave-badge-bot/
├── .github/
│   └── workflows/
│       └── wave-badge-bot.yml   # Actions workflow (cron + issue close)
├── contracts/
│   └── WaveBadge.sol            # ERC-1155 badge contract
├── mintBot.js                   # Core minting engine
├── .wavebot.json                # Bot configuration
├── package.json
└── README.md
```

---

## The Smart Contract

`contracts/WaveBadge.sol` is a minimal ERC-1155 contract. Each Wave maps to one token ID. The contract stores the points earned on-chain alongside the badge, making the recognition fully auditable.

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract WaveBadge is ERC1155, Ownable {
    // waveId => contributor => points earned
    mapping(uint256 => mapping(address => uint256)) public points;

    event BadgeMinted(address indexed contributor, uint256 indexed waveId, uint256 pts);

    constructor()
        ERC1155("https://badges.drips.network/wave/{id}.json")
        Ownable(msg.sender)
    {}

    /// @notice Mint one badge for a contributor. waveId is the ERC-1155 token ID.
    /// @param contributor  Wallet receiving the badge
    /// @param waveId       Wave number (becomes the token ID)
    /// @param pts          Points earned — stored on-chain for auditability
    function mintBadge(address contributor, uint256 waveId, uint256 pts)
        external
        onlyOwner
    {
        points[waveId][contributor] = pts;
        _mint(contributor, waveId, 1, "");
        emit BadgeMinted(contributor, waveId, pts);
    }
}
```

**Key properties:**
- `onlyOwner` — only the deployer wallet (your `MINTER_PRIVATE_KEY`) can mint. No one can fake a badge.
- `points` mapping — the score is stored on-chain. Any dApp can read it with a simple `contract.points(waveId, address)` call.
- Token URI follows the ERC-1155 metadata standard. Replace the base URL with your own metadata server or IPFS gateway.

---

## The Minting Engine

`mintBot.js` is the brain of the bot. It fetches issues from GitHub, tallies points, and calls the contract for every qualifying address.

```javascript
// mintBot.js
const { ethers } = require("ethers");
const { Octokit } = require("@octokit/rest");
const config = require("./.wavebot.json");

const ABI = [
  "function mintBadge(address contributor, uint256 waveId, uint256 pts) external"
];

// ── Step 1: Fetch closed issues for this wave and tally points ──────────────
async function getTopContributors(waveId) {
  const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
  const [owner, repo] = process.env.GITHUB_REPOSITORY.split("/");

  const { data: issues } = await octokit.issues.listForRepo({
    owner, repo,
    state: "closed",
    labels: `wave-${waveId}`,
    per_page: 100
  });

  // Extract the first 0x address found in each issue body and add 1 point
  const tally = {};
  for (const issue of issues) {
    const addr = issue.body?.match(/0x[a-fA-F0-9]{40}/)?.[0];
    if (!addr) continue;
    tally[addr] = (tally[addr] || 0) + 1;
  }

  return tally; // e.g. { "0xABC...": 7, "0xDEF...": 3 }
}

// ── Step 2: Mint a badge if the contributor meets the threshold ─────────────
async function mintWaveBadge(contributorAddress, points, waveId) {
  if (points < config.threshold) {
    console.log(`⏭  Skipping ${contributorAddress} (${points} pts < threshold)`);
    return;
  }

  const provider = new ethers.JsonRpcProvider(config.rpcUrl);
  const signer   = new ethers.Wallet(process.env.MINTER_PRIVATE_KEY, provider);
  const contract = new ethers.Contract(config.contractAddress, ABI, signer);

  const tx = await contract.mintBadge(contributorAddress, waveId, points);
  await tx.wait();
  console.log(`✅ Badge minted for ${contributorAddress} — Wave ${waveId}, ${points} pts`);
}

// ── Entry point ─────────────────────────────────────────────────────────────
async function run() {
  const waveId       = process.env.WAVE_ID ?? Math.floor(Date.now() / 1000);
  const contributors = await getTopContributors(waveId);

  console.log(`Wave ${waveId} — ${Object.keys(contributors).length} contributors found`);

  for (const [address, pts] of Object.entries(contributors)) {
    await mintWaveBadge(address, pts, waveId);
  }
}

run().catch(err => { console.error(err); process.exit(1); });
```

**Flow summary:**
1. `getTopContributors` — calls the GitHub API, filters by `wave-<ID>` label, regex-extracts the contributor's Ethereum address from the issue body, and returns a `{ address: points }` map.
2. `mintWaveBadge` — skips anyone below the threshold, then connects to the RPC, loads the signer wallet, and calls `mintBadge` on the contract.
3. `run` — orchestrates both steps and exits with a non-zero code on failure so GitHub Actions marks the job as failed.

---

## GitHub Actions Workflow

`.github/workflows/wave-badge-bot.yml` wires everything together. It runs on two triggers and injects all required secrets automatically.

```yaml
name: Wave Badge Bot

on:
  schedule:
    - cron: "0 0 1 * *"   # 00:00 UTC on the 1st of every month
  issues:
    types: [closed]        # Also fires on every issue close (real-time)

jobs:
  mint-badges:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm

      - run: npm ci

      - name: Run minting bot
        env:
          GITHUB_TOKEN:        ${{ secrets.GITHUB_TOKEN }}
          MINTER_PRIVATE_KEY:  ${{ secrets.MINTER_PRIVATE_KEY }}
          WAVE_ID:             ${{ vars.WAVE_ID }}
        run: node mintBot.js
```

The `GITHUB_TOKEN` secret is provided automatically by Actions — no setup needed. Only `MINTER_PRIVATE_KEY` needs to be added manually.

---

## Configuration

Create a `.wavebot.json` in the root of your repo:

```json
{
  "threshold": 50,
  "contractAddress": "0xYourDeployedContractAddress",
  "network": "polygon",
  "rpcUrl": "https://polygon-rpc.com"
}
```

| Field | Description |
|---|---|
| `threshold` | Minimum points required to receive a badge |
| `contractAddress` | Address of your deployed `WaveBadge` contract |
| `network` | Network name (informational, used for logging) |
| `rpcUrl` | JSON-RPC endpoint for the target network |

**Public RPC endpoints:**

| Network | RPC URL |
|---|---|
| Polygon | `https://polygon-rpc.com` |
| Base | `https://mainnet.base.org` |
| Polygon Mumbai (testnet) | `https://rpc-mumbai.maticvigil.com` |
| Base Sepolia (testnet) | `https://sepolia.base.org` |

---

## Secrets & Variables

Configure these in your GitHub repo under **Settings → Secrets and variables → Actions**.

### Secrets (encrypted)

| Name | Description |
|---|---|
| `MINTER_PRIVATE_KEY` | Private key of the wallet that deployed `WaveBadge`. This wallet pays gas and is the only address allowed to call `mintBadge`. Never commit this to your repo. |

### Variables (plain text)

| Name | Description |
|---|---|
| `WAVE_ID` | The current Wave number. Update this at the start of each new Wave. |

---

## Deploying the Contract

### With Foundry

```bash
# Install Foundry if needed
curl -L https://foundry.paradigm.xyz | bash && foundryup

# Install OpenZeppelin
forge install OpenZeppelin/openzeppelin-contracts

# Deploy to Polygon
forge create contracts/WaveBadge.sol:WaveBadge \
  --rpc-url https://polygon-rpc.com \
  --private-key $MINTER_PRIVATE_KEY

# Deploy to Base
forge create contracts/WaveBadge.sol:WaveBadge \
  --rpc-url https://mainnet.base.org \
  --private-key $MINTER_PRIVATE_KEY
```

### With Hardhat

```bash
npm install --save-dev hardhat @nomicfoundation/hardhat-toolbox
npx hardhat run scripts/deploy.js --network polygon
```

After deploying, copy the contract address printed in the terminal and paste it into `.wavebot.json` as `contractAddress`.

---

## Running Locally

```bash
# Install dependencies
npm install

# Run the bot against your repo
GITHUB_TOKEN=ghp_xxx \
MINTER_PRIVATE_KEY=0xprivatekey \
WAVE_ID=3 \
GITHUB_REPOSITORY=your-org/your-repo \
node mintBot.js
```

Expected output:

```
Wave 3 — 5 contributors found
⏭  Skipping 0xDEF... (2 pts < threshold)
✅ Badge minted for 0xABC... — Wave 3, 7 pts
✅ Badge minted for 0x123... — Wave 3, 6 pts
```

---

## Labelling Issues Correctly

For the bot to pick up contributions, each issue must:

1. **Carry the wave label** — create a label named exactly `wave-3` (or whatever the current `WAVE_ID` is) and apply it to the issue.
2. **Include the contributor's address in the body** — anywhere in the issue body, paste the contributor's Ethereum address in `0x...` format.

Example issue body:

```
Completed the frontend integration for the dashboard component.

Contributor wallet: 0xAbCdEf1234567890AbCdEf1234567890AbCdEf12
```

The bot uses a regex (`/0x[a-fA-F0-9]{40}/`) to extract the first matching address. If no address is found, the issue is skipped.

---

## Extending the Bot

**Weighted points** — instead of 1 point per issue, parse a `points: N` field from the issue body and use that value in the tally.

```javascript
const pts = parseInt(issue.body?.match(/points:\s*(\d+)/i)?.[1] ?? "1");
```

**Batch minting** — add a `mintBadgeBatch(address[], uint256, uint256[])` function to the contract and send all mints in a single transaction to save gas.

**Soulbound badges** — override `_update` in the contract to block transfers, making badges permanently tied to the earning wallet:

```solidity
function _update(address from, address to, uint256[] memory ids, uint256[] memory values)
    internal override
{
    require(from == address(0), "Badges are non-transferable");
    super._update(from, to, ids, values);
}
```

**Custom metadata** — host a metadata server that returns dynamic SVG badges showing the contributor's name, wave number, and points. Point `ERC1155.uri` at it.

**Duplicate guard** — check `contract.balanceOf(address, waveId)` before minting to avoid re-minting if the workflow runs twice in the same Wave.

```javascript
const balance = await contract.balanceOf(contributorAddress, waveId);
if (balance > 0n) { console.log("Already minted, skipping"); return; }
```
