/** Círculo girando pequeno (carregamentos). Parado com "reduzir movimento" do sistema. */
export function Spinner({ label = 'Carregando' }: { label?: string }) {
  return (
    <span
      role="status"
      aria-label={label}
      className="inline-block size-3 shrink-0 rounded-full border-2 border-white/15 border-t-sky-400 motion-safe:animate-spin"
    />
  )
}
