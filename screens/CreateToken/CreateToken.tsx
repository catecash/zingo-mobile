import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, interpolateColor, ReduceMotion, runOnJS, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import LinearGradient from 'react-native-linear-gradient';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useFocusEffect } from '@react-navigation/native';
import { AddressKindEnum, ChainNameEnum } from '@app/AppState';
import { RPCAddressScopeEnum } from '@app/walletBackend/enums/RPCAddressScopeEnum';
import { ContextAppLoaded } from '@app/context';
import { createNewTransparentAddress } from '@app/walletBackend';
import type { RPCTransparentAddressType } from '@app/walletBackend/types/RPCTransparentAddressType';
import { cate20Accounts, cate20TickerAvailability, catecashTransparentBalance } from '@app/services/cate20';
import { TAB_BAR_CLEARANCE } from '@app/navigation/CustomTabBar';
import { radiusMd, radiusSheet, radiusSm,
  space4, space12, space16, space20, touchTarget, useTheme } from '@app/theme';
import { dismissOnDrag } from '@ui/primitives/keyboardDismiss';
import Button from '@ui/primitives/Button';
import AppSheetModal, { SheetFooter } from '@ui/primitives/AppSheetModal';
import Pressable from '@ui/primitives/Pressable';
import Text from '@ui/primitives/Text';
import Header from '@ui/widgets/Header';
import TitleBar from '@ui/widgets/TitleBar';
import { XIcon } from '@ui/primitives/Icons/XIcon';
const TICKER_ROWS = ['ABCDEF', 'GHIJKL', 'MNOPQR', 'STUVWX', 'YZ'] as const;
const MAX_TICKER_LENGTH = 8;
const AnimatedRect = Animated.createAnimatedComponent(Rect);

function creationError(cause: unknown): string {
  const text = String(cause);
  if (/confirmed non-coinbase CATE output/i.test(text))
    return 'This address needs CATE from a regular transfer to pay the network fee. Wait for at least 10 confirmations, then try again.';
  return text.replace(/^(?:Error:\s*)+/g, '');
}

function TickerTile({ letter, available, slot, onReveal }: {
  letter?: string; available?: boolean; slot: number;
  onReveal: (slot: number, letter: string) => void;
}) {
  const { colors } = useTheme();
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.value = withDelay(120, withTiming(letter ? 180 : 0, { duration: 950,
      easing: Easing.inOut(Easing.cubic),
      reduceMotion: ReduceMotion.System }, finished => {
      if (finished && letter) runOnJS(onReveal)(slot, letter);
    }));
  }, [letter, onReveal, slot, turn]);
  const frontTurn = useAnimatedStyle(() => ({ transform: [
    { perspective: 700 }, { rotateY: `${turn.value}deg` },
  ] }));
  const backTurn = useAnimatedStyle(() => ({ transform: [
    { perspective: 700 }, { rotateY: `${turn.value - 180}deg` },
  ] }));
  const faceColor = available === false ? colors.fgDanger : colors.fgSyncing;
  return <View style={[styles.boardTile, { borderColor: colors.borderMuted }]}>
    <View style={[styles.tileSpindle, styles.tileSpindleTop,
      { backgroundColor: colors.borderMuted }]} />
    <View style={[styles.tileSpindle, styles.tileSpindleBottom,
      { backgroundColor: colors.borderMuted }]} />
    <Animated.View style={[styles.tileFace, frontTurn,
      { backgroundColor: colors.bgQrPaper, borderColor: colors.fgDefault,
        shadowColor: colors.fgDefault }]}>
      <View style={styles.tileFrontMarks}>
        <Text variant="subtitle" style={[styles.tileNumber, { color: colors.fgQrInk }]}>
          {slot}
        </Text>
        <Text variant="body" style={[styles.tileStar, { color: colors.fgWarning }]}>✦</Text>
      </View>
    </Animated.View>
    <Animated.View style={[styles.tileFace, styles.tileBack, backTurn,
      { backgroundColor: faceColor, borderColor: colors.fgDefault,
        shadowColor: faceColor }]}>
      <Text variant="subtitle" style={[styles.boardLetter,
        { color: available === undefined ? colors.fgDefault : colors.fgOnAccent }]}>
        {letter}
      </Text>
    </Animated.View>
  </View>;
}

function KeySelectionBorder({ selected, revealed, pending, hurry, slot, onFuseComplete }: {
  selected: boolean; revealed: boolean; pending: boolean; hurry: boolean; slot: number;
  onFuseComplete: (slot: number) => void;
}) {
  const { colors } = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const progress = useSharedValue(selected && !revealed ? 1 : 0);
  useEffect(() => {
    if (selected && !revealed) {
      progress.value = 1;
      return;
    }
    progress.value = withTiming(0, {
      duration: selected && revealed ? (hurry ? 170 : 700) : 0,
      easing: Easing.linear,
      reduceMotion: ReduceMotion.System,
    }, finished => {
      if (finished && selected && revealed) runOnJS(onFuseComplete)(slot);
    });
  }, [hurry, onFuseComplete, progress, revealed, selected, slot]);
  const inset = 2;
  const pendingInset = inset + 5;
  const rectWidth = size.width - inset * 2;
  const rectHeight = size.height - inset * 2;
  const radius = Math.min(radiusMd, rectWidth / 2, rectHeight / 2);
  const perimeter = 2 * (rectWidth + rectHeight - 4 * radius) + 2 * Math.PI * radius;
  const outline = useAnimatedProps(() => ({
    strokeDashoffset: perimeter * (1 - progress.value),
  }));
  return <View pointerEvents="none" style={styles.keyOutline}
    onLayout={event => setSize(event.nativeEvent.layout)}>
    {size.width > 0 && size.height > 0 && <Svg width="100%" height="100%">
      <AnimatedRect x={inset} y={inset} width={rectWidth}
        height={rectHeight} rx={radius} fill="none"
        stroke={colors.fgNym} strokeWidth={2}
        strokeDasharray={`${perimeter} ${perimeter}`} animatedProps={outline} />
      {pending && <Rect x={pendingInset} y={pendingInset}
        width={size.width - pendingInset * 2} height={size.height - pendingInset * 2}
        rx={radiusSm} fill="none" stroke={colors.fgWarning} strokeWidth={2} />}
    </Svg>}
  </View>;
}

export default function CreateToken() {
  const { addresses, readOnly, sendCate20Deploy, translate, walletChainName, walletId } = useContext(ContextAppLoaded);
  const networkLabel = walletChainName === ChainNameEnum.catecashMainnetChainName ? 'Mainnet'
    : walletChainName === ChainNameEnum.catecashTestnetChainName ? 'Testnet' : 'Devnet';
  const { colors } = useTheme();
  const owners = useMemo(() => addresses?.filter(address =>
    address.addressKind === AddressKindEnum.t && address.scope === RPCAddressScopeEnum.external)
    .map(address => address.address) ?? [], [addresses]);
  const [ticker, setTicker] = useState('');
  const tickerRef = useRef('');
  const letterLock = useRef(false);
  const activeSlot = useRef<number | null>(null);
  const pendingLetters = useRef<string[]>([]);
  const [letterAnimating, setLetterAnimating] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [hurryFuse, setHurryFuse] = useState(false);
  const onFuseComplete = useCallback((slot: number) => {
    if (activeSlot.current !== slot) return;
    const next = pendingLetters.current.shift();
    setPendingCount(pendingLetters.current.length);
    if (next) {
      tickerRef.current += next;
      activeSlot.current = tickerRef.current.length;
      setTicker(tickerRef.current);
      setHurryFuse(pendingLetters.current.length > 0);
    } else {
      activeSlot.current = null;
      letterLock.current = false;
      setLetterAnimating(false);
      setHurryFuse(false);
    }
  }, []);
  const [revealedBySlot, setRevealedBySlot] = useState<Record<number, string>>({});
  const onTileRevealed = useCallback((slot: number, letter: string) => {
    setRevealedBySlot(current => ({ ...current, [slot]: letter }));
  }, []);
  const [busy, setBusy] = useState(false);
  const [creatingAddress, setCreatingAddress] = useState(false);
  const [addressIssue, setAddressIssue] = useState(false);
  const [createdSource, setCreatedSource] = useState<{ walletId: string; address: string }>();
  const [reviewResult, setReviewResult] = useState<{
    kind: 'error' | 'sent'; message: string;
  } | null>(null);
  const reviewRef = useRef<BottomSheetModal>(null);
  const fundingRequest = useRef(0);
  const [funding, setFunding] = useState<'idle' | 'checking' | 'ready' | 'empty' | 'unknown'>('idle');
  const selected = createdSource?.walletId === walletId ? createdSource.address : owners[0];
  const valid = /^[A-Z]{1,8}$/.test(ticker);
  const [indexerReady, setIndexerReady] = useState(false);
  const [indexerChecked, setIndexerChecked] = useState(false);
  const [noteWidth, setNoteWidth] = useState(0);
  const showRelayWarning = !!selected && indexerChecked && !indexerReady;
  const noteTransition = useSharedValue(1);
  useEffect(() => {
    noteTransition.value = withTiming(showRelayWarning ? 0 : 1, {
      duration: 950, easing: Easing.inOut(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
  }, [noteTransition, showRelayWarning]);
  const noteBackground = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(noteTransition.value, [0, 1],
      [colors.bgWarningSubtle, colors.bgCanvas]),
    borderColor: interpolateColor(noteTransition.value, [0, 1],
      [colors.fgWarning, colors.bgCanvas]),
    shadowOpacity: (1 - noteTransition.value) * 0.18,
  }));
  const warningNote = useAnimatedStyle(() => ({
    transform: [
      { translateX: noteTransition.value * (noteWidth || 320) },
      { scaleY: 1 - noteTransition.value * 0.06 },
    ],
  }));
  const normalNote = useAnimatedStyle(() => ({
    transform: [{ translateX: (noteTransition.value - 1) * (noteWidth || 320) }],
  }));
  const [tickerCheck, setTickerCheck] = useState<{
    ticker: string; status: 'available' | 'taken' | 'unknown';
  } | null>(null);
  const tickerStatus = !ticker ? 'empty' : !selected || !indexerReady ? 'unknown'
    : tickerCheck?.ticker === ticker ? tickerCheck.status : 'checking';
  const addLetter = (letter: string) => {
    if (tickerRef.current.length + pendingLetters.current.length >= MAX_TICKER_LENGTH) return;
    if (letterLock.current) {
      pendingLetters.current.push(letter);
      setPendingCount(pendingLetters.current.length);
      setHurryFuse(true);
      return;
    }
    letterLock.current = true;
    setLetterAnimating(true);
    tickerRef.current += letter;
    activeSlot.current = tickerRef.current.length;
    setTicker(tickerRef.current);
  };
  const deleteLetter = () => {
    tickerRef.current = tickerRef.current.slice(0, -1);
    setTicker(tickerRef.current);
  };
  const clearTicker = () => {
    tickerRef.current = '';
    setTicker('');
  };
  const keyRevealed = (letter: string) =>
    ticker.includes(letter) && revealedBySlot[ticker.lastIndexOf(letter) + 1] === letter;

  const createPublicAddress = async () => {
    setCreatingAddress(true);
    setAddressIssue(false);
    try {
      const created = await createNewTransparentAddress();
      if (!created.ok) {
        setAddressIssue(true);
        return;
      }
      const address: RPCTransparentAddressType = JSON.parse(created.value);
      if (address.scope !== RPCAddressScopeEnum.external || !address.encoded_address) {
        setAddressIssue(true);
        return;
      }
      setCreatedSource({ walletId, address: address.encoded_address });
    } catch {
      setAddressIssue(true);
    } finally {
      setCreatingAddress(false);
    }
  };

  useEffect(() => {
    setRevealedBySlot(current => Object.fromEntries(
      Object.entries(current).filter(([slot, letter]) => ticker[Number(slot) - 1] === letter),
    ));
  }, [ticker]);

  useFocusEffect(useCallback(() => {
    let active = true;
    setIndexerReady(false);
    setIndexerChecked(false);
    cate20Accounts(selected ? [selected] : []).then(accounts => {
      if (active) {
        setIndexerReady(accounts[0]?.protocolVersion === 3);
        setIndexerChecked(true);
      }
    }).catch(() => {
      if (active) {
        setIndexerReady(false);
        setIndexerChecked(true);
      }
    });
    return () => { active = false; };
  }, [selected, walletChainName]));

  useEffect(() => {
    if (!ticker || !selected || !indexerReady) {
      setTickerCheck(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      cate20TickerAvailability(walletChainName, selected, ticker).then(available => {
        if (active) setTickerCheck({ ticker, status: available ? 'available' : 'taken' });
      }).catch(() => { if (active) setTickerCheck({ ticker, status: 'unknown' }); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [ticker, selected, indexerReady, walletChainName]);

  const deploy = async () => {
    if (!selected || !valid || !indexerReady || tickerStatus !== 'available') return;
    setBusy(true);
    setReviewResult(null);
    try {
      if (!await cate20TickerAvailability(walletChainName, selected, ticker)) {
        setReviewResult({ kind: 'error', message: 'This ticker has already been taken. Choose another.' });
        return;
      }
      if (await catecashTransparentBalance(walletChainName, selected) === 0n) {
        setFunding('empty');
        return;
      }
      const sent = await sendCate20Deploy({ source: selected, ticker });
      setReviewResult(sent.kind === 'error'
        ? { kind: 'error', message: translate(sent.errorKey) as string }
        : { kind: 'sent', message: `Transaction submitted. ${ticker} will appear after the indexer confirms it.` });
    } catch (cause) {
      setReviewResult({ kind: 'error', message: creationError(cause) });
    } finally {
      setBusy(false);
    }
  };

  const review = () => {
    if (!selected || !valid || tickerStatus !== 'available') return;
    setReviewResult(null);
    setFunding('checking');
    const request = ++fundingRequest.current;
    reviewRef.current?.present();
    catecashTransparentBalance(walletChainName, selected).then(balance => {
      if (request === fundingRequest.current) setFunding(balance > 0n ? 'ready' : 'empty');
    }).catch(() => {
      if (request === fundingRequest.current) setFunding('unknown');
    });
  };

  const longReviewError = reviewResult?.kind === 'error' && reviewResult.message.length > 120;

  return <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
    <Header title="Create Token" titleElement={
      <Text variant="screenTitle" accessibilityRole="header" style={styles.creationTitle}>
        Create Token
      </Text>
    } noBalance noPriceRow />
    <KeyboardAwareScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      bottomOffset={space20}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={dismissOnDrag}
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.stage, { borderColor: colors.borderAccent,
        backgroundColor: colors.bgSurface }]}>
        <LinearGradient colors={[colors.bgAccentSubtle, colors.bgSurface, colors.bgCanvas]}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          pointerEvents="none" style={StyleSheet.absoluteFillObject} />
        <View style={styles.stageHeader}>
          <Text variant="bodySmall" style={[styles.stageEyebrow,
            { color: colors.fgNym }]}>✦ SELECT YOUR TICKER</Text>
          <Text variant="bodySmall" style={[styles.stageCount, { color: colors.fgNym }]}>
            {ticker.length}/{MAX_TICKER_LENGTH}
          </Text>
        </View>
        <View style={[styles.board, { borderColor: colors.borderMuted,
          backgroundColor: colors.bgCanvas }]} accessible accessibilityRole="text"
          accessibilityLabel={`${networkLabel} ticker board. ${ticker ? `Selected ticker ${ticker}. ${tickerStatus}` : 'No ticker selected'}`}
          testID="cate20.create.ticker">
          {Array.from({ length: MAX_TICKER_LENGTH }, (_, index) =>
            <TickerTile key={index} slot={index + 1} letter={ticker[index]}
              onReveal={onTileRevealed}
              available={tickerStatus === 'available' ? true
                : tickerStatus === 'taken' ? false : undefined} />)}
        </View>
      </View>
      <View style={styles.magicRule}>
        <Text variant="subtitle" style={{ color: colors.fgSyncing }}>✦</Text>
        <Text variant="bodySmall">
          Immutable: tickers are one of a kind, can only be minted once, with a fixed 42 billion supply.
        </Text>
      </View>
      <Text variant="subtitle" style={[styles.selectionPrompt, { color: colors.fgDefault }]}>
        Select up to 8 letters
      </Text>
      <View style={styles.keyboard}>
        {TICKER_ROWS.map(row => <View key={row} style={styles.keyboardRow}>
          {row.split('').map(letter => <Pressable key={letter} kind="button"
            accessibilityRole="button" accessibilityLabel={letter}
            testID={`cate20.create.key.${letter}`}
            disabled={busy || ticker.length + pendingCount >= MAX_TICKER_LENGTH}
            onPress={() => addLetter(letter)}
            style={[styles.key,
            { backgroundColor: ticker.includes(letter) && !keyRevealed(letter)
              ? colors.bgAccentSubtle : colors.bgSurface,
            borderColor: colors.borderMuted }]}>
            <Text variant="body" style={styles.keyText}>{letter}</Text>
            <KeySelectionBorder selected={ticker.includes(letter)} revealed={keyRevealed(letter)}
              pending={pendingLetters.current.includes(letter)} hurry={hurryFuse}
              slot={ticker.lastIndexOf(letter) + 1}
              onFuseComplete={onFuseComplete} />
          </Pressable>)}
          {row === 'YZ' && <>
            <Pressable kind="button" accessibilityRole="button"
              accessibilityLabel="Delete last letter" testID="cate20.create.key.delete"
              disabled={busy || letterAnimating || !ticker}
              onPress={deleteLetter}
              style={[styles.key, { backgroundColor: colors.bgMutedSubtle,
                borderColor: colors.borderMuted }]}>
              <Text variant="body" style={styles.keyText}>⌫</Text>
            </Pressable>
            <Pressable kind="button" accessibilityRole="button"
              accessibilityLabel="Clear ticker" testID="cate20.create.key.clear"
              disabled={busy || letterAnimating || !ticker} onPress={clearTicker}
              style={[styles.key, { backgroundColor: colors.bgMutedSubtle,
                borderColor: colors.borderMuted }]}>
              <Text variant="bodySmall" style={styles.keyText}>Clear</Text>
            </Pressable>
          </>}
        </View>)}
      </View>
      <Animated.View onLayout={event => setNoteWidth(event.nativeEvent.layout.width)}
        style={[styles.creatorNote, { shadowColor: colors.fgWarning }, noteBackground]}>
        <Animated.View style={[styles.creatorNoteContent, styles.creatorNoteWarning, warningNote]}>
          <Text variant="bodyStrong" tone="warning">Token creation unavailable</Text>
          <Text variant="bodySmall">The {networkLabel} token relay is not ready. Creation will be available when it catches up.</Text>
        </Animated.View>
        <Animated.View style={[styles.creatorNoteContent, normalNote]}>
          <Text variant="bodySmall" tone="muted">All 42 billion go to your wallet:</Text>
          <Text variant="bodySmall">{selected ? `${selected.slice(0, 9)}…${selected.slice(-7)}`
            : 'Create a Public address to receive the token.'}</Text>
          <Text variant="bodySmall" tone="muted">Ticker must be unused. A CATE network fee applies.</Text>
        </Animated.View>
      </Animated.View>
      {!selected && addresses !== null && !readOnly && <View style={styles.creatorAddressAction}>
        <Button variant="secondary" title="Create Public address" onPress={createPublicAddress}
          disabled={creatingAddress} busy={creatingAddress} testID="cate20.create.address" />
        {addressIssue && <Text variant="bodySmall" tone="warning">
          The Public address could not be created. Try again.
        </Text>}
      </View>}
    </KeyboardAwareScrollView>
    <View style={[styles.reviewFooter, { backgroundColor: colors.bgCanvas }]}>
      <Button variant="primary" title="Review your token" onPress={review}
        disabled={!selected || !valid || !indexerReady || tickerStatus !== 'available' || readOnly || busy} busy={busy}
        testID="cate20.create.review" />
    </View>
    <AppSheetModal ref={reviewRef} onDismiss={() => { fundingRequest.current += 1; }}
      header={<TitleBar title={longReviewError ? 'Creation issue' : 'Review your token'}
      right={{ icon: XIcon, accessibilityLabel: 'Close review',
        onPress: () => reviewRef.current?.dismiss() }} />}>
      {longReviewError ? <View style={styles.reviewBody}>
        <View style={[styles.reviewNotice, { backgroundColor: colors.bgWarningSubtle,
          borderColor: colors.fgWarning, borderWidth: 1 }]}>
          <Text variant="bodyStrong" tone="warning">Creation could not start</Text>
          <Text variant="bodySmall">{reviewResult.message}</Text>
        </View>
        <SheetFooter style={styles.reviewFooterSpacing}>
          <Button variant="primary" title="Close" onPress={() => reviewRef.current?.dismiss()} />
        </SheetFooter>
      </View> : <View style={styles.reviewBody}>
        <View style={[styles.reviewTicket, { backgroundColor: colors.bgAccentSubtle,
          borderColor: colors.borderAccent }]}>
          <Text variant="caption" tone="muted" style={styles.reviewEyebrow}>YOUR TICKER</Text>
          <Text variant="balance" style={[styles.reviewTicker, { color: colors.fgAccent }]}>
            {ticker}
          </Text>
          <Text variant="bodyStrong">42,000,000,000 tokens</Text>
        </View>
        <View style={styles.reviewDetails}>
          <Text variant="bodySmall" tone="muted">All tokens go to</Text>
          <Text variant="address">{selected}</Text>
          <Text variant="bodySmall" tone="muted">A CATE network fee is paid from this address.</Text>
        </View>
        {funding === 'empty' && !reviewResult && <View style={[styles.reviewNotice,
          { backgroundColor: colors.bgWarningSubtle }]}>
          <Text variant="bodyStrong" tone="warning">CATE needed for the fee</Text>
          <Text variant="bodySmall">This address has no CATE available. Send it CATE from a regular transfer and wait for at least 10 confirmations before creating the token.</Text>
        </View>}
        {funding === 'unknown' && !reviewResult && <Text variant="bodySmall" tone="warning">
          The CATE balance could not be checked. The wallet will verify it before sending.
        </Text>}
        {reviewResult && <View style={[styles.reviewNotice, {
          backgroundColor: reviewResult.kind === 'error' ? colors.bgWarningSubtle : colors.bgAccentSubtle,
        }]}>
          <Text variant="bodyStrong" tone={reviewResult.kind === 'error' ? 'warning' : 'accent'}>
            {reviewResult.kind === 'error' ? 'Creation could not start' : 'Creation submitted'}
          </Text>
          <Text variant="bodySmall">{reviewResult.message}</Text>
        </View>}
        <SheetFooter style={styles.reviewFooterSpacing}>
          <View style={styles.reviewActions}>
            <Button variant="primary" title={reviewResult?.kind === 'sent' ? 'Done' : 'Create token'}
              onPress={reviewResult?.kind === 'sent' ? () => {
                reviewRef.current?.dismiss(); clearTicker();
              } : deploy}
              disabled={busy || (reviewResult?.kind !== 'sent' &&
                (tickerStatus !== 'available' || funding === 'checking' || funding === 'empty'))}
              busy={busy} testID="cate20.create.submit" />
            {reviewResult?.kind !== 'sent' && <Button variant="quiet" title="Back to ticker"
              onPress={() => reviewRef.current?.dismiss()} />}
          </View>
        </SheetFooter>
      </View>}
    </AppSheetModal>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  creationTitle: { fontWeight: '800' },
  content: { gap: space16, paddingHorizontal: space20, paddingTop: space20,
    paddingBottom: space20 },
  reviewFooter: { paddingHorizontal: space20, paddingTop: space12,
    paddingBottom: TAB_BAR_CLEARANCE + space12 },
  stage: { borderRadius: radiusSheet, padding: space16, gap: space16,
    borderWidth: 1, overflow: 'hidden' },
  stageHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stageEyebrow: { fontWeight: '800' },
  stageCount: { fontWeight: '800' },
  board: { flexDirection: 'row', gap: space4, alignItems: 'center',
    borderWidth: 2, borderRadius: radiusMd,
    paddingVertical: space12, paddingHorizontal: space12 },
  boardTile: { flex: 1, flexBasis: 0, minWidth: 0, aspectRatio: 0.74,
    borderRadius: radiusSm, borderWidth: 1 },
  tileSpindle: { position: 'absolute', left: '50%', width: 3, height: space12 },
  tileSpindleTop: { top: -space12 },
  tileSpindleBottom: { bottom: -space12 },
  tileFace: { position: 'absolute', top: 2, right: 2, bottom: 2, left: 2,
    alignItems: 'center', justifyContent: 'center', borderRadius: radiusSm,
    borderWidth: 1, backfaceVisibility: 'hidden', shadowOpacity: 0.5,
    shadowRadius: 8, shadowOffset: { width: 0, height: 0 } },
  tileBack: { borderWidth: 2,
    shadowOpacity: 0.7, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },
  boardLetter: { fontWeight: '900', textAlign: 'center' },
  tileFrontMarks: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 },
  tileNumber: { fontWeight: '900' },
  tileStar: { fontWeight: '900' },
  magicRule: { flexDirection: 'row', alignItems: 'center', gap: space12 },
  selectionPrompt: { fontWeight: '800', textAlign: 'center' },
  keyboard: { gap: space4 },
  keyboardRow: { flexDirection: 'row', gap: space4 },
  key: { flex: 1, minHeight: touchTarget, alignItems: 'center',
    justifyContent: 'center', borderRadius: radiusMd, borderWidth: 1 },
  keyOutline: { ...StyleSheet.absoluteFillObject },
  keyText: { fontWeight: '700' },
  creatorNote: { padding: space16, borderRadius: radiusMd, borderWidth: 1, overflow: 'hidden',
    shadowRadius: 10, shadowOffset: { width: 0, height: 0 } },
  creatorNoteContent: { gap: space4 },
  creatorNoteWarning: { position: 'absolute', top: space16, left: space16, right: space16 },
  creatorAddressAction: { marginTop: space12, gap: space4 },
  reviewBody: { paddingHorizontal: space20, gap: space16 },
  reviewTicket: { borderWidth: 1, borderRadius: radiusSheet,
    padding: space20, alignItems: 'center', gap: space4 },
  reviewEyebrow: { fontWeight: '800' },
  reviewTicker: { fontWeight: '900', textAlign: 'center' },
  reviewDetails: { gap: space4 },
  reviewNotice: { borderRadius: radiusMd, padding: space16, gap: space4 },
  reviewFooterSpacing: { paddingTop: space20 },
  reviewActions: { gap: space4 },
});
