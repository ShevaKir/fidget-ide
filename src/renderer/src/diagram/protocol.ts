/** Messages between the app window and the diagram frame. */
export interface DiagramRequest {
  type: 'render';
  id: number;
  source: string;
}

export type DiagramReply =
  | { type: 'ready' }
  | { type: 'rendered'; id: number; svg: string }
  | { type: 'failed'; id: number };
