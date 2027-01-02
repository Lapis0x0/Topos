/**
 * The control gallery: every shared control from @topos/ui in each of its
 * states, for checking them against the design canvas in both color schemes
 * (`node scripts/inspect.mjs --page gallery --scheme dark`). It is a
 * development page, not part of the app and not linked from it, so its text is
 * written in place rather than going through ctx.i18n.
 */
import '@topos/ui/styles.css'
import './gallery.css'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Button,
  Card,
  EmptyState,
  Icon,
  IconButton,
  Kbd,
  Menu,
  Ref,
  Row,
  Section,
  SegmentedControl,
  Switch,
  TextField,
  iconNames,
  type Anchor,
  type MenuEntry,
  type RowProps,
} from '@topos/ui'

const noop = () => {}

type Mode = 'live' | 'source' | 'read'

function Group({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className="topos-gallery-group" data-wide={wide || undefined}>
      <h2 className="topos-gallery-title">{title}</h2>
      {children}
    </section>
  )
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="topos-gallery-labeled">
      {children}
      <span className="topos-gallery-caption">{label}</span>
    </div>
  )
}

const rowStates: [string, string, Partial<RowProps>][] = [
  ['默认', '没有任何底色', {}],
  ['悬停', '4.5% 墨色底', { className: 'topos-gallery-hover' }],
  ['按下', '9% 墨色底，不缩放', { className: 'topos-gallery-pressed' }],
  ['当前', '加粗，图标变墨色', { current: true }],
  ['多选', '选中底，可以和当前同时出现', { selected: true, trailing: { kind: 'text', text: '已选 3 项' } }],
  ['键盘焦点', '墨色描边加暖灰光圈', { className: 'topos-gallery-focus' }],
  ['拖动中', '原位置留下 40% 的影子', { dragging: true }],
  ['拖放目标', '墨色内描边，松手就放进来', { dropTarget: true, title: '认知科学', leading: { kind: 'icon', icon: 'folder' } }],
  ['重命名中', '原地变成输入框，默认选中文件名', { editing: { label: '新名称', onCommit: noop, onCancel: noop } }],
  ['未解析', '链接指向还不存在的笔记', { unresolved: true, title: '元认知', trailing: { kind: 'text', text: '未创建' } }],
  ['加载中', '骨架，不转圈', { loading: true }],
  ['出错', '红色只出现在图标和原因上', { error: '无法读取' }],
]

function MenuDemo() {
  const target = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<Anchor | null>(null)
  useLayoutEffect(() => {
    const box = target.current!.getBoundingClientRect()
    setAt({ target: target.current, clientX: box.left, clientY: box.top })
  }, [])
  const entries: MenuEntry[] = [
    { id: 'tab', label: '在新标签页打开', icon: 'tab', hint: '⌘↵', run: noop },
    { id: 'split', label: '在右侧分屏打开', icon: 'split', hint: '⌘⌥↵', run: noop },
    { kind: 'separator' },
    { id: 'rename', label: '重命名', icon: 'rename', hint: 'F2', run: noop },
    { kind: 'separator' },
    { id: 'move', label: '移动到…', icon: 'move', run: noop },
    { id: 'bookmark', label: '加入书签', icon: 'bookmark', run: noop },
    { id: 'export', label: '导出为 PDF', icon: 'file', disabled: true, run: noop },
    { kind: 'separator' },
    { id: 'delete', label: '删除', icon: 'trash', hint: '⌫', danger: true, run: noop },
  ]
  return (
    <div ref={target} className="topos-gallery-menu-anchor">
      {at && <Menu label="间隔重复" entries={entries} at={at} onClose={noop} />}
    </div>
  )
}

function Gallery() {
  const [mode, setMode] = useState<Mode>('live')
  const [readable, setReadable] = useState(true)
  const [strict, setStrict] = useState(false)
  const [name, setName] = useState('')
  const [checked, setChecked] = useState(false)

  return (
    <main className="topos-gallery">
      <header className="topos-gallery-header">
        <h1>控件画廊</h1>
        <p>@topos/ui 里每个共享控件的各种状态。对照设计稿的「组件规范」「状态」「细节」画板。</p>
      </header>

      <Group title="按钮">
        <div className="topos-gallery-line">
          <Button variant="primary">新建笔记</Button>
          <Button>取消</Button>
          <Button variant="ghost">稍后再说</Button>
          <Button variant="danger">删除</Button>
          <Button variant="primary" disabled>
            保存
          </Button>
        </div>
        <div className="topos-gallery-line">
          <Button size="sm" icon="plus">
            新建
          </Button>
          <Button size="sm" variant="ghost">
            撤销
          </Button>
        </div>
        <div className="topos-gallery-line">
          <IconButton icon="new" label="新建笔记" hint="⌘N" />
          <IconButton icon="new" label="新建笔记（悬停）" className="topos-gallery-hover" />
          <IconButton icon="read" label="阅读视图" pressed />
          <IconButton icon="more" label="更多" size="sm" />
          <span className="topos-gallery-caption">图标按钮：默认、悬停、开启、小号</span>
        </div>
      </Group>

      <Group title="输入与选择">
        <TextField label="笔记名称" placeholder="未命名" value={name} onChange={setName} />
        <TextField label="移动到" value="学习/认知科学/间隔重复" onChange={noop} error="这个位置已有同名笔记" />
        <div className="topos-gallery-line">
          <SegmentedControl<Mode>
            label="显示方式"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'live', label: '实时预览' },
              { value: 'source', label: '源码' },
              { value: 'read', label: '阅读' },
            ]}
          />
          <Labeled label="开">
            <Switch label="可读行宽" checked={readable} onChange={setReadable} />
          </Labeled>
          <Labeled label="关">
            <Switch label="严格换行" checked={strict} onChange={setStrict} />
          </Labeled>
        </div>
        <div className="topos-gallery-line">
          <Kbd>⌘O</Kbd>
          <Kbd>⇧⌘F</Kbd>
          <span className="topos-tooltip topos-gallery-static">
            新建笔记<span className="topos-tooltip-hint">⌘N</span>
          </span>
          <span className="topos-gallery-caption">键位与提示（悬停 600 ms 后出现）</span>
        </div>
      </Group>

      <Group title="菜单">
        <MenuDemo />
      </Group>

      <Group title="条目的十二种状态" wide>
        <div className="topos-gallery-states">
          {rowStates.map(([state, note, props]) => (
            <div key={state} className="topos-gallery-state">
              <div className="topos-gallery-well">
                <Row title="间隔重复" leading={{ kind: 'icon', icon: 'note' }} {...props} />
              </div>
              <div className="topos-gallery-state-name">{state}</div>
              <div className="topos-gallery-caption">{note}</div>
            </div>
          ))}
        </div>
      </Group>

      <Group title="条目的部件">
        <div className="topos-gallery-well">
          <Row title="间隔重复" leading={{ kind: 'icon', icon: 'note' }} trailing={{ kind: 'text', text: '认知科学' }} />
          <Row
            title="给 FSRS 写对比实验"
            leading={{ kind: 'checkbox', checked, label: '完成', onToggle: setChecked }}
            trailing={{ kind: 'badge', text: '今天' }}
          />
          <Row
            title="整理第三章卡片"
            leading={{ kind: 'checkbox', checked: true, label: '完成', onToggle: noop }}
            trailing={{ kind: 'text', text: '昨天' }}
          />
          <Row title="#复习" leading={{ kind: 'dot', color: 'orange' }} trailing={{ kind: 'count', value: 18 }} />
          <Row
            title="主动回忆"
            leading={{ kind: 'icon', icon: 'note' }}
            decorations={[{ id: 'sync', label: '同步冲突', tone: 'danger' }]}
          />
        </div>
      </Group>

      <Group title="节">
        <div className="topos-gallery-well">
          <Section title="收藏" count={2}>
            <Row title="今日笔记" leading={{ kind: 'icon', icon: 'calendar' }} depth={1} />
            <Row title="学习系统" leading={{ kind: 'icon', icon: 'board' }} depth={1} />
          </Section>
          <Section title="全部" count={238}>
            <Row title="学习" leading={{ kind: 'icon', icon: 'folder' }} disclosure="open" />
            <Row title="认知科学" leading={{ kind: 'icon', icon: 'folder' }} disclosure="open" depth={1} />
            <Row title="间隔重复" leading={{ kind: 'icon', icon: 'note' }} depth={2} current />
            <Row title="阅读" leading={{ kind: 'icon', icon: 'folder' }} disclosure="closed" />
          </Section>
          <Section title="未链接的提及" count={2} defaultOpen={false}>
            <Row title="不会显示" />
          </Section>
        </div>
      </Group>

      <Group title="空、加载、出错、无结果" wide>
        <div className="topos-gallery-states">
          <div className="topos-gallery-well">
            <EmptyState icon="link" title="还没有笔记链接到这里" description="在别的笔记里写 [[间隔重复]]，它就会出现在这里" />
          </div>
          <div className="topos-gallery-well topos-gallery-skeletons">
            <Row title="" loading />
            <Row title="" loading />
            <Row title="" loading />
          </div>
          <div className="topos-gallery-well">
            <EmptyState
              icon="warning"
              tone="danger"
              title="索引读取失败"
              description=".topos/index 被别的程序占用了"
              action={{ label: '重试', run: noop }}
            />
          </div>
          <div className="topos-gallery-well">
            <EmptyState title="没有找到「复习」" description="去掉 tag:论文 有 14 处" action={{ label: '去掉筛选', run: noop }} />
          </div>
        </div>
      </Group>

      <Group title="卡片与引用">
        <div className="topos-gallery-stack">
          <p className="topos-gallery-prose">
            它和 <Ref title="主动回忆" /> 是一对，节奏参考 <Ref title="FSRS 算法" unresolved />
            ，录音见 <Ref title="访谈录音.m4a" icon="file" />。
          </p>
          <Card icon="note" title="主动回忆" onOpen={noop} expandLabel="展开全文" collapseLabel="收起">
            <p className="topos-gallery-prose">合上书，先写下记得的，再对照原文。和间隔重复一起用，效果最稳。</p>
          </Card>
          <Card icon="note" title="《认知天性》读书笔记" onOpen={noop} expandLabel="展开全文" collapseLabel="收起">
            {Array.from({ length: 14 }, (_, i) => (
              <p key={i} className="topos-gallery-prose">
                第 {i + 1} 段：检索练习比重读更能巩固记忆，间隔和穿插让练习更难，也更有效。
              </p>
            ))}
          </Card>
        </div>
      </Group>

      <Group title="对话框">
        <div className="topos-gallery-scrim">
          <div className="topos-dialog topos-gallery-static" role="dialog" aria-label="删除确认">
            <h2 className="topos-dialog-title">删除「间隔重复」？</h2>
            <div className="topos-dialog-body">有 4 篇笔记链接到它，删除后这些链接会失效。文件会移到系统回收站。</div>
            <div className="topos-dialog-actions">
              <Button>取消</Button>
              <Button variant="danger">删除</Button>
            </div>
          </div>
        </div>
      </Group>

      <Group title="图标" wide>
        <div className="topos-gallery-icons">
          {iconNames.map((name) => (
            <div key={name} className="topos-gallery-icon">
              <Icon icon={name} size={20} />
              <span>{name}</span>
            </div>
          ))}
        </div>
      </Group>
    </main>
  )
}

createRoot(document.getElementById('gallery')!).render(<Gallery />)
