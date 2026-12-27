import { MouseSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DraggableSyntheticListeners } from "@dnd-kit/core";

// A finger that moves right away is scrolling, one that rests first is dragging.
const holdToDrag = { activationConstraint: { delay: 200, tolerance: 8 } };
const moveToDrag = { activationConstraint: { distance: 8 } };

/** Slower than the default: on a phone the board ran past the next column. */
export const boardAutoScroll = { acceleration: 3 };

/** For boards whose whole card can be dragged: pull it with a mouse, hold it
 *  and then move it on a touch screen. */
export function useCardSensors() {
  return useSensors(useSensor(MouseSensor, moveToDrag), useSensor(TouchSensor, holdToDrag));
}

/** For boards with grips. A grip takes `gripListeners` and the class
 *  `touch-none`, so it drags at once with a mouse and a finger. The card takes
 *  `holdListeners`, so it can also be held on a touch screen. One element must
 *  not take both: the drag would start twice. */
export function useGripSensors() {
  return useSensors(useSensor(PointerSensor, moveToDrag), useSensor(TouchSensor, holdToDrag));
}

export function gripListeners(listeners: DraggableSyntheticListeners): DraggableSyntheticListeners {
  return listeners?.onPointerDown ? { onPointerDown: listeners.onPointerDown } : undefined;
}

export function holdListeners(listeners: DraggableSyntheticListeners): DraggableSyntheticListeners {
  return listeners?.onTouchStart ? { onTouchStart: listeners.onTouchStart } : undefined;
}
