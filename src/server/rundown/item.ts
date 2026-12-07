// Row order, whether a file fits, overnight leftovers, and times.
import { randomUUID } from "node:crypto";
import { GRACE_SEC, MIN_REMAINING_SEC } from "../../shared/constants.ts";
import { weekdayOfKey } from "../../shared/dates.ts";
import type {
  Day,
  DayRundown,
  ItemMode,
  RundownItem,
  Schedule,
  ScheduleBlock,
} from "../../shared/types.ts";
import {
  DAY_SECONDS,
  itemCoversNow,
  itemJoinOffset,
  leftoverMin,
  lengthMinutes,
  prevDay,
  windowOn,
} from "../../shared/window.ts";
import { formatHm, parseHm } from "../clock/clock.ts";
import { nameOf } from "./media.ts";

// Folder a next-episode row walks, from the row or its slot.
export function seriesFolder(
  item: RundownItem,
  schedule: Schedule,
): string | undefined {
  if (item.mode !== "next-episode") return undefined;
  if (item.folder) return item.folder;
  const block = schedule.blocks.find((entry) => entry.id === item.blockId);
  return block?.folder || undefined;
}

// Folder this row uses for episode or random history.
export function sourceFolder(item: RundownItem, block: ScheduleBlock): string {
  if (item.folder) return item.folder;
  return block.folder;
}

// Seconds after midnight this block still occupies, from its files or its window.
// A video that starts after midnight counts through its own end.
export function blockLeftoverSec(
  block: ScheduleBlock,
  day: Day,
  items: RundownItem[],
): number {
  const placed = windowOn(block, day);
  if (block.mode !== "playlist") return leftoverMin(placed) * 60;
  const blockStart = parseHm(placed.start);
  let leftover = 0;
  for (const item of items) {
    if (item.blockId !== block.id || item.overnight) continue;
    const start = parseHm(item.start);
    const end = start + item.durationSec;
    const pastMidnight = start < blockStart ? end : end - DAY_SECONDS;
    leftover = Math.max(leftover, pastMidnight);
  }
  return Math.max(0, leftover);
}

// True when this leftover is on now, or still starts later in the part after midnight.
export function leftoverStillActive(
  item: RundownItem,
  now: number,
  leftoverEndSec: number,
): boolean {
  const start = parseHm(item.start);
  const crossesMidnight = start + item.durationSec > DAY_SECONDS;
  const startsAfterMidnight = start < leftoverEndSec;
  if (!crossesMidnight && !startsAfterMidnight) return false;
  if (itemCoversNow(item, now)) return true;
  return startsAfterMidnight && start > now;
}

// The file that runs past midnight, then the files that follow it in that slot.
// A start earlier than the slot's own start is the part after midnight.
export function spillItems(
  items: RundownItem[],
  blockStartSec: number,
): RundownItem[] {
  const byStart = (a: RundownItem, b: RundownItem) =>
    parseHm(a.start) - parseHm(b.start);
  const sameDay = items
    .filter((item) => parseHm(item.start) >= blockStartSec)
    .sort(byStart);
  const afterMidnight = items
    .filter((item) => parseHm(item.start) < blockStartSec)
    .sort(byStart);
  const crossing = sameDay.findIndex(
    (item) => parseHm(item.start) + item.durationSec > DAY_SECONDS,
  );
  if (crossing < 0) return afterMidnight;
  return [...sameDay.slice(crossing), ...afterMidnight];
}

// Rows from yesterday that are still on after midnight.
export function leftoverCarry(
  items: RundownItem[],
  schedule: Schedule,
  yesterday: Day,
  now: number,
): RundownItem[] {
  const out: RundownItem[] = [];
  const byBlock = new Map<string, RundownItem[]>();
  for (const item of items) {
    if (item.status === "done" || item.status === "skipped") continue;
    const rows = byBlock.get(item.blockId) ?? [];
    rows.push(item);
    byBlock.set(item.blockId, rows);
  }

  for (const [blockId, rows] of byBlock) {
    const block = schedule.blocks.find((entry) => entry.id === blockId);
    if (!block?.days.includes(yesterday)) continue;
    const leftoverSec = blockLeftoverSec(block, yesterday, items);
    if (leftoverSec <= 0) continue;
    const blockStart = parseHm(windowOn(block, yesterday).start);
    for (const item of spillItems(rows, blockStart)) {
      const leftover = { ...item, overnight: true };
      if (
        item.status === "playing" ||
        leftoverStillActive(leftover, now, leftoverSec)
      ) {
        out.push(leftover);
      }
    }
  }
  return out;
}

// Seconds from this morning used to order a row. A start before the slot is after midnight.
function airOrderSec(
  item: RundownItem,
  schedule: Schedule | undefined,
  day: Day | undefined,
): number {
  const start = parseHm(item.start);
  if (item.overnight || !schedule) return start;
  const block = schedule.blocks.find((entry) => entry.id === item.blockId);
  if (!block) return start;
  const blockStart = parseHm(day ? windowOn(block, day).start : block.start);
  if (start < blockStart) return start + DAY_SECONDS;
  return start;
}

// Overnight leftovers first, then the day's own rows. A video after midnight stays last.
export function sortRundown(
  items: RundownItem[],
  schedule?: Schedule,
  day?: Day,
): RundownItem[] {
  return items.slice().sort((a, b) => {
    const aOver = a.overnight ? 0 : 1;
    const bOver = b.overnight ? 0 : 1;
    if (aOver !== bOver) return aOver - bOver;
    if (a.overnight && b.overnight) {
      const aWrap = parseHm(a.start) + a.durationSec > DAY_SECONDS ? 0 : 1;
      const bWrap = parseHm(b.start) + b.durationSec > DAY_SECONDS ? 0 : 1;
      if (aWrap !== bWrap) return aWrap - bWrap;
    }
    return airOrderSec(a, schedule, day) - airOrderSec(b, schedule, day);
  });
}

// Saved rows for this slot on this day, not the leftover from yesterday.
export function keptForBlock(
  existing: DayRundown | undefined,
  blockId: string,
): RundownItem[] {
  if (!existing) return [];
  return sortRundown(existing.items).filter(
    (item) => item.blockId === blockId && !item.overnight,
  );
}

// Put yesterday's leftover ahead of today's own rows for those slots.
export function mergeOvernight(
  built: RundownItem[],
  carry: RundownItem[],
  schedule?: Schedule,
  day?: Day,
): RundownItem[] {
  if (carry.length === 0) return built;
  const carriedBlocks = new Set(carry.map((item) => item.blockId));
  return sortRundown(
    [
      ...carry,
      ...built.filter(
        (item) => !item.overnight || !carriedBlocks.has(item.blockId),
      ),
    ],
    schedule,
    day,
  );
}

// Order of one stacked video. A start before the slot is after midnight.
function stackedOrderSec(item: RundownItem, blockStart: number): number {
  const start = parseHm(item.start);
  if (item.overnight || start >= blockStart) return start;
  return start + DAY_SECONDS;
}

// True while a pause is still open, including a pause that crosses midnight.
function pauseStillOpen(
  now: number,
  nextStart: number,
  blockStart: number,
): boolean {
  if (nextStart < blockStart && now >= blockStart) return true;
  return now < nextStart;
}

// Clock time of the next planned file. A start before the slot is after midnight.
export function nextWakeSec(
  items: RundownItem[],
  schedule: Schedule,
  day: Day,
  now: number,
): number | null {
  let wake: number | null = null;
  let wakeKey = Number.POSITIVE_INFINITY;
  for (const item of items) {
    if (item.status !== "planned") continue;
    const start = parseHm(item.start);
    if (item.overnight && start + item.durationSec > DAY_SECONDS) continue;
    const block = schedule.blocks.find((entry) => entry.id === item.blockId);
    const blockStart = block ? parseHm(windowOn(block, day).start) : 0;
    const key = start < blockStart ? start + DAY_SECONDS : start;
    const nowKey = now < blockStart ? now + DAY_SECONDS : now;
    if (key <= nowKey || key >= wakeKey) continue;
    wake = start;
    wakeKey = key;
  }
  return wake;
}

// The next stacked video. Nothing while a pause before that video is still open.
export function nextStackedItem(
  items: RundownItem[],
  current: RundownItem,
  block: ScheduleBlock,
  day: Day,
  now: number,
): RundownItem | null {
  if (block.mode !== "playlist" || block.id !== current.blockId) return null;
  const blockStart = parseHm(windowOn(block, day).start);
  const siblings = items
    .filter(
      (item) =>
        item.blockId === current.blockId &&
        Boolean(item.overnight) === Boolean(current.overnight),
    )
    .sort(
      (a, b) => stackedOrderSec(a, blockStart) - stackedOrderSec(b, blockStart),
    );
  const index = siblings.findIndex((item) => item.id === current.id);
  if (index < 0) return null;
  const next = siblings[index + 1];
  if (next?.status !== "planned") return null;
  const entry = block.items?.find((item) => item.id === current.entryId);
  const gap = entry?.gapAfterMin ?? 0;
  if (gap > 0 && pauseStillOpen(now, parseHm(next.start), blockStart))
    return null;
  return next;
}

// Next file after the last completed one, wrapping to the start.
export function nextFrom(
  files: string[],
  lastCompleted?: string,
): string | null {
  if (files.length === 0) return null;
  if (!lastCompleted) return files[0];
  const idx = files.indexOf(lastCompleted);
  if (idx === -1) return files[0];
  return files[(idx + 1) % files.length];
}

// A planned rundown row for one file.
export function makeItem(
  block: ScheduleBlock,
  file: string,
  startSec: number,
  durationSec: number,
  extra?: {
    title?: string;
    mode?: ItemMode;
    folder?: string;
    entryId?: string;
  },
): RundownItem {
  const mode =
    extra?.mode ?? (block.mode === "playlist" ? "specific-file" : block.mode);
  return {
    id: randomUUID(),
    blockId: block.id,
    path: file,
    title: extra?.title ?? nameOf(file),
    mode,
    folder: extra?.folder ?? block.folder,
    start: formatHm(startSec),
    end: formatHm(startSec + durationSec),
    durationSec,
    status: "planned",
    ...(extra?.entryId ? { entryId: extra.entryId } : {}),
  };
}

// True when the clock is inside this file's planned window.
export function coversNow(item: RundownItem, now: number): boolean {
  return itemCoversNow(item, now);
}

// Planned file the clock is inside. A later start wins when two windows overlap.
export function onAirItem(
  items: RundownItem[],
  now: number,
): RundownItem | null {
  let chosen: RundownItem | null = null;
  for (const item of items) {
    if (item.status !== "planned") continue;
    if (!coversNow(item, now)) continue;
    if (!chosen || parseHm(item.start) >= parseHm(chosen.start)) chosen = item;
  }
  return chosen;
}

// Seconds from the start of the file to this clock time.
export function joinOffset(item: RundownItem, now: number): number {
  return itemJoinOffset(item, now);
}

// True when the file can start with this many seconds left in the block.
export function itemFits(durationSec: number, remainingSec: number): boolean {
  if (remainingSec <= 0 || durationSec <= 0) return false;
  if (durationSec <= remainingSec) return true;
  if (remainingSec < MIN_REMAINING_SEC) return false;
  return durationSec <= remainingSec + GRACE_SEC;
}

// Longest file that can start in a block of this length.
export function maxPlayableSec(slotSec: number): number {
  if (slotSec <= 0) return 0;
  if (slotSec < MIN_REMAINING_SEC) return slotSec;
  return slotSec + GRACE_SEC;
}

// The part of the previous day that is still on after midnight.
export function plannedSpill(
  previous: DayRundown,
  schedule: Schedule,
): RundownItem[] {
  const day = weekdayOfKey(previous.date);
  const out: RundownItem[] = [];
  const byBlock = new Map<string, RundownItem[]>();
  for (const item of previous.items) {
    if (item.overnight || item.status === "done" || item.status === "skipped")
      continue;
    const rows = byBlock.get(item.blockId) ?? [];
    rows.push(item);
    byBlock.set(item.blockId, rows);
  }

  for (const [blockId, rows] of byBlock) {
    const block = schedule.blocks.find((entry) => entry.id === blockId);
    if (!block?.days.includes(day)) continue;
    if (blockLeftoverSec(block, day, previous.items) <= 0) continue;
    const blockStart = parseHm(windowOn(block, day).start);
    for (const item of spillItems(rows, blockStart)) {
      out.push({
        ...item,
        id: randomUUID(),
        overnight: true,
        status: "planned",
      });
    }
  }
  return out;
}

// Place of this stacked video in the playlist. Unknown rows stay where they are.
function playlistEntryIndex(block: ScheduleBlock, item: RundownItem): number {
  if (!item.entryId) return Number.POSITIVE_INFINITY;
  const index = (block.items ?? []).findIndex(
    (entry) => entry.id === item.entryId,
  );
  return index === -1 ? Number.POSITIVE_INFINITY : index;
}

// Write start and end from a cursor. A stacked video keeps the pause after it.
function layTimes(
  items: RundownItem[],
  cursorStart: number,
  block: ScheduleBlock,
  withGaps: boolean,
): void {
  let cursor = cursorStart;
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    item.start = formatHm(cursor);
    item.end = formatHm(cursor + item.durationSec);
    cursor += item.durationSec;
    if (!withGaps || index === items.length - 1) continue;
    const entry = block.items?.find(
      (candidate) => candidate.id === item.entryId,
    );
    cursor += (entry?.gapAfterMin ?? 0) * 60;
  }
}

// Recalculate start and end times for every item in a block.
export function recomputeBlockTimes(
  rundown: DayRundown,
  block: ScheduleBlock,
): void {
  const day = weekdayOfKey(rundown.date);
  const overnight = rundown.items.filter(
    (item) => item.blockId === block.id && item.overnight,
  );
  const todayItems = rundown.items.filter(
    (item) => item.blockId === block.id && !item.overnight,
  );
  if (block.mode === "playlist" && (block.items?.length ?? 0) > 0) {
    const ordered = todayItems
      .slice()
      .sort(
        (a, b) => playlistEntryIndex(block, a) - playlistEntryIndex(block, b),
      );
    layTimes(ordered, parseHm(windowOn(block, day).start), block, true);
    return;
  }
  if (overnight.length) {
    layTimes(
      overnight,
      parseHm(windowOn(block, prevDay(day)).start),
      block,
      false,
    );
  }
  if (todayItems.length) {
    layTimes(todayItems, parseHm(windowOn(block, day).start), block, false);
  }
}

// Window length in seconds. Every day uses the same stored length.
export function tightestSlotSec(block: ScheduleBlock): number {
  return lengthMinutes(block) * 60;
}

// Schedule block with the given id.
export function findBlock(
  schedule: Schedule,
  blockId: string,
): ScheduleBlock | undefined {
  return schedule.blocks.find((b) => b.id === blockId);
}
