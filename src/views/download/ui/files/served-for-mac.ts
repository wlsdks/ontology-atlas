import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import styles from './served-for-mac.module.css';

/** The class of whatever is only true of the Mac while the page still shows what was served to everyone. */
export const useServedForMac = (): string | undefined => (useHydrated() ? undefined : styles.file);
