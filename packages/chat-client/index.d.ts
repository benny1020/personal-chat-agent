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
export interface AssistantProfile {
  name: string;
  color: string;
  shape?: string;
}
export interface LibraryItem {
  id: string;
  kind:
    | "pdf"
    | "image"
    | "document"
    | "goal"
    | "idea"
    | "receipt"
    | "place"
    | "meeting"
    | "letter";
  title: string;
  body: string;
  status: string;
  updated: string;
}
export interface OrganizerState {
  active: string;
  spaces: { id: string; title: string }[];
  preset: string;
  items: LibraryItem[];
  jobs: {
    id: string;
    title: string;
    at: number;
    status: string;
    result: string | null;
  }[];
  feed?: string;
  feedTime?: string | null;
  profile?: AssistantProfile;
  collection?: string[];
}
export interface ChatState {
  organizer?: OrganizerState;
  tools?: {
    id: string;
    title: string;
    scope: string;
    mode: "off" | "ask" | "auto";
    mustConfirm?: boolean;
  }[];
  notes?: { id: string; text: string; source?: string; updatedAt?: string }[];
  connections?: { model: string; google: boolean; shop: string | null };
  contacts?: { id: string; name: string; shared: string[]; room?: boolean }[];
  guests?: { contact: string; avatar: AssistantProfile }[];
  savedSites?: string[];
  phoneAlertsEnabled?: boolean;
  pushAvailable?: boolean;
  chatAvailable?: boolean;
  allowance?: {
    merchant: string;
    currency: string;
    max: number;
    rule: {
      currency: string;
      perOrder: number;
      remaining: number;
      expires: number;
    } | null;
  } | null;
  browser?: BrowserView;
  messages: { id: string; role: string; text: string; readAt?: string | null }[];
  approvals: {
    id: string;
    tool: string;
    arguments: string;
    display?: string;
    title?: string;
  }[];
  busy: boolean;
  replying?: boolean;
}
export interface TurnOptions {
  space?: string;
  /** Reuse only when retrying this exact request. */
  id?: string;
  signal?: AbortSignal;
  onReceipt?: (receipt: { messageId: string; status: "received" | "read" }) => void;
  onActivity?: (label: string) => void;
  onEvent?: (event: ChatEvent) => void;
}
export class ChatHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string);
}
export type OwnerControlCommand = { approval: string; lease: string } & (
  | { action: "acquire" | "release" }
  | { action: "frame"; knownStamp?: string }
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
  visitRoom(
    contact: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ avatar: AssistantProfile }>;
  control(
    command: OwnerControlCommand,
    options?: { signal?: AbortSignal },
  ): Promise<{
    origin?: string;
    stamp?: string;
    image?: string;
    unchanged?: true;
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
