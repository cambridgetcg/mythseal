/** Canonical EIP-712, SIWE (EIP-4361), and deterministic metadata helpers for MythsealCardsV1.
 * Server-only module (excluded from dist/ web and native store bundles). */
import { createHash } from 'node:crypto';
import {
  encodeAbiParameters,
  getAddress,
  hashTypedData,
  keccak256,
  toBytes,
  verifyMessage,
} from 'viem';

export const EIP712_NAME = 'MythsealCardsV1';
export const EIP712_VERSION = '1';

export const MINT_CLAIM_TYPES = Object.freeze({
  MintClaim: Object.freeze([
    { name: 'claimId', type: 'bytes32' },
    { name: 'assetId', type: 'bytes32' },
    { name: 'editionId', type: 'bytes32' },
    { name: 'recipient', type: 'address' },
    { name: 'initialMetadataUriHash', type: 'bytes32' },
    { name: 'genesisDigest', type: 'bytes32' },
    { name: 'initialXp', type: 'uint32' },
    { name: 'initialLevel', type: 'uint8' },
    { name: 'rulesHash', type: 'bytes32' },
    { name: 'issuerEpoch', type: 'uint64' },
    { name: 'deadline', type: 'uint64' },
  ]),
});

export const GROWTH_CHECKPOINT_TYPES = Object.freeze({
  GrowthCheckpoint: Object.freeze([
    { name: 'tokenId', type: 'uint256' },
    { name: 'editionId', type: 'bytes32' },
    { name: 'assetId', type: 'bytes32' },
    { name: 'sequence', type: 'uint32' },
    { name: 'previousDigest', type: 'bytes32' },
    { name: 'checkpointDigest', type: 'bytes32' },
    { name: 'metadataUriHash', type: 'bytes32' },
    { name: 'xp', type: 'uint32' },
    { name: 'level', type: 'uint8' },
    { name: 'rulesHash', type: 'bytes32' },
    { name: 'publisherEpoch', type: 'uint64' },
    { name: 'deadline', type: 'uint64' },
  ]),
});

export function keccak256String(value) {
  if (typeof value !== 'string' || !value.length) {
    throw new RangeError('Expected non-empty string for keccak256String');
  }
  return keccak256(toBytes(value));
}

export function sha256Canonical(value) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function cardsDomain({ chainId, verifyingContract }) {
  return {
    name: EIP712_NAME,
    version: EIP712_VERSION,
    chainId: BigInt(chainId),
    verifyingContract: getAddress(verifyingContract),
  };
}

export function computeGenesisDigest({ assetIdHash, editionIdHash, initialXp, initialLevel, rulesHash }) {
  return keccak256(
    encodeAbiParameters(
      [
        { type: 'string' },
        { type: 'bytes32' },
        { type: 'bytes32' },
        { type: 'uint32' },
        { type: 'uint8' },
        { type: 'bytes32' },
      ],
      ['mythseal.genesis.v1', assetIdHash, editionIdHash, initialXp, initialLevel, rulesHash],
    ),
  );
}

export function computeCheckpointDigest({
  tokenId,
  editionIdHash,
  assetIdHash,
  sequence,
  previousDigest,
  xp,
  level,
  rulesHash,
  metadataUriHash,
  reason,
}) {
  return keccak256(
    encodeAbiParameters(
      [
        { type: 'string' },
        { type: 'uint256' },
        { type: 'bytes32' },
        { type: 'bytes32' },
        { type: 'uint32' },
        { type: 'bytes32' },
        { type: 'uint32' },
        { type: 'uint8' },
        { type: 'bytes32' },
        { type: 'bytes32' },
        { type: 'string' },
      ],
      [
        'mythseal.checkpoint.v1',
        BigInt(tokenId),
        editionIdHash,
        assetIdHash,
        sequence,
        previousDigest,
        xp,
        level,
        rulesHash,
        metadataUriHash,
        reason,
      ],
    ),
  );
}

export function hashMintClaimTypedData({ domain, claim }) {
  return hashTypedData({
    domain: cardsDomain(domain),
    types: MINT_CLAIM_TYPES,
    primaryType: 'MintClaim',
    message: {
      ...claim,
      recipient: getAddress(claim.recipient),
      issuerEpoch: BigInt(claim.issuerEpoch),
      deadline: BigInt(claim.deadline),
    },
  });
}

export function hashGrowthCheckpointTypedData({ domain, checkpoint }) {
  return hashTypedData({
    domain: cardsDomain(domain),
    types: GROWTH_CHECKPOINT_TYPES,
    primaryType: 'GrowthCheckpoint',
    message: {
      ...checkpoint,
      tokenId: BigInt(checkpoint.tokenId),
      publisherEpoch: BigInt(checkpoint.publisherEpoch),
      deadline: BigInt(checkpoint.deadline),
    },
  });
}

/** Builds deterministic, self-contained metadata JSON (deliberately excludes its own CID or signature). */
export function buildCanonicalCardMetadata({
  editionId,
  templateId,
  artManifestUri,
  imageUri,
  collectibleAssetId,
  xp,
  level,
  appearances,
  wins,
  sequence,
  rulesVersion,
  asOf,
  previousDigest,
  reason = 'genesis',
}) {
  if (!artManifestUri?.startsWith('ipfs://') || !imageUri?.startsWith('ipfs://')) {
    throw new RangeError('Canonical collectible metadata requires ipfs:// URIs for artManifestUri and imageUri');
  }
  const payload = {
    schema: 'mythseal.card-metadata.v1',
    collectibleAssetId,
    editionId,
    templateId,
    artManifestUri,
    image: imageUri,
    checkpoint: {
      sequence,
      previousDigest,
      xp,
      level,
      appearances,
      wins,
      rulesVersion,
      asOf,
      reason,
    },
  };
  return {
    payload,
    canonicalBytes: canonicalJson(payload),
    contentSha256: sha256Canonical(payload),
  };
}

/** Builds an EIP-4361 (SIWE) message strictly for wallet linking (never embeds auth UUIDs or transfer approvals). */
export function formatSiweLinkMessage({
  domain,
  address,
  uri,
  chainId,
  nonce,
  issuedAt,
  expirationTime,
}) {
  const checksum = getAddress(address);
  return [
    `${domain} wants you to sign in with your Ethereum account:`,
    checksum,
    '',
    'Link wallet to your Mythseal account. Linking proves wallet control only and grants no token transfer permission.',
    '',
    `URI: ${uri}`,
    'Version: 1',
    `Chain ID: ${Number(chainId)}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    `Expiration Time: ${expirationTime}`,
  ].join('\n');
}

export function parseSiweLinkMessage(message) {
  if (typeof message !== 'string') throw new RangeError('SIWE message must be a string');
  const lines = message.split('\n');
  const domainMatch = lines[0]?.match(/^([^\s]+) wants you to sign in with your Ethereum account:$/);
  if (!domainMatch) throw new RangeError('Invalid SIWE header');
  const address = getAddress(lines[1] ?? '');
  const field = prefix => {
    const line = lines.find(l => l.startsWith(`${prefix}: `));
    return line ? line.slice(prefix.length + 2).trim() : null;
  };
  const uri = field('URI');
  const version = field('Version');
  const chainId = Number(field('Chain ID'));
  const nonce = field('Nonce');
  const issuedAt = field('Issued At');
  const expirationTime = field('Expiration Time');
  if (!uri || version !== '1' || !Number.isInteger(chainId) || !nonce || !issuedAt || !expirationTime) {
    throw new RangeError('Incomplete SIWE fields');
  }
  return { domain: domainMatch[1], address, uri, version, chainId, nonce, issuedAt, expirationTime };
}

export async function verifySiweLink({
  message,
  signature,
  expectedDomain,
  expectedUri,
  expectedChainId,
  expectedNonce,
  now = new Date(),
  verifySignatureImpl = verifyMessage,
}) {
  const parsed = parseSiweLinkMessage(message);
  if (parsed.domain !== expectedDomain) throw new Error('SIWE domain mismatch');
  if (parsed.uri !== expectedUri) throw new Error('SIWE URI mismatch');
  if (parsed.chainId !== Number(expectedChainId)) throw new Error('SIWE chainId mismatch');
  if (parsed.nonce !== expectedNonce) throw new Error('SIWE nonce mismatch');
  const expMs = Date.parse(parsed.expirationTime);
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(expMs) || nowMs > expMs) throw new Error('SIWE challenge expired');
  const valid = await verifySignatureImpl({ address: parsed.address, message, signature });
  if (!valid) throw new Error('Invalid wallet signature');
  return parsed;
}
