/** Hub / agent chat turn — shared by Domain store and session runtime. */
export type ChatTurn = {
  key: string;
  role: "user" | "agent" | "system";
  text: string;
  /** Which surface produced the message — hub centralizes executor results. */
  source?: "main" | "navigator" | string;
};
