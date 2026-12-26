import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi, authApi, isApiError, type Permission, type PermissionGroup, type Role, type UserSelf } from '@/shared/api'
import { useAuth } from '@/features/auth/store'
import { errorMessage, fieldErrors } from '@/shared/i18n'
import { Badge, Button, Checkbox, ConfirmDialog, Dialog, Field, Input, Select, StateView, toast } from '@/shared/ui'
import { PageHeader, QueryBoundary } from '../common'
import { permissionGroups } from '@/shared/permission-labels'
import './roles.css'

function useText() {
  const { i18n } = useTranslation()
  const english = i18n.language.startsWith('en')
  return { english, txt: (zh: string, en: string) => english ? en : zh }
}

function grantable(user: UserSelf | null, role: Role) {
  return !!user && role.permissions.every(code => user.permissions.includes(code))
    && (role.name !== 'SuperAdmin' || user.roles.includes('SuperAdmin'))
}

function GroupEditor({ role, roles, catalog, onSaved, onClose, onReload }: {
  role: Role | null; roles: Role[]; catalog: PermissionGroup[]; onSaved: (saved: Role) => void; onClose: () => void; onReload: () => void
}) {
  const { t } = useTranslation()
  const { english, txt } = useText()
  const user = useAuth(state => state.user)
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const [codes, setCodes] = useState<Permission[]>(role?.permissions ?? [])
  const [term, setTerm] = useState('')
  const known = new Set(catalog.flatMap(g => g.permissions.map(p => p.code)))
  const groups = permissionGroups(catalog, role?.permissions ?? [], english)
  const filter = term.trim().toLowerCase()
  const visible = groups.map(group => ({ ...group, items: group.items.filter(item =>
    [group.title, item.code, item.label].some(value => value.toLowerCase().includes(filter))) })).filter(group => group.items.length)
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), description: description.trim(), permissions: codes }
      return role ? adminApi.updateRole(role.id, { ...body, version: role.version }) : adminApi.createRole(body)
    },
    onSuccess: onSaved,
  })
  const set = (items: Permission[], add: boolean) => setCodes(old => add ? [...new Set([...old, ...items])] : old.filter(code => !items.includes(code)))
  const submit = (event: FormEvent) => { event.preventDefault(); if (name.trim() && !save.isPending) save.mutate() }
  const fields = fieldErrors(save.error)
  return <Dialog open size="lg" title={role ? txt('编辑权限组', 'Edit permission group') : txt('新建权限组', 'Create permission group')}
    onClose={() => { if (!save.isPending) onClose() }} footer={<>
      <Button variant="ghost" onClick={onClose} disabled={save.isPending}>{t('common.cancel')}</Button>
      <Button type="submit" form="role-form" variant="primary" loading={save.isPending} disabled={!name.trim()}>{t('common.save')}</Button>
    </>}>
    <form id="role-form" className="form-stack" onSubmit={submit}>
      <div className="grid-2"><Field label={txt('组名', 'Group name')} error={fields.name}>
        <Input value={name} maxLength={64} disabled={role?.builtIn} required autoFocus={!role?.builtIn} onChange={e => setName(e.target.value)} />
      </Field><Field label={t('admin.roles.description')}><Input value={description} onChange={e => setDescription(e.target.value)} /></Field></div>
      {!role && <Field label={txt('从现有组复制权限', 'Copy permissions from group')}><Select defaultValue="" onChange={e => {
        const source = roles.find(item => item.id === e.target.value)
        setCodes(source ? source.permissions.filter(code => known.has(code)) : [])
      }}><option value="">{txt('空白权限组', 'Empty group')}</option>
        {roles.filter(item => grantable(user, item)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Select></Field>}
      <Field label={txt('查找权限', 'Find permissions')}><Input type="search" value={term} onChange={e => setTerm(e.target.value)} placeholder={txt('名称、模块或权限码', 'Name, module or permission code')} /></Field>
      <p className="muted" aria-live="polite">{txt('已选权限', 'Selected permissions')} · {codes.length}</p>
      {visible.map(group => {
        const editable = group.items.filter(item => user?.permissions.includes(item.code) && item.available).map(item => item.code)
        const all = editable.every(code => codes.includes(code))
        return <fieldset key={group.title} className="role-permissions"><legend>{group.title}</legend>
          {!!editable.length && <Button size="sm" variant="ghost" onClick={() => set(editable, !all)}>{all ? txt('取消本组显示项', 'Clear visible') : txt('选择本组显示项', 'Select visible')}</Button>}
          <div className="perm-list">{group.items.map(item => <Checkbox key={item.code} label={<span className="role-permission-label">
            <strong>{item.label}</strong>{item.label !== item.code && <small>{item.code}</small>}
          </span>} checked={codes.includes(item.code)} disabled={!user?.permissions.includes(item.code)} onChange={e => set([item.code], e.target.checked)} />)}</div>
        </fieldset>
      })}
      {!visible.length && <p>{txt('未找到匹配权限', 'No matching permissions')}</p>}
      {save.error && <p className="form-error" role="alert">{errorMessage(save.error)}</p>}
      {isApiError(save.error) && save.error.code === 'resource.version_mismatch' &&
        <Button onClick={onReload}>{txt('载入最新权限组', 'Load latest group')}</Button>}
    </form>
  </Dialog>
}

export default function RolesAdmin() {
  const { t } = useTranslation()
  const { english, txt } = useText()
  const user = useAuth(state => state.user)
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: adminApi.roles })
  const perms = useQuery({ queryKey: ['admin', 'permissions'], queryFn: adminApi.permissions })
  const [selectedId, select] = useState('')
  const [search, setSearch] = useState('')
  const [edit, setEdit] = useState<Role | null | undefined>()
  const [deleting, setDeleting] = useState<Role>()
  const groups = roles.data ?? []
  const matches = groups.filter(group => [group.name, group.description].some(value => value.toLowerCase().includes(search.trim().toLowerCase())))
  const selected = matches.find(group => group.id === selectedId) ?? matches[0]
  const editable = selected && selected.name !== 'SuperAdmin' && grantable(user, selected)
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'roles'] })
    void qc.invalidateQueries({ queryKey: ['admin', 'assignable-roles'] })
    void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
  }
  const remove = useMutation({
    mutationFn: (group: Role) => adminApi.deleteRole(group.id, group.version),
    onSuccess: () => { setDeleting(undefined); refresh() },
    onError: error => { setDeleting(undefined); refresh(); toast.error(errorMessage(error)) },
  })
  const saved = (group: Role) => {
    qc.setQueryData<Role[]>(['admin', 'roles'], old => [...(old ?? []).filter(r => r.id !== group.id), group].sort((a,b) => a.name.localeCompare(b.name)))
    refresh()
    if (edit && user?.roles.includes(edit.name)) void authApi.me().then(me => useAuth.getState().setUser(me)).catch(() => {})
    setSearch(''); select(group.id); setEdit(undefined); toast.success(t('admin.roles.saved'))
  }
  return <div className="page"><PageHeader title={txt('权限组', 'Permission groups')}
    actions={<Button variant="primary" icon="plus" onClick={() => setEdit(null)}>{txt('新建权限组', 'Create group')}</Button>} />
    <QueryBoundary pending={roles.isPending || perms.isPending} error={roles.error ?? perms.error} onRetry={() => { void roles.refetch(); void perms.refetch() }}>
      <div className="split"><aside className="rolelist">
        <Input type="search" value={search} onChange={e => setSearch(e.target.value)} aria-label={txt('搜索权限组', 'Search groups')} placeholder={txt('搜索权限组', 'Search groups')} />
        {matches.map(group => <button key={group.id} aria-current={selected?.id === group.id} onClick={() => select(group.id)}>
          <span>{group.name}</span>{group.builtIn && <Badge>{t('admin.roles.builtIn')}</Badge>}</button>)}
      </aside>{selected ? <section aria-label={selected.name}>
        <div className="row-between"><div><h2>{selected.name}</h2>{selected.description && selected.description !== selected.name && <p className="muted">{selected.description}</p>}</div>
          {editable && <div className="row-gap"><Button size="sm" icon="edit" onClick={() => setEdit(selected)}>{t('common.edit')}</Button>
            {!selected.builtIn && <Button size="sm" variant="danger" icon="trash" onClick={() => setDeleting(selected)}>{t('common.delete')}</Button>}</div>}</div>
        <p className="role-summary muted">{txt('授予的权限', 'Granted permissions')} · {selected.permissions.length}
          {!editable && ' · ' + txt('只读', 'Read only')}</p>
        {permissionGroups(perms.data ?? [], selected.permissions, english).map(group => {
          const granted = group.items.filter(item => selected.permissions.includes(item.code))
          return granted.length > 0 && <div className="role-summary-group" key={group.title}><h3>{group.title}</h3>
            <ul>{granted.map(item => <li key={item.code}><span>{item.label}</span><code>{item.code}</code></li>)}</ul></div>
        })}
      </section> : <StateView icon="search" title={txt('未找到匹配的权限组', 'No matching groups')} />}</div>
    </QueryBoundary>
    {edit !== undefined && perms.data && <GroupEditor key={`${edit?.id}-${edit?.version}`} role={edit} roles={groups} catalog={perms.data} onSaved={saved}
      onClose={() => setEdit(undefined)} onReload={async () => {
        const result = await roles.refetch()
        if (result.error) toast.error(errorMessage(result.error))
        else setEdit(result.data?.find(group => group.id === edit?.id))
      }} />}
    <ConfirmDialog open={!!deleting} danger title={t('admin.roles.deleteTitle')} body={deleting && t('admin.roles.deleteBody', { name: deleting.name })}
      confirmLabel={t('common.delete')} loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting)} onClose={() => setDeleting(undefined)} />
  </div>
}
