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
  /** where it lies on its page, in parts of the page: left, top, right, bottom */
  on?: { page: number; box: Box };
};
export type Box = [number, number, number, number];

/** A page of something that is a presentation already, as people see it. */
export type Leaf = { no: number; ext: "jpeg"; /** for a model to look at */ bytes: Buffer; /** fine enough to cut a logo out of */ fine: Buffer };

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
  /** only of a presentation: every page of it, or the first sixty */
  leaves?: Leaf[];
  /** what could not be read, each a short sentence for the person */
  missed: string[];
};

/** `browser` is a running Chrome with no way to the network. `signal` ends the reading. */
export type Reader = (bytes: Buffer, browser: Browser, signal?: AbortSignal) => Promise<Read>;

/** Few words on many pages: slides, a company profile, a brochure. A report has more than twice as much. */
export const isShow = (letters: number, pages: number) => pages > 0 && letters / pages < 600;

/** The file cannot be read at all. The message is shown to the person as it is and says what to do. */
export class Unreadable extends Error {}
