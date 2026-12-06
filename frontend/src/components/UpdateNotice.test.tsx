import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UpdateNotice } from './UpdateNotice';
import type { UpdateInfo } from '../lib/types';

let role = 'admin';
vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: { id: 1, role, username: 'justin' } }) }));

let info: UpdateInfo;
let asked = 0;
beforeEach(() => {
  role = 'admin';
  asked = 0;
  localStorage.clear();
  info = { current: '0.20.24', install: 'docker', latest: '0.20.25', available: true, url: 'https://vidalune.com/install' };
  vi.stubGlobal('fetch', vi.fn(async () => {
    asked++;
    return new Response(JSON.stringify(info), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UpdateNotice />
    </QueryClientProvider>,
  );

describe('update notice next to Account', () => {
  it('shows a newer version to an administrator, with how to update this install', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Vidalune 0.20.25 is available' }));
    expect(screen.getByText('This server runs 0.20.24.')).toBeTruthy();
    expect(screen.getByText('docker compose pull && docker compose up -d')).toBeTruthy();
    expect(screen.getByRole('link', { name: "What's new" }).getAttribute('href')).toBe('https://vidalune.com/install');
  });

  it('says how for a .deb and for Windows', async () => {
    info = { ...info, install: 'deb' };
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Vidalune 0.20.25 is available' }));
    expect(screen.getByText('sudo apt update && sudo apt upgrade')).toBeTruthy();
    cleanup();
    info = { ...info, install: 'windows' };
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Vidalune 0.20.25 is available' }));
    expect(screen.getByRole('link', { name: 'Windows' }).getAttribute('href')).toBe('https://vidalune.com/download/windows');
  });

  it('goes away with Later until an even newer version comes', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Vidalune 0.20.25 is available' }));
    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('button', { name: /is available/ })).toBeNull();
    cleanup();
    setup();
    await vi.waitFor(() => expect(asked).toBe(2));
    expect(screen.queryByRole('button', { name: /is available/ })).toBeNull();
    cleanup();
    info = { ...info, latest: '0.20.26' };
    setup();
    expect(await screen.findByRole('button', { name: 'Vidalune 0.20.26 is available' })).toBeTruthy();
  });

  it('shows nothing when up to date, and never asks for a viewer', async () => {
    info = { ...info, latest: '0.20.24', available: false };
    setup();
    await vi.waitFor(() => expect(asked).toBe(1));
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    role = 'user';
    setup();
    expect(asked).toBe(1);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
