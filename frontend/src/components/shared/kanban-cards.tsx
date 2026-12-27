import { useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Trash2 } from "lucide-react";

import { PermissionGate } from "@/components/shared/permission-gate";
import { ProtectedAvatar } from "@/components/shared/protected-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { gripListeners, holdListeners } from "@/hooks/use-board-sensors";
import { formatCalendarDate } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import type { DragColumnData, DragTaskData } from "@/components/shared/kanban-dnd";
import type {
	KanbanColumn,
	KanbanTaskListItem,
} from "@/types/kanban";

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
			className="w-[min(82vw,320px)] shrink-0 md:w-[320px]"
			ref={sortable.setNodeRef}
			style={style}>
			<div
				className={cn(
					"flex h-full min-h-[420px] flex-col rounded-2xl border border-border bg-surface p-3 shadow-card transition-colors duration-150 md:p-4",
					sortable.isDragging && "opacity-60",
					droppable.isOver && "border-ops/50 bg-ops-light",
				)}
				ref={droppable.setNodeRef}>
				<div className="flex items-center justify-between gap-2">
					<div className="flex min-w-0 items-center gap-2.5">
						<button
							{...sortable.attributes}
							{...gripListeners(sortable.listeners)}
							aria-label={`Geser kolom ${props.column.name}`}
							className="flex h-8 shrink-0 cursor-grab touch-none select-none items-center rounded-md border border-border bg-surface-muted px-2 text-[11px] font-bold uppercase tracking-[0.08em] text-text-secondary shadow-xs transition-colors hover:border-ops/40 hover:text-ops focus-visible:shadow-focus focus-visible:outline-none active:cursor-grabbing"
							type="button">
							Geser
						</button>
						<div className="min-w-0">
							<div className="flex items-center gap-2">
								<span
									aria-hidden="true"
									className="h-2.5 w-2.5 shrink-0 rounded-full"
									style={{ backgroundColor: props.column.color ?? "#94A3B8" }}
								/>
								<h3
									className="truncate text-sm font-semibold text-text-primary"
									title={props.column.name}>
									{props.column.name}
								</h3>
							</div>
							<p className="text-xs font-medium tabular-nums text-text-tertiary">{props.totalTasks} task</p>
						</div>
					</div>

					<PermissionGate permission={permissions.operationalColumnManage}>
						<div className="flex shrink-0 gap-1.5">
							<Button
								aria-label={`Edit kolom ${props.column.name}`}
								className="h-8 px-2.5 text-xs"
								onClick={props.onEditColumn}
								size="xs"
								type="button"
								variant="secondary">
								Edit
							</Button>
							<Button
								aria-label={`Hapus kolom ${props.column.name}`}
								className="h-8 w-8"
								onClick={props.onDeleteColumn}
								size="icon"
								title="Hapus kolom"
								type="button"
								variant="dangerSoft">
								<Trash2 className="h-4 w-4" />
							</Button>
						</div>
					</PermissionGate>
				</div>

				<div
					className="-mx-2 mt-3 max-h-[max(460px,60dvh)] flex-1 space-y-3 overflow-y-auto px-2 pb-4 pt-1"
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
						<p className="rounded-xl border border-dashed border-border-strong bg-surface-muted/50 px-4 py-8 text-center text-sm text-text-secondary">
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
						className="mt-2 space-y-3 rounded-xl border border-border bg-surface-muted p-3"
						onSubmit={(event) => {
							event.preventDefault();
							props.onQuickAdd();
						}}>
						<Input
							aria-label={`Task baru di ${props.column.name}`}
							onChange={(event) => props.onQuickDraftChange(event.target.value)}
							placeholder="Tambahkan task cepat"
							value={props.quickDraft}
						/>
						<div className="flex gap-2">
							<Button className="flex-1 px-3" size="sm" type="submit">
								Tambah cepat
							</Button>
							<Button
								className="flex-1 px-3"
								onClick={props.onTaskCreate}
								size="sm"
								type="button"
								variant="outline">
								Form lengkap
							</Button>
						</div>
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
					"cursor-pointer select-none rounded-xl border-transparent bg-surface p-4 shadow-task transition-shadow duration-150 hover:shadow-task-hover dark:bg-surface-muted",
					sortable.isDragging && "opacity-60 ring-2 ring-ops",
				)}
				{...holdListeners(sortable.listeners)}
				onClick={onClick}>
				<div className="flex items-start justify-between gap-3">
					<div className="min-w-0">
						<div className="mb-2 flex flex-wrap items-center gap-1.5">
							<StatusBadge status={task.priority} variant="priority" />
							{task.label ? (
								<span className="rounded-full border border-border bg-surface-muted px-2 py-0.5 dark:bg-surface text-xs font-semibold text-text-secondary">
									{task.label}
								</span>
							) : null}
							{task.assigned_via === "auto" ? (
								<span className="rounded-full border border-border bg-surface-muted px-2 py-0.5 dark:bg-surface text-xs font-semibold text-text-secondary">
									otomatis
								</span>
							) : null}
						</div>
						<h4 className="break-words text-sm font-semibold leading-snug text-text-primary">
							{task.title}
						</h4>
					</div>
					<button
						{...sortable.attributes}
						{...gripListeners(sortable.listeners)}
						aria-label={`Pindahkan task ${task.title}`}
						className="flex h-9 w-9 shrink-0 cursor-grab touch-none md:h-8 md:w-8 items-center justify-center rounded-lg border border-border bg-surface-muted text-text-tertiary dark:bg-surface transition-colors hover:border-ops/40 hover:bg-ops-light hover:text-ops focus-visible:shadow-focus focus-visible:outline-none active:cursor-grabbing"
						onClick={(event) => event.stopPropagation()}
						onTouchStart={(event) => event.stopPropagation()}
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

				<div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3 text-xs text-text-secondary">
					<div className="flex min-w-0 items-center gap-2 font-medium">
						<ProtectedAvatar
							alt={task.assignee_name ?? ""}
							avatarUrl={task.avatar_url}
							className="h-6 w-6"
							fallbackClassName="bg-ops text-module-on"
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
		<div className="w-[min(82vw,320px)] md:w-[320px]">
			<Card className="rotate-2 border-ops p-4 shadow-xl">
				<StatusBadge status={task.priority} variant="priority" />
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
		<div className="w-[min(82vw,320px)] md:w-[320px]">
			<Card className="rotate-2 border-ops p-4 shadow-xl">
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
					{taskCount} task
				</p>
			</Card>
		</div>
	);
}
