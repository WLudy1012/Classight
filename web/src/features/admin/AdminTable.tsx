import type { ReactNode } from 'react'
import { BaseTable } from 'tdesign-react/es/table'
import { useMediaQuery } from '@/shared/hooks'

interface Column<T> {
  colKey: string
  title: string
  className?: string
  cell: (context: { row: T }) => ReactNode
}

export function AdminTable<T extends { id: string | number }>({ data, columns }: { data: T[]; columns: Column<T>[] }) {
  const compact = useMediaQuery('(max-width: 760px), (min-width: 901px) and (max-width: 1100px)')
  if (!compact) return <div className="table-wrap admin-data">
    <BaseTable<T> data={data} rowKey="id" hover tableLayout="auto" columns={columns} />
  </div>
  return <ul className="admin-records">
    {data.map(row => <li key={row.id}>
      <dl>{columns.map(column => <div key={column.colKey} data-field={column.colKey}>
        <dt>{column.title}</dt>
        <dd className={column.className}>{column.cell({ row })}</dd>
      </div>)}</dl>
    </li>)}
  </ul>
}
