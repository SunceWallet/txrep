# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## 3.0.0 (@suncewallet/txrep, 2026-12-17)


### ⚠ BREAKING CHANGES

* `toTransaction` now returns `Transaction | FeeBumpTransaction`. TypeScript callers that use `Transaction`-only members such as `operations` need to narrow the result first. ([9ab2901](https://github.com/SunceWallet/txrep/commit/9ab2901))


### Features

* support fee-bump transactions: `toTxrep` writes the SEP-11 fee-bump envelope (`feeBump.tx.*`, `feeBump.tx.innerTx.*`, `feeBump.signatures`) and `toTransaction` parses it back ([9ab2901](https://github.com/SunceWallet/txrep/commit/9ab2901))


### Bug Fixes

* reject prototype paths such as `tx.__proto__.x` when parsing txrep ([d0c3eea](https://github.com/SunceWallet/txrep/commit/d0c3eea))
* keep the allowTrust `authorize` value (0/1/2) when parsing txrep ([ab1a818](https://github.com/SunceWallet/txrep/commit/ab1a818))
* escape strings as SEP-11 requires, so memo text, homeDomain and dataName round-trip exactly ([858f95d](https://github.com/SunceWallet/txrep/commit/858f95d))
* support ed25519 signed payload signers ([1a4c690](https://github.com/SunceWallet/txrep/commit/1a4c690))
* support liquidity pool share trustlines in changeTrust ([afc4522](https://github.com/SunceWallet/txrep/commit/afc4522))
* keep v2 preconditions (ledger bounds, min sequence, age and ledger gap, extra signers) in both directions ([7c189c3](https://github.com/SunceWallet/txrep/commit/7c189c3))



## 2.0.0 (@suncewallet/txrep, 2026-12-17)


### ⚠ BREAKING CHANGES

* `toTransaction` writes `tx.fee` to the envelope as the total transaction fee. It was previously passed to `TransactionBuilder` as a per-operation fee and multiplied by the operation count. Fees that are not whole numbers in the uint32 range are rejected. ([11c1703](https://github.com/SunceWallet/txrep/commit/11c1703))



## [2.0.0](https://github.com/stellarguard/txrep/compare/v1.0.7...v2.0.0) (2020-05-18)


### Features

* 🎸 Upgrade to support stellar-sdk 5.0.0 ([7bfb8d0](https://github.com/stellarguard/txrep/commit/7bfb8d0))


### BREAKING CHANGES

* 🧨 Requires stellar-sdk ^5.0.0



### [1.0.7](https://github.com/stellarguard/txrep/compare/v1.0.6...v1.0.7) (2020-02-10)


### Bug Fixes

* 🐛 Update stellar-sdk to 4.0.0 and use flexible peer dep ([b6549c9](https://github.com/stellarguard/txrep/commit/b6549c9))



### [1.0.6](https://github.com/stellarguard/txrep/compare/v1.0.5...v1.0.6) (2020-01-21)


### Bug Fixes

* 🐛 Fix precision issues with amounts and limits ([463faf5](https://github.com/stellarguard/txrep/commit/463faf5))



### [1.0.5](https://github.com/stellarguard/txrep/compare/v1.0.4...v1.0.5) (2019-12-24)



### [1.0.4](https://github.com/stellarguard/txrep/compare/v1.0.3...v1.0.4) (2019-12-24)


### Bug Fixes

* 🐛 correct the encoding of MEMO_HASH and MEMO_RETURN ([9855ad6](https://github.com/stellarguard/txrep/commit/9855ad6))



### [1.0.3](https://github.com/stellarguard/txrep/compare/v1.0.2...v1.0.3) (2019-12-24)


### Bug Fixes

* 🐛 Allow escaped newlines in txrep ([0d9cec2](https://github.com/stellarguard/txrep/commit/0d9cec2))



### [1.0.2](https://github.com/stellarguard/txrep/compare/v1.0.1...v1.0.2) (2019-12-16)


### Bug Fixes

* 🐛 Move certain packages to devDependencies ([a8ec260](https://github.com/stellarguard/txrep/commit/a8ec260))



### [1.0.1](https://github.com/stellarguard/txrep/compare/v1.0.0...v1.0.1) (2019-12-16)


### Bug Fixes

* Fix setOptions with no signer set ([4f79159](https://github.com/stellarguard/txrep/commit/4f79159))



## [1.0.0](https://github.com/stellarguard/txrep/compare/v0.1.0...v1.0.0) (2019-12-14)

Initial public release!
