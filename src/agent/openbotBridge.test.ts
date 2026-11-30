import {
  isAssistantStreaming,
  latestAssistantText,
  type OpenBotConversationSnapshot,
} from "./openbotBridge";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const streaming: OpenBotConversationSnapshot = {
  botId: "b1",
  threadId: "t1",
  activeTurnId: "turn-1",
  messages: [
    { id: "u1", author: "user", text: "open example.com", status: "completed" },
    { id: "a1", author: "assistant", text: "Opening the site…", status: "streaming" },
  ],
};

assert(latestAssistantText(streaming) === "Opening the site…", "streaming text");
assert(isAssistantStreaming(streaming) === true, "streaming flag");

const completed: OpenBotConversationSnapshot = {
  botId: "b1",
  threadId: "t1",
  activeTurnId: null,
  messages: [
    { id: "u1", author: "user", text: "open example.com", status: "completed" },
    {
      id: "a1",
      author: "assistant",
      text: "Opened example.com. Title is Example Domain.",
      status: "completed",
    },
  ],
};

assert(
  latestAssistantText(completed) === "Opened example.com. Title is Example Domain.",
  "completed text",
);
assert(isAssistantStreaming(completed) === false, "not streaming");

const mixed: OpenBotConversationSnapshot = {
  botId: "b1",
  threadId: "t1",
  activeTurnId: null,
  messages: [
    { id: "a0", author: "assistant", text: "Earlier note", status: "completed" },
    { id: "a1", author: "assistant", text: "Final answer", status: "completed" },
    { id: "a2", author: "assistant", text: "", status: "streaming" },
  ],
};

assert(latestAssistantText(mixed) === "Final answer", "prefer completed over empty stream");

console.log("openbotBridge.test.ts OK");
