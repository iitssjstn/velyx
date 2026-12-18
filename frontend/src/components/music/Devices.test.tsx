import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DeviceButton, PlayingOn } from './Devices';
import type { MusicPlayer } from '../../lib/music-player';
import type { RemoteDevice } from '../../lib/musicRemote';

afterEach(cleanup);

const self: RemoteDevice = { id: 'me', name: 'Chrome on Linux', kind: 'web', state: null, self: true };
const tv: RemoteDevice = {
  id: 'tv',
  name: 'Living room TV',
  kind: 'tv',
  self: false,
  state: { track: { id: 1, title: 'Song', artist: 'Band', artistId: 1, albumId: 1, album: 'LP', disc: 1, number: 1, durationSec: 100, codec: null, bitDepth: null, sampleRate: null, lossless: false, cover: null, playable: true, favorite: false }, playing: true, position: 0, duration: 100, at: 0, shuffle: false, repeat: 'off', upNext: [], volume: 1 },
};

const playerWith = (devices: RemoteDevice[], remote: RemoteDevice | null = null, cast = { supported: false, on: false, device: null as string | null }) =>
  ({ devices, remote, pickDevice: vi.fn(), cast, toggleCast: vi.fn() }) as unknown as MusicPlayer;

describe('devices', () => {
  it('lists this browser and the other devices with what they play, and picks one', async () => {
    const player = playerWith([self, tv]);
    render(<DeviceButton player={player} />);
    await userEvent.click(screen.getByRole('button', { name: 'Play on' }));
    expect(screen.getByText('This browser')).toBeTruthy();
    expect(screen.getByText('Song · Band')).toBeTruthy();
    await userEvent.click(screen.getByRole('menuitem', { name: /Living room TV/ }));
    expect(player.pickDevice).toHaveBeenCalledWith(tv);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('says so when there are no other devices', async () => {
    render(<DeviceButton player={playerWith([self])} />);
    await userEvent.click(screen.getByRole('button', { name: 'Play on' }));
    expect(screen.getByText(/Open Vidalune on your phone/)).toBeTruthy();
  });

  it('shows nothing before the server knows this browser', () => {
    render(<DeviceButton player={playerWith([])} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says where the music plays while another device plays it', () => {
    const { rerender } = render(<PlayingOn player={playerWith([self, tv], tv)} />);
    expect(screen.getByText('Playing on Living room TV')).toBeTruthy();
    rerender(<PlayingOn player={playerWith([self, tv])} />);
    expect(screen.queryByText(/Playing on/)).toBeNull();
  });

  it('offers a Chromecast where the browser can cast, and says when the music plays there', async () => {
    const player = playerWith([self], null, { supported: true, on: false, device: null });
    render(<DeviceButton player={player} />);
    await userEvent.click(screen.getByRole('button', { name: 'Play on' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Cast to a Chromecast/ }));
    expect(player.toggleCast).toHaveBeenCalled();
    cleanup();
    render(<PlayingOn player={playerWith([self], null, { supported: true, on: true, device: 'Woonkamer' })} />);
    expect(screen.getByText('Playing on Woonkamer')).toBeTruthy();
  });
});
