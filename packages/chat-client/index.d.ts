export type ChatEvent = { type: "text"; delta: string } | { type: "reset" };
export interface BrowserControl {
  ref: string;
  role: string;
  label: string;
  choices?: string[];
}
export type BrowserView =
  | { active: false }
  | {
      active: true;
      origin: string;
      title: string;
      excerpt: string;
      stamp?: string;
      controls: BrowserControl[];
      /** In-memory JPEG encoded as base64. Sensitive forms omit the preview. */
      image?: string | null;
      uncertain?: boolean;
    };
export interface ChatState {
  browser?: BrowserView;
  messages: { id: string; role: string; text: string }[];
  approvals: {
    id: string;
    tool: string;
    arguments: string;
    display?: string;
  }[];
  busy: boolean;
}
export interface TurnOptions {
  space?: string;
  /** Reuse only when retrying this exact request. */
  id?: string;
  signal?: AbortSignal;
  onActivity?: (label: string) => void;
  onEvent?: (event: ChatEvent) => void;
}
export class ChatHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string);
}
export type OwnerControlCommand = { approval: string; lease: string } & (
  | { action: "acquire" | "frame" | "release" }
  | { action: "tap"; stamp: string; x: number; y: number }
  | { action: "scroll"; stamp: string; dy: number }
  | { action: "type"; stamp: string; text: string }
  | {
      action: "key";
      stamp: string;
      key: "Enter" | "Backspace" | "Tab" | "Escape";
    }
);
export interface ChatClient<State extends ChatState> {
  control(
    command: OwnerControlCommand,
    options?: { signal?: AbortSignal },
  ): Promise<{
    origin?: string;
    stamp?: string;
    image?: string;
    width?: number;
    height?: number;
  }>;
  importFile(
    title: string,
    bytes: Uint8Array,
    space: string,
    mime: "application/pdf" | "image/png" | "image/jpeg",
    options?: { signal?: AbortSignal },
  ): Promise<{ id: string; title: string }>;
  downloadFile(
    id: string,
    options?: { signal?: AbortSignal },
  ): Promise<Uint8Array>;
  importPDF(
    title: string,
    bytes: Uint8Array,
    space: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ id: string; title: string }>;
  downloadPDF(
    id: string,
    options?: { signal?: AbortSignal },
  ): Promise<Uint8Array>;
  state(options?: { signal?: AbortSignal }): Promise<State>;
  send(text: string, options?: TurnOptions): Promise<State>;
  decide(
    approvalId: string,
    decision: "approve" | "reject",
    options?: TurnOptions,
  ): Promise<State>;
  manage(
    fields: Record<string, string>,
    options?: Pick<TurnOptions, "id" | "signal">,
  ): Promise<State>;
}
export function createChatClient<State extends ChatState = ChatState>(options: {
  baseURL: string | URL;
  token?: string;
  fetch?: typeof fetch;
}): ChatClient<State>;
