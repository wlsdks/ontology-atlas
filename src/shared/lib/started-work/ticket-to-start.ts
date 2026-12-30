/** A ticket nobody has taken yet, pressed to be started in Work. */
export interface TicketToStart {
  number: string;
  title: string;
  /** The folder whose tickets hold it. */
  repository: string;
}

let pressed: TicketToStart | null = null;

/** The one on its way to Work, which takes it once. In memory alone: a title stands in no address. */
export const ticketToStart = {
  press(ticket: TicketToStart): void {
    pressed = ticket;
  },
  take(): TicketToStart | null {
    const arrived = pressed;
    pressed = null;
    return arrived;
  },
};
