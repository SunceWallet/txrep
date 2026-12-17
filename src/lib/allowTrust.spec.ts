// tslint:disable:no-expression-statement
import test from 'ava';
import {
  Account,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  TrustLineFlag
} from '@stellar/stellar-sdk';
import { toTxrep } from './txToTxrep';
import { toTransaction } from './txrepToTx';

test('allowTrust authorize survives a txrep round trip', t => {
  const source = Keypair.random().publicKey();
  const trustor = Keypair.random().publicKey();
  for (const authorize of [0, 1, 2] as TrustLineFlag[]) {
    const tx = new TransactionBuilder(new Account(source, '1'), {
      fee: '100',
      networkPassphrase: Networks.TESTNET
    })
      .addOperation(
        Operation.allowTrust({ trustor, assetCode: 'USD', authorize })
      )
      .setTimeout(0)
      .build();
    const back = toTransaction(toTxrep(tx), Networks.TESTNET);
    t.is(
      ((back as Transaction).operations[0] as Operation.AllowTrust).authorize,
      authorize
    );
  }
});

test('allowTrust rejects an unknown authorize value', t => {
  const txrep = `tx.sourceAccount: ${Keypair.random().publicKey()}
tx.fee: 100
tx.seqNum: 1
tx.memo.type: MEMO_NONE
tx.operations.len: 1
tx.operations[0].body.type: ALLOW_TRUST
tx.operations[0].body.allowTrustOp.trustor: ${Keypair.random().publicKey()}
tx.operations[0].body.allowTrustOp.asset: USD
tx.operations[0].body.allowTrustOp.authorize: 3`;
  t.throws(() => toTransaction(txrep, Networks.TESTNET), /authorize/);
});
