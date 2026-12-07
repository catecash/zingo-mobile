import 'react-native';
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { ChainNameEnum } from '@app/AppState';
import { ContextAppLoadedProvider, defaultAppContextLoaded } from '@app/context';
import Cate20Sell from '@screens/Send/components/Cate20Sell';

const source = 'yPvGkHo36P4Nn5vjxv5sM3jP3rngvHiSH3v';
const account = {
  network: 'devnet', address: source, scannedHeight: 46800, tip: 46800,
  nextNonce: '2', tokens: [{ ticker: 'IOSDVQ', amount: '100000000', decimals: 8 }],
};

test('Tests that the reviewed anchor reaches native intent submission when the seller edits it.', async () => {
  const submit = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'submitted', txid: 'a'.repeat(64) } });
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    translate: (key: string) => key,
    createCate20DexIntent: submit,
  }}><Cate20Sell accounts={[account]} initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);

  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  expect(view.getByTestId('cate20.dex.sell.anchor').props.value).toBe('2000');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.anchor'), '3000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));

  await waitFor(() => expect(submit).toHaveBeenCalledWith({
    chain: ChainNameEnum.catecashDevnetChainName,
    source, ticker: 'IOSDVQ', amount: '50000000', priceCatemoto: '5000',
    expiryHeight: 46900, anchorCatemoto: '3000',
  }));
  await waitFor(() => expect(view.getByText('a'.repeat(64))).toBeTruthy());
});

test.each([
  ['DexInvalidTerms', 'cate20-dex.invalid-terms'],
  ['DexStaleChain', 'cate20-dex.relay-stale'],
  ['DexIntentMissing', 'cate20-intent.not-found'],
  ['DexIntentExpired', 'cate20-dex.intent-expired'],
  ['DexSpentInput', 'cate20-dex.spent-input'],
  ['DexInvalidSignature', 'cate20-dex.invalid-signature'],
  ['DexInsufficientFunds', 'cate20-dex.insufficient-funds'],
  ['Unknown', 'cate20-dex.request-rejected'],
] as const)('Tests that %s displays its translated key when native intent submission fails.', async (code, key) => {
  const submit = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'error', code } });
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    translate: (name: string) => `translated:${name}`,
    createCate20DexIntent: submit,
  }}><Cate20Sell accounts={[account]} initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);

  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));

  await waitFor(() => expect(view.getByTestId('cate20.dex.trade.error')).toHaveTextContent(`translated:${key}`));
});
