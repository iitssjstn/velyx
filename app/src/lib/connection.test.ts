import { describe, expect, it } from 'vitest';
import { askAgain, connectionState, errorMessage, noAnswerMessage, isUnreachable } from './connection';

describe('connectionState', () => {
  it('is offline when the device has no network, whatever the server did last', () => {
    expect(connectionState(false, true)).toBe('offline');
    expect(connectionState(false, false)).toBe('offline');
  });
  it('is unreachable when the device is online but the server does not answer', () => {
    expect(connectionState(true, false)).toBe('unreachable');
    expect(connectionState(null, false)).toBe('unreachable');
  });
  it('is fine otherwise', () => {
    expect(connectionState(true, true)).toBe('ok');
    expect(connectionState(null, true)).toBe('ok');
  });
});

describe('noAnswerMessage', () => {
  it('tells a timeout from no connection at all', () => {
    expect(noAnswerMessage('timeout')).toBe('common.timeout');
    expect(noAnswerMessage('unreachable')).toBe('common.unreachable');
  });
});

describe('errorMessage', () => {
  const t = (key: string) => `<${key}>`;
  it('explains a request without an answer', () => {
    expect(errorMessage({ status: 0, message: 'timeout' }, t)).toBe('<common.timeout>');
    expect(errorMessage({ status: 0, message: 'unreachable' }, t)).toBe('<common.unreachable>');
  });
  it("passes on the server's own message", () => {
    expect(errorMessage({ status: 400, message: 'Current password is incorrect.' }, t)).toBe('Current password is incorrect.');
  });
  it('falls back to a general error', () => {
    expect(errorMessage({ status: 500, message: 'HTTP 500' }, t)).toBe('<common.error>');
    expect(errorMessage(null, t)).toBe('<common.error>');
  });
});

describe('a server that is away for a moment', () => {
  it('is told apart from an error the server itself gives', () => {
    expect(isUnreachable(502, null)).toBe(true);
    expect(isUnreachable(502, { error: 'x', relay: 'offline' })).toBe(true);
    expect(isUnreachable(502, { error: 'Sonarr did not answer.' })).toBe(false);
    expect(isUnreachable(502, { error: 'x', relay: 'off' })).toBe(false);
    expect(isUnreachable(500, null)).toBe(false);
  });

  it('is asked again for about twenty seconds; a timeout twice, an answer never', () => {
    const away = { status: 0, message: 'unreachable' };
    expect([0, 7, 8].map((n) => askAgain(n, away))).toEqual([true, true, false]);
    expect([1, 2].map((n) => askAgain(n, { status: 0, message: 'timeout' }))).toEqual([true, false]);
    expect(askAgain(0, { status: 404, message: 'x' })).toBe(false);
  });
});
