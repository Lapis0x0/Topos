import {
  FileIcon,
  FileSpreadsheet,
  FileText,
  FolderClosedIcon,
  Globe,
  ImageIcon,
  LinkIcon,
  Presentation,
  Quote,
  TextSelect,
} from '../../../../platform/icons.tsx'

import { type Mentionable } from '../../../../types/mentionable.ts'

export const getMentionableIcon = (mentionable: Mentionable) => {
  switch (mentionable.type) {
    case 'file':
      return FileIcon
    case 'folder':
    case 'local-folder':
      return FolderClosedIcon
    case 'block':
      return TextSelect
    case 'assistant-quote':
      return Quote
    case 'url':
      return LinkIcon
    case 'web-selection':
      return Globe
    case 'image':
      return ImageIcon
    case 'pdf':
      return FileText
    case 'office':
      if (mentionable.kind === 'xlsx') return FileSpreadsheet
      if (mentionable.kind === 'pptx') return Presentation
      return FileText
    case 'text-attachment':
      return FileText
    default:
      return null
  }
}
