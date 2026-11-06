import { useEffect } from 'react';
import { useSessions } from '../store/session';
import { pendingRequest, requestPrimaryResponses } from './permissionActions';

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.matches('input, textarea, [contenteditable="true"]');
}

/** Y, A and N answer the oldest open permission request, but never while typing (D-014). */
export function usePermissionHotkeys(sessionId: string): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      const { sessions, respond } = useSessions.getState();
      const request = pendingRequest(sessions[sessionId]?.items ?? []);
      if (!request) return;

      // event.code stays the same on Ukrainian and other keyboard layouts.
      const responses = requestPrimaryResponses(request);
      const response = {
        KeyY: responses.allow,
        KeyA: responses.always,
        KeyN: responses.deny,
      }[event.code];
      if (!response) return;

      event.preventDefault();
      respond(sessionId, request.id, response);
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [sessionId]);
}
