import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AgeRating, MetaList, ageLabel } from './DetailHero';

describe('AgeRating', () => {
  it('shows the age the same way whatever country the rating came from', () => {
    expect(ageLabel(0)).toBe('AL');
    expect(ageLabel(12)).toBe('12+');
    expect(ageLabel(null)).toBeNull();
    render(<MetaList items={[2021, <AgeRating key="age" minAge={13} certification="US PG-13" />]} />);
    const label = screen.getByLabelText('Age rating: 13+');
    expect(label.textContent).toBe('13+');
    expect(label.getAttribute('title')).toBe('US PG-13');
  });

  it('shows nothing without a rating', () => {
    const { container } = render(<AgeRating minAge={null} certification={null} />);
    expect(container.textContent).toBe('');
  });
});
