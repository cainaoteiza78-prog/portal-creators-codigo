import { Construction, X } from 'lucide-react'
import {
  useEffect,
  useId,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'

// Componentes de interface do portal.

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function Card({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('rounded-lg border border-line bg-white p-4 shadow-soft', className)} {...rest}>
      {children}
    </div>
  )
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-title text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-caption text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-section text-ink">{children}</h2>
      {action}
    </div>
  )
}

export function Stat({
  label,
  value,
  hint,
  tone = 'default',
  size = 'md',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'brand' | 'accent'
  /** `sm`: para 3 cartões lado a lado no celular — valor menor, sem corte */
  size?: 'md' | 'sm'
}) {
  return (
    <div
      className={cx(
        'min-w-0 rounded-lg',
        size === 'md' ? 'p-4' : 'p-3',
        tone === 'default' && 'border border-line bg-white shadow-soft',
        tone === 'brand' && 'bg-brand text-white shadow-brand',
        tone === 'accent' && 'bg-accent-50 ring-1 ring-accent',
      )}
    >
      <p className={cx('truncate', size === 'md' ? 'text-caption' : 'text-micro', tone === 'brand' ? 'text-white/75' : 'text-muted')}>{label}</p>
      <p
        className={cx(
          'num mt-1 font-bold leading-tight',
          size === 'md' ? 'truncate text-xl' : 'text-base sm:text-lg',
          tone === 'accent' && 'text-accent-ink',
        )}
      >
        {value}
      </p>
      {hint && <p className={cx('mt-1 text-micro', tone === 'brand' ? 'text-white/70' : 'text-faint')}>{hint}</p>}
    </div>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent'
  size?: 'md' | 'sm' | 'lg'
  block?: boolean
}
export function Button({ variant = 'primary', size = 'md', block, className, type = 'button', ...rest }: BtnProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-bold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
        size === 'lg' && 'h-12 px-6 text-body',
        size === 'md' && 'h-11 px-5 text-caption',
        // no celular todo botão respeita o alvo de 44px; no computador pode ser menor
        size === 'sm' && 'h-11 px-4 text-micro sm:h-9 sm:px-3.5',
        variant === 'primary' && 'bg-brand text-white shadow-brand hover:bg-brand-2',
        variant === 'secondary' && 'border border-line bg-white text-brand hover:border-brand-100 hover:bg-brand-50',
        variant === 'ghost' && 'text-brand hover:bg-brand-50',
        variant === 'danger' && 'border border-danger/25 bg-white text-danger hover:bg-danger-50',
        variant === 'accent' && 'bg-accent text-brand-3 hover:bg-accent-2',
        block && 'w-full',
        className,
      )}
      {...rest}
    />
  )
}

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cx('grid size-11 place-items-center rounded-full text-muted transition hover:bg-brand-50 hover:text-brand', className)} {...rest}>
      {children}
    </button>
  )
}

const tones = {
  neutral: 'bg-surface text-muted ring-line',
  brand: 'bg-brand-50 text-brand ring-brand-100',
  success: 'bg-success-50 text-success ring-success/20',
  warning: 'bg-warning-50 text-warning ring-warning/20',
  danger: 'bg-danger-50 text-danger ring-danger/20',
  accent: 'bg-accent-50 text-accent-ink ring-accent',
}
export type Tone = keyof typeof tones
export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-micro font-semibold ring-1 ring-inset', tones[tone], className)}>{children}</span>
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-caption font-semibold text-ink">
        {label}
      </label>
      {children(id)}
      {error ? <p className="mt-1.5 text-micro text-danger">{error}</p> : hint && <p className="mt-1.5 text-micro text-muted">{hint}</p>}
    </div>
  )
}

const control =
  'block h-12 w-full rounded-md border border-line bg-white px-3.5 text-base text-ink outline-none transition placeholder:text-faint focus:border-brand focus:ring-3 focus:ring-brand/15 disabled:bg-surface disabled:text-faint'
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(control, className)} />
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(control, 'pr-9', className)} />
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cx(control, 'h-auto min-h-28 py-3 leading-relaxed', className)} />
)

/** Folha que sobe de baixo no celular e vira janela central no computador. */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', k)
      document.body.style.overflow = prev
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-brand-3/40 backdrop-blur-[2px] sm:items-center sm:p-6" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[92dvh] w-full flex-col rounded-t-[24px] bg-white shadow-card sm:max-w-lg sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-line sm:hidden" />
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-3 sm:pt-5">
          <h2 className="text-section">{title}</h2>
          <IconButton label="Fechar" onClick={onClose} className="-mr-2">
            <X size={20} />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
        {footer && <div className="pb-safe border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

/** Moldura dos itens em amarelo no plano: visível, ainda não funcional. */
export function Modelagem({ children, className, label = 'Em modelagem' }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div className={cx('modelagem rounded-lg bg-white p-4 pt-5', className)} aria-disabled>
      <span className="absolute -top-3 left-4 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-micro font-bold text-accent-ink">
        <Construction size={13} /> {label}
      </span>
      <div className="opacity-75">{children}</div>
    </div>
  )
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed border-line bg-white px-6 py-10 text-center">
      {icon && <div className="mb-3 grid size-12 place-items-center rounded-full bg-brand-50 text-brand">{icon}</div>}
      <p className="text-body font-semibold">{title}</p>
      {children && <p className="mt-1 text-caption text-muted">{children}</p>}
    </div>
  )
}

export function Progress({ value, tone = 'brand' }: { value: number; tone?: 'brand' | 'accent' }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-brand-50" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cx('h-full rounded-full', tone === 'brand' ? 'bg-gradient-to-r from-brand to-accent-2' : 'bg-accent-2')}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  )
}

/** Abas em pílula; rolam na horizontal se não couberem. */
export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; className?: string }) {
  return (
    <div className={cx('no-scrollbar -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0', className)}>
      <div className="inline-flex gap-1 rounded-full bg-brand-50 p-1" role="tablist">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={value === o.value}
            onClick={() => onChange(o.value)}
            className={cx(
              'h-11 whitespace-nowrap rounded-full px-4 text-caption font-semibold transition sm:h-9',
              value === o.value ? 'bg-white text-brand shadow-soft' : 'text-muted hover:text-brand',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function Notice({ tone = 'danger', children }: { tone?: 'danger' | 'success' | 'brand'; children: ReactNode }) {
  return (
    <p
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx(
        'rounded-md px-3.5 py-2.5 text-caption',
        tone === 'danger' && 'bg-danger-50 text-danger',
        tone === 'success' && 'bg-success-50 text-success',
        tone === 'brand' && 'bg-brand-50 text-brand',
      )}
    >
      {children}
    </p>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-md bg-line/70', className)} />
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  return (
    <span
      className={cx(
        'grid shrink-0 place-items-center rounded-full bg-accent-50 font-bold text-accent-ink ring-1 ring-accent',
        size === 'sm' && 'size-8 text-micro',
        size === 'md' && 'size-10 text-caption',
        size === 'lg' && 'size-14 text-body',
      )}
      aria-hidden
    >
      {initials}
    </span>
  )
}
