import type { SVGProps } from 'react'
import { chatIconPath, type ChatIconName } from './icon-paths.ts'

export interface ChatIconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  size?: number
}

/** One icon of the chat, drawn in the current text color. */
export function ChatIcon({ name, size = 24, strokeWidth, className, ...props }: ChatIconProps & { name: ChatIconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth ?? (name === 'more-horizontal' || name === 'ellipsis' ? 3 : 2)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
      className={className ? `topos-icon ${className}` : 'topos-icon'}
    >
      <path d={chatIconPath(name)} />
    </svg>
  )
}

const icon = (name: ChatIconName) =>
  function Icon(props: ChatIconProps) {
    return <ChatIcon name={name} {...props} />
  }

export type LucideIcon = ReturnType<typeof icon>

export const ArrowDown = icon('arrow-down')
export const ArrowRight = icon('arrow-right')
export const ArrowUp = icon('arrow-up')
export const Ban = icon('ban')
export const Blocks = icon('blocks')
export const Bot = icon('bot')
export const Brain = icon('brain')
export const Check = icon('check')
export const ChevronDown = icon('chevron-down')
export const ChevronRight = icon('chevron-right')
export const ChevronUp = icon('chevron-up')
export const Circle = icon('circle')
export const CircleAlert = icon('circle-alert')
export const Clock = icon('clock')
export const Coins = icon('coins')
export const CopyIcon = icon('copy')
export const CornerDownLeft = icon('corner-down-left')
export const Ellipsis = icon('ellipsis')
export const Eye = icon('eye')
export const FilePlus2 = icon('file-plus-2')
export const Download = icon('download')
export const FileText = icon('file-text')
export const Folder = icon('folder')
export const FolderInput = icon('folder-input')
export const Globe = icon('globe')
export const ListTodo = icon('list-todo')
export const Loader2 = icon('loader-2')
export const MessageCircle = icon('message-circle')
export const MessageCircleQuestion = icon('message-circle-question')
export const Minimize2 = icon('minimize-2')
export const Minus = icon('minus')
export const MoreHorizontal = icon('more-horizontal')
export const PanelLeft = icon('panel-left')
export const Pencil = icon('pencil')
export const Play = icon('play')
export const Plug = icon('plug')
export const Plus = icon('plus')
export const Quote = icon('quote')
export const RotateCcw = icon('rotate-ccw')
export const Scan = icon('scan')
export const Search = icon('search')
export const Settings = icon('settings')
export const Settings2 = icon('settings-2')
export const Sparkles = icon('sparkles')
export const Square = icon('square')
export const SquarePen = icon('square-pen')
export const SquareTerminal = icon('square-terminal')
export const Trash2 = icon('trash-2')
export const Undo2 = icon('undo-2')
export const Wrench = icon('wrench')
export const Zap = icon('zap')
export const X = icon('x')
export const History = icon('history')
export const Pin = icon('pin')
export const PinOff = icon('pin-off')
export const Import = icon('import')
export const ChevronLeft = icon('chevron-left')
export const InfinityIcon = icon('infinity')
export const MessageSquare = icon('message-square')
export const CheckSquare = icon('check-square')
export const FolderOutput = icon('folder-output')
export const FileSpreadsheet = icon('file-spreadsheet')
export const Presentation = icon('presentation')
export const TextSelect = icon('text-select')
export const TriangleAlert = icon('triangle-alert')
export const RefreshCw = icon('refresh-cw')
export const Unplug = icon('unplug')
export const Terminal = icon('terminal')
export const Paperclip = icon('paperclip')
export const Filter = icon('filter')
export const FolderOpen = icon('folder-open')
export const Target = icon('target')
export const Maximize2 = icon('maximize-2')
export const FileIcon = icon('file')
export const FolderClosedIcon = icon('folder')
export const ImageIcon = icon('image')
export const LinkIcon = icon('link')
export const ExternalLink = icon('external-link')
