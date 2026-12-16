import { SendJsonToTypeType, ServerType } from '@app/AppState';
import { WalletBackendConfig, isOffline } from './config/WalletBackendConfig';
import { DataService } from './modules/DataService';
import { MixnetCoordinator } from './modules/MixnetCoordinator';
import { SyncCoordinator } from './modules/SyncCoordinator';
import {
  Cate20DeployArgs,
  Cate20DexIntentArgs,
  Cate20DexFillPreview,
  Cate20DexIntentPreview,
  Cate20DexTradeArgs,
  Cate20SendArgs,
  SwapDepositArgs,
  TransactionService,
} from './modules/TransactionService';

// Wires the sub-services together and exposes one API to LoadedApp.
export default class WalletBackend {
  private config: WalletBackendConfig;
  private dataService: DataService;
  private syncCoordinator: SyncCoordinator;
  private transactionService: TransactionService;
  private mixnetCoordinator: MixnetCoordinator;
  // Whether the mixnet is currently armed for a connected session. Not a
  // one-shot latch: the transport follows connectivity in both directions.
  private mixnetOnline: boolean = false;
  // The device has no network. For the mixnet that is Offline: nothing can
  // reach a gateway, so it rests at off instead of redrawing forever.
  private networkDown: boolean = false;

  constructor(config: WalletBackendConfig) {
    this.config = config;
    this.dataService = new DataService(config);
    this.syncCoordinator = new SyncCoordinator(config, this.dataService);
    this.mixnetCoordinator = new MixnetCoordinator(
      config.startMixnetTransport,
      config.onMixnetViewChanged,
      config.stopMixnetTransport,
      config.takeMixnetProxyDeath,
    );
    this.transactionService = new TransactionService(
      config,
      this.syncCoordinator,
    );
  }

  // The go-online / go-offline moment: the mixnet's lifetime follows the
  // session's connectivity, never the app's own. `configure` runs at launch
  // and after every server change, so both transitions land here, and it is
  // reentrant — flipping Offline <-> Online in Settings starts and stops the
  // tunnel then and there. zingo-cli gates its own driver call the same way,
  // on `Communications::Online`.
  async configure() {
    if (this.config.mixnetSupported) {
      await this.followConnectivity();
    }
    return this.syncCoordinator.configure();
  }

  private async followConnectivity(): Promise<void> {
    if (!isOffline(this.config) && !this.networkDown) {
      if (!this.mixnetOnline) {
        this.mixnetOnline = true;
        // The bootstrap is not awaited because it takes tens of seconds.
        this.mixnetCoordinator.ensureForConnectedSession();
      }
      return;
    }
    // Offline tears down on every configure, not only on the transition: a
    // session that launches Offline armed nothing to tear down, and the
    // header still has to report where nym stands.
    this.mixnetOnline = false;
    // Not awaited, and that is the fix rather than an oversight: the teardown
    // can wait behind a transport start that has not returned, and `configure`
    // runs on every server change and every foreground return, so awaiting it
    // parked the whole path behind a slow start. Neither call in this method
    // can reject — every await inside them settles through a report — so
    // there is nothing here to handle.
    this.mixnetCoordinator.goOffline();
  }
  async clearTimers() {
    return this.syncCoordinator.clearTimers();
  }
  async stopSyncProcess(waitMs: number) {
    return this.syncCoordinator.stopSyncProcess(waitMs);
  }
  async refreshSync(fullRescan?: boolean) {
    return this.syncCoordinator.refreshSync(fullRescan);
  }

  async fetchInfoAndServerHeight() {
    return this.dataService.fetchInfoAndServerHeight();
  }
  async fetchTandZandOValueTransfers() {
    return this.dataService.fetchTandZandOValueTransfers();
  }
  async fetchTandZandOMessages() {
    return this.dataService.fetchTandZandOMessages();
  }

  async sendTransaction(
    sendJson: Array<SendJsonToTypeType>,
    sendAll: boolean = false,
  ): Promise<string> {
    return this.transactionService.sendTransaction(sendJson, sendAll);
  }

  async sendSwapDeposit(args: SwapDepositArgs) {
    return this.transactionService.sendSwapDeposit(args);
  }

  async sendCate20Transfer(args: Cate20SendArgs) {
    return this.transactionService.sendCate20Transfer(args);
  }

  async sendCate20Deploy(args: Cate20DeployArgs) {
    return this.transactionService.sendCate20Deploy(args);
  }

  async previewCate20DexIntent(args: Cate20DexIntentArgs) {
    return this.transactionService.previewCate20DexIntent(args);
  }

  async createCate20DexIntent(args: Cate20DexIntentArgs, reviewed: Cate20DexIntentPreview) {
    return this.transactionService.createCate20DexIntent(args, reviewed);
  }

  async signCate20DexOffer(args: Cate20DexTradeArgs) {
    return this.transactionService.signCate20DexOffer(args);
  }

  async previewCate20DexFill(args: Cate20DexTradeArgs) {
    return this.transactionService.previewCate20DexFill(args);
  }

  async completeCate20DexFill(args: Cate20DexTradeArgs, reviewed: Cate20DexFillPreview) {
    return this.transactionService.completeCate20DexFill(args, reviewed);
  }

  async resumeSwapDeposit() {
    return this.transactionService.resumeSwapDeposit();
  }

  // The device's network came or went: the mixnet follows it the way it
  // follows the Offline mode.
  async networkChanged(connected: boolean) {
    this.networkDown = !connected;
    if (this.config.mixnetSupported) {
      await this.followConnectivity();
    }
  }

  async reenableMixnet() {
    if (isOffline(this.config) || this.networkDown) {
      // An Offline session has no transport to re-enable, and a re-enable
      // must never dial behind the mode's back: it settles back at off.
      return this.mixnetCoordinator.goOffline();
    }
    return this.mixnetCoordinator.reenable();
  }
  /**
   * A reopened wallet is a new client, born without the mixnet, and
   * `configure` will not arm a session it already counts as armed.
   */
  walletReopened() {
    if (this.config.mixnetSupported && this.mixnetOnline) {
      this.mixnetCoordinator.reenable();
    }
  }
  stopMixnetPolling() {
    this.mixnetCoordinator.stop();
  }

  async getWalletVersion() {
    return this.dataService.getWalletVersion();
  }

  setInSend(value: boolean) {
    this.transactionService.setInSend(value);
  }
  getInSend() {
    return this.transactionService.getInSend();
  }

  setReadOnly(value: boolean) {
    this.config.readOnly = value;
  }
  getReadOnly() {
    return this.config.readOnly;
  }

  // Mutates the shared config so every sub-service reads the new server.
  setServer(server: ServerType) {
    this.config.server = server;
  }
}
