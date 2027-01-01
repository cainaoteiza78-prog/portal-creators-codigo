import { cx } from './ui'

/** Monograma "E" da marca + nome, como no cabeçalho da loja. */
export function Brand({ onDark = false, compact = false, className }: { onDark?: boolean; compact?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <img src="./logo.png" alt="" width={36} height={36} className="size-9 object-contain" />
      {!compact && (
        <span className={cx('leading-none', onDark ? 'text-white' : 'text-brand')}>
          <span className="block text-[0.9375rem] font-medium tracking-wide">Portal de Creators</span>
          <span className={cx('mt-1 block text-micro font-semibold uppercase tracking-[0.18em]', onDark ? 'text-accent' : 'text-accent-ink')}>Creators</span>
        </span>
      )}
    </span>
  )
}
