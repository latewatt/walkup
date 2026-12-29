export type ParamType = "number" | "text" | "choice" | "date";
export interface ParamSpec { type: ParamType; about: string; options?: string[]; optional?: boolean }
export interface ActionInfo { name: string; when: string; params: Record<string, ParamSpec> }
export interface Snapshot { text: string; totals: Record<string, number>; main: number | null }
export interface CodeStore { load(): Promise<unknown>; save(data: unknown): Promise<void> }
export interface HostHandlers {
  say(text: string): void;
  qr(amount: number, label: string | null): void;
  remind(name: string, text: string): void;
  onError?(message: string): void;
}
export class CheckTimeoutError extends Error {}
export type RunResult = { ok: true } | { ok: false; error: string; timedOut?: true };
export interface MountedApp {
  /** Resolves with the actions once host.actions was first called; rejects after 4 s without it */
  ready: Promise<ActionInfo[]>;
  actions(): ActionInfo[];
  run(name: string, params: Record<string, unknown>): Promise<RunResult>;
  snapshot(): Promise<Snapshot>;
  errors(): string[];
  iframe: HTMLIFrameElement;
  destroy(): void;
}
export interface CheckResult { timedOut?: true; ok: boolean; usable?: boolean; errors: string[]; actions: ActionInfo[] }
