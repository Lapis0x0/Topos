/**
 * Shared controls for every Topos client plugin. Controls carry no text of
 * their own: callers pass every label, already translated. Import
 * `@topos/ui/styles.css` once, before any other stylesheet.
 */
export { Button, IconButton, cx, type ButtonProps, type IconButtonProps } from './Button.tsx'
export { Card, type CardProps } from './Card.tsx'
export { Dialog, type DialogProps } from './Dialog.tsx'
export {
  Kbd,
  SearchField,
  SegmentedControl,
  Switch,
  TextField,
  type SearchFieldProps,
  type SegmentedControlProps,
  type SegmentedOption,
  type SwitchProps,
  type TextFieldProps,
} from './Field.tsx'
export { Chevron, Spinner } from './Indicator.tsx'
export { Icon, iconNames, iconPath, type IconName, type IconProps, type IconSource } from './Icon.tsx'
export { enterTopLayer, layerRoot, topModal, useLayer, useModal, useTopModal, type Anchor } from './layer.ts'
export { Logo, LOGO_CARDS } from './Logo.tsx'
export { Menu, type MenuEntry, type MenuProps } from './Menu.tsx'
export {
  liftDragImage,
  motion,
  slideFrom,
  springAt,
  useExitAnimation,
  useFlip,
  type ExitOptions,
  type FlipOptions,
  type Motion,
  type MotionSize,
  type SpringState,
} from './motion.ts'
export { Ref, type RefProps } from './Ref.tsx'
export { Decoration, Row, type DotColor, type RowDecoration, type RowLeading, type RowProps, type RowTrailing } from './Row.tsx'
export { EmptyState, Section, type EmptyStateProps, type SectionProps } from './Section.tsx'
export {
  Field,
  FormError,
  ListRow,
  NewTile,
  NumberField,
  Select,
  SettingCard,
  SettingRow,
  TextArea,
  useDraft,
  type ListRowProps,
  type SelectOption,
  type TextAreaProps,
} from './Settings.tsx'
export { Tooltip, TooltipBubble, TOOLTIP_DELAY, type TooltipProps } from './Tooltip.tsx'

/**
 * The cascade layers of Topos stylesheets, weakest first, as `styles.css`
 * declares them. A stylesheet puts its rules in one of these with
 * `@layer <name> { … }`; user CSS snippets stay unlayered so they win.
 */
export const LAYER_ORDER = ['reset', 'tokens', 'controls', 'views', 'theme'] as const

export type Layer = (typeof LAYER_ORDER)[number]
