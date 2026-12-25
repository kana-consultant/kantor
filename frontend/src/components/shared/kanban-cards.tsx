import { useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Pencil, Plus, Trash2 } from "lucide-react";

import { PermissionGate } from "@/components/shared/permission-gate";
import { ProtectedAvatar } from "@/components/shared/protected-avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatCalendarDate } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import type { DragColumnData, DragTaskData } from "@/components/shared/kanban-dnd";
import type {
	KanbanColumn,
	KanbanTaskListItem,
} from "@/types/kanban";
import type { ProjectPriority } from "@/types/project";

export interface KanbanColumnCardProps {
	column: KanbanColumn;
	tasks: KanbanTaskListItem[];
	totalTasks: number;
	hasMore: boolean;
	isLoadingTasks: boolean;
	isFetchingMore: boolean;
	onLoadMore: () => void;
	quickDraft: string;
	onQuickDraftChange: (value: string) => void;
	onQuickAdd: () => void;
	onTaskClick: (task: KanbanTaskListItem) => void;
	onTaskCreate: () => void;
	onEditColumn: () => void;
	onDeleteColumn: () => void;
}

export function KanbanColumnCard(props: KanbanColumnCardProps) {
	const sortable = useSortable({
		id: props.column.id,
		data: { type: "column", column: props.column } satisfies DragColumnData,
	});
	const droppable = useDroppable({
		id: `column-drop-${props.column.id}`,
		data: { type: "column", column: props.column } satisfies DragColumnData,
	});
	const style = {
		transform: CSS.Transform.toString(sortable.transform),
		transition: sortable.transition,
	};

	return (
		<div
			className="w-[min(82vw,288px)] shrink-0 md:w-[288px]"
			ref={sortable.setNodeRef}
			style={style}>
			<div
				className={cn(
					"flex h-full min-h-[420px] flex-col rounded-xl border border-transparent bg-surface-muted p-2 transition-colors duration-150",
					sortable.isDragging && "opacity-60",
					droppable.isOver && "border-ops/50 bg-ops-light",
				)}
				ref={droppable.setNodeRef}>
				<div className="flex min-h-9 items-center justify-between gap-1">
					<div className="flex min-w-0 items-center gap-2">
						<button
							{...sortable.attributes}
							{...sortable.listeners}
							aria-label={`Geser kolom ${props.column.name}`}
							className="-mr-1 flex h-8 w-6 shrink-0 cursor-grab items-center justify-center rounded-md text-text-tertiary transition-colors hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none active:cursor-grabbing"
							title="Geser kolom"
							type="button">
							<GripVertical className="h-4 w-4" />
						</button>
						<span
							aria-hidden="true"
							className="h-2 w-2 shrink-0 rounded-full"
							style={{ backgroundColor: props.column.color ?? "#94A3B8" }}
						/>
						<h3
							className="truncate text-sm font-semibold text-text-primary"
							title={props.column.name}>
							{props.column.name}
						</h3>
						<span className="text-sm tabular-nums text-text-secondary">
							{props.totalTasks}
							<span className="sr-only"> task</span>
						</span>
					</div>

					<PermissionGate permission={permissions.operationalColumnManage}>
						<div className="flex shrink-0">
							<Button
								aria-label={`Edit kolom ${props.column.name}`}
								className="h-8 w-8 text-text-tertiary hover:text-text-primary"
								onClick={props.onEditColumn}
								size="icon"
								title="Edit kolom"
								type="button"
								variant="ghost">
								<Pencil className="h-4 w-4" />
							</Button>
							<Button
								aria-label={`Hapus kolom ${props.column.name}`}
								className="h-8 w-8 text-text-tertiary hover:text-error"
								onClick={props.onDeleteColumn}
								size="icon"
								title="Hapus kolom"
								type="button"
								variant="ghost">
								<Trash2 className="h-4 w-4" />
							</Button>
						</div>
					</PermissionGate>
				</div>

				<div
					className="mt-1 max-h-[max(460px,60dvh)] flex-1 space-y-2 overflow-y-auto"
					onScroll={(event) => {
						const el = event.currentTarget;
						if (
							props.hasMore &&
							!props.isFetchingMore &&
							el.scrollHeight - el.scrollTop - el.clientHeight < 120
						) {
							props.onLoadMore();
						}
					}}>
					<SortableContext
						items={props.tasks.map((task) => task.id)}
						strategy={verticalListSortingStrategy}>
						{props.tasks.map((task) => (
							<KanbanTaskCard
								key={task.id}
								onClick={() => props.onTaskClick(task)}
								task={task}
							/>
						))}
					</SortableContext>

					{props.tasks.length === 0 && !props.isLoadingTasks ? (
						<p className="px-2 py-8 text-center text-sm text-text-secondary">
							Belum ada task di kolom ini
						</p>
					) : null}

					{props.isLoadingTasks || props.isFetchingMore ? (
						<p className="py-3 text-center text-xs font-medium text-text-tertiary">
							Memuat task...
						</p>
					) : null}
				</div>

				<PermissionGate permission={permissions.operationalTaskCreate}>
					<form
						className="mt-2 space-y-1"
						onSubmit={(event) => {
							event.preventDefault();
							props.onQuickAdd();
						}}>
						<div className="flex gap-1.5">
							<Input
								aria-label={`Task baru di ${props.column.name}`}
								onChange={(event) => props.onQuickDraftChange(event.target.value)}
								placeholder="Tambahkan task cepat"
								value={props.quickDraft}
							/>
							<Button
								aria-label="Tambah cepat"
								className="shrink-0"
								size="icon"
								title="Tambah cepat"
								type="submit"
								variant="outline">
								<Plus className="h-4 w-4" />
							</Button>
						</div>
						<Button
							className="w-full"
							onClick={props.onTaskCreate}
							size="sm"
							type="button"
							variant="ghost">
							Form lengkap
						</Button>
					</form>
				</PermissionGate>
			</div>
		</div>
	);
}

export function KanbanTaskCard({
	task,
	onClick,
}: {
	task: KanbanTaskListItem;
	onClick: () => void;
}) {
	const sortable = useSortable({
		id: task.id,
		data: { type: "task", task } satisfies DragTaskData,
	});
	const style = {
		transform: CSS.Transform.toString(sortable.transform),
		transition: sortable.transition,
	};

	return (
		<div
			ref={sortable.setNodeRef}
			style={style}>
			<Card
				className={cn(
					"cursor-pointer p-3 shadow-xs transition-colors duration-150 hover:border-border-strong",
					sortable.isDragging && "opacity-50",
				)}
				onClick={onClick}>
				<div className="flex items-start justify-between gap-2">
					<h4 className="min-w-0 break-words text-sm font-semibold leading-snug text-text-primary">
						{task.title}
					</h4>
					<button
						{...sortable.attributes}
						{...sortable.listeners}
						aria-label={`Pindahkan task ${task.title}`}
						className="-mr-1.5 -mt-1 flex h-7 w-6 shrink-0 cursor-grab items-center justify-center rounded-md text-text-tertiary transition-colors hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none active:cursor-grabbing"
						onClick={(event) => event.stopPropagation()}
						title="Pindahkan task"
						type="button">
						<GripVertical className="h-4 w-4" />
					</button>
				</div>

				{task.description ? (
					<p className="mt-1 line-clamp-2 text-xs leading-relaxed text-text-secondary">
						{task.description}
					</p>
				) : null}

				<div className="mt-2 flex flex-wrap items-center gap-1.5">
					<PriorityBadge priority={task.priority} />
					{task.label ? (
						<span className="rounded-full border border-border bg-surface-muted px-2 py-0.5 text-xs font-medium text-text-primary">
							{task.label}
						</span>
					) : null}
					{task.assigned_via === "auto" ? (
						<span className="text-xs text-text-secondary">otomatis</span>
					) : null}
				</div>

				<div className="mt-2.5 flex items-center justify-between gap-3 text-xs text-text-secondary">
					<div className="flex min-w-0 items-center gap-1.5">
						<ProtectedAvatar
							alt={task.assignee_name ?? ""}
							avatarUrl={task.avatar_url}
							className="h-5 w-5"
							iconClassName="h-3 w-3"
						/>
						<span className="truncate">{task.assignee_name ?? "Belum ada PIC"}</span>
					</div>
					<span className="shrink-0">
						{task.due_date ? formatCalendarDate(task.due_date) : "Tanpa deadline"}
					</span>
				</div>
			</Card>
		</div>
	);
}

export function TaskOverlay({ task }: { task: KanbanTaskListItem }) {
	return (
		<div className="w-[min(82vw,288px)] md:w-[288px]">
			<Card className="border-ops p-3 shadow-lg">
				<PriorityBadge priority={task.priority} />
				<p className="mt-2 text-sm font-semibold text-text-primary leading-tight">
					{task.title}
				</p>
			</Card>
		</div>
	);
}

export function ColumnOverlay({
	column,
	taskCount,
}: {
	column: KanbanColumn;
	taskCount: number;
}) {
	return (
		<div className="w-[min(82vw,288px)] md:w-[288px]">
			<Card className="border-ops p-3 shadow-lg">
				<div className="flex items-center gap-2">
					<span
						className="h-2 w-2 rounded-full"
						style={{ backgroundColor: column.color ?? "#94A3B8" }}
					/>
					<p className="text-sm font-semibold text-text-primary">
						{column.name}
					</p>
				</div>
				<p className="mt-1 text-xs font-medium text-text-tertiary">
					{taskCount} tasks
				</p>
			</Card>
		</div>
	);
}

function PriorityBadge({ priority }: { priority: ProjectPriority }) {
	const tone =
		priority === "critical"
			? "bg-priority-critical-bg text-priority-critical"
			: priority === "high"
				? "bg-priority-high-bg text-priority-high"
				: priority === "medium"
					? "bg-priority-medium-bg text-priority-medium"
					: "bg-surface-muted text-text-secondary border border-border";
	const label =
		priority === "critical"
			? "kritis"
			: priority === "high"
				? "tinggi"
				: priority === "medium"
					? "medium"
					: "rendah";

	return (
		<span
			className={cn(
				"rounded-md px-2 py-0.5 text-xs font-medium",
				tone,
			)}>
			{label}
		</span>
	);
}
