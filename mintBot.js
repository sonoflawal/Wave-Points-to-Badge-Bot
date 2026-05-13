// mintBot.js — Wave Points-to-Badge minting engine
const { ethers } = require("ethers");
const { Octokit } = require("@octokit/rest");
const config = require("./.wavebot.json");

const ABI = [
  "function mintBadge(address contributor, uint256 waveId, uint256 pts) external"
];

async function getTopContributors(waveId) {
  const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
  const [owner, repo] = process.env.GITHUB_REPOSITORY.split("/");

  // Fetch closed issues labelled with the wave id
  const { data: issues } = await octokit.issues.listForRepo({
    owner, repo,
    state: "closed",
    labels: `wave-${waveId}`,
    per_page: 100
  });

  // Tally points: 1 point per closed issue per contributor
  const tally = {};
  for (const issue of issues) {
    const addr = issue.body?.match(/0x[a-fA-F0-9]{40}/)?.[0];
    if (!addr) continue;
    tally[addr] = (tally[addr] || 0) + 1;
  }
  return tally; // { "0xABC...": points }
}

async function mintWaveBadge(contributorAddress, points, waveId) {
  if (points < config.threshold) return;

  const provider = new ethers.JsonRpcProvider(config.rpcUrl);
  const signer = new ethers.Wallet(process.env.MINTER_PRIVATE_KEY, provider);
  const contract = new ethers.Contract(config.contractAddress, ABI, signer);

  const tx = await contract.mintBadge(contributorAddress, waveId, points);
  await tx.wait();
  console.log(`✅ Badge minted for ${contributorAddress} (wave ${waveId}, ${points} pts)`);
}

async function run() {
  const waveId = process.env.WAVE_ID ?? Math.floor(Date.now() / 1000);
  const contributors = await getTopContributors(waveId);

  for (const [address, pts] of Object.entries(contributors)) {
    await mintWaveBadge(address, pts, waveId);
  }
}

run().catch(err => { console.error(err); process.exit(1); });
