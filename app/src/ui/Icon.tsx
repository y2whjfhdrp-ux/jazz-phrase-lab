// V2：アイコンの部品。アイコン集 Tabler Icons（MITライセンス、@tabler/icons-react）から、使うものだけをここで取り込む。
// 画面のファイルは <Icon name="play" /> のように名前で呼ぶだけにする（後でアイコン集を替えるときも、このファイルだけで済む）。
// アイコンは線で描く図形（SVGのpath）なので、iPadのSVGで記号の文字に色が付かない件（Phase 1 E2）には当たらない。
// ♯・♭・♮などの楽譜の記号は音楽の文字なので、アイコンにしない。
// アイコンは飾りとして読み上げから外す（aria-hidden）。アイコンだけのボタンには、ボタンの側に aria-label と title を付ける（app/docs/Design.md）。
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowLeft,
  IconArrowsDiff,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconClipboard,
  IconCloudCheck,
  IconCloudUpload,
  IconCopy,
  IconDeviceFloppy,
  IconDownload,
  IconFileImport,
  IconFilter,
  IconHeadphones,
  IconInfoCircle,
  IconLogin,
  IconLogout,
  IconMetronome,
  IconMinus,
  IconPencil,
  IconPiano,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRefresh,
  IconRepeat,
  IconRestore,
  IconSearch,
  IconSettings,
  IconTrash,
  IconTrashX,
  IconUpload,
  IconX,
  IconFileTypePdf,
  IconListCheck,
  IconSquare,
  IconSquareCheck,
  IconZoomIn,
  IconZoomOut,
  IconCircle,
  IconCircleHalf2,
  IconCircleFilled,
} from '@tabler/icons-react';

/** 名前 → アイコン。名前はアプリでの役目で付ける（アイコン集の名前ではなく） */
const ICONS = {
  back: IconArrowLeft,
  plus: IconPlus,
  import: IconFileImport,
  export: IconDownload,
  upload: IconUpload,
  trash: IconTrash,
  'trash-forever': IconTrashX,
  restore: IconRestore,
  settings: IconSettings,
  copy: IconCopy,
  paste: IconClipboard,
  search: IconSearch,
  filter: IconFilter,
  play: IconPlayerPlay,
  pause: IconPlayerPause,
  stop: IconPlayerStop,
  undo: IconArrowBackUp,
  redo: IconArrowForwardUp,
  save: IconDeviceFloppy,
  info: IconInfoCircle,
  loop: IconRepeat,
  metronome: IconMetronome,
  up: IconChevronUp,
  down: IconChevronDown,
  prev: IconChevronLeft,
  next: IconChevronRight,
  'sync-pending': IconCloudUpload,
  synced: IconCloudCheck,
  check: IconCheck,
  warning: IconAlertTriangle,
  conflict: IconArrowsDiff,
  refresh: IconRefresh,
  edit: IconPencil,
  practice: IconHeadphones,
  piano: IconPiano,
  minus: IconMinus,
  close: IconX,
  login: IconLogin,
  logout: IconLogout,
  'zoom-in': IconZoomIn,
  'zoom-out': IconZoomOut,
  /** PDFにする・PDFに保存（Phase 5 D1） */
  pdf: IconFileTypePdf,
  /** 一覧で選ぶ（Phase 5 D1） */
  select: IconListCheck,
  /** 選んだ・選んでいない（一覧の行） */
  checked: IconSquareCheck,
  unchecked: IconSquare,
  /** 習熟度：未習得（空の丸）・練習中（半分）・習得済み（塗り）。色だけに頼らず形で分ける（Phase 5 M1） */
  'mastery-none': IconCircle,
  'mastery-learning': IconCircleHalf2,
  'mastery-mastered': IconCircleFilled,
} as const;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export interface IconProps {
  name: IconName;
  /** 大きさ（px）。ふだんは18（ボタンの文字15pxに合う） */
  size?: number;
  className?: string;
}

export function Icon({ name, size = 18, className }: IconProps) {
  const C = ICONS[name];
  return <C size={size} stroke={2} aria-hidden="true" focusable="false" className={className ? `icon ${className}` : 'icon'} />;
}
