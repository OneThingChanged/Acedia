import { assertRemoteConfigured } from "../shared/tunnel-config.mjs";
import { asString } from "../services/value-coercion.mjs";

export function createDashboardHandlers({
  usageIndex,
  loginStartup,
  remoteService,
  asObject,
  remoteStartup,
  tunnelService,
  monitorService,
  usageDashboard,
}) {
  return {
    usage_ingest_now() {
      return usageIndex.ingestAll();
    },
    usage_rate_limits_get(args) {
      return usageIndex.getRateLimits(args.refresh === true);
    },
    usage_profile_visibility_set(args) {
      return usageIndex.setProfileVisibility(args.profileKey, args.hidden);
    },
    app_startup_get() {
      return loginStartup.read();
    },
    app_startup_set(args) {
      return loginStartup.set(args.enabled, args.background);
    },
    remote_config_get() {
      return remoteService.config;
    },
    remote_config_set(args) {
      return remoteService.setConfig(asObject(args.config));
    },
    remote_server_status() {
      return { ...remoteService.status(), startup: remoteStartup.status() };
    },
    start_remote_server() {
      remoteStartup.clear();
      assertRemoteConfigured(remoteService.config);
      return remoteService.start();
    },
    async stop_remote_server() {
      const wasStarting = remoteStartup.status().phase === 'starting';
      remoteStartup.cancel();
      if (wasStarting) await tunnelService.stop();
      return remoteService.stop();
    },
    tunnel_status() {
      return tunnelService.status();
    },
    async start_tunnel() {
      remoteStartup.clear();
      tunnelService.validateConfiguration();
      if (!remoteService.status().running) await remoteService.start();
      return tunnelService.start();
    },
    stop_tunnel() {
      remoteStartup.cancel();
      return tunnelService.stop();
    },
    remote_access_list() {
      return remoteService.accessList();
    },
    remote_access_approve(args) {
      return remoteService.approve(asString(args.login));
    },
    remote_access_revoke(args) {
      return remoteService.revoke(asString(args.login));
    },
    monitor_config_get() {
      return monitorService.config;
    },
    monitor_config_set(args) {
      return monitorService.setConfig(asObject(args.config));
    },
    monitor_server_status() {
      return monitorService.status();
    },
    monitor_lan_set(args) {
      if (args.allowedNetworks !== undefined) return monitorService.setLanNetworks(args.allowedNetworks);
      if (args.directAccess !== undefined) return monitorService.setLanDirectAccess(args.directAccess);
      return monitorService.setLanEnabled(args.enabled === true);
    },
    monitor_lan_reset_link() {
      return monitorService.resetLanLink();
    },
    start_monitor_server() {
      return monitorService.start();
    },
    stop_monitor_server() {
      return monitorService.stop();
    },
    usage_config_get() {
      return usageDashboard.config;
    },
    usage_config_set(args) {
      return usageDashboard.setConfig(asObject(args.config));
    },
    usage_server_status() {
      return usageDashboard.status();
    },
    start_usage_server() {
      return usageDashboard.start();
    },
    stop_usage_server() {
      return usageDashboard.stop();
    },
  };
}
