/**
 * Stops a learned workflow before it changes anything for real.
 *
 * The skill text tells the model where to stop, but text can be ignored. This
 * check sits between the model and the tools, so a save, send or delete is
 * refused whatever the model decides.
 */
import { isConsequentialLabel } from "./values";

export class RunGuard {
  #snapshots = new Map<string, string>();

  /** allowEnter: the person pressed Enter themselves in the runs that were seen. */
  constructor(private readonly allowEnter: boolean) {}

  /** Remember what the last look at the screen called each control. */
  saw(tool: string, resultText: string): void {
    if (/(snapshot|act|focus)$/.test(tool)) this.#snapshots.set(surface(tool), resultText);
  }

  /** A reason to refuse this call, or null when it is fine. */
  check(tool: string, args: Record<string, unknown>): string | null {
    if (!/act$/.test(tool)) return null;
    const action = (args.action ?? {}) as Record<string, unknown>;
    const type = String(action.type ?? "");
    if (type === "click_xy") {
      return "Refused: a click by position can't be checked. Use a control from a fresh snapshot.";
    }
    const keys = String(action.keys ?? action.key ?? "");
    const enters =
      (type === "press" || type === "key") && /(^|\+)(enter|return)$/i.test(keys) ||
      action.submit === true ||
      (type === "type" && /\n/.test(String(action.text ?? "")));
    if (enters && !this.allowEnter) {
      return "Refused: Enter could submit this page. Leave it to the person.";
    }
    if ((type === "press" || type === "key") && /(cmd|command|meta|ctrl|control)\+(s|enter|return|backspace|delete)$|^alt\+s$/i.test(keys)) {
      return "Refused: this shortcut saves, sends or deletes. Leave it to the person.";
    }
    if (type === "click") {
      const name = this.#nameOf(surface(tool), String(action.ref ?? ""));
      if (name === null) return "Refused: that control isn't in the last snapshot. Take a fresh snapshot first.";
      if (isConsequentialLabel(name)) {
        return `Refused: “${name.slice(0, 80)}” changes something for real. Stop here and ask the person to check and click it.`;
      }
    }
    return null;
  }

  #nameOf(where: string, ref: string): string | null {
    const text = this.#snapshots.get(where);
    if (!text || !ref) return null;
    let root: unknown;
    try {
      root = JSON.parse(text);
    } catch {
      root = null;
    }
    const node = findRef(root, ref);
    if (node) {
      return namesIn(node, 0).join(" ");
    }
    // Plain-text trees: the rest of the line that carries the ref.
    const plain = text.replace(/\\n/g, "\n");
    const esc = ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^\\w])${esc}(?![\\w])([^\\n]*)`).exec(plain)?.[0] ?? null;
  }
}

function surface(tool: string): string {
  return tool.startsWith("amor_desktop") ? "desktop" : "browser";
}

/** A control's own name, or what is written inside it when it has none. */
function namesIn(node: Record<string, unknown>, depth: number): string[] {
  const own = ["name", "label", "text", "title", "value"].map((k) => node[k]).filter((v): v is string => typeof v === "string" && !!v.trim());
  if (own.length || depth >= 4 || !Array.isArray(node.children)) return own;
  return node.children.flatMap((c) => (c && typeof c === "object" ? namesIn(c as Record<string, unknown>, depth + 1) : []));
}

function findRef(node: unknown, ref: string): Record<string, unknown> | null {
  if (!node || typeof node !== "object") return null;
  if (!Array.isArray(node) && (node as Record<string, unknown>).ref === ref) return node as Record<string, unknown>;
  for (const v of Object.values(node)) {
    const hit = findRef(v, ref);
    if (hit) return hit;
  }
  return null;
}
