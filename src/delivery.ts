import { translate } from "./ui.ts";
import type { DeliveryStatus, HudPill, ViewState } from "./view-model.ts";

export type InsertionStatus = ViewState["insertion"];

export async function queryInsertionStatus(): Promise<InsertionStatus> {
  if ($metrix.platform === "linux") return "unsupported";
  if (!(await $metrix.caniuse("input.captureTarget"))) return "disabled";
  const perm = await $metrix.system("input.textPermission").catch(() => undefined);
  return perm === "denied" ? "needsAccess" : "ready";
}

export function canCaptureTarget(status: InsertionStatus): boolean {
  return status === "ready" || status === "needsAccess";
}

export function releaseTarget(token?: string) {
  if (token) void $metrix.system("input.releaseTarget", { token }).catch(() => {});
}

export interface DeliverTranscriptOptions {
  text: string;
  partial: boolean;
  viaShortcut: boolean;
  targetToken?: string;
  insertion: InsertionStatus;
  pressReturn: boolean;
  zh: boolean;
}

export interface DeliveryOutcome {
  insertion: InsertionStatus;
  status: DeliveryStatus;
  notice: string;
  pill: HudPill;
}

/**
 * Inserts the final transcript into the captured input target when permitted,
 * falling back to clipboard copy and building localized panel/HUD feedback.
 */
export async function deliverTranscript(opts: DeliverTranscriptOptions): Promise<DeliveryOutcome> {
  const t = translate(opts.zh);
  let pasted = false;
  let insertion = opts.insertion;

  if (opts.viaShortcut && opts.targetToken && canCaptureTarget(insertion)) {
    try {
      await $metrix.system("input.insertText", {
        token: opts.targetToken,
        text: opts.text,
        ...(opts.pressReturn && { pressReturn: true }),
      });
      pasted = true;
    } catch {
      pasted = false;
    }
    insertion = pasted ? "ready" : await queryInsertionStatus();
  } else {
    releaseTarget(opts.targetToken);
  }

  let copied = false;
  if (!pasted) {
    copied = await navigator.clipboard.writeText(opts.text).then(
      () => true,
      () => false,
    );
  }

  const status: DeliveryStatus = pasted
    ? opts.partial
      ? "partial-pasted"
      : "pasted"
    : opts.partial
      ? "partial-copied"
      : "copied";

  const notice = pasted
    ? opts.partial
      ? t("Inserted partial result.", "已写入部分识别结果。")
      : ""
    : copied
      ? opts.partial
        ? t("Copied partial result to clipboard.", "已复制部分识别结果到剪贴板。")
        : t("Copied to clipboard.", "已复制到剪贴板。")
      : t("Result ready to copy from TinyKoe.", "识别完成，请在 TinyKoe 复制结果。");

  const pill: HudPill = {
    kind: status,
    message: pasted
      ? opts.partial
        ? t("Pasted partial result", "已写入部分结果")
        : t("Pasted", "已写入")
      : opts.partial
        ? t("Copied partial result", "已复制部分结果")
        : t("Copied", "已复制"),
  };

  return { insertion, status, notice, pill };
}
