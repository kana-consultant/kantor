import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import {
	kanbanKeys,
	kanbanPageSize,
	listKanbanTasks,
	type KanbanTaskQuery,
} from "@/services/operational-kanban";
import type { KanbanTaskListItem } from "@/types/kanban";

export interface ColumnTasksResult {
	tasks: KanbanTaskListItem[];
	total: number;
	hasMore: boolean;
	isLoading: boolean;
	isFetchingMore: boolean;
	error: Error | null;
	fetchMore: () => void;
}

export function useKanbanColumnTasks(
	projectId: string,
	columnId: string,
	filters: KanbanTaskQuery,
): ColumnTasksResult {
	const query = useInfiniteQuery({
		queryKey: kanbanKeys.columnTasks(projectId, columnId, filters),
		initialPageParam: 0,
		queryFn: ({ pageParam }) =>
			listKanbanTasks(projectId, {
				...filters,
				columnId,
				limit: kanbanPageSize,
				offset: pageParam,
			}),
		getNextPageParam: (lastPage) =>
			lastPage.has_more ? lastPage.offset + lastPage.items.length : undefined,
	});

	const pages = query.data?.pages;
	// The same array until the data changes: the board copies it into state in an
	// effect, so a new array on every render would re-render the board forever.
	const tasks = useMemo(() => (pages ?? []).flatMap((page) => page.items), [pages]);

	return {
		tasks,
		total: pages?.[0]?.total ?? 0,
		hasMore: Boolean(query.hasNextPage),
		isLoading: query.isLoading,
		isFetchingMore: query.isFetchingNextPage,
		error: query.error as Error | null,
		fetchMore: () => {
			if (query.hasNextPage && !query.isFetchingNextPage) {
				void query.fetchNextPage();
			}
		},
	};
}
