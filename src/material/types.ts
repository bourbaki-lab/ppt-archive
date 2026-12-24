import type { Browser } from "playwright-core";

/** A picture that came inside an attached file. */
export type Picture = {
  name: string;
  bytes: Buffer;
  ext: "png" | "jpeg" | "gif";
  w: number;
  h: number;
  /** where it stood and what the file says about it: "3쪽. 새 매장 입구" */
  about: string;
};

/** A page that is only a photograph of words. A model that sees can still read it. */
export type Scan = { at: string; bytes: Buffer; ext: "png" | "jpeg" };

/** What one attached file says. */
export type Read = {
  /** how much there is, for the person: "12쪽", "시트 3개", "9장" */
  size: string;
  /** Markdown for a model. Places are marked on lines of their own: [3쪽], [시트: 매출], [5장] */
  text: string;
  pictures: Picture[];
  scans: Scan[];
  /** what could not be read, each a short sentence for the person */
  missed: string[];
};

/** `browser` is a running Chrome with no way to the network. `signal` ends the reading. */
export type Reader = (bytes: Buffer, browser: Browser, signal?: AbortSignal) => Promise<Read>;

/** The file cannot be read at all. The message is shown to the person as it is and says what to do. */
export class Unreadable extends Error {}
