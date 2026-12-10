export function DetailSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-none flex-col gap-1.5 px-4 pt-5 pb-4">
      <h3 className="text-label leading-label text-[color:var(--color-text-tertiary)]">{label}</h3>
      {children}
    </section>
  );
}
