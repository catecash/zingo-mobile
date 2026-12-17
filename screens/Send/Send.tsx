/* eslint-disable react-native/no-inline-styles */
import React, {
  useState,
  useEffect,
  useContext,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import TitleBar from '@ui/widgets/TitleBar';
import {
  View,
  Keyboard,
  Platform,
  StyleSheet,
  NativeSyntheticEvent,
  TextInputEndEditingEventData,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { useNavigation, useScrollToTop } from '@react-navigation/native';
import {
  useTheme,
  iconSizeSm,
  space4,
  space8,
  space16,
  space20,
} from '@app/theme';
import TextField, { FieldAction } from '@ui/primitives/TextField';
import { getNumberFormatSettings } from 'react-native-localize';

import {
  sendGateOpen,
  shownStatusKey,
} from '@app/walletBackend/transforms/mixnetView';
import Button from '@ui/primitives/Button';
import AppSheet from '@ui/primitives/AppSheet';
import {
  KeyboardAwareScrollView,
  KeyboardAwareScrollViewRef,
  useKeyboardState,
} from 'react-native-keyboard-controller';
import {
  SendPageStateClass,
  ToAddrClass,
  GlobalConst,
  ChainNameEnum,
  SelectServerEnum,
  Route,
  ProposalPoolsType,
} from '@app/AppState';
import { hasUnconfirmedFunds } from '@app/wallet/classes';
import {
  getSpendableBalanceWithAddress,
  sendAllPreview,
  sendPreview,
} from '@app/walletBackend';
import {
  computingEnd,
  nowSeconds,
  settleSend,
} from '@app/walletBackend/transforms/sendSettlement';
import { isOnTop } from '@app/navigation/navigate';
import Utils from '@app/utils';
import {
  formatAmount,
  formatUsd,
  toAmountInput,
} from '@app/utils/formatAmount';
/** After utils: the uris barrel and utils import each other, and this order resolves it. */
import { parseZcashURI } from '@app/uris';
import { useResult } from '@app/navigation/results';
import { sendSubject } from './sendSubject';
import {
  fiatEligible,
  fiatQuote,
  toFiatText,
  toZecText,
} from '@app/price/fiatQuote';
import { HomeTabScreenProps, WalletNavigation } from '@app/types';
import { ContextAppLoaded } from '@app/context';
import Header from '@ui/widgets/Header';
import BottomSheet, { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useDismissSheetsOnBlur } from '@app/hooks/useDismissSheetsOnBlur';
import { useOptionsPanelSheetSlide } from '@app/hooks/useOptionsPanelSheetSlide';
import { RPCSendProposeType } from '@app/walletBackend/types/RPCSendProposeType';
import ShowAddressAlertAsync from '@app/services/showAddressAlertAsync';
import RecipientField from './components/RecipientField';
import AmountCard from './components/AmountCard';
import Text from '@ui/primitives/Text';
import { PlusIcon } from '@ui/primitives/Icons/PlusIcon';
import SendErrorSheet from './components/SendErrorSheet';
import { sendEmail } from '@app/services/sendEmail';
import { retryServer } from '@app/services/retryServer';
import { RPCSpendablebalanceType } from '@app/walletBackend/types/RPCSpendablebalanceType';
import { XIcon } from '@ui/primitives/Icons/XIcon';
import { InfoIcon } from '@ui/primitives/Icons/InfoIcon';
import { PANEL_TOP } from '@ui/widgets/Header/Header';
import { onTabScroll } from '@app/navigation/tabBarScroll';
import { useScrollEdges } from '@ui/widgets/ScrollEdges';
import { dismissOnDrag } from '@ui/primitives/keyboardDismiss';
import Card from '@ui/widgets/Card';
import SearchField from '@ui/widgets/SearchField';
import ListRow from '@ui/primitives/ListRow';
import { ChainLogo } from '@ui/widgets/ChainSelect';
import { formatAtomicAmount } from '@app/utils/formatAmount';
import SolanaHomeBalances from '@screens/CateTrade/SolanaHomeBalances';
import Cate20Balances from '@screens/History/components/Cate20Balances';
import { cate20DexPlatform } from '@app/services/cate20';
import { TAB_BAR_CLEARANCE } from '@app/navigation/CustomTabBar';
import Clipboard from '@react-native-clipboard/clipboard';
import { sendReport } from './sendReport';
import { readSendDiagnosticSnapshot } from '@app/walletBackend/utils/sendDiagnosticSnapshot';

type SendProps = HomeTabScreenProps<'Send'>;
const SolanaTransfer = React.lazy(
  () => import('@screens/CateTrade/SolanaTransfer'),
);
const Cate20Transfer = React.lazy(
  () => import('./components/Cate20Transfer'),
);

const Send: React.FunctionComponent<SendProps> = ({ route, navigation: tabNavigation }) => {
  const { edges, fades } = useScrollEdges({
    sides: 'top',
    surface: 'surface',
  });
  const navigation = useNavigation<WalletNavigation>();
  const context = useContext(ContextAppLoaded);
  const {
    sendTransaction,
    clearToAddr,
    setScrollToTop,
    setScrollToBottom,
    switchServerForRetry,
    setShieldingAmount,
    translate,
    info,
    totalBalance,
    sendPageState,
    zecPrice,
    netInfo,
    server,
    walletChainName,
    setBackgroundError,
    addLastSnackbar,
    somePending,
    addressBook,
    launchAddTagModal,
    defaultUnifiedAddress,
    shieldingAmount,
    selectServer,
    zingolibVersion,
    setPrivacyOption,
    mixnetView,
    sendPermitNow,
    syncingStatus,
    birthday,
    privacy,
  } = context;
  const { colors } = useTheme();
  const catecash =
    walletChainName === ChainNameEnum.catecashDevnetChainName ||
    walletChainName === ChainNameEnum.catecashTestnetChainName ||
    walletChainName === ChainNameEnum.catecashMainnetChainName;
  const mainnetCatecash =
    walletChainName === ChainNameEnum.catecashMainnetChainName;
  const devnetCatecash =
    walletChainName === ChainNameEnum.catecashDevnetChainName;
  const tokenNetwork = cate20DexPlatform(walletChainName, Platform.OS);
  const chooseAsset = mainnetCatecash || tokenNetwork;
  const [sendAsset, setSendAsset] = useState<
    'CATE' | 'SOL' | 'Catecoin' | 'Tokens' | undefined
  >();
  const [assetSearch, setAssetSearch] = useState('');
  useEffect(() => setSendAsset(route.params?.asset), [walletChainName, route.params?.asset]);
  useEffect(() => tabNavigation.addListener('tabPress', () => {
    setSendAsset(undefined);
    setAssetSearch('');
    tabNavigation.setParams({ asset: undefined, ticker: undefined });
  }), [tabNavigation]);
  const showFiat = fiatEligible(server, server.chainName);
  const quote = fiatQuote(zecPrice, server, server.chainName);

  const [memoEnabled, setMemoEnabled] = useState<boolean>(false);
  const [validAddress, setValidAddress] = useState<number>(0); // 1 - OK, 0 - Empty, -1 - KO
  const [validAmount, setValidAmount] = useState<number>(0); // 1 - OK, 0 - Empty, -1 - Invalid number, -2 - Invalid Amount
  /** The field that has focus, for its blue edge. */
  const [focusedField, setFocusedField] = useState<
    'none' | 'address' | 'amount' | 'memo'
  >('none');
  const [validMemo, setValidMemo] = useState<number>(0); // 1 - OK, 0 - Empty, -1 - KO
  const [sendButtonEnabled, setSendButtonEnabled] = useState<boolean>(false);
  const [maxAmount, setMaxAmount] = useState<number>(0);
  const [spendable, setSpendable] = useState<number>(0);
  const [spendableState, setSpendableState] = useState<'checking' | 'known' | 'unavailable'>(
    catecash ? 'checking' : 'known',
  );
  const [fee, setFee] = useState<number>(0);
  const [feePending, setFeePending] = useState(false);
  const [proposalPools, setProposalPools] = useState<ProposalPoolsType>({
    source: [],
    destination: [],
  });
  const [stillConfirming, setStillConfirming] = useState<boolean>(false);
  const [updatingToField, setUpdatingToField] = useState<boolean>(false);
  const [negativeMaxAmount, setNegativeMaxAmount] = useState<boolean>(false);
  const [inputZec, setInputZec] = useState<boolean>(true);
  const [proposeSendLastError, setProposeSendLastError] = useState<string>('');
  const [spendableBalanceLastError, setSpendableBalanceLastError] =
    useState<string>('');
  const [reportBusy, setReportBusy] = useState(false);
  const keyboardVisible = useKeyboardState(state => state.isVisible);
  const [contentHeight, setContentHeight] = useState<number>(0);
  const [addressText, setAddressText] = useState<string>(
    sendPageState.toaddr.to,
  );
  const [memoText, setMemoText] = useState<string>(sendPageState.toaddr.memo);
  const [amountText, setAmountText] = useState<string>(
    sendPageState.toaddr.amount,
  );
  const [amountCurrencyText, setAmountCurrencyText] = useState<string>(
    sendPageState.toaddr.amountCurrency,
  );
  const [includeUAMemoBoolean, setIncludeUAMemoBoolean] = useState<boolean>(
    sendPageState.toaddr.includeUAMemo,
  );
  /** The memo field opens on "Add a memo", or by itself once it has text. */
  const [memoOpen, setMemoOpen] = useState<boolean>(false);
  const [containerH, setContainerH] = useState<number>(0);

  const scrollViewRef = useRef<KeyboardAwareScrollViewRef>(null);
  // A press on the tab while it is open scrolls the form to the top.
  useScrollToTop(scrollViewRef);
  // The user asked for the whole balance: MAX sets it, typing in the amount
  // field clears it. A send-all proposal can come back with less than the
  // figure MAX offered — the change output the send path always writes costs
  // one more ZIP 317 action — and it writes that corrected amount into the
  // field, so the intent cannot be read back from the amount alone.
  const sendAllRef = useRef<boolean>(false);
  const sendSheetRef = useRef<BottomSheet>(null);
  const sendErrorSheetRef = useRef<BottomSheetModal>(null);

  // Fee (`sendPreview`) and/or spendable-balance RPC error → the CTA turns into
  // a tappable "calculation error" button that opens SendErrorSheet, which
  // lists BOTH errors (they are often the same failure, shown under each label
  // so that is explicit).
  // Nothing to spend or a failed read turn Available red.
  const scanIncomplete = catecash && (
    !!syncingStatus.scan_ranges?.some(range => range.priority !== 'Scanned') ||
    (typeof syncingStatus.total_blocks === 'number' &&
      typeof syncingStatus.total_blocks_scanned === 'number' &&
      syncingStatus.total_blocks_scanned < syncingStatus.total_blocks)
  );
  const availabilityUnknown = catecash && (scanIncomplete || spendableState !== 'known');
  const showCalcError = !!proposeSendLastError || (!!spendableBalanceLastError && !availabilityUnknown);
  const spendableError = !availabilityUnknown && (negativeMaxAmount || !!spendableBalanceLastError);
  const memoBytes = Utils.countMemoBytes(
    memoText,
    includeUAMemoBoolean,
    defaultUnifiedAddress,
  );
  const memoTooLong = memoBytes > GlobalConst.memoMaxLength;
  /** Each calculation takes a number; a reply that is no longer the latest is dropped. */
  const feeCalculationGenRef = useRef<number>(0);
  const spendableGenRef = useRef<number>(0);
  const { decimalSeparator } = getNumberFormatSettings();
  useDismissSheetsOnBlur();
  const sheetSlideStyle = useOptionsPanelSheetSlide();

  // Fixed under the header's icons, as Swap: no stops to drag between.
  const sendSnapPoints = useMemo(
    () => [containerH > 0 ? containerH - PANEL_TOP : '93%'],
    [containerH],
  );

  const sendHeader = (
    <TitleBar
      title={
        sendAsset ? `Send ${sendAsset.toLowerCase() === 'tokens' ? 'tokens' : sendAsset}` : (translate('send.title') as string)
      }
    />
  );

  const defaultValueFee = (): void => {
    setFee(0);
    setFeePending(false);
    setProposalPools({ source: [], destination: [] });
    setProposeSendLastError('');
  };

  // The balance poll hands over a fresh object every tick, identical numbers
  // included. Depending on the figure instead of the object keeps the
  // spendable query — a proposal, and since send-all sizing landed a costly
  // one — from running again for a balance that did not move.
  const spendableTotal = totalBalance ? totalBalance.totalSpendableBalance : 0;

  const defaultValuesSpendableMaxAmount = useCallback((): void => {
    setSpendable(spendableTotal);
    const max = spendableTotal;
    if (max > 0) {
      // if max have to be more than 0, then the user can send a memo with amount 0 & some fee.
      setMaxAmount(max);
      setNegativeMaxAmount(false);
    } else {
      // if max is 0 or less than 0 then the user CANNOT send anything  because of the fee
      setMaxAmount(0);
      setNegativeMaxAmount(true);
    }
    setSpendableBalanceLastError('');
  }, [spendableTotal]);

  // Whether this send empties the wallet: MAX was pressed, or the amount
  // typed is the maximum itself. Both travel the send-all path, so the fee
  // quoted and the transaction sent come from the same proposal.
  const isSendAllAmount = useCallback(
    (amountPar: string): boolean =>
      sendAllRef.current ||
      (maxAmount > 0 &&
        Utils.parseStringLocaleToNumberFloat(amountPar) ===
          Number(maxAmount.toFixed(8))),
    [maxAmount],
  );

  const calculateFeeWithPropose = useCallback(
    async (
      amountPar: string,
      addressPar: string,
      memoPar: string,
      includeUAMemoPar: boolean,
    ): Promise<void> => {
      const generation = ++feeCalculationGenRef.current;

      // if no address -> make no sense to run the propose
      if (!addressPar || validAddress !== 1) {
        defaultValueFee();
        return;
      }
      if (amountPar === '' || validAmount !== 1 || availabilityUnknown) {
        defaultValueFee();
        return;
      }
      if (
        Utils.parseStringLocaleToNumberFloat(amountPar) === 0 &&
        !memoEnabled
      ) {
        defaultValueFee();
        return;
      }
      if (validMemo === -1) {
        defaultValueFee();
        return;
      }

      setFee(0);
      setFeePending(true);
      setProposeSendLastError('');
      let proposeFee = 0;
      let proposePools: ProposalPoolsType = { source: [], destination: [] };
      let runPropose;
      try {
        const sendPageStateCalculateFee = new SendPageStateClass(
          new ToAddrClass(0),
        );
        sendPageStateCalculateFee.toaddr.to = addressPar;
        sendPageStateCalculateFee.toaddr.memo = memoPar;
        sendPageStateCalculateFee.toaddr.includeUAMemo = includeUAMemoPar;
        sendPageStateCalculateFee.toaddr.amount = amountPar;

        const sendJson = await Utils.getSendManyJSON(
          sendPageStateCalculateFee,
          defaultUnifiedAddress,
        );
        // A MAX send is proposed as a send-all: the figure the spendable
        // balance reports is sized by zingolib's send-max proposal, which an
        // ordinary send request for the same amount can be refused for.
        runPropose = isSendAllAmount(amountPar)
          ? await sendAllPreview(
              addressPar,
              memoEnabled
                ? Utils.buildMemo(
                    memoPar,
                    includeUAMemoPar,
                    defaultUnifiedAddress,
                  )
                : '',
            )
          : await sendPreview(JSON.stringify(sendJson));
      } catch (error) {
        if (feeCalculationGenRef.current === generation) {
          setProposeSendLastError(
            error instanceof Error ? error.message : String(error),
          );
          setFeePending(false);
        }
        return;
      }

      // discard result if a newer calculation (or a clear) has superseded this one
      if (feeCalculationGenRef.current !== generation) {
        return;
      }
      setFeePending(false);

      if (!runPropose.ok) {
        // snack with error
        setProposeSendLastError(runPropose.error.message);
      } else {
        try {
          let runProposeJson: RPCSendProposeType;
          runProposeJson = await JSON.parse(runPropose.value);
          if (runProposeJson.error) {
            // snack with error — the error message already reaches the UI via
            // setProposeSendLastError; do not mirror to console (Audit Issue K).
            setProposeSendLastError(runProposeJson.error);
          } else {
            if (runProposeJson.fee !== undefined) {
              proposeFee = runProposeJson.fee / 10 ** 8;
              setProposeSendLastError('');
            }
            proposePools = {
              source: runProposeJson.source_pools ?? [],
              destination: runProposeJson.destination_pools ?? [],
            };
            if (runProposeJson.amount !== undefined) {
              const newAmount = runProposeJson.amount / 10 ** 8;
              updateToField(
                null,
                toAmountInput(newAmount) || '0',
                null,
                null,
                null,
              );
              setProposeSendLastError('');
            }
          }
        } catch {
          // snack with error
          setProposeSendLastError(runPropose.value);
        }
      }
      setFee(proposeFee);
      setProposalPools(proposePools);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      server,
      defaultUnifiedAddress,
      validAddress,
      validAmount,
      availabilityUnknown,
      validMemo,
      memoEnabled,
      /* added */ spendable,
      maxAmount,
      somePending,
      stillConfirming,
      info.latestBlock,
    ],
    // The App have to re-calculate de fee if some of these data changed:
    // - spendable
    // - maxAmount
    // - somePending
    // - stillConfirming
    // - info.latestBlock
  );

  const calculateSpendableBalance = useCallback(
    async (addressPar: string): Promise<void> => {
      const generation = ++spendableGenRef.current;
      // if no address -> make no sense to run the propose
      if (!addressPar || validAddress !== 1) {
        defaultValuesSpendableMaxAmount();
        setSpendableBalanceLastError('');
        setSpendableState(scanIncomplete ? 'checking' : 'known');
        return;
      }
      if (scanIncomplete) {
        setSpendableState('checking');
        setSpendable(0);
        setMaxAmount(0);
        setNegativeMaxAmount(false);
        setSpendableBalanceLastError('');
        return;
      }
      setSpendableState('checking');
      setMaxAmount(0);
      setNegativeMaxAmount(false);
      setSpendableBalanceLastError('');
      const fail = (message: string) => {
        if (spendableGenRef.current !== generation) return;
        setSpendableBalanceLastError(message);
        setSpendableState('unavailable');
        setMaxAmount(0);
      };
      const start = Date.now();
      const timedOut = Symbol('spendable read timeout');
      let timer: ReturnType<typeof setTimeout> | undefined;
      let runSpendableBalance;
      try {
        runSpendableBalance = await Promise.race([
          getSpendableBalanceWithAddress(addressPar),
          new Promise<typeof timedOut>(resolve => {
            timer = setTimeout(() => resolve(timedOut), 60000);
          }),
        ]);
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
        return;
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (Date.now() - start > 4000) {
        console.log(
          '=========================================== > spendable balance with address - ',
          Date.now() - start,
        );
      }
      if (spendableGenRef.current !== generation) {
        return;
      }
      if (runSpendableBalance === timedOut) {
        fail(translate('send.balance-timeout') as string);
        return;
      }
      if (!runSpendableBalance.ok) {
        fail(runSpendableBalance.error.message);
        return;
      }
      let spendableBalance: number;
      try {
        const parsed: RPCSpendablebalanceType = JSON.parse(runSpendableBalance.value);
        if (!Number.isFinite(parsed.spendable_balance) || parsed.spendable_balance < 0) {
          throw new Error(translate('send.balance-unavailable') as string);
        }
        spendableBalance = parsed.spendable_balance / 10 ** 8;
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
        return;
      }

      setSpendableState(scanIncomplete ? 'checking' : 'known');
      setSpendable(spendableBalance);
      // max amount
      const max = spendableBalance;
      if (max > 0) {
        // if max have to be more than 0, then the user can send a memo with amount 0 & some fee.
        setMaxAmount(max);
        setNegativeMaxAmount(false);
      } else {
        // if max is 0 or less than 0 then the user CANNOT send anything  because of the fee
        setMaxAmount(0);
        setNegativeMaxAmount(true);
      }
    },
    [defaultValuesSpendableMaxAmount, scanIncomplete, translate, validAddress],
  );

  const updateToField = async (
    addressPar: string | null,
    amountPar: string | null,
    amountCurrencyPar: string | null,
    memoPar: string | null,
    includeUAMemoPar: boolean | null,
  ) => {
    if (addressPar !== null) {
      //Alert.alert('', addressPar);
      //setAddressText(addressPar);
      // Attempt to parse as URI if it starts with zcash
      if (
        addressPar.toLowerCase().startsWith(GlobalConst.zcash) ||
        addressPar.toLowerCase().includes(':')
      ) {
        const parsed = await parseZcashURI(addressPar, server);

        // Audit Issue H — surface the parser error and abort before any
        // Send-state mutation. A failure result carries no target, so a
        // malformed URI cannot reach the state updates below.
        if (parsed.kind === 'error') {
          addLastSnackbar(Utils.renderErrorKeyed(parsed, translate));
          return;
        }

        const target = parsed.target;
        if (target) {
          // redo the to addresses
          [target].forEach(tgt => {
            if (tgt.address) {
              setAddressText(tgt.address);
            }
            if (tgt.amount) {
              setAmountText(toAmountInput(tgt.amount));
            }
            if (tgt.memoString) {
              setMemoText(tgt.memoString);
            }
          });
        }
      } else {
        setAddressText(addressPar.replace(/[ \t\n\r]+/g, '')); // Remove spaces
      }
    }

    if (amountPar !== null) {
      const amountTemp = amountPar.substring(0, 20);
      setAmountCurrencyText(toFiatText(amountTemp, zecPrice.zecPrice));
      setAmountText(amountTemp);
    }

    if (amountCurrencyPar !== null) {
      const amountCurrencyTemp = amountCurrencyPar.substring(0, 15);
      setAmountText(toZecText(amountCurrencyTemp, zecPrice.zecPrice));
      setAmountCurrencyText(amountCurrencyTemp);
    }

    if (memoPar !== null) {
      setMemoText(memoPar);
    }

    if (includeUAMemoPar !== null) {
      setIncludeUAMemoBoolean(includeUAMemoPar);
    }
  };

  useEffect(() => {
    const stillConf =
      (!!totalBalance && hasUnconfirmedFunds(totalBalance)) || somePending;
    //const showUpgrade =
    //  (somePending ? 0 : totalBalance.transparentBal) === 0 && totalBalance.spendablePrivate > fee;
    setStillConfirming(stillConf);
  }, [shieldingAmount, somePending, totalBalance]);

  useEffect(() => {
    calculateFeeWithPropose(
      amountText,
      addressText,
      memoText,
      includeUAMemoBoolean,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    calculateFeeWithPropose,
    amountText,
    amountCurrencyText,
    includeUAMemoBoolean,
    // don't have to recalculate the fee if the memo change.
    // memoText,
    addressText,
  ]);

  useEffect(() => {
    if (!addressText.toLowerCase().startsWith(GlobalConst.zcash)) {
      calculateSpendableBalance(addressText);
    }
  }, [calculateSpendableBalance, addressText, scanIncomplete]);

  useEffect(() => {
    const getMemoEnabled = async (
      address: string,
      serverChainName: string,
    ): Promise<boolean> => {
      return await Utils.isValidOrchardOrSaplingAddress(
        address,
        serverChainName,
      );
    };

    let cancelled = false;
    if (addressText) {
      getMemoEnabled(addressText, server.chainName).then(r => {
        if (cancelled) {
          return;
        }
        setMemoEnabled(r);
        if (!r) {
          setMemoText('');
        }
      });
    } else {
      setMemoEnabled(false);
      setMemoText('');
    }
    return () => {
      cancelled = true;
    };
  }, [server.chainName, addressText]);

  useEffect(() => {
    let cancelled = false;
    if (addressText) {
      Utils.isValidAddress(addressText, server.chainName).then(r => {
        if (cancelled) {
          return;
        }
        setValidAddress(r.isValid ? 1 : -1);
        if (!r.isValid) {
          setSpendableBalanceLastError('');
        }
      });
    } else {
      setValidAddress(0);
    }

    if (memoText || includeUAMemoBoolean) {
      const len = Utils.countMemoBytes(
        memoText,
        includeUAMemoBoolean,
        defaultUnifiedAddress,
      );
      if (len > GlobalConst.memoMaxLength) {
        setValidMemo(-1);
      } else {
        setValidMemo(1);
      }
    } else {
      setValidMemo(0);
    }

    let invalid = false;
    if (amountCurrencyText !== '') {
      if (isNaN(Utils.parseStringLocaleToNumberFloat(amountCurrencyText))) {
        setValidAmount(-1); // invalid number
        invalid = true;
      }
    }
    if (!invalid) {
      if (amountText !== '') {
        if (isNaN(Utils.parseStringLocaleToNumberFloat(amountText))) {
          setValidAmount(-1); // invalid number
        } else if (availabilityUnknown) {
          setValidAmount(0);
        } else {
          if (
            Utils.parseStringLocaleToNumberFloat(amountText) >= 0 &&
            Utils.parseStringLocaleToNumberFloat(amountText) <=
              Number(maxAmount.toFixed(8))
          ) {
            setValidAmount(1); // valid
          } else {
            setValidAmount(-2); // invalid amount
          }
        }
      } else {
        setValidAmount(0); // empty
      }
    }
    return () => {
      cancelled = true;
    };
  }, [
    decimalSeparator,
    server.chainName,
    addressText,
    amountCurrencyText,
    amountText,
    memoText,
    includeUAMemoBoolean,
    spendable,
    fee,
    maxAmount,
    availabilityUnknown,
    defaultUnifiedAddress,
  ]);

  useEffect(() => {
    setSendButtonEnabled(
      // send amount 0 with transparent address make no sense.
      // you always will get `dust` error.
      validAddress === 1 &&
        validAmount === 1 &&
        !availabilityUnknown &&
        validMemo !== -1 &&
        fee > 0 &&
        maxAmount > 0 &&
        !(
          !memoEnabled && Utils.parseStringLocaleToNumberFloat(amountText) === 0
        ) &&
        sendGateOpen(mixnetView),
    );
  }, [
    memoEnabled,
    amountText,
    validAddress,
    validAmount,
    availabilityUnknown,
    validMemo,
    fee,
    maxAmount,
    mixnetView,
  ]);

  useEffect(() => {
    setAddressText(sendPageState.toaddr.to);
    setAmountText(sendPageState.toaddr.amount);
    setAmountCurrencyText(sendPageState.toaddr.amountCurrency);
    setMemoText(sendPageState.toaddr.memo);
    setIncludeUAMemoBoolean(sendPageState.toaddr.includeUAMemo);
  }, [
    sendPageState.toaddr.amount,
    sendPageState.toaddr.amountCurrency,
    sendPageState.toaddr.includeUAMemo,
    sendPageState.toaddr.memo,
    sendPageState.toaddr.to,
  ]);

  /** A contact or own address chosen in the book; replacing a valid address asks first. */
  const pickFromBook = async (itemValue: string) => {
    if (
      validAddress === 1 &&
      addressText &&
      itemValue &&
      addressText !== itemValue
    ) {
      setUpdatingToField(true);
      await ShowAddressAlertAsync(translate)
        .then(() => {
          updateToField(itemValue, null, null, null, null);
        })
        .catch(() => {
          updateToField(addressText, null, null, null, null);
        });
      setTimeout(() => {
        setUpdatingToField(false);
      }, 500);
    } else if (addressText !== itemValue) {
      updateToField(itemValue, null, null, null, null);
    }
  };

  useResult('send.contact', a => pickFromBook(a));
  const openBook = () =>
    navigation.navigate(Route.AddressBook, { pick: 'send.contact' });

  const clearState = () => {
    feeCalculationGenRef.current += 1;
    spendableGenRef.current += 1;
    sendAllRef.current = false;
    setAddressText('');
    setAmountText('');
    setAmountCurrencyText('');
    setMemoText('');
    setIncludeUAMemoBoolean(false);
    clearToAddr();
    setSpendable(0);
    setSpendableBalanceLastError('');
  };

  const buildSendState = () => {
    return {
      toaddr: {
        to: addressText,
        amount: amountText,
        amountCurrency: amountCurrencyText,
        memo: memoText,
        includeUAMemo: includeUAMemoBoolean,
        znsAlias: '',
      },
    } as SendPageStateClass;
  };

  // Confirm has already replaced itself with the sending screen, so a send
  // that went never has its review under it.
  const confirmSend = async (sendPageStatePar: SendPageStateClass) => {
    const subject = sendSubject(sendPageStatePar.toaddr, addressBook);
    const permit = sendPermitNow();
    if (permit.kind === 'error') {
      navigation.navigate(Route.Computing, {
        phase: 'failed',
        failure: {
          kind: 'verbatim',
          text: translate(permit.errorKey) as string,
        },
        stage: 'create',
        since: nowSeconds(),
        subject,
      });
      return;
    }

    // The MAX send travels the send-all path all the way: quoted and sent by
    // the same proposal, so the amount confirmed is the amount broadcast.
    const sendAllSend = isSendAllAmount(sendPageStatePar.toaddr.amount);
    const settlement = await settleSend(
      () => sendTransaction(sendPageStatePar, sendAllSend),
      async () => {
        const target = await retryServer(server, translate);
        if (target !== server) {
          await switchServerForRetry(target);
        }
      },
      // A `custom` server is the user's own choice, and the retry keeps it.
      selectServer !== SelectServerEnum.custom && server.kind !== 'offline',
    );

    if (settlement.kind === 'sent') {
      clearState();
      setScrollToTop(true);
      setScrollToBottom(true);
    }
    if (isOnTop(Route.Computing)) {
      navigation.navigate(Route.Computing, {
        ...computingEnd(settlement),
        subject,
      });
    } else if (settlement.kind === 'failed') {
      addLastSnackbar(
        (translate('send.failed-away') as string)
          .replace('{amount}', subject.amount)
          .replace('{who}', subject.who),
      );
    }
  };

  const scanButton = useRef<View>(null);

  const scrollToEnd = () => {
    if (scrollViewRef.current) {
      scrollViewRef.current.scrollTo({ y: contentHeight, animated: true });
    }
  };

  // The shared scanner opens from the scan button and takes a Zcash
  // address or a zcash: URI; a bare address goes in as a URI.
  useResult('send.address', a =>
    updateToField(
      a.toLowerCase().startsWith(GlobalConst.zcash) || a.includes(':')
        ? a
        : GlobalConst.zcash + a,
      null,
      null,
      null,
      null,
    ),
  );
  // The confirmation screen, beneath which this form keeps its state, asks
  // for the proposal on entry and for the send on its button.
  useResult('send.propose', () =>
    calculateFeeWithPropose(
      amountText,
      addressText,
      memoText,
      includeUAMemoBoolean,
    ),
  );
  // The state Confirm was opened with, so the send matches what it shows.
  const confirmedState = useRef<SendPageStateClass | undefined>(undefined);
  useResult('send.confirm', () => {
    if (confirmedState.current) {
      confirmSend(confirmedState.current);
    }
  });
  const setQrcodeModalShow = () => {
    const open = (origin?: { x: number; y: number }) =>
      navigation.navigate(Route.Scanner, {
        request: 'send.address',
        accepts: { kind: 'zcash', chain: server.chainName },
        texts: {
          title: translate('scanner.title') as string,
          hint: translate(
            catecash ? 'scanner.hint-address-catecash' : 'scanner.hint-address',
          ) as string,
          miss: translate(
            catecash ? 'scanner.miss-address-catecash' : 'scanner.miss-address',
          ) as string,
          found: translate('scanner.found') as string,
          back: translate('scanner.back') as string,
          torch: translate('scanner.torch') as string,
        },
        origin,
      });
    if (scanButton.current) {
      scanButton.current.measureInWindow((x, y, width, height) =>
        open({ x: x + width / 2, y: y + height / 2 }),
      );
    } else {
      open();
    }
  };

  const setConfirmModalShow = async () => {
    const shown = buildSendState();
    confirmedState.current = shown;
    navigation.navigate(Route.Confirm, {
      calculatedFee: fee,
      proposalPools: proposalPools,
      sendAllAmount: isSendAllAmount(amountText),
      sendPageState: shown,
    });
  };

  //  'Render, spendable',
  //  spendable,
  //  'maxAmount',
  //  maxAmount,
  //  'Fee',
  //  fee,
  //  keyboardVisible,
  //  contentHeight,
  //);

  /** The saved Zcash contact the address in To belongs to. */
  const recipientContact =
    validAddress === 1
      ? addressBook.find(
          entry =>
            entry.address === addressText &&
            entry.swapChain === GlobalConst.zecSwapChain,
        )
      : undefined;
  /** Contacts whose name starts with what is typed, while it is not an address. */
  const contactMatches = (() => {
    const typed = addressText.trim().toLowerCase();
    if (!typed || validAddress === 1) {
      return [];
    }
    const query = typed;
    return addressBook
      .filter(
        entry =>
          !entry.own &&
          entry.swapChain === GlobalConst.zecSwapChain &&
          entry.label.toLowerCase().startsWith(query),
      )
      .slice(0, 5);
  })();
  /** What is still confirming: the balance it is not yet spendable. */
  const confirmingAmount =
    stillConfirming && totalBalance
      ? Math.max(
          0,
          totalBalance.totalIronwoodBalance +
            totalBalance.totalOrchardBalance +
            totalBalance.totalSaplingBalance -
            totalBalance.totalSpendableBalance,
        )
      : 0;

  const returnPage = (
    <View
      testID="send.container"
      style={{ flex: 1 }}
      onLayout={e => setContainerH(e.nativeEvent.layout.height)}
    >
      <View
        accessible={true}
        accessibilityLabel={translate('send.title-acc') as string}
        style={{
          display: 'flex',
          justifyContent: 'flex-start',
          width: '100%',
        }}
      >
        <View>
          <Header
            title={''}
            noBalance={true}
            noSyncingStatus={true}
            noPrivacy={true}
            setPrivacyOption={setPrivacyOption}
            addLastSnackbar={addLastSnackbar /* context */}
            setShieldingAmount={setShieldingAmount}
            setBackgroundError={setBackgroundError /* context */}
          />
        </View>
      </View>
      <Animated.View
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, sheetSlideStyle]}
      >
        {/* Mounted once measured, at its snap: a tab is in place on its first frame. */}
        {containerH > 0 && (
          <AppSheet
            ref={sendSheetRef}
            snapPoints={sendSnapPoints}
            animateOnMount={false}
            header={sendHeader}
          >
            <KeyboardAwareScrollView
              onScroll={e => {
                onTabScroll(e);
                edges.onScroll(e);
              }}
              onLayout={edges.onLayout}
              scrollEventThrottle={16}
              ref={scrollViewRef}
              onContentSizeChange={(_, height) => setContentHeight(height)}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={dismissOnDrag}
              bottomOffset={space16}
              contentContainerStyle={{}}
              testID="send.scroll-view"
              bounces={false}
              alwaysBounceVertical={false}
            >
              <View
                style={{
                  marginBottom:
                    Platform.OS === GlobalConst.platformOSandroid ? 30 : 250,
                  paddingHorizontal: space20,
                  paddingTop: space8,
                }}
              >
                {chooseAsset && sendAsset && (
                  <Button
                    variant="text"
                    title="Change asset"
                    onPress={() => {
                      Keyboard.dismiss();
                      setSendAsset(undefined);
                      tabNavigation.setParams({ asset: undefined, ticker: undefined });
                    }}
                    testID="send.change-asset"
                  />
                )}
                {chooseAsset && !sendAsset ? (
                  <View style={{ gap: space16 }}>
                    <SearchField value={assetSearch} onChangeText={setAssetSearch}
                      placeholder={translate('swap.assets-search') as string} testID="send.asset-search"
                      clearLabel={translate('clear') as string} />
                    {`CATE Catecash ${mainnetCatecash ? 'Mainnet' : 'Devnet'}`.toLowerCase().includes(assetSearch.trim().toLowerCase()) && (
                      <Card flush>
                        <ListRow title="CATE"
                          subtitle={`Catecash ${translate(`settings.value-chainname-${walletChainName}`) as string}`}
                          leading={<ChainLogo chain="CATE" size={36} />}
                          trailing={<Text variant="bodyStrong">{privacy ? '••••' : totalBalance?.catecashAtomic ? formatAtomicAmount(totalBalance.catecashAtomic.total) : '—'}</Text>}
                          onPress={() => { setSendAsset('CATE'); setAssetSearch(''); }} testID="send.asset.CATE" />
                      </Card>
                    )}
                    <View style={{ marginHorizontal: -space20 }}>
                      {mainnetCatecash && <SolanaHomeBalances filter={assetSearch}
                        onSelect={asset => { setSendAsset(asset); setAssetSearch(''); }} />}
                      {devnetCatecash && <Cate20Balances filter={assetSearch}
                        onSelect={ticker => { tabNavigation.setParams({ asset: 'Tokens', ticker }); setSendAsset('Tokens'); setAssetSearch(''); }} />}
                    </View>
                    {tokenNetwork && 'TOKENS CATE-20 CREATE'.toLowerCase().includes(assetSearch.trim().toLowerCase()) &&
                      <Card flush><ListRow title={translate('cate20-create.assets-title') as string}
                        subtitle={translate('cate20-create.assets-subtitle') as string}
                        onPress={() => { setSendAsset('Tokens'); setAssetSearch(''); }}
                        testID="send.asset.Tokens" /></Card>}
                  </View>
                ) : mainnetCatecash && (sendAsset === 'SOL' || sendAsset === 'Catecoin') ? (
                  <React.Suspense
                    fallback={
                      <Text variant="bodySmall" tone="muted">
                        Loading Solana account…
                      </Text>
                    }
                  >
                    <SolanaTransfer asset={sendAsset} />
                  </React.Suspense>
                ) : tokenNetwork && sendAsset === 'Tokens' ? (
                  <React.Suspense fallback={<Text variant="bodySmall" tone="muted">Loading tokens…</Text>}>
                    <Cate20Transfer initialTicker={route.params?.ticker} />
                  </React.Suspense>
                ) : (
                  <>
                    <RecipientField
                      text={addressText}
                      onChangeText={text =>
                        updateToField(text, null, null, null, null)
                      }
                      onClear={() => updateToField('', null, null, null, null)}
                      valid={validAddress}
                      focused={focusedField === 'address'}
                      onFocus={() => setFocusedField('address')}
                      onBlur={() => setFocusedField('none')}
                      contact={recipientContact}
                      matches={contactMatches}
                      onPickContact={entry =>
                        updateToField(entry.address, null, null, null, null)
                      }
                      onOpenBook={openBook}
                      onScan={setQrcodeModalShow}
                      scanRef={scanButton}
                      onSaveContact={() =>
                        launchAddTagModal(addressText, undefined, undefined)
                      }
                      busy={updatingToField}
                    />

                    <AmountCard
                      value={inputZec ? amountText : amountCurrencyText}
                      onChangeText={text => {
                        // typing an amount drops the MAX intent
                        sendAllRef.current = false;
                        if (inputZec) {
                          updateToField(
                            null,
                            text.substring(0, 20),
                            null,
                            null,
                            null,
                          );
                        } else {
                          updateToField(
                            null,
                            null,
                            text.substring(0, 15),
                            null,
                            null,
                          );
                        }
                      }}
                      unit={inputZec ? info.currencyName : 'USD'}
                      onToggleUnit={
                        showFiat && quote.kind !== 'none'
                          ? () => {
                              if (inputZec && !amountCurrencyText) {
                                setAmountCurrencyText(
                                  toFiatText(amountText, zecPrice.zecPrice),
                                );
                              }
                              setInputZec(!inputZec);
                            }
                          : undefined
                      }
                      converted={
                        inputZec
                          ? quote.kind === 'quote'
                            ? `≈ ${formatUsd(
                                (Utils.parseStringLocaleToNumberFloat(
                                  amountText,
                                ) || 0) * quote.price,
                              )}`
                            : ''
                          : `≈ ${formatAmount(
                              Utils.parseStringLocaleToNumberFloat(
                                amountText,
                              ) || 0,
                            )} ${info.currencyName}`
                      }
                      available={availabilityUnknown ? `— ${info.currencyName}` : `${formatAmount(maxAmount)} ${info.currencyName}`}
                      availableError={spendableError}
                      onMax={() => {
                        if (availabilityUnknown) {
                          calculateSpendableBalance(addressText);
                          return;
                        }
                        if (spendableBalanceLastError || proposeSendLastError) {
                          sendErrorSheetRef.current?.present();
                          return;
                        }
                        if (maxAmount <= 0) {
                          return;
                        }
                        const maxStr = toAmountInput(maxAmount);
                        sendAllRef.current = true;
                        updateToField(null, maxStr, null, null, null);
                        calculateFeeWithPropose(
                          maxStr,
                          addressText,
                          memoText,
                          includeUAMemoBoolean,
                        );
                      }}
                      fee={
                        fee > 0
                          ? `${formatAmount(fee)} ${info.currencyName}`
                          : ''
                      }
                      invalid={validAmount < 0}
                      focused={focusedField === 'amount'}
                      onFocus={() => setFocusedField('amount')}
                      onBlur={() => setFocusedField('none')}
                    />
                    {availabilityUnknown && (
                      <Text testID="send.balance.status" variant="bodySmall" tone="muted" style={{ marginTop: space8 }}>
                        {translate(scanIncomplete ? 'send.balance-syncing' : spendableState === 'unavailable' ? 'send.balance-unavailable' : 'send.balance-checking') as string}
                      </Text>
                    )}
                    {validAmount < 0 && (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: space8,
                          marginTop: space8,
                        }}
                      >
                        <InfoIcon size={iconSizeSm} color={colors.fgDanger} />
                        <Text
                          testID="send.amount.error"
                          variant="bodySmall"
                          tone="danger"
                          style={{ flexShrink: 1 }}
                        >
                          {validAmount === -1
                            ? (translate('send.amount-zero') as string)
                            : confirmingAmount > 0
                              ? (translate('send.amount-confirming') as string)
                                  .replace(
                                    '{confirming}',
                                    `${formatAmount(confirmingAmount)} ${info.currencyName}`,
                                  )
                                  .replace(
                                    '{max}',
                                    `${formatAmount(maxAmount)} ${info.currencyName}`,
                                  )
                              : (translate('send.amount-over') as string)}
                        </Text>
                      </View>
                    )}
                    {catecash &&
                      (availabilityUnknown || validAmount < 0 || showCalcError) && (
                        <View style={{ marginTop: space8 }}>
                          <Button
                            variant="text"
                            size="small"
                            title={translate('mixnetdoctor.copy-report') as string}
                            testID="send.copy-report"
                            disabled={reportBusy}
                            onPress={async () => {
                              setReportBusy(true);
                              const native = await readSendDiagnosticSnapshot(
                                server.kind === 'remote' ? server.uri : undefined,
                              );
                              Clipboard.setString(
                                sendReport({
                                  at: new Date().toISOString(),
                                  chain: walletChainName,
                                  bindingVersion: zingolibVersion,
                                  serverTip: info.latestBlock,
                                  birthday,
                                  connected: netInfo.isConnected,
                                  balance: totalBalance,
                                  sync: syncingStatus,
                                  pendingTransfer: somePending,
                                  mixnet: mixnetView,
                                  available: maxAmount,
                                  availableStatus: scanIncomplete ? 'syncing' : spendableState,
                                  recipientStatus: !addressText ? 'empty' : validAddress === 1 ? 'valid' : validAddress === -1 ? 'invalid' : 'checking',
                                  amountValid: validAmount === 1,
                                  feePending,
                                  spendableError: !!spendableBalanceLastError,
                                  proposalError: !!proposeSendLastError,
                                  native,
                                }),
                              );
                              setReportBusy(false);
                              addLastSnackbar(
                                translate('mixnetdoctor.report-copied') as string,
                              );
                            }}
                          />
                        </View>
                      )}

                    {memoEnabled === true &&
                      (memoOpen || !!memoText ? (
                        <View style={{ marginTop: space16 }}>
                          <TextField
                            testID="send.memo-field"
                            label={translate('send.memo') as string}
                            labelRight={
                              <Text variant="caption" tone="muted">
                                {translate('send.memo-private') as string}
                              </Text>
                            }
                            accessibilityLabel={
                              translate('send.memo-acc') as string
                            }
                            placeholder={
                              translate('send.memo-placeholder') as string
                            }
                            multiline
                            value={memoText}
                            error={
                              memoTooLong
                                ? (translate('send.memo-count') as string)
                                    .replace('{n}', String(memoBytes))
                                    .replace(
                                      '{max}',
                                      String(GlobalConst.memoMaxLength),
                                    )
                                : undefined
                            }
                            footer={
                              <Text
                                testID="send.memo-count"
                                variant="caption"
                                tone="muted"
                                style={{ textAlign: 'right' }}
                              >
                                {(translate('send.memo-count') as string)
                                  .replace('{n}', String(memoBytes))
                                  .replace(
                                    '{max}',
                                    String(GlobalConst.memoMaxLength),
                                  )}
                              </Text>
                            }
                            onChangeText={(text: string) => {
                              updateToField(
                                null,
                                !amountText && !!text ? '0' : null,
                                null,
                                text,
                                null,
                              );
                            }}
                            onEndEditing={(
                              e: NativeSyntheticEvent<TextInputEndEditingEventData>,
                            ) => {
                              updateToField(
                                null,
                                !amountText && !!e.nativeEvent.text
                                  ? '0'
                                  : null,
                                null,
                                e.nativeEvent.text,
                                null,
                              );
                              calculateFeeWithPropose(
                                amountText,
                                addressText,
                                e.nativeEvent.text,
                                includeUAMemoBoolean,
                              );
                            }}
                            maxLines={4}
                            maxLength={GlobalConst.memoMaxLength}
                            onBlur={() => setFocusedField('none')}
                            onFocus={() => {
                              setFocusedField('memo');
                              if (keyboardVisible) {
                                scrollToEnd();
                              } else {
                                setTimeout(() => scrollToEnd(), 1000);
                              }
                            }}
                            trailing={
                              memoText ? (
                                <FieldAction
                                  icon={XIcon}
                                  label={translate('clear') as string}
                                  onPress={() =>
                                    updateToField(null, null, null, '', null)
                                  }
                                />
                              ) : undefined
                            }
                          />
                        </View>
                      ) : (
                        <View
                          style={{
                            marginTop: space16,
                            alignItems: 'flex-start',
                          }}
                        >
                          <Button
                            testID="send.memo-open"
                            variant="text"
                            size="small"
                            inline
                            icon={PlusIcon}
                            title={translate('send.memo-add') as string}
                            onPress={() => setMemoOpen(true)}
                          />
                        </View>
                      ))}

                    {/* The button waits while the mixnet cannot carry a send, and says
                  why and what the transport is doing. */}
                    {mixnetView.kind === 'transport' &&
                      mixnetView.sendBlocked && (
                        <View
                          testID="send.mixnet-blocked"
                          style={{
                            alignItems: 'center',
                            rowGap: space4,
                            marginTop: space16,
                          }}
                        >
                          <Text
                            variant="bodySmall"
                            tone="muted"
                            style={{ textAlign: 'center' }}
                          >
                            {translate('send.nym-blocked') as string}
                          </Text>
                          <Text
                            variant="body"
                            style={{ textAlign: 'center', fontWeight: '500' }}
                          >
                            {translate(shownStatusKey(mixnetView)) as string}
                          </Text>
                        </View>
                      )}
                    <View style={{ marginTop: space16, marginBottom: space20 }}>
                      {showCalcError ? (
                        <Button
                          variant="text"
                          icon={InfoIcon}
                          title={translate('send.calc-error') as string}
                          onPress={() => sendErrorSheetRef.current?.present()}
                          testID="send.calc-error"
                        />
                      ) : (
                        <Button
                          testID={
                            sendButtonEnabled
                              ? 'send.button'
                              : 'send.button-disabled'
                          }
                          variant="primary"
                          title={translate('send.review') as string}
                          busy={feePending}
                          accessibilityLabel={feePending ? `${translate('migrationsending.status-calculating') as string}: ${translate('send.review') as string}` : undefined}
                          disabled={!sendButtonEnabled}
                          onPress={async () => {
                            setSendButtonEnabled(false);
                            updateToField(null, null, null, memoText, null);
                            if (
                              !netInfo.isConnected ||
                              server.kind === 'offline'
                            ) {
                              addLastSnackbar(
                                translate(
                                  'loadedapp.connection-error',
                                ) as string,
                              );
                              return;
                            }
                            if (
                              validAmount === 1 &&
                              amountText &&
                              isSendAllAmount(amountText)
                            ) {
                              addLastSnackbar(
                                `${translate('send.sendall-message') as string}`,
                              );
                            }
                            // A transparent address carries no memo.
                            if (!memoEnabled) {
                              setMemoText('');
                              updateToField(null, null, null, '', false);
                            }
                            setConfirmModalShow();
                            Keyboard.dismiss();
                            setSendButtonEnabled(true);
                          }}
                        />
                      )}
                    </View>
                  </>
                )}
              </View>
            </KeyboardAwareScrollView>
            {chooseAsset && !sendAsset && (
              <View style={{ paddingHorizontal: space20, paddingBottom: TAB_BAR_CLEARANCE + space8 }}>
                <Button variant="secondary" title={translate('close') as string}
                  onPress={() => { Keyboard.dismiss(); setAssetSearch(''); tabNavigation.navigate(Route.History); }}
                  testID="send.asset-close" />
              </View>
            )}
            {fades}
          </AppSheet>
        )}
      </Animated.View>
      <SendErrorSheet
        ref={sendErrorSheetRef}
        title={translate('send.calc-error') as string}
        spendableError={spendableBalanceLastError}
        feeError={proposeSendLastError}
        spendableLabel={translate('send.spendable') as string}
        feeLabel={translate('send.fee') as string}
        onSupport={() => {
          const parts: string[] = [];
          if (spendableBalanceLastError) {
            parts.push(
              `${translate('send.spendable') as string}: ${spendableBalanceLastError}`,
            );
          }
          if (proposeSendLastError) {
            parts.push(
              `${translate('send.fee') as string}: ${proposeSendLastError}`,
            );
          }
          sendEmail(
            translate,
            zingolibVersion,
            translate('send.calc-error') as string,
            parts.join('\n\n'),
          );
        }}
        translate={translate}
      />
    </View>
  );

  return returnPage;
};

export default React.memo(Send);
