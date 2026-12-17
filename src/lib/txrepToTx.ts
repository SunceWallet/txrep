import {
  Account,
  Asset,
  AuthFlag,
  decodeAddressToMuxedAccount,
  FeeBumpTransaction,
  LiquidityPoolAsset,
  Memo,
  Operation,
  SignerKey,
  SignerOptions,
  StrKey,
  TimeoutInfinite,
  Transaction,
  TransactionBuilder,
  TrustLineFlag,
  xdr
} from '@stellar/stellar-sdk';

import BigNumber from 'bignumber.js';
import { set } from './utils';

export function toTransaction(
  txrep: string,
  networkPassphrase?: string
): Transaction | FeeBumpTransaction {
  const obj: any = toObj(txrep);
  return obj.type === 'ENVELOPE_TYPE_TX_FEE_BUMP'
    ? toFeeBumpTransaction(obj.feeBump, networkPassphrase)
    : toV1Transaction(obj, networkPassphrase);
}

function toFeeBumpTransaction(
  feeBump: any,
  networkPassphrase?: string
): FeeBumpTransaction {
  const { feeSource, fee, innerTx } = feeBump.tx;
  if (innerTx.type !== undefined && innerTx.type !== 'ENVELOPE_TYPE_TX') {
    throw new Error(`Unsupported inner transaction type: ${innerTx.type}`);
  }
  if (typeof fee !== 'string' || !/^\d+$/.test(fee)) {
    throw new Error('Invalid fee-bump fee');
  }
  const inner = toV1Transaction(innerTx, networkPassphrase);
  const envelope = xdr.TransactionEnvelope.envelopeTypeTxFeeBump(
    new xdr.FeeBumpTransactionEnvelope({
      tx: new xdr.FeeBumpTransaction({
        feeSource: decodeAddressToMuxedAccount(feeSource, true),
        fee: xdr.Int64.fromString(fee),
        innerTx: xdr.FeeBumpTransactionInnerTx.envelopeTypeTx(
          inner.toEnvelope().v1()
        ),
        // same as TransactionBuilder.buildFeeBumpTransaction; the typings omit this constructor
        ext: new (xdr.FeeBumpTransactionExt as any)(0)
      }),
      signatures: (feeBump.signatures || []).map(toSignature)
    })
  );
  return new FeeBumpTransaction(envelope, networkPassphrase);
}

// obj holds `tx` and `signatures`, at the top level or inside a fee bump
function toV1Transaction(obj: any, networkPassphrase?: string): Transaction {
  const fee = toFee(obj.tx.fee);
  const account = new Account(obj.tx.sourceAccount, obj.tx.seqNum);
  // hack - build() will increment the sequence number so we have to decrement it first
  (account as any).sequence = (account as any).sequence.plus(-1);
  const opts = {
    memo: toMemo(obj.tx.memo),
    fee: '0',
    networkPassphrase
  };
  // the builder insists on time bounds; the real preconditions are set below
  const builder = new TransactionBuilder(account, opts).setTimeout(
    TimeoutInfinite
  );

  for (const operation of obj.tx.operations) {
    builder.addOperation(toOperation(operation));
  }

  // TransactionBuilder takes a per-operation fee. Txrep supplies the total.
  const envelope = builder.build().toEnvelope();
  envelope.v1().tx().fee(fee);
  envelope.v1().tx().cond(toPreconditions(obj.tx));
  const transaction = new Transaction(envelope, networkPassphrase);

  if (obj.signatures) {
    for (const signature of obj.signatures) {
      transaction.signatures.push(toSignature(signature));
    }
  }
  return transaction;
}

export function toObj(txrep: string): object {
  const obj = {};
  const fields = txrep
    .split('\n')
    .map(line => line.trim())
    .filter(l => !!l)
    .map(parseLine);

  fields.forEach(({ path, value }) => {
    // meta-attributes will mess up arrays if converted directly to an object, so ignore them
    if (!path || !isMetaAttribute(path)) {
      set(obj, path, value);
    }
  });

  return obj;
}

function isMetaAttribute(path: string): boolean {
  const paths = path.split('.');
  const field = paths[paths.length - 1];
  return field === 'len' || field.startsWith('_');
}

export function parseLine(line: string) {
  const [path, remainingLine] = getPath(line);
  if (remainingLine[0] === '"') {
    const [value, comment] = getStringValue(remainingLine);
    return { path, value, comment };
  }
  const [value, comment] = getNonStringValue(remainingLine);
  return { path, value: parseValue(value), comment };
}

function getPath(line: string) {
  const colonPos = line.indexOf(':');
  const path = line.slice(0, colonPos).trim();
  const rest = line.slice(colonPos + 1).trim();
  return [path, rest];
}

// SEP-11 strings: `\xHH` is a raw byte, `\n` a newline, `\` escapes anything else.
// Returns a string, or a Buffer when the bytes are not valid UTF-8.
function getStringValue(line: string): [string | Buffer, string] {
  const chunks: Buffer[] = [];
  let text = '';
  let i = 1;
  for (; i < line.length && line[i] !== '"'; ++i) {
    if (line[i] !== '\\') {
      text += line[i];
      continue;
    }
    const next = line[++i];
    if (next === 'x') {
      const hex = line.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
        throw new Error(`Invalid hex escape in string: ${line}`);
      }
      chunks.push(Buffer.from(text, 'utf8'), Buffer.from(hex, 'hex'));
      text = '';
      i += 2;
    } else if (next === undefined) {
      break;
    } else {
      text += next === 'n' ? '\n' : next;
    }
  }
  if (line[i] !== '"') {
    throw new Error(`Unterminated string: ${line}`);
  }
  chunks.push(Buffer.from(text, 'utf8'));
  const bytes = Buffer.concat(chunks);
  const value = bytes.toString('utf8');
  return [
    Buffer.from(value, 'utf8').equals(bytes) ? value : bytes,
    line.slice(i + 1).trim()
  ];
}

function getNonStringValue(line: string) {
  const spacePos = line.indexOf(' ');
  if (spacePos === -1) {
    return [line.trim(), ''];
  } else {
    const value = line.slice(0, spacePos);
    const rest = line.slice(spacePos);
    return [value.trim(), rest.trim()];
  }
}

function parseValue(value: string) {
  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return value;
}

function toFee(value: unknown): number {
  if (typeof value !== 'string' || !/^\d+$/.test(value) || Number(value) > 0xffffffff) {
    throw new Error('Invalid total transaction fee');
  }
  return Number(value);
}

function toOperation({ sourceAccount, body }) {
  switch (body.type) {
    case 'CREATE_ACCOUNT':
      return toCreateAccountOperation(body.createAccountOp, sourceAccount);
    case 'PAYMENT':
      return toPaymentOperation(body.paymentOp, sourceAccount);
    case 'PATH_PAYMENT_STRICT_RECEIVE':
      return toPathPaymentStrictReceive(
        body.pathPaymentStrictReceiveOp,
        sourceAccount
      );
    case 'PATH_PAYMENT_STRICT_SEND':
      return toPathPaymentStrictSend(
        body.pathPaymentStrictSendOp,
        sourceAccount
      );
    case 'MANAGE_SELL_OFFER':
      return toManageSellOffer(body.manageSellOfferOp, sourceAccount);
    case 'CREATE_PASSIVE_SELL_OFFER':
      return toCreatePassiveSellOffer(
        body.createPassiveSellOfferOp,
        sourceAccount
      );
    case 'SET_OPTIONS':
      return toSetOptions(body.setOptionsOp, sourceAccount);
    case 'CHANGE_TRUST':
      return toChangeTrust(body.changeTrustOp, sourceAccount);
    case 'ALLOW_TRUST':
      return toAllowTrust(body.allowTrustOp, sourceAccount);
    case 'ACCOUNT_MERGE':
      // ACCOUNT_MERGE does not have a nested op in it
      return toAccountMerge(body, sourceAccount);
    case 'MANAGE_DATA':
      return toManageData(body.manageDataOp, sourceAccount);
    case 'BUMP_SEQUENCE':
      return toBumpSequence(body.bumpSequenceOp, sourceAccount);
    case 'MANAGE_BUY_OFFER':
      return toManageBuyOffer(body.manageBuyOfferOp, sourceAccount);
    default:
      throw new Error('Not implemented');
  }
}

function toCreateAccountOperation(op: any, source: string) {
  const { destination, startingBalance } = op;
  return Operation.createAccount({
    destination,
    startingBalance: toAmount(startingBalance),
    source
  });
}

function toPaymentOperation(op: any, source: string) {
  const { asset, destination, amount } = op;

  return Operation.payment({
    destination,
    asset: toAsset(asset),
    amount: toAmount(amount),
    source
  });
}

function toPathPaymentStrictReceive(op: any, source: string) {
  const { sendAsset, destAsset, sendMax, destination, destAmount, path } = op;

  return Operation.pathPaymentStrictReceive({
    sendAsset: toAsset(sendAsset),
    sendMax: toAmount(sendMax),
    destination,
    destAsset: toAsset(destAsset),
    destAmount: toAmount(destAmount),
    path: path && path.map(toAsset),
    source
  });
}

function toPathPaymentStrictSend(op: any, source: string) {
  const { sendAsset, sendAmount, destAsset, destination, destMin, path } = op;

  return Operation.pathPaymentStrictSend({
    sendAsset: toAsset(sendAsset),
    sendAmount: toAmount(sendAmount),
    destination,
    destAsset: toAsset(destAsset),
    destMin: toAmount(destMin),
    path: path && path.map(toAsset),
    source
  });
}

type ManageSellOfferOp = {
  selling: string;
  buying: string;
  amount: string;
  price: {
    d: string;
    n: string;
  };
  offerID: string;
};

function toManageSellOffer(op: ManageSellOfferOp, source: string) {
  const { selling, buying, amount, price, offerID } = op;

  return Operation.manageSellOffer({
    selling: toAsset(selling),
    buying: toAsset(buying),
    amount: toAmount(amount),
    price: toPrice(price),
    offerId: offerID,
    source
  });
}

type ManageBuyOfferOp = {
  selling: string;
  buying: string;
  buyAmount: string;
  price: {
    d: string;
    n: string;
  };
  offerID: string;
};

function toManageBuyOffer(op: ManageBuyOfferOp, source: string) {
  const { selling, buying, buyAmount, price, offerID } = op;

  return Operation.manageBuyOffer({
    selling: toAsset(selling),
    buying: toAsset(buying),
    buyAmount: toAmount(buyAmount),
    price: toPrice(price),
    offerId: offerID,
    source
  });
}

function toCreatePassiveSellOffer(op: any, source: string) {
  const { selling, buying, amount, price } = op;

  return Operation.createPassiveSellOffer({
    selling: toAsset(selling),
    buying: toAsset(buying),
    amount: toAmount(amount),
    price: toPrice(price),
    source
  });
}

type SetOptionsOp = {
  inflationDest?: string;
  clearFlags?: AuthFlag;
  setFlags?: AuthFlag;
  masterWeight?: string;
  lowThreshold?: string;
  medThreshold?: string;
  highThreshold?: string;
  homeDomain?: string;
  signer?: {
    key: string;
    weight: string;
  };
};

function toSetOptions(op: SetOptionsOp = {}, source: string) {
  const {
    inflationDest,
    clearFlags,
    setFlags,
    masterWeight,
    lowThreshold,
    medThreshold,
    highThreshold,
    homeDomain,
    signer
  } = op;

  let signerOptions: SignerOptions;
  if (signer) {
    switch (signer.key.charAt(0)) {
      case 'G':
        signerOptions = {
          ed25519PublicKey: signer.key,
          weight: signer.weight
        };
        break;
      case 'X':
        signerOptions = {
          sha256Hash: StrKey.decodeSha256Hash(signer.key),
          weight: signer.weight
        };
        break;
      case 'T':
        signerOptions = {
          preAuthTx: StrKey.decodePreAuthTx(signer.key),
          weight: signer.weight
        };
        break;
      case 'P':
        signerOptions = {
          ed25519SignedPayload: signer.key,
          weight: signer.weight
        };
        break;
      default:
        throw new Error(`Unsupported signer key: ${signer.key}`);
    }
  }

  return Operation.setOptions({
    inflationDest,
    clearFlags,
    setFlags,
    masterWeight,
    lowThreshold,
    medThreshold,
    highThreshold,
    homeDomain,
    signer: signerOptions,
    source
  });
}

type ChangeTrustOp = {
  line: string | PoolShareLine;
  limit: string | undefined;
};

type PoolShareLine = {
  type: string;
  liquidityPool: {
    type: string;
    constantProduct: { assetA: string; assetB: string; fee: string };
  };
};

function toChangeTrust(op: ChangeTrustOp, source: string) {
  const { line, limit } = op;
  return Operation.changeTrust({
    asset: typeof line === 'string' ? toAsset(line) : toPoolShare(line),
    limit: limit && toAmount(limit),
    source
  });
}

function toPoolShare(line: PoolShareLine): LiquidityPoolAsset {
  const pool = line.liquidityPool;
  if (
    line.type !== 'ASSET_TYPE_POOL_SHARE' ||
    !pool ||
    pool.type !== 'LIQUIDITY_POOL_CONSTANT_PRODUCT'
  ) {
    throw new Error('Unsupported changeTrust line');
  }
  const { assetA, assetB, fee } = pool.constantProduct;
  return new LiquidityPoolAsset(toAsset(assetA), toAsset(assetB), Number(fee));
}

type AllowTrustOp = {
  trustor: string;
  asset: string;
  authorize: boolean | string | undefined;
};

function toAllowTrust(op: AllowTrustOp, source: string) {
  const { trustor, asset, authorize } = op;
  return Operation.allowTrust({
    trustor,
    authorize: toAuthorize(authorize),
    assetCode: asset,
    source
  });
}

// SEP-11 writes the TrustLineFlags number: 0 revoke, 1 authorize, 2 maintain liabilities.
function toAuthorize(value: boolean | string | undefined): TrustLineFlag {
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (value === '0' || value === '1' || value === '2') {
    return Number(value) as TrustLineFlag;
  }
  throw new Error('Invalid allowTrust authorize value');
}

type AccountMergeOp = {
  destination: string;
};

function toAccountMerge(op: AccountMergeOp, source: string) {
  const { destination } = op;
  return Operation.accountMerge({
    destination,
    source
  });
}

type ManageDataOp = {
  dataName: string;
  dataValue?: string;
};

function toManageData(op: ManageDataOp, source: string) {
  const { dataName, dataValue } = op;
  const value = Buffer.from(dataValue, 'hex');
  return Operation.manageData({ name: dataName, value, source });
}

type BumpSequenceOp = {
  bumpTo: string;
};

function toBumpSequence(op: BumpSequenceOp, source: string) {
  const { bumpTo } = op;

  return Operation.bumpSequence({
    bumpTo,
    source
  });
}

function toSignature(sig: { hint: string; signature: string }) {
  const hint = Buffer.from(sig.hint, 'hex');
  const signature = Buffer.from(sig.signature, 'hex');
  return new xdr.DecoratedSignature({ hint, signature });
}

function toAsset(value: string): Asset {
  if (!value) {
    return undefined;
  }

  if (value === 'XLM') {
    return Asset.native();
  }

  if (value === 'native') {
    return Asset.native();
  }

  const [code, issuer] = value.split(':');
  return new Asset(code, issuer);
}

function toMemo(memo: any) {
  switch (memo.type) {
    case 'MEMO_TEXT':
      return Memo.text(memo.text);
    case 'MEMO_ID':
      return Memo.id(memo.id);
    case 'MEMO_HASH':
      return Memo.hash(memo.hash);
    case 'MEMO_RETURN':
      return Memo.return(memo.retHash);
    default:
      return Memo.none();
  }
}

function toPreconditions(tx: any): xdr.Preconditions {
  // txrep from before protocol 19 has tx.timeBounds instead of tx.cond
  const cond = tx.cond || {
    type: tx.timeBounds ? 'PRECOND_TIME' : 'PRECOND_NONE',
    timeBounds: tx.timeBounds
  };
  switch (cond.type) {
    case 'PRECOND_NONE':
      return xdr.Preconditions.precondNone();
    case 'PRECOND_TIME':
      return xdr.Preconditions.precondTime(toTimeBounds(cond.timeBounds));
    case 'PRECOND_V2': {
      const v2 = cond.v2 || {};
      const ledgerBounds = v2.ledgerBounds;
      return xdr.Preconditions.precondV2(
        new xdr.PreconditionsV2({
          timeBounds: v2.timeBounds ? toTimeBounds(v2.timeBounds) : null,
          ledgerBounds: ledgerBounds
            ? new xdr.LedgerBounds({
                minLedger: toUint32(ledgerBounds.minLedger),
                maxLedger: toUint32(ledgerBounds.maxLedger)
              })
            : null,
          minSeqNum:
            v2.minSeqNum === undefined
              ? null
              : xdr.Int64.fromString(v2.minSeqNum),
          minSeqAge: xdr.Uint64.fromString(v2.minSeqAge || '0'),
          minSeqLedgerGap: toUint32(v2.minSeqLedgerGap),
          extraSigners: (v2.extraSigners || []).map(key =>
            SignerKey.decodeAddress(key)
          )
        })
      );
    }
    default:
      throw new Error(`Unsupported precondition type: ${cond.type}`);
  }
}

function toTimeBounds({ minTime = '0', maxTime = '0' } = {}) {
  return new xdr.TimeBounds({
    minTime: xdr.Uint64.fromString(minTime),
    maxTime: xdr.Uint64.fromString(maxTime)
  });
}

function toUint32(value: string = '0'): number {
  if (!/^\d+$/.test(value) || Number(value) > 0xffffffff) {
    throw new Error(`Invalid uint32: ${value}`);
  }
  return Number(value);
}

function toAmount(amount: string) {
  return new BigNumber(amount).div(10000000).toFixed(7);
}

function toPrice({ n, d }: { n: string; d: string }) {
  return {
    n: Number(n),
    d: Number(d)
  };
}
