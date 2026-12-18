import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, Dialog, Menu, ToastProvider, useToast } from '../index';

describe('Dialog', () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open report dialog
        </button>
        <Dialog
          open={open}
          onOpenChange={setOpen}
          title="Report this person"
          description="Our safety team reviews every report."
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => setOpen(false)}>
                Submit report
              </Button>
            </>
          }
        >
          <p>Tell us what happened.</p>
        </Dialog>
      </>
    );
  }

  it('opens with dialog semantics, closes with Escape and restores focus', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open report dialog' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Report this person' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Our safety team reviews every report.');
    expect(screen.getByText('Tell us what happened.')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes when the overlay is clicked but not when the panel is clicked', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open report dialog' }));
    const dialog = screen.getByRole('dialog');
    await user.click(dialog);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    const overlay = dialog.parentElement as HTMLElement;
    fireEvent.mouseDown(overlay);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('runs footer actions and closes', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open report dialog' }));
    await user.click(screen.getByRole('button', { name: 'Submit report' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Menu', () => {
  const items = [
    { id: 'profile', label: 'View profile', onSelect: vi.fn() },
    { id: 'mute', label: 'Mute notifications', onSelect: vi.fn() },
    { id: 'block', label: 'Block', danger: true, onSelect: vi.fn() },
  ];

  it('opens, selects an item and closes', async () => {
    const user = userEvent.setup();
    render(<Menu label="More actions" items={items} />);
    const trigger = screen.getByRole('button', { name: 'More actions' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'More actions' })).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'View profile' }));
    expect(items[0]?.onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('supports arrow-key focus and Escape to close', async () => {
    const user = userEvent.setup();
    render(<Menu label="More actions" items={items} />);
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    const first = screen.getByRole('menuitem', { name: 'View profile' });
    const second = screen.getByRole('menuitem', { name: 'Mute notifications' });
    expect(first).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(second).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More actions' })).toHaveFocus();
  });

  it('closes on outside pointer down', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <button type="button">Outside</button>
        <Menu label="More actions" items={items} />
      </div>,
    );
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('Toast', () => {
  function ToastHarness() {
    const { toast } = useToast();
    return (
      <button
        type="button"
        onClick={() =>
          toast({
            title: 'Request sent',
            description: 'Mira will see it right away.',
            variant: 'success',
          })
        }
      >
        Send request
      </button>
    );
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a toast and dismisses it with the close button', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(screen.getByText('Request sent')).toBeInTheDocument();
    expect(screen.getByText('Mira will see it right away.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Dismiss notification: Request sent' }));
    expect(screen.queryByText('Request sent')).not.toBeInTheDocument();
  });

  it('auto-dismisses after the duration', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(screen.getByText('Request sent')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByText('Request sent')).not.toBeInTheDocument();
  });

  it('throws a clear error when useToast is used outside the provider', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<ToastHarness />)).toThrow(/ToastProvider/);
    consoleError.mockRestore();
  });
});
