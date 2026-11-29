import { createChatClient } from "@personal-assistant/chat-client";
import {
  mountChat,
  type MountedChat,
} from "@personal-assistant/chat-client/ui";

export function attach(container: HTMLElement, endpoint: URL): MountedChat {
  return mountChat(container, {
    client: createChatClient({ baseURL: endpoint }),
    labels: { input: "질문" },
  });
}
