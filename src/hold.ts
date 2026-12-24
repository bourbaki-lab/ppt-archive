// To be imported before playwright. Bun shuts the pipes of a child process once more when it clears the child away.
// Another Chrome may have been given the same pipe numbers by then, and it is that one that hangs: with much going
// through the pipes, the second Chrome of a program did so about every other time. So no child is ever cleared away.
import cp, { type ChildProcess } from "node:child_process";

const held: unknown[] = [];
let last: ChildProcess | undefined;
const spawn = cp.spawn as (...a: unknown[]) => ChildProcess;
(cp as { spawn: unknown }).spawn = (...a: unknown[]) => {
  last = spawn(...a);
  held.push(last, ...last.stdio);
  return last;
};

/** The child that was started last. */
export const lastChild = () => last;
