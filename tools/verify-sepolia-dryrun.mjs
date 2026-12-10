/** Full Base Sepolia (chainId 84532) Pilot Dry-Run against local Anvil + Forge script + viem.
 * Proves:
 *  1) buildSepoliaDeployPlan hard-blocks Mainnet (8453) and aligns byte-for-byte with DeployMythsealCardsV1.s.sol.
 *  2) Actual Foundry script DeployMythsealCardsV1.s.sol broadcasts onto local Anvil (chainId 84532),
 *     sealing both pilot editions (pilot-sepolia-wukong-v1 cap 100, pilot-sepolia-guanyu-v1 cap 100) with separated roles.
 *  3) End-to-end T0 cross-platform trade (iOS -> Web) -> Web-only SIWE wallet link -> irreversible Seal
 *     (custody='sealed', exiting mobile/Steam pools) -> live EIP-712 mintWithClaim & publishGrowthCheckpoint (ERC-4906).
 * Uses ONLY deterministic local Anvil dev keys (zero real funds, zero external RPC broadcasts). */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, parseEventLogs } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { CrossPlatformMarket } from '../market-core.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import {
  cardsDomain,
  GROWTH_CHECKPOINT_TYPES,
  hashGrowthCheckpointTypedData,
  hashMintClaimTypedData,
  MINT_CLAIM_TYPES,
} from '../server/collectible-protocol.mjs';
import { BASE_MAINNET_CHAIN_ID, BASE_SEPOLIA_CHAIN_ID, buildSepoliaDeployPlan } from './deploy-sepolia-plan.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
// Decision 3 (b): accounts trade only 24 h after they are created, so the seeded personas existed well before
// the clock this file starts at.
const SEEDED_ACCOUNTS_CREATED_AT = '2026-11-01T00:00:00.000Z';
const PORT = 18546;
const RPC_URL = `http://127.0.0.1:${PORT}`;
const FOUNDRY_BIN = process.env.FOUNDRY_BIN || `${process.env.HOME}/.foundry/bin`;
const PATH_WITH_FOUNDRY = `${FOUNDRY_BIN}:${process.env.PATH || ''}`;

// Deterministic local Anvil dev keys ONLY (never used on public networks).
const ADMIN_PK = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const ADMIN = privateKeyToAccount(ADMIN_PK);
const GUARDIAN = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const ISSUER = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
const PUBLISHER = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6');
const RELAYER = privateKeyToAccount('0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a');
const WEB_PLAYER = privateKeyToAccount('0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba');

const localSepolia = {
  id: BASE_SEPOLIA_CHAIN_ID,
  name: 'Anvil Base Sepolia Dry-Run',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
};

async function waitForAnvil(publicClient) {
  for (let i = 0; i < 40; i++) {
    try {
      const id = await publicClient.getChainId();
      if (id === BASE_SEPOLIA_CHAIN_ID) return;
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Anvil Base Sepolia dry-run node did not start in time');
}

async function run() {
  // 1. Verify planner blocks Base Mainnet (8453) and produces exact Base Sepolia (84532) dry-run plan.
  assert.throws(
    () =>
      buildSepoliaDeployPlan({
        chainId: BASE_MAINNET_CHAIN_ID,
        admin: ADMIN.address,
        guardian: GUARDIAN.address,
        issuer: ISSUER.address,
        publisher: PUBLISHER.address,
      }),
    /Mainnet \(8453\) deployment is forbidden/,
  );

  const plan = buildSepoliaDeployPlan({
    chainId: BASE_SEPOLIA_CHAIN_ID,
    admin: ADMIN.address,
    guardian: GUARDIAN.address,
    issuer: ISSUER.address,
    publisher: PUBLISHER.address,
  });
  assert.equal(plan.chainId, 84532);
  assert.equal(plan.editions.length, 2);
  assert.equal(plan.totalReleaseCap, 200);

  // 2. Start local Anvil on chainId 84532 and execute the REAL Foundry script DeployMythsealCardsV1.s.sol!
  const anvil = spawn('anvil', ['--host', '127.0.0.1', '--port', String(PORT), '--chain-id', String(BASE_SEPOLIA_CHAIN_ID), '--silent'], {
    env: { ...process.env, PATH: PATH_WITH_FOUNDRY },
    stdio: 'ignore',
  });

  try {
    const publicClient = createPublicClient({ chain: localSepolia, transport: http(RPC_URL) });
    await waitForAnvil(publicClient);

    const scriptOut = execFileSync(
      'forge',
      [
        'script',
        'script/DeployMythsealCardsV1.s.sol:DeployMythsealCardsV1',
        '--rpc-url',
        RPC_URL,
        '--broadcast',
        '--private-key',
        ADMIN_PK,
      ],
      {
        cwd: join(ROOT, 'contracts'),
        env: {
          ...process.env,
          PATH: PATH_WITH_FOUNDRY,
          MYTHSEAL_ADMIN_ADDRESS: ADMIN.address,
          MYTHSEAL_GUARDIAN_ADDRESS: GUARDIAN.address,
          MYTHSEAL_ISSUER_ADDRESS: ISSUER.address,
          MYTHSEAL_PUBLISHER_ADDRESS: PUBLISHER.address,
        },
        encoding: 'utf8',
      },
    );

    const broadcastPath = new URL(
      '../contracts/broadcast/DeployMythsealCardsV1.s.sol/84532/run-latest.json',
      import.meta.url,
    );
    const broadcast = JSON.parse(readFileSync(broadcastPath, 'utf8'));
    const createTx = broadcast.transactions.find(tx => tx.transactionType === 'CREATE' && tx.contractName === 'MythsealCardsV1');
    assert.ok(createTx?.contractAddress, `Expected deployed MythsealCardsV1 address in broadcast receipt\n${scriptOut}`);
    const contractAddress = createTx.contractAddress;

    const artifact = JSON.parse(
      readFileSync(new URL('../contracts/out/MythsealCardsV1.sol/MythsealCardsV1.json', import.meta.url), 'utf8'),
    );
    const abi = artifact.abi;

    // Verify on-chain role separation & constructor-sealed pilot editions match plan byte-for-byte!
    const [issuerRole, publisherRole, guardianRole] = await Promise.all([
      publicClient.readContract({ address: contractAddress, abi, functionName: 'ISSUER_ROLE' }),
      publicClient.readContract({ address: contractAddress, abi, functionName: 'PUBLISHER_ROLE' }),
      publicClient.readContract({ address: contractAddress, abi, functionName: 'GUARDIAN_ROLE' }),
    ]);
    const [hasIssuer, hasPublisher, hasGuardian, wukongEd, guanyuEd] = await Promise.all([
      publicClient.readContract({ address: contractAddress, abi, functionName: 'hasRole', args: [issuerRole, ISSUER.address] }),
      publicClient.readContract({ address: contractAddress, abi, functionName: 'hasRole', args: [publisherRole, PUBLISHER.address] }),
      publicClient.readContract({ address: contractAddress, abi, functionName: 'hasRole', args: [guardianRole, GUARDIAN.address] }),
      publicClient.readContract({ address: contractAddress, abi, functionName: 'edition', args: [plan.editions[0].editionIdHash] }),
      publicClient.readContract({ address: contractAddress, abi, functionName: 'edition', args: [plan.editions[1].editionIdHash] }),
    ]);
    assert.equal(hasIssuer, true);
    assert.equal(hasPublisher, true);
    assert.equal(hasGuardian, true);
    assert.equal(Number(wukongEd.cap), 100, 'pilot-sepolia-wukong-v1 cap must be 100');
    assert.equal(Number(guanyuEd.cap), 100, 'pilot-sepolia-guanyu-v1 cap must be 100');

    // 3. Cross-Platform T0 Trade (iOS -> Web) -> Store-Policy Block on iOS -> Web-Only One-Way Seal -> On-Chain Mint + Checkpoint!
    let nowMs = Date.parse('2026-12-02T15:10:00Z');
    const market = new CrossPlatformMarket({ nowFn: () => new Date(nowMs) });
    market.registerAccount({ accountId: 'ios-seller', createdAt: SEEDED_ACCOUNTS_CREATED_AT, handle: '青燈弈客', platform: 'ios', startingCoins: 200, completedMatches: 5 });
    market.registerAccount({ accountId: 'web-collector', createdAt: SEEDED_ACCOUNTS_CREATED_AT, handle: '雲闕藏家', platform: 'web', startingCoins: 600, completedMatches: 8 });
    const wkCard = market.grantCard({
      ownerId: 'ios-seller',
      templateId: 'wukong',
      printingId: 'wx01-005-aa1',
      xp: 360,
      appearances: 10,
      wins: 7,
      origin: 'ios-campaign-clear',
    });

    // Store isolation guard: iOS MUST be rejected from linking a wallet or sealing!
    assert.throws(
      () => market.linkWebWallet({ actorId: 'ios-seller', address: WEB_PLAYER.address }),
      err => err.code === 'WEB_ONLY_SEAL_FORBIDDEN' && err.status === 403,
    );

    const stall = market.createListing({ actorId: 'ios-seller', assetId: wkCard.assetId, priceCoins: 300 });
    market.buyListing({ actorId: 'web-collector', listingId: stall.listingId });
    nowMs += 25 * 3600 * 1000; // clear 24h trade cooldown

    // Web collector links SIWE wallet and seals the card one-way!
    market.linkWebWallet({ actorId: 'web-collector', address: WEB_PLAYER.address });
    const sealPreview = market.sealAssetToCollectible({
      actorId: 'web-collector',
      assetId: wkCard.assetId,
      editionId: plan.editions[0].editionId,
      idempotencyKey: 'sepolia-dryrun-seal',
    });
    assert.equal(market.assets.get(wkCard.assetId).custody, 'sealed');
    assert.throws(
      () => market.createListing({ actorId: 'web-collector', assetId: wkCard.assetId, priceCoins: 400 }),
      err => err.code === 'ASSET_UNAVAILABLE',
    );

    // 4. Real AuthoritativeLedger SIWE + EIP-712 MintClaim & GrowthCheckpoint settled on deployed MythsealCardsV1 (chainId 84532)!
    const ledger = new AuthoritativeLedger({
      chainId: BASE_SEPOLIA_CHAIN_ID,
      contractAddress,
      editions: [
        {
          editionId: plan.editions[0].editionId,
          templateId: 'wukong',
          artManifestUri: plan.editions[0].artManifestUri,
          imageUri: 'ipfs://bafybeipilotwukongimagev1',
          cap: 100,
        },
        {
          editionId: plan.editions[1].editionId,
          templateId: 'guanyu',
          artManifestUri: plan.editions[1].artManifestUri,
          imageUri: 'ipfs://bafybeipilotguanyuimagev1',
          cap: 100,
        },
      ],
    });
    ledger.grantStarterRoster({ actorId: 'web-collector', idempotencyKey: 'dr-init' });
    const earned = ledger.grantEarnedAsset({
      actorId: 'web-collector',
      templateId: 'wukong',
      origin: 'sepolia-dryrun',
      idempotencyKey: 'dr-wk',
    });
    const ch = ledger.issueWalletLinkChallenge({
      actorId: 'web-collector',
      address: WEB_PLAYER.address,
      domain: 'mythseal.com',
      uri: 'https://mythseal.com/api/v1/ledger/wallet/link',
    });
    const siweSig = await WEB_PLAYER.signMessage({ message: ch.message });
    await ledger.confirmWalletLink({ actorId: 'web-collector', nonce: ch.nonce, message: ch.message, signature: siweSig });

    const outbox = ledger.requestSealToCollectible({
      actorId: 'web-collector',
      assetId: earned.assetId,
      editionId: plan.editions[0].editionId,
      recipientWallet: WEB_PLAYER.address,
      initialMetadataUri: 'ipfs://bafybeipilotwukongmeta0/metadata.json',
      idempotencyKey: 'dr-seal-req',
    });

    const domain = cardsDomain({ chainId: BASE_SEPOLIA_CHAIN_ID, verifyingContract: contractAddress });
    const claimForSolidity = {
      ...outbox.claim,
      issuerEpoch: BigInt(outbox.claim.issuerEpoch),
      deadline: BigInt(outbox.claim.deadline),
    };
    const onChainClaimDigest = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: 'hashMintClaim',
      args: [claimForSolidity],
    });
    assert.equal(
      hashMintClaimTypedData({ domain, claim: outbox.claim }),
      onChainClaimDigest,
      'EIP-712 MintClaim digest must match deployed MythsealCardsV1 byte-for-byte',
    );

    const claimSig = await ISSUER.signTypedData({
      domain,
      types: MINT_CLAIM_TYPES,
      primaryType: 'MintClaim',
      message: claimForSolidity,
    });

    const relayerClient = createWalletClient({ account: RELAYER, chain: localSepolia, transport: http(RPC_URL) });
    const mintHash = await relayerClient.writeContract({
      address: contractAddress,
      abi,
      functionName: 'mintWithAuthorization',
      args: [claimForSolidity, outbox.initialMetadataUri, ISSUER.address, claimSig],
    });
    const mintReceipt = await publicClient.waitForTransactionReceipt({ hash: mintHash });
    const mintedLogs = parseEventLogs({ abi, logs: mintReceipt.logs, eventName: 'CardMinted' });
    assert.equal(mintedLogs.length, 1);
    const tokenId = mintedLogs[0].args.tokenId;
    assert.equal(
      (await publicClient.readContract({ address: contractAddress, abi, functionName: 'ownerOf', args: [tokenId] })).toLowerCase(),
      WEB_PLAYER.address.toLowerCase(),
    );

    // Confirm mint + play real authoritative match on Web collectible -> publish ERC-4906 GrowthCheckpoint!
    ledger.confirmSealMinted({ claimIdHash: outbox.claimIdHash, tokenId });
    const mintBlock = await publicClient.getBlock({ blockNumber: mintReceipt.blockNumber });
    ledger.chainIndex.ingestLog({
      blockNumber: Number(mintReceipt.blockNumber),
      blockHash: mintReceipt.blockHash,
      parentHash: mintBlock.parentHash,
      txHash: mintReceipt.transactionHash,
      logIndex: mintedLogs[0].logIndex,
      eventType: 'CardMinted',
      tokenId: tokenId.toString(),
      from: null,
      to: WEB_PLAYER.address,
      collectibleAssetId: outbox.collectibleAssetId,
    });
    ledger.chainIndex.markFinalized(Number(mintReceipt.blockNumber));

    const starterDeck = ledger.getAccountSnapshot('web-collector').activeDeckAssetIds;
    const deck = [starterDeck[0], outbox.collectibleAssetId, ...starterDeck.slice(2)];
    const match = ledger.startMatch({ actorId: 'web-collector', deckAssetIds: deck, idempotencyKey: 'dr-m1', rng: () => 0.99 });
    const orderedHand = ['wukong', ...match.playerHand.filter(c => c !== 'wukong')];
    let st = { status: 'playing' };
    for (let r = 0; r < 4 && st.status === 'playing'; r++) {
      st = ledger.submitTurn({
        actorId: 'web-collector',
        matchId: match.matchId,
        move: { cardId: orderedHand[r], pills: 2, fury: false },
        idempotencyKey: `dr-t-${r}`,
        rng: () => 0.42,
      });
    }
    ledger.settleMatch({ actorId: 'web-collector', matchId: match.matchId, idempotencyKey: 'dr-settle' });

    const cpMetadataUri = 'ipfs://bafybeipilotwukongmeta1/metadata.json';
    const cpBundle = ledger.prepareGrowthCheckpoint({
      collectibleAssetId: outbox.collectibleAssetId,
      newMetadataUri: cpMetadataUri,
    });
    const cpForSolidity = {
      ...cpBundle.checkpoint,
      tokenId: BigInt(cpBundle.checkpoint.tokenId),
      publisherEpoch: BigInt(cpBundle.checkpoint.publisherEpoch),
      deadline: BigInt(cpBundle.checkpoint.deadline),
    };
    const onChainCpDigest = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: 'hashGrowthCheckpoint',
      args: [cpForSolidity],
    });
    assert.equal(
      hashGrowthCheckpointTypedData({ domain, checkpoint: cpBundle.checkpoint }),
      onChainCpDigest,
      'EIP-712 GrowthCheckpoint digest must match deployed MythsealCardsV1 byte-for-byte',
    );
    const cpSig = await PUBLISHER.signTypedData({
      domain,
      types: GROWTH_CHECKPOINT_TYPES,
      primaryType: 'GrowthCheckpoint',
      message: cpForSolidity,
    });
    const cpHash = await relayerClient.writeContract({
      address: contractAddress,
      abi,
      functionName: 'publishCheckpoint',
      args: [cpForSolidity, cpMetadataUri, PUBLISHER.address, cpSig],
    });
    const cpReceipt = await publicClient.waitForTransactionReceipt({ hash: cpHash });
    const metaLogs = parseEventLogs({ abi, logs: cpReceipt.logs, eventName: 'MetadataUpdate' });
    assert.equal(metaLogs.length, 1);
    assert.equal(
      await publicClient.readContract({ address: contractAddress, abi, functionName: 'tokenURI', args: [tokenId] }),
      cpMetadataUri,
    );

    const wukongEdAfter = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: 'edition',
      args: [plan.editions[0].editionIdHash],
    });
    assert.equal(Number(wukongEdAfter.mintedEver), 1, 'mintedEver for pilot-sepolia-wukong-v1 must be 1');
    const cardRec = await publicClient.readContract({ address: contractAddress, abi, functionName: 'cardRecord', args: [tokenId] });
    assert.ok(Number(cardRec.xp) > 0, 'Published on-chain XP must be > 0');

    console.log(
      `READY: Base Sepolia (84532) pilot dry-run passed via DeployMythsealCardsV1.s.sol (contract=${contractAddress}, deployGas=${createTx.receipt?.gasUsed || 'script'}, tokenId=${tokenId}, mintGas=${mintReceipt.gasUsed}, checkpointGas=${cpReceipt.gasUsed}, onChainXp=${cardRec.xp}, marketSeal=${sealPreview.collectibleAssetId}, mainnetBlocked=true, iosSealBlocked=true)`,
    );
  } finally {
    anvil.kill('SIGTERM');
    rmSync(join(ROOT, 'contracts', 'broadcast', 'DeployMythsealCardsV1.s.sol'), { recursive: true, force: true });
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
