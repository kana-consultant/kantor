import type { UseFormReturn } from "react-hook-form";

import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/shared/drawer";
import { PermissionGate } from "@/components/shared/permission-gate";
import { TaskFieldEditor } from "@/components/shared/task-field-editor";
import {
	TaskMetaFields,
	TaskTitleField,
} from "@/components/shared/task-modal-fields";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { permissions } from "@/lib/permissions";
import type { TaskFieldDraft, TaskFormValues } from "@/types/kanban";
import type { ProjectMember } from "@/types/project";

export function TaskModal({
	mode,
	form,
	members,
	isSubmitting,
	isDeleting,
	error,
	onSubmit,
	onDelete,
	onClose,
}: {
	mode: "create" | "edit";
	form: UseFormReturn<TaskFormValues>;
	members: ProjectMember[];
	isSubmitting: boolean;
	isDeleting: boolean;
	error?: string | null;
	onSubmit: (values: TaskFormValues) => void;
	onDelete: () => void;
	onClose: () => void;
}) {
	const { register, handleSubmit, watch, setValue } = form;
	const fields = watch("fields") ?? [];

	function handleFieldsChange(next: TaskFieldDraft[]) {
		setValue("fields", next, { shouldDirty: true });
	}

	return (
		<Drawer
			onOpenChange={(open) => (!open ? onClose() : undefined)}
			open>
			<DrawerContent size="lg">
				<form
					className="flex h-full min-h-0 flex-col"
					onSubmit={handleSubmit(onSubmit)}>
					<DrawerHeader className="shrink-0">
						<div className="flex items-start justify-between gap-4">
							<div>
								<p className="text-xs font-medium text-ops mb-1">
									{mode === "create" ? "Buat task" : "Detail task"}
								</p>
								<DrawerTitle>
									{mode === "create" ? "Task baru" : "Edit task"}
								</DrawerTitle>
								<DrawerDescription>
									{mode === "create"
										? "Isi ringkasan task, PIC, dan deadline tanpa keluar dari board."
										: "Tinjau detail task, edit informasi pengerjaan, atau hapus task dari board."}
								</DrawerDescription>
							</div>
							<DrawerClose />
						</div>
					</DrawerHeader>

					<div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pb-4 pt-6 [scrollbar-gutter:stable]">
						<TaskTitleField form={form} />

						<div className="grid gap-2">
							<label
								className="text-sm font-semibold text-text-primary"
								htmlFor="task-description">
								Deskripsi
							</label>
							<Textarea
								className="min-h-32"
								id="task-description"
								{...register("description")}
							/>
						</div>

						<TaskFieldEditor
							fields={fields}
							onChange={handleFieldsChange}
						/>

						<TaskMetaFields
							form={form}
							members={members}
						/>
					</div>

					<div className="shrink-0 border-t border-border bg-surface px-6 pb-5 pt-5">
						{error ? (
							<p className="mb-3 rounded-lg border border-priority-high/20 bg-priority-high/5 px-3 py-2 text-sm font-medium text-priority-high">
								{error}
							</p>
						) : null}
						<div className="flex flex-wrap gap-3">
							<Button
								variant="ops"
								disabled={isSubmitting}
								type="submit">
								{isSubmitting
									? "Menyimpan..."
									: mode === "create"
										? "Buat task"
										: "Simpan perubahan"}
							</Button>
							{mode === "edit" ? (
								<PermissionGate permission={permissions.operationalTaskDelete}>
									<Button
										disabled={isDeleting}
										onClick={onDelete}
										type="button"
										variant="dangerSoft">
										{isDeleting ? "Menghapus..." : "Hapus task"}
									</Button>
								</PermissionGate>
							) : null}
						</div>
					</div>
				</form>
			</DrawerContent>
		</Drawer>
	);
}
