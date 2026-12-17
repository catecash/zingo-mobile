import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AddressKindEnum, ChainNameEnum, GlobalConst } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { openScanner } from '@app/navigation/navigate';
import { useResult } from '@app/navigation/results';
import { parseZcashURI } from '@app/uris';
import { space8, space16, space20, useTheme } from '@app/theme';
import { cate20Accounts, cate20DexNetwork, cate20DexPlatform, cate20Intent, formatTokenAmount, parseTokenAmount, type Cate20Account } from '@app/services/cate20';
import { loadSellerIntent, matchesSellerTerms, sellerHash } from '@app/services/cate20SellerStore';
import Button from '@ui/primitives/Button';
import Banner from '@ui/widgets/Banner';
import Card from '@ui/widgets/Card';
import Text from '@ui/primitives/Text';
import TextField, { FieldAction } from '@ui/primitives/TextField';
import { ScanIcon } from '@ui/primitives/Icons/ScanIcon';
import Cate20Sell from './Cate20Sell';
import Cate20Create from './Cate20Create';

type Pending = { source: string; nonce: string; txid: string };
type TokenSnapshot = { accounts: Cate20Account[]; pending?: Pending; confirmed?: string };

type SaleCheck = { kind: 'active'; expiryHeight: number } |
  { kind: 'uncertain'; expiryHeight?: number } | { kind: 'clear' };

async function checkSale(chain: ChainNameEnum, walletId: string, account: Cate20Account,
  ticker: string, tip: number, signal?: AbortSignal): Promise<SaleCheck> {
  if (!cate20DexNetwork(chain)) return { kind: 'clear' };
  try {
    if (account.activeIntents !== undefined || chain === ChainNameEnum.catecashMainnetChainName) {
      if (account.scannedHeight !== account.tip || account.tip < tip || !account.activeIntents)
        return { kind: 'uncertain' };
      const active = account.activeIntents.find(intent => intent.ticker === ticker);
      if (active) return { kind: 'active', expiryHeight: active.expiryHeight };
    }
    const sale = await loadSellerIntent(chain, walletId);
    if (!sale || sale.seller !== account.address || sale.ticker !== ticker) return { kind: 'clear' };
    if (account.scannedHeight === account.tip && account.tip >= tip && account.tip > sale.expiryHeight)
      return { kind: 'clear' };
    const lookup = await cate20Intent(chain, sale.txid, signal);
    const seller = sellerHash(account.address);
    if (!seller || lookup.kind !== 'intent' || !matchesSellerTerms(sale, seller, lookup.intent))
      return { kind: 'uncertain', expiryHeight: sale.expiryHeight };
    const { status, scannedHeight, tip: relayTip } = lookup.intent;
    if (scannedHeight !== relayTip || relayTip < Math.max(tip, account.tip))
      return { kind: 'uncertain', expiryHeight: sale.expiryHeight };
    return status === 'accepted' ? { kind: 'active', expiryHeight: sale.expiryHeight } : { kind: 'clear' };
  } catch {
    return { kind: 'uncertain' };
  }
}

export default function Cate20Transfer({ initialTicker }: { initialTicker?: string }) {
  const { addresses, info, readOnly, sendCate20Transfer, server, translate, walletId, walletChainName } = useContext(ContextAppLoaded);
  const testnet = walletChainName === ChainNameEnum.catecashTestnetChainName;
  const mainnet = walletChainName === ChainNameEnum.catecashMainnetChainName;
  const networkLabel = mainnet ? 'Mainnet' : testnet ? 'Testnet' : 'Devnet';
  const recipientPrefix = mainnet ? 'Ca' : testnet ? 'E' : 'yP';
  const { colors } = useTheme();
  const owners = useMemo(() => addresses?.filter(address => address.addressKind === AddressKindEnum.t)
    .map(address => address.address) ?? [], [addresses]);
  const [accounts, setAccounts] = useState<Cate20Account[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [ticker, setTicker] = useState(initialTicker ?? '');
  useEffect(() => setTicker(initialTicker ?? ''), [initialTicker]);
  const [source, setSource] = useState('');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [selling, setSelling] = useState(false);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<Pending | undefined>();
  const pendingKey = `cate20.pending.${walletId}`;
  const [saleCheck, setSaleCheck] = useState<SaleCheck>();
  const generation = useRef(0);

  useResult('cate20.address', code => {
    const scanned = code.trim();
    if (!scanned.toLowerCase().startsWith(GlobalConst.zcash)) {
      if (scanned.startsWith(recipientPrefix)) {
        setRecipient(scanned);
        setMessage('');
      } else {
        setMessage(`Scan a Catecash ${networkLabel} transparent address.`);
      }
      return;
    }
    parseZcashURI(scanned, server)
      .then(parsed => {
        const address = parsed.kind === 'paymentTarget' ? parsed.target.address : undefined;
        if (address?.startsWith(recipientPrefix)) {
          setRecipient(address);
          setMessage('');
        } else {
          setMessage(`Scan a Catecash ${networkLabel} transparent address.`);
        }
      })
      .catch(cause => setMessage(String(cause)));
  });

  const scanRecipient = () => openScanner({
    request: 'cate20.address',
    accepts: { kind: 'zcash', chain: server.chainName },
    texts: {
      title: translate('scanner.title') as string,
      hint: translate('scanner.hint-address-catecash') as string,
      miss: translate('scanner.miss-address-catecash') as string,
      found: translate('scanner.found') as string,
      back: translate('scanner.back') as string,
      torch: translate('scanner.torch') as string,
    },
  });

  const load = useCallback(async (): Promise<TokenSnapshot> => {
    const [next, saved] = await Promise.all([cate20Accounts(walletChainName, owners), AsyncStorage.getItem(pendingKey)]);
    if (!saved) return { accounts: next };
    const held: Pending = JSON.parse(saved);
    const owner = next.find(account => account.address === held.source);
    if (owner && BigInt(owner.nextNonce) > BigInt(held.nonce)) {
      await AsyncStorage.removeItem(pendingKey);
      return { accounts: next, confirmed: held.txid };
    }
    return { accounts: next, pending: held };
  }, [owners, pendingKey, walletChainName]);

  const show = (snapshot: TokenSnapshot) => {
    setAccounts(snapshot.accounts);
    setPending(snapshot.pending);
    if (snapshot.confirmed) {
      setConfirmed(snapshot.confirmed);
      setMessage('');
    }
    setStatus('ready');
  };

  useFocusEffect(useCallback(() => {
    if (selling) return;
    let active = true;
    setStatus('loading');
    load().then(snapshot => { if (active) show(snapshot); })
      .catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [load, selling]));

  const checkConfirmation = async () => {
    const request = generation.current;
    setChecking(true);
    setMessage('');
    try {
      const refreshed = await load();
      if (generation.current === request) show(refreshed);
    } catch (cause) {
      if (generation.current === request) setMessage(String(cause));
    } finally {
      setChecking(false);
    }
  };

  const tickers = [...new Set(accounts.flatMap(account => account.tokens.map(token => token.ticker)))];
  const selectedTicker = tickers.includes(ticker) ? ticker : tickers[0];
  const sources = accounts.filter(account => account.tokens.some(token => token.ticker === selectedTicker));
  const selectedAccount = sources.find(account => account.address === source) ?? sources[0];
  const token = selectedAccount?.tokens.find(entry => entry.ticker === selectedTicker);
  const units = token ? parseTokenAmount(amount.trim(), token.decimals) : undefined;
  const available = token ? BigInt(token.amount) : 0n;
  const blocked = !!pending && pending.source === selectedAccount?.address;
  const tip = info.latestBlock ?? 0;

  useFocusEffect(useCallback(() => {
    setSaleCheck(undefined);
    if (selling || status !== 'ready' || !selectedAccount || !selectedTicker) return;
    const controller = new AbortController();
    checkSale(walletChainName, walletId, selectedAccount, selectedTicker, tip, controller.signal)
      .then(check => { if (!controller.signal.aborted) setSaleCheck(check); });
    return () => {
      controller.abort();
      generation.current += 1;
    };
  }, [selling, status, walletChainName, walletId, selectedAccount, selectedTicker, tip]));

  const warning = saleCheck?.kind === 'active' || saleCheck?.kind === 'uncertain' ? saleCheck : undefined;
  const canReview = !!selectedAccount && !!token && !!units && units <= available &&
    !!recipient.trim() && recipient.trim() !== selectedAccount.address && !readOnly && !busy && !blocked &&
    saleCheck?.kind === 'clear';

  const submit = async (request: number) => {
    if (request !== generation.current || !canReview || !selectedAccount || !token || !units) return;
    setBusy(true);
    setMessage('');
    setConfirmed('');
    try {
      const [fresh] = await cate20Accounts(walletChainName, [selectedAccount.address]);
      if (request !== generation.current) return;
      const currentToken = fresh?.tokens.find(entry => entry.ticker === token.ticker);
      if (!fresh || !currentToken || currentToken.decimals !== token.decimals ||
          units > BigInt(currentToken.amount)) {
        setSaleCheck({ kind: 'uncertain' });
        return;
      }
      const check = await checkSale(walletChainName, walletId, fresh, token.ticker, tip);
      if (request !== generation.current) return;
      setSaleCheck(check);
      if (check.kind !== 'clear') return;
      const sent = await sendCate20Transfer({
        source: selectedAccount.address, ticker: token.ticker,
        amount: String(units), nonce: fresh.nextNonce,
        recipient: recipient.trim(),
      });
      if (sent.kind === 'error') {
        setMessage(translate(sent.errorKey) as string);
        return;
      }
      const held = { source: selectedAccount.address, nonce: fresh.nextNonce,
        txid: sent.receipt };
      setPending(held);
      await AsyncStorage.setItem(pendingKey, JSON.stringify(held));
      setRecipient('');
      setAmount('');
    } catch (cause) {
      setMessage(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    if (!canReview) return;
    const request = generation.current;
    Alert.alert(
      `Send ${selectedTicker.toUpperCase()}`,
      `${amount.trim()} ${selectedTicker.toUpperCase()}\nTo: ${recipient.trim()}\nA CATE network fee will be paid from ${selectedAccount?.address}.`,
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Send', onPress: () => { submit(request); } }],
    );
  };

  if (selling) return <Cate20Sell key={`${walletId}.${walletChainName}`} initialTicker={selectedTicker}
    onClose={() => setSelling(false)} />;
  if (creating) return <Cate20Create key={`${walletId}.${walletChainName}`}
    onClose={() => setCreating(false)} />;

  return (
    <View style={styles.form}>
      {status === 'loading' && <Text variant="bodySmall">Loading {networkLabel} tokens…</Text>}
      {status === 'error' && <Text variant="bodySmall" tone="warning">Token balances are unavailable.</Text>}
      {status === 'ready' && tickers.length === 0 &&
        <Text variant="bodySmall">This wallet has no {networkLabel} tokens.</Text>}
      {status === 'ready' && tickers.length > 0 && <>
        <View style={styles.choices}>
          <Text variant="bodySmall" tone="muted">Token</Text>
          {tickers.map(entry => <Card key={entry} onPress={() => { setTicker(entry); setSource(''); }}>
            <Text variant="bodyStrong" style={{ color: entry === selectedTicker
              ? colors.fgAccent : colors.fgDefault }}>{entry.toUpperCase()}</Text>
          </Card>)}
        </View>
        <Text variant="bodySmall" tone="muted">From</Text>
        {sources.map(account => {
          const balance = account.tokens.find(entry => entry.ticker === selectedTicker);
          return <Card key={account.address} onPress={() => setSource(account.address)}>
            <Text variant="bodyStrong" style={{ color: account.address === selectedAccount?.address
              ? colors.fgAccent : colors.fgDefault }}>{account.address}</Text>
            {balance && <Text variant="bodySmall" tone="muted">
              {formatTokenAmount(balance.amount, balance.decimals)} {selectedTicker.toUpperCase()}
            </Text>}
          </Card>;
        })}
        <TextField label="To" placeholder={`Catecash ${networkLabel} transparent address`}
          value={recipient} onChangeText={setRecipient} mono autoCapitalize="none"
          autoCorrect={false} testID="send.cate20.recipient"
          trailing={<FieldAction testID="send.cate20.scan" icon={ScanIcon}
            label={translate('send.scan-acc') as string} onPress={scanRecipient} />} />
        {recipient.trim() === selectedAccount?.address &&
          <Text variant="bodySmall" tone="warning">Choose a different recipient address.</Text>}
        <TextField label="Amount" value={amount} onChangeText={setAmount}
          keyboardType="decimal-pad"
          helper={token ? `Available ${formatTokenAmount(token.amount, token.decimals)} ${selectedTicker.toUpperCase()}` : undefined}
          testID="send.cate20.amount" />
        {amount.length > 0 && (!units || units > available) &&
          <Text variant="bodySmall" tone="warning">Enter an amount within the available balance.</Text>}
        <Text variant="bodySmall" tone="muted">
          The source address needs confirmed transparent CATE for the network fee.
        </Text>
        {warning && <Banner tone="warning" title={translate(`cate20-transfer.${warning.kind}-title`) as string}
          testID="send.cate20.sale-warning"
          action={<Button variant="text" size="small" title={translate('cate20-transfer.retry') as string}
            onPress={() => { checkConfirmation(); }} busy={checking} disabled={busy || checking}
            testID="send.cate20.sale-retry" />}>
          {`${translate(`cate20-transfer.${warning.kind}`) as string}${warning.expiryHeight === undefined ? '' :
            ` ${translate('cate20-transfer.expiry') as string} ${warning.expiryHeight}.`}`}
        </Banner>}
        {blocked && <Text variant="bodySmall" tone="warning">
          Submitted transaction {pending.txid}. Check its confirmation status.
        </Text>}
        {blocked && <Button variant="text" title="Check confirmation"
          onPress={() => { checkConfirmation(); }} busy={checking}
          testID="send.cate20.check-confirmation" />}
        {!!confirmed && <Text variant="bodySmall" color={colors.fgAccent}>
          Confirmed transaction {confirmed}.
        </Text>}
        {!!message && <Text variant="bodySmall" tone="warning">{message}</Text>}
        <View style={styles.action}>
          <Button variant="primary" title={`Review ${selectedTicker.toUpperCase()} send`}
            onPress={confirm} disabled={!canReview} busy={busy} testID="send.cate20.review" />
          {cate20DexPlatform(walletChainName, Platform.OS) &&
            <Button variant="secondary" title={translate('cate20-dex-sell.open') as string}
              onPress={() => setSelling(true)} disabled={readOnly || busy}
              testID="cate20.dex.sell.open" />}
        </View>
      </>}
      {cate20DexPlatform(walletChainName, Platform.OS) && !readOnly &&
        <Button variant="secondary" title={translate('cate20-create.open') as string}
          onPress={() => setCreating(true)} testID="cate20.create.open" />}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: space16 },
  choices: { gap: space8 },
  action: { marginTop: space8, marginBottom: space20 },
});
