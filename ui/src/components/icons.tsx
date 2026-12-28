import * as shapes from "@hugeicons/core-free-icons"
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react"
import type { ComponentType } from "react"

type Props = { className?: string; "aria-hidden"?: boolean | "true" }
export type Icon = ComponentType<Props>

const icon = (shape: IconSvgElement): Icon =>
  function HugeIcon(props) {
    return (
      <HugeiconsIcon
        icon={shape}
        size={16}
        strokeWidth={1.75}
        aria-hidden
        {...props}
      />
    )
  }

export const AppWindowIcon = icon(shapes.AppWindowIcon)
export const ArrowDownIcon = icon(shapes.ArrowDown02Icon)
export const ArrowLeftIcon = icon(shapes.ArrowLeft02Icon)
export const ArrowRightIcon = icon(shapes.ArrowRight02Icon)
export const ArrowUpIcon = icon(shapes.ArrowUp02Icon)
export const ArrowUpRightIcon = icon(shapes.ArrowUpRight01Icon)
export const BookMarkedIcon = icon(shapes.BookBookmark01Icon)
export const BoxIcon = icon(shapes.PackageIcon)
export const CableIcon = icon(shapes.CableIcon)
export const CalendarClockIcon = icon(shapes.CalendarClockIcon)
export const ChartAreaIcon = icon(shapes.AnalyticsUpIcon)
export const CheckIcon = icon(shapes.Tick02Icon)
export const ChevronDownIcon = icon(shapes.ArrowDown01Icon)
export const ChevronRightIcon = icon(shapes.ArrowRight01Icon)
export const ChevronUpIcon = icon(shapes.ArrowUp01Icon)
export const CircleCheckIcon = icon(shapes.CheckmarkCircle02Icon)
export const CopyIcon = icon(shapes.Copy01Icon)
export const DownloadIcon = icon(shapes.Download04Icon)
export const EthernetIcon = icon(shapes.EthernetPortIcon)
export const EyeIcon = icon(shapes.ViewIcon)
export const EyeOffIcon = icon(shapes.ViewOffSlashIcon)
export const ExpandIcon = icon(shapes.ArrowExpandDiagonal01Icon)
export const FilesIcon = icon(shapes.Files01Icon)
export const GlobeIcon = icon(shapes.Globe02Icon)
export const GripVerticalIcon = icon(shapes.DragDropVerticalIcon)
export const HistoryIcon = icon(shapes.WorkHistoryIcon)
export const InfoIcon = icon(shapes.InformationCircleIcon)
export const KeyRoundIcon = icon(shapes.Key01Icon)
export const LayersIcon = icon(shapes.Layers01Icon)
export const LibraryIcon = icon(shapes.LibraryIcon)
export const ListIcon = icon(shapes.ListViewIcon)
export const ListOrderedIcon = icon(shapes.ListOrderedIcon)
export const Loader2Icon = icon(shapes.Loading03Icon)
export const LockIcon = icon(shapes.SquareLock02Icon)
export const LogOutIcon = icon(shapes.Logout03Icon)
export const LogsIcon = icon(shapes.LogsIcon)
export const MonitorSmartphoneIcon = icon(shapes.LaptopPhoneSyncIcon)
export const MonitorIcon = icon(shapes.ComputerIcon)
export const MoonIcon = icon(shapes.Moon02Icon)
export const MoreHorizontalIcon = icon(shapes.MoreHorizontalIcon)
export const NetworkIcon = icon(shapes.HierarchyIcon)
export const OctagonXIcon = icon(shapes.CancelCircleIcon)
export const PinIcon = icon(shapes.PinIcon)
export const MinusIcon = icon(shapes.MinusSignIcon)
export const ShareIcon = icon(shapes.ArrowDataTransferHorizontalIcon)
export const PlusIcon = icon(shapes.Add01Icon)
export const PowerIcon = icon(shapes.PowerIcon)
export const PlayIcon = icon(shapes.PlayIcon)
export const PhoneIcon = icon(shapes.SmartPhone01Icon)
export const ComputerIcon = icon(shapes.ComputerIcon)
export const TvIcon = icon(shapes.Tv01Icon)
export const ConsoleIcon = icon(shapes.GameController03Icon)
export const HomeDeviceIcon = icon(shapes.SmartIcon)
export const UnknownIcon = icon(shapes.HelpCircleIcon)
export const RenameIcon = icon(shapes.PencilEdit02Icon)
export const BellIcon = icon(shapes.Notification02Icon)
export const FilterIcon = icon(shapes.FilterHorizontalIcon)
export const BlockIcon = icon(shapes.UnavailableIcon)
export const PauseIcon = icon(shapes.PauseIcon)
export const WifiGoodIcon = icon(shapes.Wifi01Icon)
export const WifiLowIcon = icon(shapes.WifiLowSignalIcon)
export const WifiOffIcon = icon(shapes.WifiOff01Icon)
export const UploadIcon = icon(shapes.CloudUploadIcon)
export const CloudDownIcon = icon(shapes.CloudDownloadIcon)
export const ServerDownIcon = icon(shapes.ServerOffIcon)
export const RestartIcon = icon(shapes.ReloadIcon)
export const RouterIcon = icon(shapes.Router01Icon)
export const ScrollTextIcon = icon(shapes.ScrollIcon)
export const SearchIcon = icon(shapes.Search01Icon)
export const ServerIcon = icon(shapes.ServerStack01Icon)
export const SettingsIcon = icon(shapes.Settings02Icon)
export const ShieldIcon = icon(shapes.Shield01Icon)
export const SunIcon = icon(shapes.Sun03Icon)
export const TriangleAlertIcon = icon(shapes.Alert02Icon)
export const UsersIcon = icon(shapes.UserGroupIcon)
export const WorkflowIcon = icon(shapes.WorkflowSquare01Icon)
export const WrenchIcon = icon(shapes.Wrench01Icon)
export const XIcon = icon(shapes.Cancel01Icon)
export const ZapIcon = icon(shapes.FlashIcon)
