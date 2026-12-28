import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/** Tells Rust whether the panel under the menu-bar item may ask how much of their plans the agents have used. */
export async function setPlanUseRead(isOn: boolean): Promise<void> {
  await nativeInvoke()?.('plan_use_set_read', { isOn });
}
