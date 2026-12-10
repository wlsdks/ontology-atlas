import { HourTrace } from '@/shared/ui/measure';

/** The computer's last hour of cores in use against its cores; empty until the page keeps an hour. */
export function ComputerTrace({ coreCount }: { coreCount: number | null }) {
  return <HourTrace capacity={coreCount} />;
}
