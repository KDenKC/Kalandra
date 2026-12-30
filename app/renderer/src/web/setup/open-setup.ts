import { Host } from "@/web/background/IPC";
import { AppConfig, saveConfig } from "@/web/Config";

/** Opens the guided setup in a window of its own, the first time the overlay starts. */
export function openSetupOnce(): void {
  const config = AppConfig();
  if (!Host.isElectron || config.setupShown) return;
  // Saved first, so that the setup's window loads a config that has it
  config.setupShown = true;
  saveConfig();
  Host.sendEvent({
    name: "CLIENT->MAIN::user-action",
    payload: { action: "open-setup" },
  });
}
