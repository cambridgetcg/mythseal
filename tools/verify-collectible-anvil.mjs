/** End-to-end local EVM (Anvil) + viem + AuthoritativeLedger + MythsealCardsV1 verification.
 * Proves byte-for-byte EIP-712 parity, live ERC-721 minting, ERC-4906 checkpoint publication,
 * and on-chain transfer indexing with zero external RPCs or real funds. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEventLogs,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  AuthoritativeLedger,
} from '../server/authoritative-ledger.mjs';
import {
  cardsDomain,
  GROWTH_CHECKPOINT_TYPES,
  hashGrowthCheckpointTypedData,
  hashMintClaimTypedData,
  keccak256String,
  MINT_CLAIM_TYPES,
} from '../server/collectible-protocol.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CHAIN_ID = 84532; // Base Sepolia chain ID simulated locally on Anvil
const PORT = 18545;
const RPC_URL = `http://127.0.0.1:${PORT}`;

// Standard deterministic Anvil dev keys (NEVER used on mainnet or with real funds).
const ADMIN = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const GUARDIAN = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const ISSUER = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
const PUBLISHER = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6');
const RELAYER = privateKeyToAccount('0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a');
const PLAYER_A = privateKeyToAccount('0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba');
const PLAYER_B = privateKeyToAccount('0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e');

const localChain = {
  id: CHAIN_ID,
  name: 'Anvil Base Sepolia Sim',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
};

async function waitForAnvil(publicClient) {
  for (let i = 0; i < 40; i++) {
    try {
      const id = await publicClient.getChainId();
      if (id === CHAIN_ID) return;
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Anvil did not start in time');
}

function seededRng(seed = 3) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

async function run() {
  execFileSync('forge', ['build', '--root', 'contracts'], { cwd: ROOT, stdio: 'pipe' });
  const artifact = JSON.parse(
    readFileSync(new URL('../contracts/out/MythsealCardsV1.sol/MythsealCardsV1.json', import.meta.url), 'utf8'),
  );
  const abi = artifact.abi;
  const bytecode = artifact.bytecode.object;

  const anvil = spawn('anvil', ['--host', '127.0.0.1', '--port', String(PORT), '--chain-id', String(CHAIN_ID), '--silent'], {
    stdio: 'ignore',
  });

  try {
    const publicClient = createPublicClient({ chain: localChain, transport: http(RPC_URL) });
    await waitForAnvil(publicClient);

    const adminClient = createWalletClient({ account: ADMIN, chain: localChain, transport: http(RPC_URL) });
    const relayerClient = createWalletClient({ account: RELAYER, chain: localChain, transport: http(RPC_URL) });
    const playerAClient = createWalletClient({ account: PLAYER_A, chain: localChain, transport: http(RPC_URL) });

    const editionId = 'wx01-wukong-first-art';
    const artManifestUri = 'ipfs://bafybeiwukongartmanifestv1';
    const deployHash = await adminClient.deployContract({
      abi,
      bytecode,
      args: [
        'Mythseal Collectible Cards',
        'MYTHSEAL',
        86400,
        ADMIN.address,
        GUARDIAN.address,
        '0x0000000000000000000000000000000000000000',
        0n,
        [
          {
            editionId: keccak256String(editionId),
            templateId: keccak256String('wukong'),
            artManifestHash: keccak256String(artManifestUri),
            cap: 5,
          },
        ],
      ],
    });
    const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
    const contractAddress = deployReceipt.contractAddress;
    assert.ok(contractAddress, 'Deployment failed');

    const [issuerRole, publisherRole] = await Promise.all([
      publicClient.readContract({ address: contractAddress, abi, functionName: 'ISSUER_ROLE' }),
      publicClient.readContract({ address: contractAddress, abi, functionName: 'PUBLISHER_ROLE' }),
    ]);
    await publicClient.waitForTransactionReceipt({
      hash: await adminClient.writeContract({
        address: contractAddress,
        abi,
        functionName: 'grantRole',
        args: [issuerRole, ISSUER.address],
      }),
    });
    await publicClient.waitForTransactionReceipt({
      hash: await adminClient.writeContract({
        address: contractAddress,
        abi,
        functionName: 'grantRole',
        args: [publisherRole, PUBLISHER.address],
      }),
    });

    // 1. Authoritative Ledger: starter grant -> SIWE link -> earn copy -> seal -> EIP-712 parity check -> real mint!
    const ledger = new AuthoritativeLedger({
      chainId: CHAIN_ID,
      contractAddress,
      editions: [
        {
          editionId,
          templateId: 'wukong',
          artManifestUri,
          imageUri: 'ipfs://bafybeiwukongimagev1/wukong.webp',
          cap: 5,
        },
      ],
    });
    ledger.grantStarterRoster({ actorId: 'player-a', idempotencyKey: 'a-starter' });
    ledger.grantStarterRoster({ actorId: 'player-b', idempotencyKey: 'b-starter' });

    for (const [actorId, acct] of [
      ['player-a', PLAYER_A],
      ['player-b', PLAYER_B],
    ]) {
      const ch = ledger.issueWalletLinkChallenge({
        actorId,
        address: acct.address,
        domain: 'mythseal.com',
        uri: 'https://mythseal.com/api/v1/wallet/link',
      });
      const sig = await acct.signMessage({ message: ch.message });
      await ledger.confirmWalletLink({ actorId, nonce: ch.nonce, message: ch.message, signature: sig });
    }

    const earned = ledger.grantEarnedAsset({
      actorId: 'player-a',
      templateId: 'wukong',
      origin: 'wx01-seal-redemption',
      idempotencyKey: 'grant-wukong',
    });
    const seal = ledger.requestSealToCollectible({
      actorId: 'player-a',
      assetId: earned.assetId,
      editionId,
      recipientWallet: PLAYER_A.address,
      initialMetadataUri: 'ipfs://bafybeiseal001/metadata.json',
      idempotencyKey: 'seal-1',
    });

    const domain = cardsDomain({ chainId: CHAIN_ID, verifyingContract: contractAddress });
    const claimForSolidity = {
      ...seal.claim,
      issuerEpoch: BigInt(seal.claim.issuerEpoch),
      deadline: BigInt(seal.claim.deadline),
    };
    const onChainClaimDigest = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: 'hashMintClaim',
      args: [claimForSolidity],
    });
    const offChainClaimDigest = hashMintClaimTypedData({ domain, claim: seal.claim });
    assert.equal(offChainClaimDigest, onChainClaimDigest, 'EIP-712 MintClaim digest mismatch between viem and Solidity!');

    const mintSig = await ISSUER.signTypedData({
      domain,
      types: MINT_CLAIM_TYPES,
      primaryType: 'MintClaim',
      message: claimForSolidity,
    });
    const mintTx = await relayerClient.writeContract({
      address: contractAddress,
      abi,
      functionName: 'mintWithAuthorization',
      args: [claimForSolidity, seal.initialMetadataUri, ISSUER.address, mintSig],
    });
    const mintReceipt = await publicClient.waitForTransactionReceipt({ hash: mintTx });
    const mintEvents = parseEventLogs({ abi, logs: mintReceipt.logs, eventName: 'CardMinted' });
    assert.equal(mintEvents.length, 1);
    const tokenId = mintEvents[0].args.tokenId;
    assert.equal(tokenId, 1n);

    // Index mint into ChainOwnershipIndex & finalize.
    ledger.confirmSealMinted({ claimIdHash: seal.claimIdHash, tokenId });
    const mintBlock = await publicClient.getBlock({ blockNumber: mintReceipt.blockNumber });
    ledger.chainIndex.ingestLog({
      blockNumber: Number(mintReceipt.blockNumber),
      blockHash: mintReceipt.blockHash,
      parentHash: mintBlock.parentHash,
      txHash: mintReceipt.transactionHash,
      logIndex: mintEvents[0].logIndex,
      eventType: 'CardMinted',
      tokenId: tokenId.toString(),
      from: null,
      to: PLAYER_A.address,
      collectibleAssetId: seal.collectibleAssetId,
    });
    ledger.chainIndex.markFinalized(Number(mintReceipt.blockNumber));

    // 2. Player A plays a real authoritative match with the NFT -> earns verified XP -> publishes ERC-4906 checkpoint!
    const identityDrawRng = () => 0.99;
    const rng = seededRng(5);
    const aStarter = ledger.getAccountSnapshot('player-a').activeDeckAssetIds;
    const deckA = [aStarter[0], seal.collectibleAssetId, ...aStarter.slice(2)];
    const match = ledger.startMatch({ actorId: 'player-a', deckAssetIds: deckA, idempotencyKey: 'm1', rng: identityDrawRng });
    const orderedHand = ['wukong', ...match.playerHand.filter(c => c !== 'wukong')];
    let st = { status: 'playing' };
    for (let r = 0; r < 4 && st.status === 'playing'; r++) {
      st = ledger.submitTurn({
        actorId: 'player-a',
        matchId: match.matchId,
        move: { cardId: orderedHand[r], pills: 2, fury: false },
        idempotencyKey: `m1-t-${r}`,
        rng,
      });
    }
    ledger.settleMatch({ actorId: 'player-a', matchId: match.matchId, idempotencyKey: 'm1-settle' });
    assert.ok(ledger.collectibles.get(seal.collectibleAssetId).xp > 0, 'Expected verified XP > 0 after battle');

    const cpBundle = ledger.prepareGrowthCheckpoint({
      collectibleAssetId: seal.collectibleAssetId,
      newMetadataUri: 'ipfs://bafybeicp001/metadata.json',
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
    const offChainCpDigest = hashGrowthCheckpointTypedData({ domain, checkpoint: cpBundle.checkpoint });
    assert.equal(offChainCpDigest, onChainCpDigest, 'EIP-712 GrowthCheckpoint digest mismatch between viem and Solidity!');

    const cpSig = await PUBLISHER.signTypedData({
      domain,
      types: GROWTH_CHECKPOINT_TYPES,
      primaryType: 'GrowthCheckpoint',
      message: cpForSolidity,
    });
    const cpTx = await relayerClient.writeContract({
      address: contractAddress,
      abi,
      functionName: 'publishCheckpoint',
      args: [cpForSolidity, cpBundle.newMetadataUri, PUBLISHER.address, cpSig],
    });
    const cpReceipt = await publicClient.waitForTransactionReceipt({ hash: cpTx });
    const metaUpdates = parseEventLogs({ abi, logs: cpReceipt.logs, eventName: 'MetadataUpdate' });
    assert.equal(metaUpdates.length, 1);
    assert.equal(metaUpdates[0].args._tokenId, 1n);

    // 3. Player A transfers the NFT on-chain to Player B -> history preserved, Player A locked out!
    const xferTx = await playerAClient.writeContract({
      address: contractAddress,
      abi,
      functionName: 'transferFrom',
      args: [PLAYER_A.address, PLAYER_B.address, 1n],
    });
    const xferReceipt = await publicClient.waitForTransactionReceipt({ hash: xferTx });
    const xferEvents = parseEventLogs({ abi, logs: xferReceipt.logs, eventName: 'Transfer' });
    const xferBlock = await publicClient.getBlock({ blockNumber: xferReceipt.blockNumber });
    ledger.chainIndex.ingestLog({
      blockNumber: Number(xferReceipt.blockNumber),
      blockHash: xferReceipt.blockHash,
      parentHash: xferBlock.parentHash,
      txHash: xferReceipt.transactionHash,
      logIndex: xferEvents[0].logIndex,
      eventType: 'Transfer',
      tokenId: '1',
      from: PLAYER_A.address,
      to: PLAYER_B.address,
    });
    ledger.chainIndex.markFinalized(Number(xferReceipt.blockNumber));

    const onChainOwner = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: 'ownerOf',
      args: [1n],
    });
    const onChainRecord = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: 'cardRecord',
      args: [1n],
    });
    assert.equal(onChainOwner, PLAYER_B.address);
    assert.equal(onChainRecord.sequence, 1);
    assert.ok(onChainRecord.xp > 0, 'Expected on-chain XP > 0 preserved after transfer');
    assert.equal(onChainRecord.xp, ledger.collectibles.get(seal.collectibleAssetId).xp);
    assert.equal(ledger.chainIndex.getFinalizedOwner('1').owner, PLAYER_B.address);

    console.log(
      `READY: Anvil E2E verified (contract=${contractAddress}, tokenId=1, mintGas=${mintReceipt.gasUsed}, checkpointGas=${cpReceipt.gasUsed}, transferGas=${xferReceipt.gasUsed}, EIP-712 parity=EXACT, owner=${onChainOwner}, xp=${onChainRecord.xp}, seq=${onChainRecord.sequence})`,
    );
  } finally {
    anvil.kill('SIGTERM');
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
