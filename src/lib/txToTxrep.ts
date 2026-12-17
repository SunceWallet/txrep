import {
  Asset,
  FeeBumpTransaction,
  LiquidityPoolAsset,
  Memo,
  Operation,
  Signer,
  SignerKey,
  StrKey,
  Transaction,
  xdr
} from '@stellar/stellar-sdk';

import BigNumber from 'bignumber.js';
import { best_r, upperSnakeCase } from './utils';

type LineAdder = (k: string, v: any, optional?: boolean) => void;

export function toTxrep(transaction: Transaction | FeeBumpTransaction) {
  const lines = [];

  if (transaction instanceof FeeBumpTransaction) {
    addLine('type', 'ENVELOPE_TYPE_TX_FEE_BUMP', lines);
    addLine('feeBump.tx.feeSource', transaction.feeSource, lines);
    addLine('feeBump.tx.fee', transaction.fee, lines);
    addLine('feeBump.tx.innerTx.type', 'ENVELOPE_TYPE_TX', lines);
    // SEP-11 drops the `v1` selector, so the inner envelope nests as-is
    toTxrep(transaction.innerTransaction)
      .split('\n')
      .forEach(line => lines.push(`feeBump.tx.innerTx.${line}`));
    addLine('feeBump.tx.ext.v', 0, lines);
    const signatureLines = [];
    addSignatures(transaction.signatures, signatureLines);
    signatureLines.forEach(line => lines.push(`feeBump.${line}`));
    return lines.join('\n');
  }

  addLine('tx.sourceAccount', transaction.source, lines);
  addLine('tx.fee', transaction.fee, lines);
  addLine('tx.seqNum', transaction.sequence, lines);
  addPreconditions(transaction, lines);
  addMemo(transaction.memo, lines);
  addOperations(transaction.operations, lines);
  addLine('tx.ext.v', 0, lines);
  addSignatures(transaction.signatures, lines);

  return lines.join('\n');
}

function addLine(key: string, value: any, lines: string[]) {
  if (value !== undefined) {
    lines.push(`${key}: ${value}`);
  }
}

function addPreconditions(transaction: Transaction, lines: string[]) {
  const envelope = transaction.toEnvelope();
  const cond =
    envelope.switch() === xdr.EnvelopeType.envelopeTypeTx()
      ? envelope
          .v1()
          .tx()
          .cond()
      : undefined;
  if (!cond || cond.switch() !== xdr.PreconditionType.precondV2()) {
    // keep the pre-protocol-19 form, which every txrep reader understands
    addTimeBounds(transaction.timeBounds, lines);
    return;
  }

  const v2 = cond.v2();
  const add = (k: string, v: any) => addLine(`tx.cond.v2.${k}`, v, lines);
  addLine('tx.cond.type', 'PRECOND_V2', lines);
  const timeBounds = v2.timeBounds();
  add('timeBounds._present', !!timeBounds);
  if (timeBounds) {
    add('timeBounds.minTime', timeBounds.minTime().toString());
    add('timeBounds.maxTime', timeBounds.maxTime().toString());
  }
  const ledgerBounds = v2.ledgerBounds();
  add('ledgerBounds._present', !!ledgerBounds);
  if (ledgerBounds) {
    add('ledgerBounds.minLedger', ledgerBounds.minLedger());
    add('ledgerBounds.maxLedger', ledgerBounds.maxLedger());
  }
  const minSeqNum = v2.minSeqNum();
  add('minSeqNum._present', !!minSeqNum);
  if (minSeqNum) {
    add('minSeqNum', minSeqNum.toString());
  }
  add('minSeqAge', v2.minSeqAge().toString());
  add('minSeqLedgerGap', v2.minSeqLedgerGap());
  const extraSigners = v2.extraSigners();
  add('extraSigners.len', extraSigners.length);
  extraSigners.forEach((signer, i) => {
    add(`extraSigners[${i}]`, SignerKey.encodeSignerKey(signer));
  });
}

function addTimeBounds(
  timeBounds: { minTime: string; maxTime: string },
  lines: string[]
) {
  if (timeBounds != null) {
    addLine('tx.timeBounds._present', true, lines);
    addLine('tx.timeBounds.minTime', timeBounds.minTime, lines);
    addLine('tx.timeBounds.maxTime', timeBounds.maxTime, lines);
  } else {
    addLine('tx.timeBounds._present', false, lines);
  }
}

function addMemo(memo: Memo, lines: string[]) {
  switch (memo.type) {
    case 'none':
      addLine('tx.memo.type', 'MEMO_NONE', lines);
      return;
    case 'text':
      addLine('tx.memo.type', 'MEMO_TEXT', lines);
      addLine('tx.memo.text', toTxrepString(memo.value), lines);
      return;
    case 'id':
      addLine('tx.memo.type', 'MEMO_ID', lines);
      addLine('tx.memo.id', memo.value, lines);
      return;
    case 'hash':
      addLine('tx.memo.type', 'MEMO_HASH', lines);
      addLine('tx.memo.hash', toOpaque(memo.value), lines);
      return;
    case 'return':
      addLine('tx.memo.type', 'MEMO_RETURN', lines);
      addLine('tx.memo.retHash', toOpaque(memo.value), lines);
      return;
  }
}

function addOperations(operations: Operation[], lines: string[]) {
  addLine('tx.operations.len', operations.length, lines);
  operations.forEach((operation, i) => {
    addOperation(operation, i, lines);
  });
}

function addOperation(operation: Operation, i: number, lines: string[]) {
  const prefix = `tx.operations[${i}]`;
  const addOpLine = (k: string, v: any) => addLine(`${prefix}.${k}`, v, lines);
  if (operation.source) {
    addOpLine('sourceAccount._present', true);
    addOpLine('sourceAccount', operation.source);
  } else {
    addOpLine('sourceAccount._present', false);
  }

  const type = upperSnakeCase(operation.type);
  addOpLine('body.type', type);
  const addBodyLine = (k: string, v: any, optional = false) => {
    const key = `body.${operation.type}Op.${k}`;
    if (optional) {
      const present = v !== null && v !== undefined;
      addOpLine(`${key}._present`, present);
      if (present) {
        addOpLine(key, v);
      }
    } else {
      addOpLine(key, v);
    }
  };
  switch (operation.type) {
    case 'createAccount':
      addCreateAccountOperation(operation, addBodyLine);
      return;
    case 'payment':
      addPaymentOperation(operation, addBodyLine);
      return;
    case 'pathPaymentStrictReceive':
      addPathPaymentStrictReceiveOp(operation, addBodyLine);
      return;
    case 'pathPaymentStrictSend':
      addPathPaymentStrictSendOp(operation, addBodyLine);
      return;
    case 'manageSellOffer':
      addManageSellOfferOp(operation, addBodyLine);
      return;
    case 'createPassiveSellOffer':
      addCreatePassiveSellOfferOp(operation, addBodyLine);
      return;
    case 'setOptions':
      addSetOptionsOp(operation, addBodyLine);
      return;
    case 'changeTrust':
      addChangeTrustOp(operation, addBodyLine);
      return;
    case 'allowTrust':
      addAllowTrustOp(operation, addBodyLine);
      return;
    case 'accountMerge':
      addAccountMergeOp(operation, addOpLine);
      return;
    case 'manageData':
      addManageDataOp(operation, addBodyLine);
      return;
    case 'bumpSequence':
      addBumpSequenceOp(operation, addBodyLine);
      return;
    case 'manageBuyOffer':
      addManageBuyOfferOp(operation, addBodyLine);
      return;
    default:
      throw Error(`${operation.type} is not implemented`);
  }
}

function addCreateAccountOperation(
  operation: Operation.CreateAccount,
  addBodyLine: LineAdder
) {
  addBodyLine('destination', operation.destination);
  addBodyLine('startingBalance', toAmount(operation.startingBalance));
}

function addPaymentOperation(
  operation: Operation.Payment,
  addBodyLine: LineAdder
) {
  addBodyLine('destination', operation.destination);
  addBodyLine('asset', toAsset(operation.asset));
  addBodyLine('amount', toAmount(operation.amount));
}

function addPathPaymentStrictReceiveOp(
  operation: Operation.PathPaymentStrictReceive,
  addBodyLine: LineAdder
) {
  addBodyLine('sendAsset', toAsset(operation.sendAsset));
  addBodyLine('sendMax', toAmount(operation.sendMax));
  addBodyLine('destination', operation.destination);
  addBodyLine('destAsset', toAsset(operation.destAsset));
  addBodyLine('destAmount', toAmount(operation.destAmount));
  addBodyLine('path.len', operation.path.length);
  operation.path.forEach((asset, i) => {
    addBodyLine(`path[${i}]`, toAsset(asset));
  });
}

function addPathPaymentStrictSendOp(
  operation: Operation.PathPaymentStrictSend,
  addBodyLine: LineAdder
) {
  addBodyLine('sendAsset', toAsset(operation.sendAsset));
  addBodyLine('sendAmount', toAmount(operation.sendAmount));
  addBodyLine('destination', operation.destination);
  addBodyLine('destAsset', toAsset(operation.destAsset));
  addBodyLine('destMin', toAmount(operation.destMin));
  addBodyLine('path.len', operation.path.length);
  operation.path.forEach((asset, i) => {
    addBodyLine(`path[${i}]`, toAsset(asset));
  });
}
function addManageSellOfferOp(
  operation: Operation.ManageSellOffer,
  addBodyLine: LineAdder
) {
  addBodyLine('selling', toAsset(operation.selling));
  addBodyLine('buying', toAsset(operation.buying));
  addBodyLine('amount', toAmount(operation.amount));
  addPrice(operation.price, addBodyLine);
  addBodyLine('offerID', operation.offerId);
}

function addCreatePassiveSellOfferOp(
  operation: Operation.CreatePassiveSellOffer,
  addBodyLine: LineAdder
) {
  addBodyLine('selling', toAsset(operation.selling));
  addBodyLine('buying', toAsset(operation.buying));
  addBodyLine('amount', toAmount(operation.amount));
  addPrice(operation.price, addBodyLine);
}

function addSetOptionsOp(
  operation: Operation.SetOptions,
  addBodyLine: LineAdder
) {
  addBodyLine('inflationDest', operation.inflationDest, true);
  addBodyLine('clearFlags', operation.clearFlags, true);
  addBodyLine('setFlags', operation.setFlags, true);
  addBodyLine('masterWeight', operation.masterWeight, true);
  addBodyLine('lowThreshold', operation.lowThreshold, true);
  addBodyLine('medThreshold', operation.medThreshold, true);
  addBodyLine('highThreshold', operation.highThreshold, true);
  addBodyLine('homeDomain', toTxrepString(operation.homeDomain), true);
  addSigner(operation.signer, addBodyLine);
}

function addPrice(price: string, addBodyLine: LineAdder) {
  const [n, d] = best_r(price);
  addBodyLine('price.n', n);
  addBodyLine('price.d', d);
}

function addSigner(signer: Signer, addBodyLine: LineAdder) {
  addBodyLine('signer._present', !!signer);
  if (signer) {
    if ((signer as Signer.Ed25519PublicKey).ed25519PublicKey) {
      addBodyLine(
        'signer.key',
        (signer as Signer.Ed25519PublicKey).ed25519PublicKey
      );
    } else if ((signer as Signer.PreAuthTx).preAuthTx) {
      addBodyLine(
        'signer.key',
        StrKey.encodePreAuthTx((signer as Signer.PreAuthTx).preAuthTx)
      );
    } else if ((signer as Signer.Sha256Hash).sha256Hash) {
      addBodyLine(
        'signer.key',
        StrKey.encodeSha256Hash((signer as Signer.Sha256Hash).sha256Hash)
      );
    } else if ((signer as Signer.Ed25519SignedPayload).ed25519SignedPayload) {
      addBodyLine(
        'signer.key',
        (signer as Signer.Ed25519SignedPayload).ed25519SignedPayload
      );
    } else {
      throw new Error('Unsupported signer key');
    }
    addBodyLine('signer.weight', signer.weight);
  }
}

function addChangeTrustOp(
  operation: Operation.ChangeTrust,
  addBodyLine: LineAdder
) {
  const line = operation.line;
  if (line instanceof LiquidityPoolAsset) {
    // ChangeTrustAsset is not one of SEP-11's special cases, so it uses the XDR field names
    addBodyLine('line.type', 'ASSET_TYPE_POOL_SHARE');
    addBodyLine('line.liquidityPool.type', 'LIQUIDITY_POOL_CONSTANT_PRODUCT');
    addBodyLine(
      'line.liquidityPool.constantProduct.assetA',
      toAsset(line.assetA)
    );
    addBodyLine(
      'line.liquidityPool.constantProduct.assetB',
      toAsset(line.assetB)
    );
    addBodyLine('line.liquidityPool.constantProduct.fee', line.fee);
  } else {
    addBodyLine('line', toAsset(line));
  }
  if (operation.limit) {
    addBodyLine('limit', toAmount(operation.limit));
  }
}

function addAllowTrustOp(
  operation: Operation.AllowTrust,
  addBodyLine: LineAdder
) {
  addBodyLine('trustor', operation.trustor);
  addBodyLine('asset', operation.assetCode);
  addBodyLine('authorize', operation.authorize);
}

function addAccountMergeOp(
  operation: Operation.AccountMerge,
  addOpLine: LineAdder
) {
  // account merge does not include 'accountMergeOp' prefix
  addOpLine('body.destination', operation.destination);
}

function addManageDataOp(
  operation: Operation.ManageData,
  addBodyLine: LineAdder
) {
  addBodyLine('dataName', toTxrepString(operation.name));
  addBodyLine('dataValue._present', !!operation.value);
  if (operation.value) {
    addBodyLine('dataValue', toOpaque(operation.value));
  }
}

function addBumpSequenceOp(
  operation: Operation.BumpSequence,
  addBodyLine: LineAdder
) {
  addBodyLine('bumpTo', operation.bumpTo);
}

function addManageBuyOfferOp(
  operation: Operation.ManageBuyOffer,
  addBodyLine: LineAdder
) {
  addBodyLine('selling', toAsset(operation.selling));
  addBodyLine('buying', toAsset(operation.buying));
  addBodyLine('buyAmount', toAmount(operation.buyAmount));
  addPrice(operation.price, addBodyLine);
  addBodyLine('offerID', operation.offerId);
}

function addSignatures(signatures: xdr.DecoratedSignature[], lines: string[]) {
  addLine('signatures.len', signatures.length, lines);
  signatures.forEach((signature, i) => {
    addSignature(signature, i, lines);
  });
}

function addSignature(
  signature: xdr.DecoratedSignature,
  i: number,
  lines: string[]
) {
  const prefix = `signatures[${i}]`;
  addLine(`${prefix}.hint`, toOpaque(signature.hint()), lines);
  addLine(`${prefix}.signature`, toOpaque(signature.signature()), lines);
}

function toAsset(asset: Asset) {
  if (asset.isNative()) {
    return 'XLM';
  }

  return `${asset.code}:${asset.issuer}`;
}

function toAmount(amount: string) {
  return new BigNumber(amount).times(10000000);
}

// SEP-11 string literal. Valid UTF-8 stays readable; control bytes, and every
// non-ASCII byte of invalid UTF-8, become `\xHH` so the bytes survive a round trip.
export function toTxrepString(value: string | Buffer) {
  if (value === undefined || value === null) {
    return undefined;
  }
  const bytes = Buffer.from(value as any);
  const text = bytes.toString('utf8');
  const isUtf8 = Buffer.from(text, 'utf8').equals(bytes);
  const chars = isUtf8
    ? Array.from(text)
    : Array.from(bytes, byte => String.fromCharCode(byte));
  const escaped = chars.map(char => {
    const code = char.codePointAt(0);
    if (char === '"' || char === '\\') {
      return '\\' + char;
    }
    if (char === '\n') {
      return '\\n';
    }
    if (code < 0x20 || code === 0x7f || (!isUtf8 && code > 0x7e)) {
      return '\\x' + code.toString(16).padStart(2, '0');
    }
    return char;
  });
  return `"${escaped.join('')}"`;
}

function toOpaque(value: string | Buffer) {
  return value.toString('hex');
}
