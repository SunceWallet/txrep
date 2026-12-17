// tslint:disable:no-expression-statement
import test from 'ava';
import {
  Account,
  Asset,
  Keypair,
  LiquidityPoolAsset,
  Memo,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder
} from '@stellar/stellar-sdk';
import { toTxrep } from './txToTxrep';
import { toTransaction } from './txrepToTx';

const source = Keypair.random().publicKey();

function build(
  operations: any[],
  opts: Partial<TransactionBuilder.TransactionBuilderOptions> = {}
): Transaction {
  const builder = new TransactionBuilder(new Account(source, '1'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
    ...opts
  });
  operations.forEach(op => builder.addOperation(op));
  if (!opts.timebounds) {
    builder.setTimeout(0);
  }
  return builder.build();
}

// toTransaction(toTxrep(tx)) must give back the exact same envelope.
function roundTrip(t, tx: Transaction) {
  const txrep = toTxrep(tx);
  t.is(toTransaction(txrep, Networks.TESTNET).toXDR(), tx.toXDR(), txrep);
  return txrep;
}

const bump = () => Operation.bumpSequence({ bumpTo: '5' });

test('memo text with control characters survives a round trip', t => {
  const txrep = roundTrip(
    t,
    build([bump()], { memo: Memo.text('a\tb\r\u0000"\\\nc') })
  );
  t.true(txrep.includes('tx.memo.text: "a\\x09b\\x0d\\x00\\"\\\\\\nc"'));
});

test('memo text with invalid UTF-8 survives a round trip', t => {
  const memo = Memo.text(Buffer.from([0x61, 0xff, 0xd0]) as any);
  const txrep = roundTrip(t, build([bump()], { memo }));
  t.true(txrep.includes('tx.memo.text: "a\\xff\\xd0"'));
});

test('memo text keeps readable UTF-8', t => {
  const txrep = roundTrip(t, build([bump()], { memo: Memo.text('Привет ë') }));
  t.true(txrep.includes('tx.memo.text: "Привет ë"'));
});

test('homeDomain and dataName with special characters survive a round trip', t => {
  roundTrip(
    t,
    build([
      Operation.setOptions({ homeDomain: 'a\tb"\\' }),
      Operation.manageData({ name: 'x\u0001y', value: 'v' }),
      Operation.payment({
        destination: source,
        asset: Asset.native(),
        amount: '1'
      })
    ])
  );
});

test('signed payload signer survives a round trip', t => {
  const payload = Buffer.concat([
    Keypair.random().rawPublicKey(),
    Buffer.from([0, 0, 0, 4]),
    Buffer.from('abcd')
  ]);
  const key = StrKey.encodeSignedPayload(payload);
  const txrep = roundTrip(
    t,
    build([
      Operation.setOptions({
        signer: { ed25519SignedPayload: key, weight: 3 }
      })
    ])
  );
  t.true(txrep.includes(`setOptionsOp.signer.key: ${key}`));
});

test('unknown signer key type is rejected', t => {
  const txrep = toTxrep(
    build([
      Operation.setOptions({
        signer: { ed25519PublicKey: Keypair.random().publicKey(), weight: 1 }
      })
    ])
  ).replace(/signer\.key: G\w+/, 'signer.key: MAAAA');
  t.throws(() => toTransaction(txrep, Networks.TESTNET), /Unsupported signer/);
});

test('liquidity pool share trustline survives a round trip', t => {
  const usd = new Asset('USD', Keypair.random().publicKey());
  const pool = new LiquidityPoolAsset(Asset.native(), usd, 30);
  const txrep = roundTrip(
    t,
    build([
      Operation.changeTrust({ asset: pool }),
      Operation.changeTrust({ asset: pool, limit: '0' })
    ])
  );
  t.true(
    txrep.includes(
      `changeTrustOp.line.liquidityPool.constantProduct.assetB: USD:${usd.issuer}`
    )
  );
  t.false(/changeTrustOp\.line: /.test(txrep));
});
