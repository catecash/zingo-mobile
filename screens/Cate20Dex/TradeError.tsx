import React, { useContext } from 'react';
import { ContextAppLoaded } from '@app/context';
import { cate20DexErrorKey, type Cate20DexErrorKey } from '@app/services/cate20DexErrorKey';
import type { Cate20DexClientErrorCode, Cate20DexClientErrorKey, Cate20DexIntentSubmissionErrorCode, Cate20DexPollErrorKey } from '@app/services/cate20Dex';
import type { FfiErrorCode } from '@app/walletBackend/ffi';
import type { SendRefusalKey } from '@app/walletBackend/transforms/sendPermit';
import Text from '@ui/primitives/Text';

export type DexTradeFailure =
  | { code: FfiErrorCode | Cate20DexIntentSubmissionErrorCode | Cate20DexClientErrorCode | 'invalid_native_response' }
  | { errorKey: SendRefusalKey | Cate20DexClientErrorKey | Cate20DexPollErrorKey | Cate20DexErrorKey };

export default function TradeError({ failure }: { failure: DexTradeFailure }) {
  const { translate } = useContext(ContextAppLoaded);
  const key = 'errorKey' in failure ? failure.errorKey : cate20DexErrorKey(failure.code);
  return <Text variant="bodySmall" tone="warning" testID="cate20.dex.trade.error">
    {translate(key) as string}
  </Text>;
}
