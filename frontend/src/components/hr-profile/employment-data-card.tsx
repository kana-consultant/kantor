import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Save } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { hrProfileKeys, updateHRProfile } from "@/services/hris-hr-profile";
import { toast } from "@/stores/toast-store";
import type { HRProfile } from "@/types/hris";

const jobTitleSchema = z.object({
  job_title: z.string().trim().max(150, "Maksimal 150 karakter"),
});

type JobTitleFormValues = z.infer<typeof jobTitleSchema>;

export function EmploymentDataCard({
  canEdit,
  employeeId,
  error,
  loading,
  profile,
}: {
  canEdit: boolean;
  employeeId: string;
  error: string | null;
  loading: boolean;
  profile: HRProfile | undefined;
}) {
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);

  const {
    formState: { errors },
    handleSubmit,
    register,
    reset,
  } = useForm<JobTitleFormValues>({
    resolver: zodResolver(jobTitleSchema),
    defaultValues: { job_title: "" },
  });

  useEffect(() => {
    if (!isEditing) {
      reset({ job_title: profile?.job_title ?? "" });
    }
  }, [isEditing, profile?.job_title, reset]);

  const saveMutation = useMutation({
    mutationFn: (values: JobTitleFormValues) => updateHRProfile(employeeId, { job_title: values.job_title }),
    onSuccess: (saved) => {
      toast.success("Jabatan berhasil diperbarui");
      queryClient.setQueryData(hrProfileKeys.detail(employeeId), saved);
      setIsEditing(false);
    },
    onError: (mutationError) => {
      toast.error(
        "Gagal memperbarui jabatan",
        mutationError instanceof Error ? mutationError.message : undefined,
      );
    },
  });

  const onSubmit = handleSubmit((values) => saveMutation.mutate(values));

  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-text-primary">Data kepegawaian</h2>
          <p className="mt-0.5 text-sm text-text-secondary">Kode karyawan dan jabatan untuk slip gaji dan kontrak.</p>
        </div>
        {canEdit && !isEditing && profile ? (
          <Button onClick={() => setIsEditing(true)} size="sm" type="button" variant="outline">
            <Pencil className="h-4 w-4" />
            Ubah jabatan
          </Button>
        ) : null}
      </div>

      {error ? <p className="text-sm text-error">{error}</p> : null}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-16 rounded-lg" />
          <Skeleton className="h-16 rounded-lg" />
        </div>
      ) : profile ? (
        <div className="divide-y divide-border">
          <div className="pb-3">
            <p className="text-sm text-text-secondary">Kode karyawan</p>
            {profile.employee_code ? (
              <p className="mt-0.5 font-mono text-sm font-medium">{profile.employee_code}</p>
            ) : (
              <p className="mt-0.5 text-sm font-medium text-text-primary">Belum ada</p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Dibuat otomatis saat slip gaji atau kontrak pertama dibuat, dan tidak bisa diubah.
            </p>
          </div>

          {isEditing ? (
            <form className="space-y-2 pt-3" noValidate onSubmit={onSubmit}>
              <label className="text-sm font-medium text-text-primary" htmlFor="hr-job-title">
                Jabatan
              </label>
              <Input
                autoFocus
                className="focus-visible:border-hr focus-visible:ring-hr/10"
                disabled={saveMutation.isPending}
                id="hr-job-title"
                maxLength={150}
                placeholder="mis. Staf Pemasaran Digital"
                {...register("job_title")}
              />
              {errors.job_title?.message ? <p className="text-xs text-error">{errors.job_title.message}</p> : null}
              <p className="text-xs text-muted-foreground">
                Dicetak di kontrak dan slip gaji. Kosongkan untuk menghapus.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  disabled={saveMutation.isPending}
                  onClick={() => setIsEditing(false)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Batal
                </Button>
                <Button disabled={saveMutation.isPending} size="sm" type="submit">
                  <Save className="h-4 w-4" />
                  {saveMutation.isPending ? "Menyimpan..." : "Simpan"}
                </Button>
              </div>
            </form>
          ) : (
            <div className="pt-3">
              <p className="text-sm text-text-secondary">Jabatan</p>
              <p className="mt-0.5 text-sm font-medium text-text-primary">{profile.job_title || "-"}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Terpisah dari tipe kepegawaian (Full Time, Part Time, Internship, dan seterusnya).
              </p>
            </div>
          )}
        </div>
      ) : null}
    </Card>
  );
}
