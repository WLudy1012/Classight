const labels: Record<string, [string, string]> = {
  'users.read': ['查看账号', 'View accounts'], 'users.manage': ['管理账号及其分组', 'Manage accounts and membership'],
  'roles.manage': ['管理权限组', 'Manage permission groups'], 'invites.manage': ['管理邀请码', 'Manage invitations'],
  'class.profile.write': ['编辑班级资料', 'Edit class profile'], 'class.members.manage': ['管理班级名册', 'Manage class roster'],
  'class.timeline.manage': ['管理时间线', 'Manage timeline'], 'content.manage': ['管理内容', 'Manage content'],
  'media.upload': ['上传媒体', 'Upload media'], 'site.settings.read': ['查看站点设置', 'Read site settings'],
  'site.settings.write': ['修改站点设置', 'Change site settings'], 'system.read': ['查看系统状态', 'View system status'],
  'system.manage': ['管理系统', 'Manage system'], 'audit.read': ['查看审计日志', 'View audit log'],
  'feedback.manage': ['处理成员反馈', 'Manage feedback'], 'blog.read': ['阅读博客', 'Read articles'],
  'blog.write': ['撰写与发布文章', 'Write and publish articles'], 'blog.comment': ['发表评论', 'Post comments'],
  'blog.moderate': ['管理文章和评论', 'Moderate articles and comments'], 'chat.read': ['阅读聊天记录', 'Read messages'],
  'chat.send': ['发送消息', 'Send messages'], 'chat.moderate': ['管理消息', 'Moderate messages'],
  'guess.play': ['参与猜方块和猜化学式', 'Play guessing games'], 'guess.bank.manage': ['管理默认和自定义题库', 'Manage default and custom question banks'],
  'chess.play': ['参与棋局', 'Play chess'], 'chess.review': ['复核对局', 'Review games'],
  'announcements.read': ['阅读公告', 'Read announcements'], 'announcements.manage': ['管理公告', 'Manage announcements'],
  'speech.participate': ['参与班会', 'Participate in meetings'], 'speech.manage': ['管理班会', 'Manage meetings'],
  'timetable.manage': ['管理课程表', 'Manage timetable'],
}

const categories = [
  { prefixes: ['users', 'roles', 'invites'], labels: ['账号与权限', 'Accounts and access'] },
  { prefixes: ['class', 'content', 'media'], labels: ['班级与资料', 'Class and content'] },
  { prefixes: ['site', 'system', 'audit', 'feedback'], labels: ['站点与运维', 'Site operations'] },
  { prefixes: ['blog'], labels: ['班级博客', 'Class blog'] }, { prefixes: ['chat'], labels: ['班级聊天', 'Class chat'] },
  { prefixes: ['guess'], labels: ['猜谜实验室', 'Guess Lab'] },
  { prefixes: ['chess'], labels: ['国际象棋', 'Chess'] }, { prefixes: ['announcements'], labels: ['公告栏', 'Noticeboard'] },
  { prefixes: ['speech'], labels: ['班会', 'Class meetings'] }, { prefixes: ['timetable'], labels: ['课程表', 'Timetable'] },
]

interface CatalogGroup<T> { module: string; permissions: { code: T; description?: string }[] }

export function permissionGroups<T extends string>(catalog: CatalogGroup<T>[], assigned: T[], english: boolean) {
  const groups = new Map<string, { code: T; label: string; available: boolean }[]>()
  const seen = new Set<T>()
  const lang = english ? 1 : 0
  for (const module of catalog) {
    for (const item of module.permissions) {
      if (seen.has(item.code)) continue
      seen.add(item.code)
      const category = categories.find(g => g.prefixes.includes(item.code.split('.')[0]!))
      const title = category?.labels[lang] ?? module.module
      const group = groups.get(title) ?? []
      group.push({ code: item.code, label: labels[item.code]?.[lang] ?? item.description ?? item.code, available: true })
      groups.set(title, group)
    }
  }
  const missing = assigned.filter(code => !seen.has(code))
  if (missing.length) groups.set(english ? 'Unloaded permissions' : '未加载的权限', missing.map(code => ({ code, label: code, available: false })))
  return Array.from(groups, ([title, items]) => ({ title, items: items.sort((a, b) => a.code.localeCompare(b.code)) }))
}
