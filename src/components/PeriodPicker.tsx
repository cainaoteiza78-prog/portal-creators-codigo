import { periodOptions } from '../data/calc'
import { Select } from './ui'

export function PeriodPicker({ value, onChange, onlyMonths = false }: { value: string; onChange: (v: string) => void; onlyMonths?: boolean }) {
  const options = periodOptions().filter((o) => !onlyMonths || /^\d{4}-\d{2}$/.test(o.value))
  return (
    <Select aria-label="Período" value={value} onChange={(e) => onChange(e.target.value)} className="h-11 w-auto min-w-44 rounded-full">
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  )
}
