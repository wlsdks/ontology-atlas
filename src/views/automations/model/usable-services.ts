/** `here`: `on` would attach on this computer, `waiting` is on in the folder and not allowed here, `off` is off in the folder. */
interface ServiceRow {
  id: string;
  name: string;
  here: 'on' | 'waiting' | 'off';
}

/** The folder's connected services, once their list was read. */
export type ServiceList = { status: 'reading' } | { status: 'unread' } | { status: 'read'; rows: readonly ServiceRow[] };

type Services = readonly { id: string; name: string }[];

/** The services an import can use on this computer, or why there are none; only `none` means none is connected. */
export type UsableServices =
  | { kind: 'usable'; services: Services }
  | { kind: 'reading' | 'unread' | 'none' }
  | { kind: 'waiting' | 'off'; services: Services };

export function usableServices(list: ServiceList): UsableServices {
  if (list.status !== 'read') return { kind: list.status };
  for (const [here, kind] of [['on', 'usable'], ['waiting', 'waiting'], ['off', 'off']] as const) {
    const services = list.rows.filter((row) => row.here === here);
    if (services.length > 0) return { kind, services };
  }
  return { kind: 'none' };
}
