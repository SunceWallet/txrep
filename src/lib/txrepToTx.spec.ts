// tslint:disable:no-expression-statement
import test from 'ava';
import { Networks, Transaction } from '@stellar/stellar-sdk';
import { parseLine, toTransaction } from './txrepToTx';

import { readFileSync } from 'fs';
import yaml from 'js-yaml';

const tests = yaml.safeLoad(readFileSync('tests.yaml', 'utf8'));

tests.forEach(testCase => {
  const tc = testCase.skip ? test.skip : test;
  tc(testCase.description, t => {
    const tx = toTransaction(testCase.txrep, Networks.TESTNET);
    // The legacy fixtures wrap the same signing payload in a V0 envelope.
    const fixture = new Transaction(testCase.xdr, Networks.TESTNET);
    t.deepEqual(tx.hash(), fixture.hash());
    t.deepEqual(
      tx.signatures.map(signature => signature.toXDR()),
      fixture.signatures.map(signature => signature.toXDR())
    );
  });
});

// internal functions

test('parseLine simple', t => {
  const { path, value, comment } = parseLine(
    `tx.sourceAccount: GAVRMS4QIOCC4QMOSKILOOOHCSO4FEKOXZPNLKFFN6W7SD2KUB7NBPLN`
  );

  t.is(path, 'tx.sourceAccount');
  t.is(value, 'GAVRMS4QIOCC4QMOSKILOOOHCSO4FEKOXZPNLKFFN6W7SD2KUB7NBPLN');
  t.is('', comment);
});

test('parseLine boolean with comment', t => {
  const { path, value, comment } = parseLine(
    `tx.operations[0].sourceAccount._present: true this is a comment`
  );

  t.is(path, 'tx.operations[0].sourceAccount._present');
  t.is(value, true);
  t.is('this is a comment', comment);
});

test('parseLine string with comment', t => {
  const { path, value, comment } = parseLine(
    `tx.memo.text: "Enjoy this transaction" this is a comment`
  );

  t.is(path, 'tx.memo.text');
  t.is(value, 'Enjoy this transaction');
  t.is('this is a comment', comment);
});

test('parseLine string with escapes ', t => {
  const { path, value, comment } = parseLine(
    `tx.memo.text: "Enjoy \\\\ \\\\\\\" this transaction" this is " a comment`
  );

  t.is(path, 'tx.memo.text');
  t.is(value, 'Enjoy \\ \\" this transaction');
  t.is('this is " a comment', comment);
});

const feeFixture = (fee: string, operationCount: number) => [
  'tx.sourceAccount: GAVRMS4QIOCC4QMOSKILOOOHCSO4FEKOXZPNLKFFN6W7SD2KUB7NBPLN',
  `tx.fee: ${fee}`,
  'tx.seqNum: 0',
  'tx.memo.type: MEMO_NONE',
  ...Array.from({ length: operationCount }, (_, index) => [
    `tx.operations[${index}].body.type: MANAGE_DATA`,
    `tx.operations[${index}].body.manageDataOp.dataName: "test"`,
    `tx.operations[${index}].body.manageDataOp.dataValue: 01`
  ].join('\n'))
].join('\n');

test('preserves the total fee exactly', t => {
  t.is(toTransaction(feeFixture('100', 1), Networks.TESTNET).fee, '100');
  t.is(toTransaction(feeFixture('200', 2), Networks.TESTNET).fee, '200');
  t.is(toTransaction(feeFixture('201', 2), Networks.TESTNET).fee, '201');
  t.is(toTransaction(feeFixture('0', 1), Networks.TESTNET).fee, '0');
  t.is(toTransaction(feeFixture('4294967295', 2), Networks.TESTNET).fee, '4294967295');
});

test('rejects invalid total fees', t => {
  for (const fee of ['-1', '4294967296', '1.5', 'true']) {
    t.throws(() => toTransaction(feeFixture(fee, 1), Networks.TESTNET), 'Invalid total transaction fee');
  }
});
