import { closestCorners, pointerWithin, type CollisionDetection } from "@dnd-kit/core";

/** Drops a card in the column under the pointer.
 *
 *  `closestCorners` alone measures from the dragged card. A card held at its
 *  right edge hangs to the left of the pointer, so it fell back into its own
 *  column while the pointer was already over the next one. */
export const cardCollision: CollisionDetection = (args) => {
  if (args.active.data.current?.type === "column") {
    return closestCorners(args);
  }

  const isColumn = (id: string | number) =>
    args.droppableContainers.find((entry) => entry.id === id)?.data.current?.type === "column";
  const column = pointerWithin(args).find((hit) => isColumn(hit.id));
  const columnRect = column && args.droppableRects.get(column.id);
  if (!columnRect) {
    return closestCorners(args);
  }

  return closestCorners({
    ...args,
    droppableContainers: args.droppableContainers.filter(({ id }) => {
      const rect = args.droppableRects.get(id);
      const middle = rect && rect.left + rect.width / 2;
      return middle !== undefined && middle >= columnRect.left && middle <= columnRect.right;
    }),
  });
};
