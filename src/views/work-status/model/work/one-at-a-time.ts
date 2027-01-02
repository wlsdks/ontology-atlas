import { pollAgain } from '@/shared/lib/scheduling/delays';

/** A program may report with everything it draws. */
const REST_MS = 200;

/** Runs `read` at once, one at a time however often it is called, and once more where a call came meanwhile. */
export function oneAtATime(read: () => Promise<unknown>): () => void {
  let isReading = false;
  let isAskedAgain = false;
  function run() {
    isReading = true;
    isAskedAgain = false;
    void read().finally(() => pollAgain(rested, REST_MS));
  }
  function rested() {
    isReading = false;
    if (isAskedAgain) run();
  }
  return () => {
    if (isReading) isAskedAgain = true;
    else run();
  };
}
