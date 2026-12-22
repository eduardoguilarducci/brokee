/**
 * Encrypted storage for one workday recording.
 *
 * Every event and picture is sealed with a key that belongs to this recording
 * and is itself kept by the system (Keychain on a Mac, DPAPI on Windows) (through `KeyBox`). Deleting the
 * recording deletes the key with it.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { WatchEvent } from "../src/watch/types";
import { canonicalValue } from "../src/watch/values";

export type KeyBox = {
  available: () => boolean;
  seal: (plain: string) => Buffer;
  open: (sealed: Buffer) => string;
};

export class WatchVault {
  readonly #dir: string;
  readonly #key: Buffer;

  private constructor(dir: string, key: Buffer) {
    this.#dir = dir;
    this.#key = key;
  }

  static create(dir: string, box: KeyBox): WatchVault {
    if (!box.available()) throw new Error("This computer's secure storage isn't available, so Amor can't protect a recording. Nothing was started.");
    mkdirSync(join(dir, "frames"), { recursive: true, mode: 0o700 });
    const key = randomBytes(32);
    writeFileSync(join(dir, "key.sealed"), box.seal(key.toString("base64")), { mode: 0o600 });
    return new WatchVault(dir, key);
  }

  static open(dir: string, box: KeyBox): WatchVault {
    return new WatchVault(dir, Buffer.from(box.open(readFileSync(join(dir, "key.sealed"))), "base64"));
  }

  static destroy(dir: string): void {
    rmSync(dir, { recursive: true, force: true });
  }

  /** Same text, same fingerprint, within this recording only. */
  fingerprint(text: string): string {
    return createHmac("sha256", this.#key).update(canonicalValue(text)).digest("hex").slice(0, 24);
  }

  append(event: WatchEvent): void {
    appendFileSync(join(this.#dir, "events.sealed"), this.#seal(Buffer.from(JSON.stringify(event))).toString("base64") + "\n", { mode: 0o600 });
  }

  /** A line cut short by a crash is skipped; the rest still loads. */
  events(): WatchEvent[] {
    const file = join(this.#dir, "events.sealed");
    if (!existsSync(file)) return [];
    const out: WatchEvent[] = [];
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line) continue;
      try {
        out.push(JSON.parse(this.#open(Buffer.from(line, "base64")).toString("utf8")) as WatchEvent);
      } catch {
        // damaged line
      }
    }
    return out;
  }

  /** Returns the bytes it took on disk. */
  saveFrame(name: string, jpeg: Buffer): number {
    const sealed = this.#seal(jpeg);
    writeFileSync(join(this.#dir, "frames", frameFile(name)), sealed, { mode: 0o600 });
    return sealed.length;
  }

  frame(name: string): Buffer | null {
    try {
      return this.#open(readFileSync(join(this.#dir, "frames", frameFile(name))));
    } catch {
      return null;
    }
  }

  /** The recording itself goes; the key and what was learned stay. */
  dropRecording(): void {
    rmSync(join(this.#dir, "events.sealed"), { force: true });
    rmSync(join(this.#dir, "frames"), { recursive: true, force: true });
  }

  write(name: string, value: unknown): void {
    const file = join(this.#dir, `${name}.sealed`);
    writeFileSync(`${file}.tmp`, this.#seal(Buffer.from(JSON.stringify(value))), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  }

  read<T>(name: string): T | null {
    try {
      return JSON.parse(this.#open(readFileSync(join(this.#dir, `${name}.sealed`))).toString("utf8")) as T;
    } catch {
      return null;
    }
  }

  #seal(plain: Buffer): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.#key, iv);
    const body = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
  }

  #open(sealed: Buffer): Buffer {
    const d = createDecipheriv("aes-256-gcm", this.#key, sealed.subarray(0, 12));
    d.setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([d.update(sealed.subarray(28)), d.final()]);
  }
}

function frameFile(name: string): string {
  if (!/^\d+$/.test(name)) throw new Error("Bad picture name.");
  return `${name}.sealed`;
}
