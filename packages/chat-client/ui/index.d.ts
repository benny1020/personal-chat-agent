import type { ChatClient, ChatState } from "../index.js";

export type ChatLabels = Record<
  | "sending"
  | "received"
  | "read"
  | "typing"
  | "transcript"
  | "input"
  | "send"
  | "approve"
  | "reject"
  | "refresh"
  | "unavailable",
  string
> & { latest?: string };
export type ChatMountOptions<State extends ChatState = ChatState> = (
  | {
      client: Pick<ChatClient<State>, "state" | "send" | "decide">;
      baseURL?: never;
    }
  | {
      baseURL: string | URL;
      token?: string;
      fetch?: typeof fetch;
      client?: never;
    }
) & {
  labels?: Partial<ChatLabels>;
  renderApproval?: (
    approval: State["approvals"][number],
    decide: (choice: "approve" | "reject") => Promise<void>,
  ) => HTMLElement;
  /** 0 disables polling. Visibility changes and explicit refresh still read the latest state. */
  refreshIntervalMs?: number;
};
export interface MountedChat {
  /** Resolves after the first state read settles. Connection errors appear in the widget. */
  ready: Promise<void>;
  refresh(): Promise<void>;
  destroy(): void;
}
export function mountChat<State extends ChatState = ChatState>(
  container: HTMLElement,
  options: ChatMountOptions<State>,
): MountedChat;
