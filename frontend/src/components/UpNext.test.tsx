import { describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UpNext } from './UpNext';

const next = { id: 9, seasonNumber: 1, episodeNumber: 9, title: 'La Catedral', stillPath: '/still.jpg', overview: 'The case takes a turn.', runtime: 52, durationSec: 3100 };

function setup(props: Partial<Parameters<typeof UpNext>[0]> = {}) {
  const onPlay = vi.fn();
  const onStay = vi.fn();
  render(<UpNext next={next} countdown={7} countdownTotal={10} credits ended={false} onPlay={onPlay} onStay={onStay} {...props} />);
  return { onPlay, onStay };
}

describe('Next episode card', () => {
  it('shows what comes next: code, length, title and what it is about', () => {
    setup();
    const card = screen.getByRole('dialog', { name: 'Next episode' });
    expect(card.textContent).toContain('Next episode · S01E09 · 52m');
    expect(screen.getByText('La Catedral')).toBeTruthy();
    expect(screen.getByText('The case takes a turn.')).toBeTruthy();
  });

  it('offers Watch credits during the credits, and a Next episode button that fills while counting down', async () => {
    const { onPlay, onStay } = setup();
    const play = screen.getByRole('button', { name: 'Next episode, starts in 7 seconds' });
    // It starts where the countdown is and glides on to full in one line over the 7 seconds left.
    await waitFor(() => expect((screen.getByTestId('countdown-fill') as HTMLElement).style.width).toBe('100%'));
    expect((screen.getByTestId('countdown-fill') as HTMLElement).style.transition).toBe('width 7000ms linear');
    await userEvent.click(screen.getByRole('button', { name: 'Watch credits' }));
    expect(onStay).toHaveBeenCalledOnce();
    await userEvent.click(play);
    expect(onPlay).toHaveBeenCalledOnce();
  });

  it('says Cancel when no credits are playing, and has no countdown without autoplay', () => {
    setup({ credits: false, countdown: null, next: { ...next, runtime: null, overview: null, title: null } });
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next episode' })).toBeTruthy();
    expect(screen.queryByTestId('countdown-fill')).toBeNull();
    // Without a runtime the file's length is used; without a title, the episode number.
    expect(screen.getByRole('dialog').textContent).toContain('S01E09 · 52m');
    expect(screen.getByText('Episode 9')).toBeTruthy();
  });

  it('after the end: Cancel stops the countdown; with nothing counting down only Next episode is left', () => {
    setup({ ended: true, credits: false });
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    cleanup();
    setup({ ended: true, credits: false, countdown: null });
    expect(screen.queryByRole('button', { name: /Cancel|Watch credits/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Next episode' })).toBeTruthy();
  });
});

describe('Next episode card at the end of an episode', () => {
  it('shows the countdown big, plays from the picture, and leads to the episodes', async () => {
    const onPlay = vi.fn();
    const onEpisodes = vi.fn();
    render(<UpNext next={next} countdown={4} countdownTotal={10} credits ended={false} onPlay={onPlay} onStay={vi.fn()} onEpisodes={onEpisodes} />);
    expect(screen.getByText('Next episode, starts in 4 seconds')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Play La Catedral' }));
    expect(onPlay).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Episodes' }));
    expect(onEpisodes).toHaveBeenCalledOnce();
    expect((screen.getByRole('dialog').querySelector('img') as HTMLImageElement).src).toContain('/api/images/w780/still.jpg');
  });

  it('shows no countdown heading when nothing starts on its own', () => {
    render(<UpNext next={next} countdown={null} countdownTotal={10} credits ended={false} onPlay={vi.fn()} onStay={vi.fn()} />);
    expect(screen.queryByText(/starts in/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Episodes' })).toBeNull();
  });

  it('keeps one glide while the countdown ticks, and stops where it is when paused', async () => {
    let now = 1000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const props = { next, countdownTotal: 10, credits: true, ended: false, onPlay: vi.fn(), onStay: vi.fn() };
    const { rerender } = render(<UpNext {...props} countdown={7} />);
    const fill = () => screen.getByTestId('countdown-fill') as HTMLElement;
    await waitFor(() => expect(fill().style.width).toBe('100%'));
    // The next tick does not start a new glide (that was the stop every second).
    now += 1020;
    rerender(<UpNext {...props} countdown={6} />);
    expect(fill().style.transition).toBe('width 7000ms linear');
    now += 2000;
    // Paused: the fill stands still somewhere between where it began and full.
    rerender(<UpNext {...props} countdown={6} running={false} />);
    expect(fill().style.transition).toBe('none');
    const w = parseFloat(fill().style.width);
    expect(w).toBeGreaterThanOrEqual(30);
    expect(w).toBeCloseTo(30 + 70 * (3020 / 7000));
    clock.mockRestore();
  });
});

