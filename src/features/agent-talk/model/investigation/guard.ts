export interface InvestigationSendGuard {
  runtimeId: string;
  revalidate: () => Promise<boolean>;
}
