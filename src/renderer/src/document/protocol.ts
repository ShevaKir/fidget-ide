/** Messages between the app window and the Word document frame. */
export type DocumentRequest = { type: 'render'; data: Uint8Array };

export type DocumentReply =
  | { type: 'ready' }
  | { type: 'rendered' }
  | { type: 'failed' }
  /** A link the user clicked; the app opens it, the frame never navigates. */
  | { type: 'link'; href: string };
