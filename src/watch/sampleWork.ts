/**
 * Three simulated workdays for tests: two repeated tasks with changing values,
 * skipped steps and interruptions, in the middle of unrelated activity.
 */
import { createHmac } from "node:crypto";
import type { WatchEvent } from "./types";
import { canonicalValue, shapeOf } from "./values";

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHROME = "Google Chrome";
const FIRST = ["Maria", "James", "Ana", "Robert", "Linda", "Carlos", "Susan", "David", "Karen", "Luis", "Emily", "Omar"];
const LAST = ["Gonzalez", "Smith", "Brown", "Perez", "Miller", "Davis", "Lopez", "Wilson", "Moore", "Clark", "Reyes", "Young"];

export function sampleWork(seed = 7): { events: WatchEvent[]; quotes: number; statements: number; customers: string[] } {
  const r = rng(seed);
  const pick = <T>(a: T[]): T => a[Math.floor(r() * a.length)]!;
  const events: WatchEvent[] = [];
  const customers: string[] = [];
  let at = 0;
  const push = (e: Omit<WatchEvent, "at">) => {
    at += 1500 + r() * 6000;
    events.push({ at: Math.round(at), ...e });
  };
  const val = (raw: string) => ({ shape: shapeOf(raw), fp: createHmac("sha256", "test").update(canonicalValue(raw)).digest("hex").slice(0, 16) });
  const click = (app: string, place: string | undefined, role: string, label: string) => push({ kind: "click", app, place, role, label });
  const type = (app: string, place: string | undefined, label: string, raw: string) =>
    push({ kind: "type", app, place, role: "AXTextField", label, value: val(raw) });

  const noise = (n: number) => {
    for (let i = 0; i < n; i++) {
      const k = r();
      if (k < 0.35) click("Slack", undefined, "AXRow", `thread ${Math.floor(r() * 400)}`);
      else if (k < 0.6) click(CHROME, `news.example/${pick(["world", "sports", "local"])}/:id`, "AXLink", `Story ${Math.floor(r() * 900)}`);
      else if (k < 0.8) click("Mail", undefined, "AXRow", `Message ${Math.floor(r() * 900)}`);
      else push({ kind: "key", app: pick(["Slack", "Mail"]), key: "Enter" });
    }
  };
  const interrupt = () => {
    if (r() < 0.25) noise(1 + Math.floor(r() * 3));
  };

  const quote = () => {
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    const phone = `305-555-${String(1000 + Math.floor(r() * 8999))}`;
    customers.push(name);
    click(CHROME, "crm.example/contacts", "AXTextField", "Search");
    type(CHROME, "crm.example/contacts", "Search", phone);
    push({ kind: "key", app: CHROME, place: "crm.example/contacts", key: "Enter" });
    click(CHROME, "crm.example/contacts", "AXLink", name);
    interrupt();
    click(CHROME, "crm.example/contacts/:id", "AXButton", "New quote");
    type(CHROME, "carrier.example/quote", "Full name", name);
    type(CHROME, "carrier.example/quote", "Phone", phone);
    if (r() < 0.7) type(CHROME, "carrier.example/quote", "Email", `${name.split(" ")[0]!.toLowerCase()}@mail.example`);
    interrupt();
    type(CHROME, "carrier.example/quote", "Date of birth", `0${1 + Math.floor(r() * 8)}/1${Math.floor(r() * 9)}/19${60 + Math.floor(r() * 39)}`);
    type(CHROME, "carrier.example/quote", "Agency code", "AG-4471");
    click(CHROME, "carrier.example/quote", "AXButton", "Get rates");
    click(CHROME, "carrier.example/quote/rates", "AXButton", "Save quote");
  };
  const statement = () => {
    click(CHROME, "carrier.example/home", "AXLink", "Commissions");
    click(CHROME, "carrier.example/commissions", "AXPopUpButton", "Month");
    click(CHROME, "carrier.example/commissions", "AXButton", "Download CSV");
    click("Finder", undefined, "AXRow", `statement-${Math.floor(r() * 9999)}.csv`);
    push({ kind: "key", app: "Finder", key: "Meta+O" });
    click("Microsoft Excel", undefined, "AXButton", "Sort & Filter");
  };

  let quotes = 0;
  let statements = 0;
  for (let day = 0; day < 3; day++) {
    at = new Date(2026, 11, 14 + day, 9, 0, 0).getTime();
    for (let block = 0; block < 14; block++) {
      const k = r();
      if (k < 0.45) {
        quote();
        quotes += 1;
      } else if (k < 0.65) {
        statement();
        statements += 1;
      }
      noise(4 + Math.floor(r() * 14));
      at += r() < 0.4 ? 12 * 60_000 : 60_000;
    }
  }
  return { events, quotes, statements, customers };
}
