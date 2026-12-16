/** Above this the count stops: a highlight of every match would slow the view down. */
export const MAX_MATCHES = 5000;

export interface TextMatch {
  start: number;
  end: number;
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Where a query occurs in a text. A regular expression folds case without changing
 * the length of the text, so the offsets stay valid for the DOM it came from.
 */
export function findAll(
  text: string,
  query: string,
  matchCase: boolean,
  limit = MAX_MATCHES,
): TextMatch[] {
  if (!query) return [];
  const pattern = new RegExp(escape(query), matchCase ? 'gu' : 'giu');
  const matches: TextMatch[] = [];
  for (const found of text.matchAll(pattern)) {
    matches.push({ start: found.index, end: found.index + found[0].length });
    if (matches.length >= limit) break;
  }
  return matches;
}

/** The text of an element, one string for all its text nodes, with where each node starts. */
export interface TextIndex {
  text: string;
  nodes: Text[];
  starts: number[];
}

/** Line numbers and other `aria-hidden` parts are not the file's text. */
export function indexText(root: HTMLElement): TextIndex {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest('[aria-hidden="true"]')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  const nodes: Text[] = [];
  const starts: number[] = [];
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push(node as Text);
    starts.push(text.length);
    text += (node as Text).data;
  }
  return { text, nodes, starts };
}

/** The node an offset falls in; an end offset at a node's edge stays in that node. */
function locate(index: TextIndex, offset: number, end: boolean): [Text, number] {
  let low = 0;
  let high = index.nodes.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const start = index.starts[middle] as number;
    if (start < offset || (!end && start === offset)) low = middle;
    else high = middle - 1;
  }
  return [index.nodes[low] as Text, offset - (index.starts[low] as number)];
}

export function rangeOf(index: TextIndex, match: TextMatch): Range {
  const range = document.createRange();
  range.setStart(...locate(index, match.start, false));
  range.setEnd(...locate(index, match.end, true));
  return range;
}

function scrollable(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  return (
    (element.scrollHeight > element.clientHeight && /auto|scroll/.test(style.overflowY)) ||
    (element.scrollWidth > element.clientWidth && /auto|scroll/.test(style.overflowX))
  );
}

/** Scrolls every scrolling box around a match so it sits in view, centered vertically. */
export function scrollToRange(range: Range): void {
  for (
    let box = range.startContainer.parentElement;
    box && box !== document.body;
    box = box.parentElement
  ) {
    if (!scrollable(box)) continue;
    const target = range.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    if (target.top < frame.top || target.bottom > frame.bottom) {
      box.scrollTop += target.top - frame.top - (frame.height - target.height) / 2;
    }
    // A sticky gutter covers the left edge of the code, so keep some room there.
    const margin = Math.min(120, frame.width / 3);
    if (target.left < frame.left + margin) box.scrollLeft += target.left - frame.left - margin;
    else if (target.right > frame.right - 24) box.scrollLeft += target.right - frame.right + 24;
  }
}
