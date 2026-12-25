import { useEffect, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { LeadSourceBadge } from "@/components/shared/channel-badge";
import { ProtectedAvatar } from "@/components/shared/protected-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { Card } from "@/components/ui/card";
import { formatIDR } from "@/lib/currency";
import { cardCollision } from "@/lib/kanban-collision";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/date";
import { statusLabel } from "@/lib/status-label";
import type { Lead, LeadPipelineColumn } from "@/types/marketing";

interface MarketingLeadsPipelineProps {
  columns: LeadPipelineColumn[];
  onLeadOpen: (lead: Lead) => void;
  onMoveLead: (leadId: string, pipelineStatus: string) => Promise<void>;
}

type LeadDragData = { type: "lead"; lead: Lead };
type LeadColumnData = { type: "column"; column: LeadPipelineColumn };

export function MarketingLeadsPipeline({
  columns,
  onLeadOpen,
  onMoveLead,
}: MarketingLeadsPipelineProps) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const [boardColumns, setBoardColumns] = useState(columns);
  const [activeLead, setActiveLead] = useState<Lead | null>(null);
  const [snapshot, setSnapshot] = useState<LeadPipelineColumn[] | null>(null);

  useEffect(() => {
    setBoardColumns(columns);
  }, [columns]);

  function handleDragStart(event: DragStartEvent) {
    const data = event.active.data.current;
    if (!isLeadDragData(data)) {
      return;
    }
    setActiveLead(data.lead);
    setSnapshot(boardColumns);
  }

  function handleDragEnd(event: DragEndEvent) {
    const data = event.active.data.current;
    if (!event.over || !isLeadDragData(data)) {
      if (snapshot) {
        setBoardColumns(snapshot);
      }
      setActiveLead(null);
      setSnapshot(null);
      return;
    }

    const nextColumns = moveLeadInMemory(
      snapshot ?? boardColumns,
      data.lead.id,
      event.over.id.toString(),
      event.over.data.current,
    );
    const nextLocation = nextColumns ? locateLead(nextColumns, data.lead.id) : null;
    const previousLocation = snapshot ? locateLead(snapshot, data.lead.id) : null;
    setActiveLead(null);

    if (!nextColumns || !nextLocation || !previousLocation) {
      if (snapshot) {
        setBoardColumns(snapshot);
      }
      setSnapshot(null);
      return;
    }

    if (nextLocation.status === previousLocation.status) {
      setSnapshot(null);
      return;
    }

    setBoardColumns(nextColumns);
    void onMoveLead(data.lead.id, nextLocation.status).catch(() => {
      if (snapshot) {
        setBoardColumns(snapshot);
      }
    });
    setSnapshot(null);
  }

  return (
    <DndContext
      collisionDetection={cardCollision}
      onDragEnd={handleDragEnd}
      onDragStart={handleDragStart}
      sensors={sensors}
    >
      {/* No negative margin: the page <section> clips anything wider than
          itself, which hid the last lane's edge and the end of the scrollbar.
          pr-3 keeps the last lane clear of the page's overlay scrollbar. */}
      <div className="overflow-x-auto pb-3" data-spot="board">
        <div className="flex min-w-max gap-3 pr-3">
          {boardColumns.map((column) => (
            <LeadLane column={column} key={column.status} onLeadOpen={onLeadOpen} />
          ))}
        </div>
      </div>

      <DragOverlay>{activeLead ? <LeadOverlay lead={activeLead} /> : null}</DragOverlay>
    </DndContext>
  );
}

function LeadLane({
  column,
  onLeadOpen,
}: {
  column: LeadPipelineColumn;
  onLeadOpen: (lead: Lead) => void;
}) {
  const droppable = useDroppable({
    id: column.status,
    data: { type: "column", column } satisfies LeadColumnData,
  });

  return (
    <div className="w-[min(82vw,288px)] shrink-0 md:w-[288px]">
      <div
        className={cn(
          "flex min-h-[420px] flex-col rounded-xl border border-transparent bg-surface-muted p-2 transition-colors duration-150",
          droppable.isOver && "border-mkt/50 bg-mkt-light",
        )}
        ref={droppable.setNodeRef}
      >
        <div className="flex items-center gap-2 px-2 py-1.5">
          <h4 className="text-sm font-semibold text-text-primary">{statusLabel(column.status)}</h4>
          <span className="text-sm tabular-nums text-text-secondary">{column.leads.length}</span>
        </div>

        <div className="mt-1 flex-1 space-y-2">
          <SortableContext items={column.leads.map((lead) => lead.id)} strategy={verticalListSortingStrategy}>
            {column.leads.map((lead) => (
              <LeadCard key={lead.id} lead={lead} onClick={() => onLeadOpen(lead)} />
            ))}
          </SortableContext>

          {column.leads.length === 0 ? (
            <p className="px-2 py-8 text-center text-sm text-text-secondary">Belum ada lead</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function LeadCard({ lead, onClick }: { lead: Lead; onClick: () => void }) {
  const sortable = useSortable({
    id: lead.id,
    data: { type: "lead", lead } satisfies LeadDragData,
  });
  const style = {
    transform: CSS.Transform.toString(sortable.transform),
    transition: sortable.transition,
  };
  return (
    <div ref={sortable.setNodeRef} style={style}>
      <Card
        {...sortable.attributes}
        {...sortable.listeners}
        className={cn(
          "cursor-grab p-3 shadow-xs transition-colors duration-150 hover:border-border-strong focus-visible:shadow-focus focus-visible:outline-none active:cursor-grabbing",
          sortable.isDragging && "opacity-50",
        )}
        onClick={onClick}
      >
        <div className="flex items-start justify-between gap-2">
          <h5 className="min-w-0 break-words text-sm font-semibold leading-snug text-text-primary">{lead.name}</h5>
          <LeadSourceBadge className="shrink-0" source={lead.source_channel} />
        </div>

        <div className="mt-1.5 space-y-0.5 text-xs text-text-secondary">
          {lead.phone ? <p>{lead.phone}</p> : null}
          {lead.email ? <p className="truncate">{lead.email}</p> : null}
          {!lead.phone && !lead.email ? <p>Tanpa info kontak</p> : null}
        </div>

        <p className="mt-2.5 text-sm font-semibold text-text-primary">{formatIDR(lead.estimated_value)}</p>

        <div className="mt-2.5 flex items-center justify-between gap-3 text-xs text-text-secondary">
          <div className="flex min-w-0 items-center gap-1.5">
            <ProtectedAvatar
              alt={lead.assigned_to_name ?? ""}
              avatarUrl={lead.assigned_to_avatar}
              className="h-5 w-5"
              iconClassName="h-3 w-3"
            />
            <span className="truncate">{lead.assigned_to_name ?? "Belum ada sales"}</span>
          </div>
          {lead.needs_follow_up ? (
            <span className="shrink-0 font-medium text-warning" title={`Aktivitas terakhir ${formatDateTime(lead.last_activity_at)}`}>
              Diam {lead.idle_days} hari
            </span>
          ) : (
            <span className="shrink-0" title={formatDateTime(lead.last_activity_at)}>
              {formatShortUpdate(lead.last_activity_at)}
            </span>
          )}
        </div>
      </Card>
    </div>
  );
}

function LeadOverlay({ lead }: { lead: Lead }) {
  return (
    <div className="w-[min(82vw,288px)] md:w-[288px]">
      <Card className="border-mkt p-3 shadow-lg">
        <StatusBadge status={lead.pipeline_status} variant="lead-status" />
        <p className="mt-2 text-sm font-semibold text-text-primary leading-tight">{lead.name}</p>
      </Card>
    </div>
  );
}

function formatShortUpdate(value: string) {
  return new Date(value).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}

function isLeadDragData(value: unknown): value is LeadDragData {
  return typeof value === "object" && value !== null && "type" in value && value.type === "lead";
}

function isLeadColumnData(value: unknown): value is LeadColumnData {
  return typeof value === "object" && value !== null && "type" in value && value.type === "column";
}

function locateLead(columns: LeadPipelineColumn[], leadId: string) {
  for (const column of columns) {
    const found = column.leads.find((lead) => lead.id === leadId);
    if (found) {
      return { status: column.status };
    }
  }
  return null;
}

function moveLeadInMemory(columns: LeadPipelineColumn[], leadId: string, overId: string, overData: unknown) {
  const nextColumns = columns.map((column) => ({
    ...column,
    leads: [...column.leads],
  }));

  let sourceColumnIndex = -1;
  let sourceLeadIndex = -1;
  let movingLead: Lead | undefined;

  nextColumns.forEach((column, columnIndex) => {
    const itemIndex = column.leads.findIndex((lead) => lead.id === leadId);
    if (itemIndex >= 0) {
      sourceColumnIndex = columnIndex;
      sourceLeadIndex = itemIndex;
      movingLead = column.leads[itemIndex];
    }
  });

  if (sourceColumnIndex < 0 || sourceLeadIndex < 0 || !movingLead) {
    return null;
  }

  nextColumns[sourceColumnIndex]!.leads.splice(sourceLeadIndex, 1);

  let destinationColumnIndex = sourceColumnIndex;
  let destinationIndex = nextColumns[sourceColumnIndex]!.leads.length;

  if (isLeadDragData(overData)) {
    destinationColumnIndex = nextColumns.findIndex((column) => column.leads.some((lead) => lead.id === overData.lead.id));
    const destinationLeads = nextColumns[destinationColumnIndex]?.leads ?? [];
    const overIndex = destinationLeads.findIndex((lead) => lead.id === overData.lead.id);
    destinationIndex = overIndex >= 0 ? overIndex : destinationLeads.length;
  } else if (isLeadColumnData(overData)) {
    destinationColumnIndex = nextColumns.findIndex((column) => column.status === overData.column.status);
    destinationIndex = nextColumns[destinationColumnIndex]?.leads.length ?? 0;
  } else {
    destinationColumnIndex = nextColumns.findIndex((column) => column.status === overId);
  }

  if (destinationColumnIndex < 0) {
    return columns;
  }

  nextColumns[destinationColumnIndex]!.leads.splice(destinationIndex, 0, {
    ...movingLead,
    pipeline_status: nextColumns[destinationColumnIndex]!.status,
  });

  return nextColumns;
}
