import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  EmptyState,
  ErrorState,
  KismetLogo,
  KismetMark,
  KismetWordmark,
  LoadingState,
  Skeleton,
  Spinner,
  cn,
} from '../index';

describe('States', () => {
  it('renders a spinner with an accessible role', () => {
    render(<Spinner label="Loading matches" />);
    expect(screen.getByRole('status', { name: 'Loading matches' })).toBeInTheDocument();
  });

  it('renders loading, skeleton and empty states', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(
      <>
        <LoadingState label="Finding people…" />
        <Skeleton className="h-4 w-24" />
        <EmptyState
          title="No friends yet"
          description="Meet someone in a video match to get started."
          action={
            <button type="button" onClick={onAction}>
              Start matching
            </button>
          }
        />
      </>,
    );
    expect(screen.getByText('Finding people…')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start matching' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.getByText('No friends yet')).toBeInTheDocument();
  });

  it('renders an error state with a retry button', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<ErrorState description="The room list is unavailable." onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('Brand components', () => {
  it('renders the mark, wordmark and lockup', () => {
    const { rerender } = render(<KismetMark size={40} />);
    expect(screen.getByRole('img', { name: 'Kismet' })).toHaveAttribute('width', '40');

    rerender(<KismetWordmark />);
    expect(screen.getByText('kismet')).toBeInTheDocument();

    rerender(<KismetLogo />);
    expect(screen.getByText('kismet')).toBeInTheDocument();
    // Wordmark carries the name, so the mark is decorative in the lockup.
    expect(screen.queryByRole('img', { name: 'Kismet' })).not.toBeInTheDocument();
  });
});

describe('cn', () => {
  it('joins truthy class names', () => {
    expect(cn('a', false, undefined, 'b', null, '')).toBe('a b');
  });
});
