import { Plus, Search, X } from "lucide-react";

import { PermissionGate } from "@/components/shared/permission-gate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { permissions } from "@/lib/permissions";
import type { KanbanColumn, KanbanFilters } from "@/types/kanban";
import type { ProjectMember } from "@/types/project";

const emptyFilters: KanbanFilters = {
	assignee: "",
	priority: "",
	label: "",
	dueDate: "",
	search: "",
	columnId: "",
};

interface KanbanToolbarProps {
	columns: KanbanColumn[];
	members: ProjectMember[];
	filters: KanbanFilters;
	onFiltersChange: (
		updater: (current: KanbanFilters) => KanbanFilters,
	) => void;
	onColumnCreate: () => void;
}

export function KanbanToolbar({
	columns,
	members,
	filters,
	onFiltersChange,
	onColumnCreate,
}: KanbanToolbarProps) {
	const activeFilterCount = [
		filters.assignee,
		filters.priority,
		filters.label,
		filters.dueDate,
		filters.search,
		filters.columnId,
	].filter(Boolean).length;

	const setFilter = (key: keyof KanbanFilters, value: string) =>
		onFiltersChange((current) => ({ ...current, [key]: value }));

	return (
		<div className="flex flex-wrap items-start justify-between gap-2">
			<div className="filter-bar min-w-0 flex-1 basis-80">
				<div className="filter-search relative">
					<Search
						aria-hidden="true"
						className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary"
					/>
					<Input
						aria-label="Cari task"
						className="px-9"
						onChange={(event) => setFilter("search", event.target.value)}
						onKeyDown={(event) => {
							if (event.key === "Escape" && filters.search) {
								event.preventDefault();
								setFilter("search", "");
							}
						}}
						placeholder="Cari judul atau deskripsi task"
						type="text"
						value={filters.search}
					/>
					{filters.search ? (
						<button
							aria-label="Bersihkan pencarian"
							className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-text-tertiary transition-colors hover:bg-surface-muted hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none"
							onClick={() => setFilter("search", "")}
							type="button">
							<X className="h-4 w-4" />
						</button>
					) : null}
				</div>
				<Select
					aria-label="Filter kolom task"
					onValueChange={(value) => setFilter("columnId", value)}
					options={[
						{ value: "", label: "Semua kolom" },
						...columns.map((column) => ({ value: column.id, label: column.name })),
					]}
					value={filters.columnId}
				/>
				<Select
					aria-label="Filter PIC"
					onValueChange={(value) => setFilter("assignee", value)}
					options={[
						{ value: "", label: "Semua PIC" },
						...members.map((member) => ({
							value: member.user_id,
							label: member.full_name || member.user_email || member.user_id,
						})),
					]}
					value={filters.assignee}
				/>
				<Select
					aria-label="Filter prioritas"
					onValueChange={(value) => setFilter("priority", value)}
					options={[
						{ value: "", label: "Semua prioritas" },
						{ value: "low", label: "Rendah" },
						{ value: "medium", label: "Medium" },
						{ value: "high", label: "Tinggi" },
						{ value: "critical", label: "Kritis" },
					]}
					value={filters.priority}
				/>
				<Input
					aria-label="Filter label"
					onChange={(event) => setFilter("label", event.target.value)}
					placeholder="Filter label"
					value={filters.label}
				/>
				<Input
					aria-label="Filter deadline"
					onChange={(event) => setFilter("dueDate", event.target.value)}
					title="Deadline"
					type="date"
					value={filters.dueDate}
				/>
				{activeFilterCount > 0 ? (
					<Button
						onClick={() => onFiltersChange(() => emptyFilters)}
						type="button"
						variant="ghost">
						Reset ({activeFilterCount})
					</Button>
				) : null}
			</div>

			<PermissionGate permission={permissions.operationalColumnManage}>
				<Button
					onClick={onColumnCreate}
					type="button"
					variant="outline">
					<Plus className="h-4 w-4" />
					Kolom baru
				</Button>
			</PermissionGate>
		</div>
	);
}
