// tslint:disable:no-expression-statement
import test from 'ava';
import { Networks, Transaction, xdr } from '@stellar/stellar-sdk';
import { parseLine, toObj, toTransaction } from './txrepToTx';

import { readFileSync } from 'fs';
import yaml from 'js-yaml';

const tests = yaml.safeLoad(readFileSync('tests.yaml', 'utf8'));

tests.forEach(testCase => {
  const tc = testCase.skip ? test.skip : test;
  tc(testCase.description, t => {
    const tx = toTransaction(testCase.txrep, Networks.TESTNET);
    const fixture = new Transaction(testCase.xdr, Networks.TESTNET);
    const actualEnvelopeType = tx.toEnvelope().switch();
    const fixtureEnvelopeType = fixture.toEnvelope().switch();

    if (
      fixtureEnvelopeType === xdr.EnvelopeType.envelopeTypeTxV0() &&
      actualEnvelopeType === xdr.EnvelopeType.envelopeTypeTx()
    ) {
      // The builder wraps the same signing payload in a V1 envelope.
      t.deepEqual(tx.hash(), fixture.hash(), 'Transaction hash');
      t.deepEqual(
        tx.signatures.map(signature => signature.toXDR()),
        fixture.signatures.map(signature => signature.toXDR()),
        'Decorated signatures'
      );
    } else {
      t.is(tx.toXDR(), testCase.xdr);
    }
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

test('toObj rejects prototype paths', t => {
  for (const path of [
    'tx.__proto__.polluted',
    '__proto__.polluted',
    'tx.constructor.prototype.polluted',
    'tx.operations[0].__proto__.polluted'
  ]) {
    t.throws(() => toObj(`${path}: yes`), /Invalid txrep path/);
  }
  t.is(({} as any).polluted, undefined);
});
