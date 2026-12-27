/** By panel, the conversation it shows or works in. Two agents in one conversation would write over each other's history. */
const inHand = new Map<object, string>();

export const sessionsInHand = {
  take: (panel: object, sessionId: string) => void inHand.set(panel, sessionId),
  letGo: (panel: object) => void inHand.delete(panel),
  isOfAnother: (panel: object, sessionId: string) => [...inHand].some(([other, id]) => other !== panel && id === sessionId),
};
