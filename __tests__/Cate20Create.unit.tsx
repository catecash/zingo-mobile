import 'react-native';
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { AddressKindEnum, ChainNameEnum, TransparentAddressClass } from '@app/AppState';
import { ContextAppLoadedProvider, defaultAppContextLoaded } from '@app/context';
import { cate20TickerAvailability, catecashTransparentBalance } from '@app/services/cate20';
import { RPCAddressScopeEnum } from '@app/walletBackend/enums/RPCAddressScopeEnum';
import Cate20Create from '@screens/Send/components/Cate20Create';

jest.mock('@app/services/cate20', () => ({
  ...jest.requireActual('@app/services/cate20'),
  cate20TickerAvailability: jest.fn(), catecashTransparentBalance: jest.fn(),
}));

const source = 'yPvGkHo36P4Nn5vjxv5sM3jP3rngvHiSH3v';
const address = new TransparentAddressClass(0, source, AddressKindEnum.t, RPCAddressScopeEnum.external);
const check = jest.mocked(cate20TickerAvailability);
const balance = jest.mocked(catecashTransparentBalance);
const send = jest.fn();

function screen(chain = ChainNameEnum.catecashDevnetChainName) {
  return render(<ContextAppLoadedProvider value={{ ...defaultAppContextLoaded,
    addresses: [address], walletChainName: chain, readOnly: false,
    translate: (key: string) => key, sendCate20Deploy: send }}>
    <Cate20Create onClose={jest.fn()} />
  </ContextAppLoadedProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  check.mockResolvedValue(true);
  balance.mockResolvedValue(100_000n);
  send.mockResolvedValue({ kind: 'sent', receipt: 'ab'.repeat(32) });
});

test('Tests that creation rechecks the ticker before the wallet broadcasts the reviewed record.', async () => {
  const view = screen();
  fireEvent.changeText(view.getByTestId('cate20.create.ticker'), 'round');
  fireEvent.press(view.getByTestId('cate20.create.check'));
  await waitFor(() => expect(view.getByTestId('cate20.create.review')).toBeEnabled());
  fireEvent.press(view.getByTestId('cate20.create.review'));
  expect(view.getByTestId('cate20.create.review-panel')).toBeTruthy();
  expect(view.getByText('cate20-create.final')).toBeTruthy();
  fireEvent.press(view.getByTestId('cate20.create.submit'));
  await waitFor(() => expect(view.getByTestId('cate20.create.submitted')).toBeTruthy());
  expect(view.getByText('ab'.repeat(32))).toBeTruthy();
  expect(check).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledWith({ source, ticker: 'ROUND' });
});

test('Tests that a ticker taken during final review blocks token creation.', async () => {
  check.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const view = screen();
  fireEvent.changeText(view.getByTestId('cate20.create.ticker'), 'round');
  fireEvent.press(view.getByTestId('cate20.create.check'));
  await waitFor(() => expect(view.getByTestId('cate20.create.review')).toBeEnabled());
  fireEvent.press(view.getByTestId('cate20.create.review'));
  fireEvent.press(view.getByTestId('cate20.create.submit'));
  await waitFor(() => expect(view.getByText('cate20-create.taken')).toBeTruthy());
  expect(send).not.toHaveBeenCalled();
});

test('Tests that a Mainnet relay check failure blocks review before token creation.', async () => {
  check.mockRejectedValue(new Error('relay unavailable'));
  const view = screen(ChainNameEnum.catecashMainnetChainName);
  fireEvent.changeText(view.getByTestId('cate20.create.ticker'), 'round');
  fireEvent.press(view.getByTestId('cate20.create.check'));
  await waitFor(() => expect(view.getByText('cate20-create.check-error')).toBeTruthy());
  expect(view.getByTestId('cate20.create.review')).toBeDisabled();
  expect(send).not.toHaveBeenCalled();
});
